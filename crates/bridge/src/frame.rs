//! Native messaging: every message is a length in native byte order, then that much JSON.

use std::io::{self, Read, Write};

/// Browsers refuse longer messages from a host.
const MAX_OUT: usize = 1024 * 1024;

/// The next message, or `None` when the browser closed the connection.
pub fn read(input: &mut impl Read, limit: usize) -> io::Result<Option<Vec<u8>>> {
    let mut head = [0; 4];
    match input.read(&mut head)? {
        0 => return Ok(None),
        n => input.read_exact(&mut head[n..])?,
    }
    let len = u32::from_ne_bytes(head) as usize;
    if len > limit {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "message too long",
        ));
    }
    let mut body = vec![0; len];
    input.read_exact(&mut body)?;
    Ok(Some(body))
}

pub fn write(output: &mut impl Write, body: &[u8]) -> io::Result<()> {
    if body.len() > MAX_OUT {
        return Ok(());
    }
    // One write, so a browser never sees a length without its message.
    let mut all = Vec::with_capacity(4 + body.len());
    all.extend_from_slice(&(body.len() as u32).to_ne_bytes());
    all.extend_from_slice(body);
    output.write_all(&all)?;
    output.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_round_trip() {
        let mut wire = Vec::new();
        write(&mut wire, b"{}").unwrap();
        write(&mut wire, "\"é\"".as_bytes()).unwrap();
        let mut input = &wire[..];
        assert_eq!(read(&mut input, 100).unwrap().unwrap(), b"{}");
        assert_eq!(read(&mut input, 100).unwrap().unwrap(), "\"é\"".as_bytes());
        assert_eq!(read(&mut input, 100).unwrap(), None);
    }

    #[test]
    fn broken_input_is_an_error_not_a_hang_or_a_huge_allocation() {
        assert!(read(&mut &u32::MAX.to_ne_bytes()[..], 100).is_err());
        assert!(read(&mut &[1, 0][..], 100).is_err());
        let mut short = 10u32.to_ne_bytes().to_vec();
        short.extend_from_slice(b"half");
        assert!(read(&mut &short[..], 100).is_err());
    }

    #[test]
    fn a_message_no_browser_accepts_is_left_out() {
        let mut wire = Vec::new();
        write(&mut wire, &vec![b' '; MAX_OUT + 1]).unwrap();
        assert!(wire.is_empty());
    }
}
