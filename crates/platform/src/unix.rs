//! What Linux and macOS have in common.

use presence_core::Now;
use std::mem;

pub fn now() -> Now {
    // SAFETY: both structures are plain data and live on this stack. `localtime_r` alone would
    // keep the time zone it saw first, which `tzset` corrects after the user travelled.
    let (time, local) = unsafe {
        let mut time: libc::timespec = mem::zeroed();
        let mut local: libc::tm = mem::zeroed();
        libc::clock_gettime(libc::CLOCK_REALTIME, &mut time);
        libc::tzset();
        libc::localtime_r(&time.tv_sec, &mut local);
        (time, local)
    };
    let ms = time.tv_nsec / 1_000_000;
    Now {
        unix_ms: time.tv_sec * 1000 + ms,
        minute: (local.tm_hour * 60 + local.tm_min) as u16,
        // A leap second is shown as the last second of its minute.
        ms_in_minute: local.tm_sec.min(59) as u32 * 1000 + ms as u32,
        // C counts from Sunday.
        weekday: ((local.tm_wday + 6) % 7) as u8,
        year: local.tm_year + 1900,
        month: (local.tm_mon + 1) as u8,
        day: local.tm_mday as u8,
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn now_agrees_with_the_standard_library() {
        let std = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap();
        let n = super::now();
        assert!((n.unix_ms - std.as_millis() as i64).abs() < 2_000);
        assert!(n.minute < 1440 && n.ms_in_minute < 60_000 && n.weekday < 7);
        assert!((1..=12).contains(&n.month) && (1..=31).contains(&n.day) && n.year > 2024);
        assert_eq!(i64::from(n.ms_in_minute) % 1000, n.unix_ms % 1000);
    }
}
