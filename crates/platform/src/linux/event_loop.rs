//! One `epoll` that waits for the display server, watched processes, clock changes, signals and
//! work from other threads. It has no timeout.

use super::{
    bus,
    monitor::{Apps, Display, Native},
    session,
};
use crate::shell::{Emit, OsEvent};
use rustix::{
    buffer::spare_capacity,
    event::{EventfdFlags, epoll, eventfd},
    fd::{AsFd, AsRawFd, OwnedFd},
    io::Errno,
    time::{
        Itimerspec, TimerfdClockId, TimerfdFlags, TimerfdTimerFlags, Timespec, timerfd_create,
        timerfd_settime,
    },
};
use std::{
    cell::RefCell,
    io,
    rc::Rc,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicI32, Ordering},
    },
};

const WAKE: u64 = 0;
const CLOCK: u64 = 1;
const DISPLAY: u64 = 2;
/// Process exits use the process number plus this.
pub const FIRST_PROCESS: u64 = 16;

/// For the signal handler, which cannot carry data.
static WAKE_FD: AtomicI32 = AtomicI32::new(-1);
static ENDING: AtomicBool = AtomicBool::new(false);

pub struct Loop {
    emit: Emit,
    epoll: Rc<OwnedFd>,
    wake: Arc<OwnedFd>,
    clock: OwnedFd,
    /// Unix time of the boot according to the clock, to see how far it was moved.
    booted: i64,
    native: Rc<RefCell<Native>>,
}

#[derive(Clone)]
pub struct LoopWaker(Arc<OwnedFd>);

impl LoopWaker {
    pub fn wake(&self) {
        // Only fails when the counter is full, and then the loop is awake anyway.
        let _ = rustix::io::write(&*self.0, &1u64.to_ne_bytes());
    }
}

/// The session manager ends programs with SIGTERM when the user signs out.
extern "C" fn asked_to_end(_: libc::c_int) {
    ENDING.store(true, Ordering::SeqCst);
    let one = 1u64.to_ne_bytes();
    let fd = WAKE_FD.load(Ordering::SeqCst);
    // SAFETY: `write` is allowed in a signal handler, the buffer is a live local, and the
    // descriptor is never closed.
    unsafe { libc::write(fd, one.as_ptr().cast(), one.len()) };
}

pub fn listen(epoll: &OwnedFd, fd: impl AsFd, token: u64) -> io::Result<()> {
    let data = epoll::EventData::new_u64(token);
    Ok(epoll::add(epoll, fd, data, epoll::EventFlags::IN)?)
}

/// Become readable when the clock is set. The timer itself lies centuries ahead.
fn watch_clock(clock: &OwnedFd) -> io::Result<()> {
    let at = |tv_sec| Timespec { tv_sec, tv_nsec: 0 };
    let far = Itimerspec {
        it_interval: at(0),
        it_value: at(i64::from(u32::MAX) * 4),
    };
    let flags = TimerfdTimerFlags::ABSTIME | TimerfdTimerFlags::CANCEL_ON_SET;
    timerfd_settime(clock, flags, &far)?;
    Ok(())
}

fn boot_time() -> i64 {
    crate::now().unix_ms - session::since_boot()
}

impl Loop {
    pub fn new(emit: Emit) -> io::Result<Self> {
        let epoll = Rc::new(epoll::create(epoll::CreateFlags::CLOEXEC)?);
        let wake = Arc::new(eventfd(0, EventfdFlags::CLOEXEC | EventfdFlags::NONBLOCK)?);
        listen(&epoll, &*wake, WAKE)?;
        let flags = TimerfdFlags::CLOEXEC | TimerfdFlags::NONBLOCK;
        let clock = timerfd_create(TimerfdClockId::Realtime, flags)?;
        watch_clock(&clock)?;
        listen(&epoll, &clock, CLOCK)?;

        WAKE_FD.store(wake.as_raw_fd(), Ordering::SeqCst);
        std::mem::forget(wake.clone()); // a signal can still arrive while the process ends
        for signal in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP] {
            let handler = asked_to_end as extern "C" fn(libc::c_int);
            // SAFETY: the handler only does what is allowed in one.
            unsafe { libc::signal(signal, handler as libc::sighandler_t) };
        }

        let mut display = Display::open();
        if let Some(d) = &mut display {
            listen(&epoll, &*d, DISPLAY)?;
            d.start();
        }
        bus::start(emit.clone());
        let apps = Apps::new(emit.clone(), epoll.clone());
        let native = Rc::new(RefCell::new(Native { display, apps }));
        Ok(Self {
            emit,
            epoll,
            wake,
            clock,
            booted: boot_time(),
            native,
        })
    }

    pub(super) fn native(&self) -> Rc<RefCell<Native>> {
        self.native.clone()
    }

    pub fn waker(&self) -> LoopWaker {
        LoopWaker(self.wake.clone())
    }

    /// Wait for events until `turn` returns true. `turn` runs once at the start and after every
    /// wake-up.
    pub fn run(&mut self, mut turn: impl FnMut() -> bool) {
        let mut events = Vec::with_capacity(8);
        while !turn() {
            self.read_display();
            match epoll::wait(&*self.epoll, spare_capacity(&mut events), None) {
                Ok(_) | Err(Errno::INTR) => {}
                Err(_) => return,
            }
            let mut number = [0u8; 8];
            for event in events.drain(..) {
                match event.data.u64() {
                    WAKE => {
                        let _ = rustix::io::read(&*self.wake, &mut number);
                        if ENDING.swap(false, Ordering::SeqCst) {
                            (self.emit)(OsEvent::Ending);
                        }
                    }
                    CLOCK => {
                        // Fails with ECANCELED, which is the news.
                        let _ = rustix::io::read(&self.clock, &mut number);
                        let _ = watch_clock(&self.clock);
                        // Virtual machines correct theirs by a few milliseconds all the time.
                        let was = std::mem::replace(&mut self.booted, boot_time());
                        if (self.booted - was).abs() >= 1000 {
                            (self.emit)(OsEvent::Resumed);
                        }
                    }
                    DISPLAY => {} // read before every wait
                    token => self.native.borrow_mut().apps.exited(token - FIRST_PROCESS),
                }
            }
        }
    }

    /// Handle everything the display server sent. This has to happen before every wait: work
    /// done by `turn` can have read events along with the answers to its own questions.
    fn read_display(&self) {
        let native = &mut *self.native.borrow_mut();
        let Some(display) = &mut native.display else {
            return;
        };
        if display.dispatch(&mut native.apps).is_err() {
            // The desktop is gone, and the session with it.
            native.display = None;
            (self.emit)(OsEvent::Ending);
        }
    }
}
