//! Connections from the interface and from integrations.

use crate::engine::Msg;
use presence_link::{Hello, INTERFACE_LINE, PROTOCOL, RECONNECT, Role, Server, Writer};
use std::{
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
        mpsc::{Receiver, SyncSender, sync_channel},
    },
    thread,
};

/// Enough for an interface, several editors and browsers.
const MAX_CLIENTS: usize = 32;
/// Messages waiting for a client that does not read. After that it is disconnected.
const BACKLOG: usize = 64;
const STACK: usize = 96 * 1024;

pub type Outbox = SyncSender<Arc<Vec<u8>>>;

/// Accept connections until the process ends. Each client has two small threads that sleep in
/// the kernel unless there is something to read or write.
pub fn serve(server: Server, core: SyncSender<Msg>) {
    let open = Arc::new(AtomicUsize::new(0));
    for id in 1u64.. {
        let (mut reader, writer) = match server.accept() {
            Ok(pair) => pair,
            Err(_) => {
                thread::sleep(std::time::Duration::from_millis(200));
                continue;
            }
        };
        if open.fetch_add(1, Ordering::Relaxed) >= MAX_CLIENTS {
            open.fetch_sub(1, Ordering::Relaxed);
            continue;
        }
        let (core, open_now) = (core.clone(), open.clone());
        let spawned = thread::Builder::new()
            .name("client".into())
            .stack_size(STACK)
            .spawn(move || {
                if let Ok(Some(hello)) = reader.receive::<Hello>()
                    // The updater of an older version asks whether this one works.
                    && (hello.protocol == PROTOCOL || hello.role == Role::Helper)
                {
                    if matches!(hello.role, Role::Interface | Role::Helper) {
                        reader.limit = INTERFACE_LINE;
                    }
                    let (outbox, inbox) = sync_channel(BACKLOG);
                    let writing = thread::Builder::new()
                        .name("client-out".into())
                        .stack_size(STACK);
                    if writing.spawn(move || write(writer, inbox)).is_ok()
                        && core.send(Msg::Joined { id, hello, outbox }).is_ok()
                    {
                        while let Ok(Some(line)) = reader.line() {
                            if core.send(Msg::Line { id, line }).is_err() {
                                break;
                            }
                        }
                        let _ = core.send(Msg::Left { id });
                    }
                }
                open_now.fetch_sub(1, Ordering::Relaxed);
            });
        if spawned.is_err() {
            open.fetch_sub(1, Ordering::Relaxed);
        }
    }
}

fn write(mut writer: Writer, inbox: Receiver<Arc<Vec<u8>>>) {
    while let Ok(line) = inbox.recv() {
        if writer.raw(&line).is_err() {
            return;
        }
    }
    // The engine let go of this client. If it is still there, it has missed messages.
    let _ = writer.raw(&[RECONNECT, b"\n"].concat());
}

#[cfg(test)]
mod tests {
    use super::*;
    use presence_link::connect;

    #[test]
    fn a_client_that_was_dropped_is_told_to_reconnect() {
        let dir = std::env::temp_dir().join(format!("ps-clients-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let server = Server::bind(&dir).unwrap();
        let (core, inbox) = sync_channel(8);
        thread::spawn(move || serve(server, core));
        let hello = Hello {
            protocol: PROTOCOL,
            role: Role::Interface,
            name: "Slow".into(),
        };
        let (mut reader, writer) = connect(&dir, &hello).unwrap();
        let Msg::Joined { outbox, .. } = inbox.recv().unwrap() else {
            panic!("expected a new client");
        };
        outbox.send(Arc::new(b"last\n".to_vec())).unwrap();
        drop(outbox);
        assert_eq!(reader.line().unwrap().unwrap(), b"last");
        assert_eq!(reader.line().unwrap().unwrap(), RECONNECT);
        // Closing the old connection frees its place in the engine.
        drop((reader, writer));
        assert!(matches!(inbox.recv().unwrap(), Msg::Left { .. }));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The updater of an installed version speaks its own protocol to every later engine.
    #[test]
    fn only_a_helper_may_speak_another_protocol() {
        let dir = std::env::temp_dir().join(format!("ps-protocol-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let server = Server::bind(&dir).unwrap();
        let (core, inbox) = sync_channel(8);
        thread::spawn(move || serve(server, core));
        let join = |role| {
            let hello = Hello {
                protocol: PROTOCOL + 1,
                role,
                name: "Other version".into(),
            };
            connect(&dir, &hello).unwrap()
        };
        let (mut refused, _writer) = join(Role::Interface);
        assert!(!matches!(refused.line(), Ok(Some(_))));
        let _helper = join(Role::Helper);
        let Msg::Joined { hello, .. } = inbox.recv().unwrap() else {
            panic!("expected a new client");
        };
        assert_eq!(hello.role, Role::Helper);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
