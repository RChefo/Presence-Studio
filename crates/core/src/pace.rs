//! Pacing of activity updates.

use std::collections::VecDeque;

/// Allows a short burst, then spaces updates so a sliding window is never exceeded.
/// The caller always sends the newest value, so waiting updates replace each other.
#[derive(Debug)]
pub struct Pace {
    sent: VecDeque<i64>,
    max: usize,
    window_ms: i64,
}

impl Pace {
    pub fn new(max: usize, window_ms: i64) -> Self {
        assert!(max > 0 && window_ms > 0);
        Self {
            sent: VecDeque::with_capacity(max + 1),
            max,
            window_ms,
        }
    }

    /// Milliseconds to wait before the next update may be sent. Zero means now.
    pub fn wait_ms(&mut self, now: i64) -> i64 {
        // A clock that moved backwards must not block updates.
        while self
            .sent
            .front()
            .is_some_and(|t| now - t >= self.window_ms || *t > now)
        {
            self.sent.pop_front();
        }
        if self.sent.len() < self.max {
            0
        } else {
            self.sent[0] + self.window_ms - now
        }
    }

    pub fn record(&mut self, now: i64) {
        self.sent.push_back(now);
        if self.sent.len() > self.max {
            self.sent.pop_front();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_exceeds_the_window() {
        let mut p = Pace::new(5, 20_000);
        let mut sent: Vec<i64> = Vec::new();
        // Offer an update every 100 ms for two minutes.
        for now in (0..120_000).step_by(100) {
            if p.wait_ms(now) == 0 {
                p.record(now);
                sent.push(now);
            }
        }
        for (i, t) in sent.iter().enumerate() {
            assert!(sent[i..].iter().take_while(|u| *u - t < 20_000).count() <= 5);
        }
        assert_eq!(sent.len(), 30);
    }

    #[test]
    fn clock_moving_backwards_does_not_block() {
        let mut p = Pace::new(1, 20_000);
        p.record(1_000_000);
        assert_eq!(p.wait_ms(5), 0);
    }
}
