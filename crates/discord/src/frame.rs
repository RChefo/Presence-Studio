//! Framing: `u32` opcode, `u32` length, both little endian, then JSON.

use std::io;

pub const HANDSHAKE: u32 = 0;
pub const FRAME: u32 = 1;
pub const CLOSE: u32 = 2;
pub const PING: u32 = 3;
pub const PONG: u32 = 4;

/// Far above anything Discord sends for the commands used here.
const MAX_BODY: usize = 512 * 1024;

pub fn encode(opcode: u32, body: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(8 + body.len());
    out.extend_from_slice(&opcode.to_le_bytes());
    out.extend_from_slice(&(body.len() as u32).to_le_bytes());
    out.extend_from_slice(body);
    out
}

/// Collects bytes until whole frames are available.
#[derive(Default)]
pub struct Decoder {
    buffer: Vec<u8>,
}

impl Decoder {
    pub fn push(&mut self, bytes: &[u8]) {
        self.buffer.extend_from_slice(bytes);
    }

    pub fn next(&mut self) -> io::Result<Option<(u32, Vec<u8>)>> {
        let word = |at: usize| {
            self.buffer
                .get(at..at + 4)
                .map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
        };
        let (Some(opcode), Some(len)) = (word(0), word(4)) else {
            return Ok(None);
        };
        let len = len as usize;
        if len > MAX_BODY || opcode > PONG {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "not a Discord frame",
            ));
        }
        if self.buffer.len() < 8 + len {
            return Ok(None);
        }
        let body = self.buffer[8..8 + len].to_vec();
        self.buffer.drain(..8 + len);
        if self.buffer.is_empty() {
            // READY is much larger than later replies. Give the memory back.
            self.buffer.shrink_to(1024);
        }
        Ok(Some((opcode, body)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_survive_any_split() {
        let mut wire = encode(FRAME, b"{\"a\":1}");
        wire.extend(encode(PING, b""));
        for size in 1..wire.len() {
            let (mut d, mut got) = (Decoder::default(), Vec::new());
            for chunk in wire.chunks(size) {
                d.push(chunk);
                while let Some(f) = d.next().unwrap() {
                    got.push(f);
                }
            }
            assert_eq!(got, [(FRAME, b"{\"a\":1}".to_vec()), (PING, vec![])]);
        }
    }

    #[test]
    fn garbage_is_an_error_not_an_allocation() {
        let mut d = Decoder::default();
        d.push(&[1, 0, 0, 0, 255, 255, 255, 255]);
        assert!(d.next().is_err());
        let mut d = Decoder::default();
        d.push(b"HTTP/1.1 400 Bad Request");
        assert!(d.next().is_err());
    }
}
