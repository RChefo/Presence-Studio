//! Global shortcuts through the registration that Windows and macOS offer.

use crate::{
    shell::{Emit, OsEvent},
    sys,
};
use global_hotkey::{GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState, hotkey::HotKey};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, PoisonError},
};

pub struct Shortcuts {
    /// Only exists while there is a shortcut.
    manager: Option<GlobalHotKeyManager>,
    registered: Vec<HotKey>,
    names: Arc<Mutex<HashMap<u32, String>>>,
}

impl Shortcuts {
    pub fn new(emit: Emit, _: &sys::Loop) -> Self {
        let names: Arc<Mutex<HashMap<u32, String>>> = Arc::default();
        let n = names.clone();
        GlobalHotKeyEvent::set_event_handler(Some(move |k: GlobalHotKeyEvent| {
            if k.state == HotKeyState::Pressed
                && let Some(id) = n.lock().unwrap_or_else(PoisonError::into_inner).get(&k.id)
            {
                emit(OsEvent::Shortcut(id.clone()));
            }
        }));
        Self {
            manager: None,
            registered: Vec::new(),
            names,
        }
    }

    pub fn set(&mut self, wanted: &[(String, String)]) -> Vec<String> {
        if let Some(manager) = &self.manager {
            let _ = manager.unregister_all(&self.registered);
        }
        self.registered.clear();
        let mut names = self.names.lock().unwrap_or_else(PoisonError::into_inner);
        names.clear();
        if wanted.is_empty() {
            self.manager = None;
            return Vec::new();
        }
        if self.manager.is_none() {
            self.manager = GlobalHotKeyManager::new().ok();
        }
        let mut failed = Vec::new();
        for (id, keys) in wanted {
            let registered = self.manager.as_ref().and_then(|m| {
                let key: HotKey = keys.parse().ok()?;
                (!names.contains_key(&key.id()) && m.register(key).is_ok()).then_some(key)
            });
            match registered {
                Some(key) => {
                    names.insert(key.id(), id.clone());
                    self.registered.push(key);
                }
                None => failed.push(id.clone()),
            }
        }
        failed
    }
}
