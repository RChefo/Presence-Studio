//! The application's run loop. Work from other threads arrives through the main dispatch queue.

use super::monitor::Observers;
use crate::shell::{Emit, OsEvent};
use block2::RcBlock;
use dispatch2::{
    _dispatch_source_type_signal, DispatchObject, DispatchQueue, DispatchRetained, DispatchSource,
};
use objc2::{
    DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, rc::Retained,
    runtime::ProtocolObject,
};
use objc2_app_kit::{
    NSApplication, NSApplicationActivationPolicy, NSApplicationDelegate,
    NSApplicationTerminateReply, NSEvent, NSEventModifierFlags, NSEventType, NSWorkspace,
    NSWorkspaceDidWakeNotification,
};
use objc2_foundation::{
    NSDistributedNotificationCenter, NSNotification, NSNotificationCenter, NSObject,
    NSObjectProtocol, NSPoint, NSString, NSSystemClockDidChangeNotification,
};
use std::{
    cell::{Cell, RefCell},
    io,
    ptr::addr_of,
};

thread_local! {
    /// The work of one turn, while the loop runs. Only set on the main thread.
    static TURN: RefCell<Option<Box<dyn FnMut()>>> = const { RefCell::new(None) };
    /// The system asked the application to quit and waits for an answer.
    static ASKED_TO_QUIT: Cell<bool> = const { Cell::new(false) };
}

fn turn() {
    TURN.with(|t| {
        // Work that is already running picks up whatever was added meanwhile.
        if let Ok(mut t) = t.try_borrow_mut()
            && let Some(t) = &mut *t
        {
            t();
        }
    });
}

#[derive(Clone)]
pub struct LoopWaker;

impl LoopWaker {
    pub fn wake(&self) {
        DispatchQueue::main().exec_async(turn);
    }
}

define_class!(
    // SAFETY: `NSObject` has no requirements for subclasses, and there is no `Drop`.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Emit]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl NSApplicationDelegate for Delegate {
        /// Signing out, or the Quit command. Answered once everything is saved.
        #[unsafe(method(applicationShouldTerminate:))]
        fn should_terminate(&self, _: &NSApplication) -> NSApplicationTerminateReply {
            ASKED_TO_QUIT.set(true);
            (self.ivars())(OsEvent::Ending);
            NSApplicationTerminateReply::TerminateLater
        }
    }
);

pub struct Loop {
    app: Retained<NSApplication>,
    /// The application does not keep its delegate alive.
    _delegate: Retained<Delegate>,
    _signals: [DispatchRetained<DispatchSource>; 3],
    _observers: Vec<Observers>,
}

impl Loop {
    pub fn new(emit: Emit) -> io::Result<Self> {
        let main = MainThreadMarker::new()
            .ok_or_else(|| io::Error::other("the event loop needs the main thread"))?;
        let app = NSApplication::sharedApplication(main);
        // No icon in the Dock and no menu bar.
        app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
        let delegate = Delegate::alloc(main).set_ivars(emit.clone());
        // SAFETY: `init` of `NSObject` has this signature.
        let delegate: Retained<Delegate> = unsafe { msg_send![super(delegate), init] };
        app.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));

        // SAFETY: these are constants of the system.
        let (woke, clock) = unsafe {
            (
                NSWorkspaceDidWakeNotification,
                NSSystemClockDidChangeNotification,
            )
        };
        let mut wake = Observers::new(NSWorkspace::sharedWorkspace().notificationCenter());
        let mut time = Observers::new(NSNotificationCenter::defaultCenter());
        // Not documented, but the same since Mac OS X 10.6 and used by many applications.
        let everyone = NSDistributedNotificationCenter::defaultCenter();
        let mut lock = Observers::new(Retained::into_super(everyone));
        let told = |event: OsEvent| {
            let emit = emit.clone();
            move |_: &NSNotification| emit(event.clone())
        };
        wake.add(woke, told(OsEvent::Resumed));
        time.add(clock, told(OsEvent::Resumed));
        for (name, on) in [
            ("com.apple.screenIsLocked", true),
            ("com.apple.screenIsUnlocked", false),
        ] {
            lock.add(&NSString::from_str(name), told(OsEvent::Locked(on)));
        }
        Ok(Self {
            app,
            _delegate: delegate,
            _signals: [libc::SIGTERM, libc::SIGINT, libc::SIGHUP].map(|s| on_signal(s, &emit)),
            _observers: vec![wake, time, lock],
        })
    }

    pub fn waker(&self) -> LoopWaker {
        LoopWaker
    }

    /// Handle events until `turn` returns true. `turn` runs once at the start and after every
    /// wake-up.
    pub fn run(&mut self, mut work: impl FnMut() -> bool + 'static) {
        let app = self.app.clone();
        let step = move || {
            if !work() {
                return;
            }
            if ASKED_TO_QUIT.get() {
                // Ends the process. Nothing is left to do after the loop.
                app.replyToApplicationShouldTerminate(true);
            }
            stop(&app);
        };
        TURN.set(Some(Box::new(step)));
        // The tray icon can only be made once the loop runs.
        LoopWaker.wake();
        self.app.run();
        TURN.set(None);
    }
}

/// `stop` is only noticed after the next event, so send an empty one.
fn stop(app: &NSApplication) {
    app.stop(None);
    let event = NSEvent::otherEventWithType_location_modifierFlags_timestamp_windowNumber_context_subtype_data1_data2(
        NSEventType::ApplicationDefined, NSPoint::ZERO, NSEventModifierFlags::empty(), 0.0, 0, None, 0, 0, 0,
    );
    if let Some(event) = event {
        app.postEvent_atStart(&event, true);
    }
}

/// Signing out also ends programs that were started in the background with a signal.
fn on_signal(signal: libc::c_int, emit: &Emit) -> DispatchRetained<DispatchSource> {
    let emit = emit.clone();
    let handler = RcBlock::new(move || emit(OsEvent::Ending));
    // SAFETY: the signal number is valid, the default action is switched off as the source
    // requires, and the handler can be called from any thread.
    unsafe {
        libc::signal(signal, libc::SIG_IGN);
        let kind = addr_of!(_dispatch_source_type_signal).cast_mut();
        let source = DispatchSource::new(kind, signal as usize, 0, Some(DispatchQueue::main()));
        source.set_event_handler_with_block(RcBlock::as_ptr(&handler));
        source.activate();
        source
    }
}
