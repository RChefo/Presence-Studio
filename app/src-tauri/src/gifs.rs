//! Cuts the square out of an animated GIF and makes it small enough to upload, on this computer.
//! Comments and other hidden data in the file are left behind.

use gif::{ColorOutput, DecodeOptions, DisposalMethod, Encoder, Frame};

/// Side of the result at most. Discord shows pictures much smaller than this.
const SIDE: u32 = 512;
const SMALLEST: u32 = 96;
/// A broken or hostile file must not take all memory or run forever.
const MAX_PIXELS: u64 = 4096 * 4096;
const MAX_WORK: u64 = 6_000_000_000;

pub const TOO_LARGE: &str = "tooLarge";
const BROKEN: &str = "broken";

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Square {
    pub left: u32,
    pub top: u32,
    pub side: u32,
}

/// The square of the picture as a GIF of at most `limit` bytes.
pub fn cut(file: &[u8], square: Square, limit: usize) -> Result<Vec<u8>, String> {
    let mut side = square.side.min(SIDE);
    loop {
        let made = draw(file, square, side)?;
        if made.len() <= limit {
            return Ok(made);
        }
        if side <= SMALLEST {
            return Err(TOO_LARGE.into());
        }
        // The size of the file follows the number of pixels, roughly.
        let fits = f64::from(side) * (limit as f64 / made.len() as f64).sqrt() * 0.95;
        side = (fits as u32).clamp(SMALLEST, side - 1);
    }
}

fn draw(file: &[u8], square: Square, side: u32) -> Result<Vec<u8>, String> {
    let mut options = DecodeOptions::new();
    options.set_color_output(ColorOutput::RGBA);
    options.set_memory_limit(gif::MemoryLimit::Bytes(
        std::num::NonZeroU64::new(MAX_PIXELS * 4).expect("not zero"),
    ));
    let mut reader = options.read_info(file).map_err(|_| BROKEN)?;
    let (width, height) = (u32::from(reader.width()), u32::from(reader.height()));
    let inside = |from: u32, size: u32| from.checked_add(square.side).is_some_and(|to| to <= size);
    if square.side == 0
        || side == 0
        || !inside(square.left, width)
        || !inside(square.top, height)
        || u64::from(width) * u64::from(height) > MAX_PIXELS
    {
        return Err(BROKEN.into());
    }

    let row = width as usize * 4;
    let mut canvas = vec![0u8; row * height as usize];
    let out = side as usize;
    // What the viewer sees after the frames written so far.
    let mut shown: Vec<u8> = Vec::new();
    // The frame before, not written yet: how it is cleared depends on the one after it.
    let mut waiting: Option<(Vec<u8>, u16)> = None;
    let mut cleared = true;
    let mut work = 0;

    let mut encoder =
        Encoder::new(Vec::new(), side as u16, side as u16, &[]).map_err(|_| BROKEN)?;
    encoder.set_repeat(reader.repeat()).map_err(|_| BROKEN)?;

    let mut write = |now: &[u8], delay: u16, next: Option<&[u8]>| -> Result<(), String> {
        // A pixel can only become see-through again when the whole frame is cleared.
        let clear = next.is_some_and(|next| {
            now.chunks_exact(4)
                .zip(next.chunks_exact(4))
                .any(|(a, b)| a[3] != 0 && b[3] == 0)
        });
        let mut pixels = now.to_vec();
        if !cleared {
            // What did not change is left out, which makes the file much smaller.
            for (p, before) in pixels.chunks_exact_mut(4).zip(shown.chunks_exact(4)) {
                if p == before {
                    p.fill(0);
                }
            }
        }
        let mut frame = Frame::from_rgba_speed(side as u16, side as u16, &mut pixels, 10);
        frame.delay = delay;
        frame.dispose = if clear {
            DisposalMethod::Background
        } else {
            DisposalMethod::Keep
        };
        encoder.write_frame(&frame).map_err(|_| BROKEN)?;
        cleared = clear;
        shown = now.to_vec();
        Ok(())
    };

    loop {
        // A file that ends early still shows the frames before that.
        let frame = match reader.read_next_frame() {
            Ok(Some(frame)) => frame,
            Err(_) if waiting.is_some() => break,
            Ok(None) => break,
            Err(_) => return Err(BROKEN.into()),
        };
        work += u64::from(width) * u64::from(height) + u64::from(side) * u64::from(side);
        if work > MAX_WORK {
            return Err(TOO_LARGE.into());
        }
        let before = (frame.dispose == DisposalMethod::Previous).then(|| canvas.clone());
        let (left, top) = (usize::from(frame.left), usize::from(frame.top));
        let (w, h) = (usize::from(frame.width), usize::from(frame.height));
        let visible = w.min((width as usize).saturating_sub(left)) * 4;
        let lines = h.min((height as usize).saturating_sub(top));
        for y in 0..lines {
            let from = &frame.buffer[y * w * 4..][..visible];
            let at = (top + y) * row + left * 4;
            for (to, p) in canvas[at..at + visible]
                .chunks_exact_mut(4)
                .zip(from.chunks_exact(4))
            {
                if p[3] != 0 {
                    to.copy_from_slice(p);
                }
            }
        }
        let small = shrink(&canvas, row, square, out);
        if let Some((last, delay)) = waiting.take() {
            write(&last, delay, Some(&small))?;
        }
        waiting = Some((small, frame.delay));
        match (frame.dispose, before) {
            (DisposalMethod::Background, _) => {
                for y in 0..lines {
                    let at = (top + y) * row + left * 4;
                    canvas[at..at + visible].fill(0);
                }
            }
            (DisposalMethod::Previous, Some(before)) => canvas = before,
            _ => {}
        }
    }
    let (last, delay) = waiting.ok_or(BROKEN)?;
    write(&last, delay, None)?;
    encoder.into_inner().map_err(|_| BROKEN.into())
}

/// Each new pixel is the mean of the ones it covers. GIF knows no half see-through pixels.
fn shrink(canvas: &[u8], row: usize, square: Square, out: usize) -> Vec<u8> {
    let (left, top, side) = (
        square.left as usize,
        square.top as usize,
        square.side as usize,
    );
    let mut made = Vec::with_capacity(out * out * 4);
    for y in 0..out {
        let (y0, y1) = (top + y * side / out, top + ((y + 1) * side).div_ceil(out));
        for x in 0..out {
            let (x0, x1) = (left + x * side / out, left + ((x + 1) * side).div_ceil(out));
            let (mut sum, mut solid) = ([0u32; 3], 0u32);
            for line in y0..y1 {
                for p in canvas[line * row + x0 * 4..line * row + x1 * 4].chunks_exact(4) {
                    if p[3] != 0 {
                        solid += 1;
                        for (s, c) in sum.iter_mut().zip(p) {
                            *s += u32::from(*c);
                        }
                    }
                }
            }
            if solid * 2 >= ((y1 - y0) * (x1 - x0)) as u32 {
                made.extend(sum.map(|s| (s / solid) as u8));
                made.push(255);
            } else {
                made.extend([0; 4]);
            }
        }
    }
    made
}

/// Used by the encoder of the tests as well.
#[cfg(test)]
pub fn sample(width: u16, height: u16, frames: u16) -> Vec<u8> {
    let mut e = Encoder::new(Vec::new(), width, height, &[]).unwrap();
    e.set_repeat(gif::Repeat::Infinite).unwrap();
    e.write_raw_extension(
        gif::AnyExtension(gif::Extension::Comment as u8),
        &[b"taken at a secret place"],
    )
    .unwrap();
    for i in 0..frames {
        let mut rgba: Vec<u8> = (0..u32::from(width) * u32::from(height))
            .flat_map(|n| {
                let x = n % u32::from(width);
                // A solid bar that wanders over a see-through ground.
                if x / 8 == u32::from(i) {
                    [200, 40, (i * 20) as u8, 255]
                } else {
                    [0; 4]
                }
            })
            .collect();
        let mut f = Frame::from_rgba_speed(width, height, &mut rgba, 10);
        f.delay = 8 + i;
        f.dispose = DisposalMethod::Background;
        e.write_frame(&f).unwrap();
    }
    e.into_inner().unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Side, and each frame as the viewer sees it with its delay.
    fn play(file: &[u8]) -> (u16, Vec<(Vec<u8>, u16)>) {
        let mut o = DecodeOptions::new();
        o.set_color_output(ColorOutput::RGBA);
        let mut r = o.read_info(file).unwrap();
        let side = r.width();
        let mut canvas = vec![0u8; usize::from(side) * usize::from(side) * 4];
        let mut seen = Vec::new();
        while let Some(f) = r.read_next_frame().unwrap() {
            for (to, p) in canvas.chunks_exact_mut(4).zip(f.buffer.chunks_exact(4)) {
                if p[3] != 0 {
                    to.copy_from_slice(p);
                }
            }
            seen.push((canvas.clone(), f.delay));
            if f.dispose == DisposalMethod::Background {
                canvas.fill(0);
            }
        }
        (side, seen)
    }

    #[test]
    fn frames_times_and_holes_stay_and_the_comment_goes() {
        let file = sample(96, 64, 6);
        assert!(file.windows(6).any(|w| w == b"secret"));
        let square = Square {
            left: 0,
            top: 0,
            side: 64,
        };
        let made = cut(&file, square, 1 << 20).unwrap();
        assert!(!made.windows(6).any(|w| w == b"secret"));
        let (side, frames) = play(&made);
        assert_eq!((side, frames.len()), (64, 6));
        for (i, (pixels, delay)) in frames.iter().enumerate() {
            assert_eq!(*delay, 8 + i as u16);
            for (n, p) in pixels.chunks_exact(4).enumerate() {
                assert_eq!(p[3] != 0, n % 64 / 8 == i, "frame {i}, pixel {n}");
            }
        }
    }

    #[test]
    fn it_gets_smaller_until_it_fits() {
        let mut noise = 1u32;
        let mut e = Encoder::new(Vec::new(), 300, 300, &[]).unwrap();
        for _ in 0..3 {
            let mut rgba: Vec<u8> = (0..300 * 300)
                .flat_map(|_| {
                    noise = noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    [
                        (noise >> 8) as u8,
                        (noise >> 16) as u8,
                        (noise >> 24) as u8,
                        255,
                    ]
                })
                .collect();
            e.write_frame(&Frame::from_rgba_speed(300, 300, &mut rgba, 10))
                .unwrap();
        }
        let file = e.into_inner().unwrap();
        let all = Square {
            left: 0,
            top: 0,
            side: 300,
        };
        let made = cut(&file, all, 100_000).unwrap();
        assert!(made.len() <= 100_000);
        let (side, frames) = play(&made);
        assert!((SMALLEST as u16..300).contains(&side));
        assert_eq!(frames.len(), 3);
        assert_eq!(cut(&file, all, 1000).unwrap_err(), TOO_LARGE);
    }

    #[test]
    fn a_square_outside_or_a_broken_file_is_refused() {
        let file = sample(32, 32, 2);
        for (left, side) in [(1, 32), (0, 0), (u32::MAX, 8), (0, 33)] {
            let s = Square { left, top: 0, side };
            assert_eq!(cut(&file, s, 1 << 20).unwrap_err(), BROKEN);
        }
        let s = Square {
            left: 0,
            top: 0,
            side: 32,
        };
        for bad in [&b"GIF89a"[..], b"", b"not a picture", &file[..20]] {
            assert!(cut(bad, s, 1 << 20).is_err());
        }
    }
}
