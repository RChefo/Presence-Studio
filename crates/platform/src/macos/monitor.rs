//! Application detection from the notifications of the workspace.

use super::event_loop::Loop;
use crate::{
    AppWindow,
    shell::{Emit, OsEvent},
};
use block2::RcBlock;
use objc2::{
    Message,
    rc::Retained,
    runtime::{NSObjectProtocol, ProtocolObject},
};
use objc2_app_kit::{
    NSRunningApplication, NSWorkspace, NSWorkspaceApplicationKey,
    NSWorkspaceDidActivateApplicationNotification, NSWorkspaceDidLaunchApplicationNotification,
    NSWorkspaceDidTerminateApplicationNotification,
};
use objc2_foundation::{
    NSNotification, NSNotificationCenter, NSNotificationName, NSOperationQueue,
};
use std::{cell::RefCell, collections::HashSet, ptr::NonNull, rc::Rc};

/// Subscriptions that end when this is dropped.
pub struct Observers {
    center: Retained<NSNotificationCenter>,
    tokens: Vec<Retained<ProtocolObject<dyn NSObjectProtocol>>>,
}

impl Observers {
    pub fn new(center: Retained<NSNotificationCenter>) -> Self {
        Self {
            center,
            tokens: Vec::new(),
        }
    }

    /// Has to be called on the main thread, where `run` will be called as well.
    pub fn add(&mut self, name: &NSNotificationName, run: impl Fn(&NSNotification) + 'static) {
        let block = RcBlock::new(move |n: NonNull<NSNotification>| {
            // SAFETY: the notification is valid during the call.
            run(unsafe { n.as_ref() })
        });
        let main = NSOperationQueue::mainQueue();
        // SAFETY: the block does not have to be sendable, because the main queue runs it on the
        // thread that made it.
        let token = unsafe {
            self.center.addObserverForName_object_queue_usingBlock(
                Some(name),
                None,
                Some(&main),
                &block,
            )
        };
        self.tokens.push(token);
    }
}

impl Drop for Observers {
    fn drop(&mut self) {
        for token in &self.tokens {
            // SAFETY: the token came from this center.
            unsafe { self.center.removeObserver(token.as_ref()) };
        }
    }
}

pub fn describe(app: &NSRunningApplication) -> Option<AppWindow> {
    let file = |url: Option<Retained<objc2_foundation::NSURL>>| Some(url?.path()?.to_string());
    let program = file(app.executableURL());
    let key = match app.bundleIdentifier() {
        Some(id) => id.to_string(),
        // Programs without a bundle only have a file name.
        None => program.as_deref()?.rsplit('/').next()?.to_owned(),
    };
    Some(AppWindow {
        key: key.to_lowercase(),
        path: file(app.bundleURL()).or(program).unwrap_or_default(),
        pid: app.processIdentifier().try_into().unwrap_or(0),
    })
}

pub struct Monitor {
    emit: Emit,
    keys: HashSet<String>,
    observers: Option<Observers>,
}

/// Watched applications that are running.
type Running = Rc<RefCell<Vec<(String, Retained<NSRunningApplication>)>>>;

impl Monitor {
    pub fn new(emit: Emit, _: &Loop) -> Self {
        Self {
            emit,
            keys: HashSet::new(),
            observers: None,
        }
    }

    pub fn set(&mut self, on: bool, watch: Vec<String>) {
        let keys: HashSet<String> = watch.into_iter().filter(|_| on).collect();
        if on == self.observers.is_some() && keys == self.keys {
            return;
        }
        // Start over, so that what is already open is reported for the new list.
        self.observers = None;
        self.keys = keys.clone();
        if !on {
            return;
        }
        let space = NSWorkspace::sharedWorkspace();
        let mut observers = Observers::new(space.notificationCenter());

        let emit = self.emit.clone();
        let front = move |app: &NSRunningApplication| emit(OsEvent::Foreground(describe(app)));
        // SAFETY: these are constants of the system.
        let (activated, launched, ended) = unsafe {
            (
                NSWorkspaceDidActivateApplicationNotification,
                NSWorkspaceDidLaunchApplicationNotification,
                NSWorkspaceDidTerminateApplicationNotification,
            )
        };
        match space.frontmostApplication() {
            Some(app) => front(&app),
            None => (self.emit)(OsEvent::Foreground(None)),
        }
        observers.add(activated, move |n| with_app(n, &front));

        if !self.keys.is_empty() {
            let running = Running::default();
            let (emit, list) = (self.emit.clone(), running.clone());
            // Collects what is open already.
            let listing = Rc::new(RefCell::new(Some(Vec::new())));
            let first_ones = listing.clone();
            let opened = move |app: &NSRunningApplication| {
                let Some(key) = describe(app).map(|a| a.key).filter(|k| keys.contains(k)) else {
                    return;
                };
                let mut list = list.borrow_mut();
                if list.iter().any(|(_, a)| **a == *app) {
                    return;
                }
                let first = !list.iter().any(|(k, _)| *k == key);
                list.push((key.clone(), app.retain()));
                if first {
                    match &mut *first_ones.borrow_mut() {
                        Some(list) => list.push(key),
                        None => emit(OsEvent::Opened(key)),
                    }
                }
            };
            for app in space.runningApplications() {
                opened(&app);
            }
            let list = listing.take().unwrap_or_default();
            (self.emit)(OsEvent::Listed(list));
            observers.add(launched, move |n| with_app(n, &opened));
            let emit = self.emit.clone();
            let closed = move |app: &NSRunningApplication| {
                let mut list = running.borrow_mut();
                let Some(at) = list.iter().position(|(_, a)| **a == *app) else {
                    return;
                };
                let (key, _) = list.swap_remove(at);
                if !list.iter().any(|(k, _)| *k == key) {
                    emit(OsEvent::Closed(key));
                }
            };
            observers.add(ended, move |n| with_app(n, &closed));
        } else {
            (self.emit)(OsEvent::Listed(Vec::new()));
        }
        self.observers = Some(observers);
    }
}

fn with_app(notification: &NSNotification, run: &impl Fn(&NSRunningApplication)) {
    // SAFETY: this is a constant of the system.
    let key = unsafe { NSWorkspaceApplicationKey };
    let app = notification.userInfo().and_then(|i| i.objectForKey(key));
    if let Some(app) = app.and_then(|a| a.downcast::<NSRunningApplication>().ok()) {
        run(&app);
    }
}
