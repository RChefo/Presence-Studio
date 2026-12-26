//! A stand-in Discord for benchmarks and manual tests: `cargo run --example mock -- <path>`.
//! Prints one line per activity it receives. It proves nothing about the real client.

#[path = "../tests/mock/mod.rs"]
#[allow(dead_code)]
mod mock;

use serde_json::json;

fn main() {
    let path = std::path::PathBuf::from(std::env::args().nth(1).expect("path"));
    loop {
        let mut peer = mock::Peer::ready(&path);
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
