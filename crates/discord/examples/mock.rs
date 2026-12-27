//! A stand-in Discord for benchmarks and manual tests: `cargo run --example mock -- <path>`.
//! Prints one line per activity it receives. It proves nothing about the real client.

#[path = "../tests/mock/mod.rs"]
#[allow(dead_code)]
mod mock;

use serde_json::json;

fn main() {
    let path = std::path::PathBuf::from(std::env::args().nth(1).expect("path"));
    let user = std::env::args().nth(2).unwrap_or("tester".into());
    loop {
        let mut peer = mock::Peer::accept(&path);
        // An engine that is stopped just now hangs up before it said anything.
        if peer.read().is_err() {
            println!("hung up");
            continue;
        }
        let hello = json!({ "cmd": "DISPATCH", "evt": "READY", "data": { "v": 1, "user": { "id": "1", "username": user } } });
        let bytes = peer.raw(1, hello.to_string().as_bytes());
        if peer.try_write(&bytes).is_err() {
            println!("hung up");
            continue;
        }
        println!("connected");
        while let Ok((_, v)) = peer.read() {
            println!("{}", v["args"]["activity"]);
            let answer = json!({ "cmd": v["cmd"], "evt": null, "nonce": v["nonce"], "data": v["args"]["activity"] });
            let bytes = peer.raw(1, answer.to_string().as_bytes());
            // The client can hang up before it has read this.
            if peer.try_write(&bytes).is_err() {
                break;
            }
        }
        println!("disconnected");
    }
}
