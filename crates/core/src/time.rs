use serde::{Deserialize, Serialize};

pub const MINUTE_MS: i64 = 60_000;
pub const DAY_MINUTES: u16 = 24 * 60;

/// A reading of the clock, including the local calendar. Supplied by the platform so that
/// this crate needs no time zone database.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Now {
    /// Milliseconds since the Unix epoch.
    pub unix_ms: i64,
    /// Local minutes since midnight, 0 to 1439.
    pub minute: u16,
    /// Milliseconds elapsed inside the current local minute.
    pub ms_in_minute: u32,
    /// 0 is Monday, 6 is Sunday.
    pub weekday: u8,
    pub year: i32,
    pub month: u8,
    pub day: u8,
}

impl Now {
    /// Unix time of the start of the current local minute.
    pub fn minute_start_ms(&self) -> i64 {
        self.unix_ms - i64::from(self.ms_in_minute)
    }

    pub fn midnight_ms(&self) -> i64 {
        self.minute_start_ms() - i64::from(self.minute) * MINUTE_MS
    }

    /// The local date and minute as one number that grows with the calendar. Months count 31 days,
    /// so differences are only meaningful within one day.
    pub fn local_minute(&self) -> i64 {
        let days = i64::from(self.year) * 372
            + (i64::from(self.month) - 1) * 31
            + (i64::from(self.day) - 1);
        days * i64::from(DAY_MINUTES) + i64::from(self.minute)
    }

    /// Unix time of the next occurrence of a local minute of the day, always in the future.
    pub fn next_minute_ms(&self, minute: u16) -> i64 {
        let ahead = (i64::from(minute) - i64::from(self.minute)).rem_euclid(i64::from(DAY_MINUTES));
        let ahead = if ahead == 0 {
            i64::from(DAY_MINUTES)
        } else {
            ahead
        };
        self.minute_start_ms() + ahead * MINUTE_MS
    }

    /// The same calendar moved forward, for simulations and tests.
    pub fn plus_ms(mut self, ms: i64) -> Self {
        let total = i64::from(self.ms_in_minute) + ms;
        self.unix_ms += ms;
        self.ms_in_minute = total.rem_euclid(MINUTE_MS) as u32;
        let minutes = i64::from(self.minute) + total.div_euclid(MINUTE_MS);
        self.minute = minutes.rem_euclid(i64::from(DAY_MINUTES)) as u16;
        let days = minutes.div_euclid(i64::from(DAY_MINUTES));
        self.weekday = (i64::from(self.weekday) + days).rem_euclid(7) as u8;
        for _ in 0..days {
            self.day += 1;
            if self.day > days_in(self.year, self.month) {
                (self.day, self.month) = (1, self.month + 1);
            }
            if self.month > 12 {
                (self.month, self.year) = (1, self.year + 1);
            }
        }
        self
    }
}

fn days_in(year: i32, month: u8) -> u8 {
    match month {
        4 | 6 | 9 | 11 => 30,
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        _ => 31,
    }
}

/// Days of the week as a bit set. Bit 0 is Monday. An empty set means every day.
pub fn day_included(days: u8, weekday: u8) -> bool {
    days & 0x7f == 0 || days & (1 << weekday) != 0
}

/// Compact durations for `{elapsed}` and `{remaining}`: `45m`, `2h 05m`.
pub fn format_minutes(ms: i64) -> String {
    let minutes = ms.max(0) / MINUTE_MS;
    if minutes < 60 {
        format!("{minutes}m")
    } else {
        format!("{}h {:02}m", minutes / 60, minutes % 60)
    }
}

#[cfg(test)]
pub(crate) fn at(weekday: u8, hour: u16, minute: u16) -> Now {
    Now {
        unix_ms: 1_800_000_000_000
            + i64::from(weekday) * 86_400_000
            + i64::from(hour * 60 + minute) * MINUTE_MS,
        minute: hour * 60 + minute,
        ms_in_minute: 0,
        weekday,
        year: 2027,
        month: 1,
        day: 15,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn next_minute_wraps_past_midnight() {
        let now = at(0, 23, 0);
        assert_eq!(now.next_minute_ms(60) - now.unix_ms, 2 * 60 * MINUTE_MS);
        assert_eq!(
            now.next_minute_ms(23 * 60) - now.unix_ms,
            24 * 60 * MINUTE_MS
        );
    }

    #[test]
    fn plus_rolls_the_weekday() {
        let later = at(6, 23, 59).plus_ms(MINUTE_MS + 500);
        assert_eq!(
            (later.weekday, later.minute, later.ms_in_minute),
            (0, 0, 500)
        );
    }

    #[test]
    fn local_minutes_grow_with_the_calendar() {
        let mut now = at(0, 0, 0);
        for _ in 0..800 {
            let next = now.plus_ms(i64::from(DAY_MINUTES) * MINUTE_MS);
            assert!(next.local_minute() > now.local_minute());
            now = next;
        }
        assert_eq!((now.year, now.month, now.day), (2029, 3, 25));
    }

    #[test]
    fn durations_are_compact() {
        assert_eq!(format_minutes(59 * MINUTE_MS), "59m");
        assert_eq!(format_minutes(125 * MINUTE_MS), "2h 05m");
        assert_eq!(format_minutes(-5), "0m");
    }
}
