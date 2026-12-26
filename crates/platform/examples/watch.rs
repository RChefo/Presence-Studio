//! Print what the platform layer reports.
//! `cargo run -p presence-platform --features engine --example watch -- [seconds] [--media] [watched keys...]`
//! With `--media`, media is on for the first and the last third of the time.

use presence_platform::{
    Item, TrayModel, TrayState, capabilities, last_input_ms, now, open_apps, run,
};
use std::{
    thread::sleep,
    time::{Duration, Instant},
};

fn idle_ms() -> i64 {
    let n = now();
    n.unix_ms - last_input_ms(&n)
}

fn main() -> std::io::Result<()> {
    let mut args = std::env::args().skip(1);
    let seconds: u64 = args.next().and_then(|s| s.parse().ok()).unwrap_or(10);
    let (flags, watched): (Vec<_>, Vec<_>) = args.partition(|a| a.starts_with("--"));
    let media = flags.iter().any(|f| f == "--media");
    println!("now {:?}\nopen: {:?}", now(), open_apps());
    let start = Instant::now();
    run(
        move |e| println!("{:>6} ms  {e:?}", start.elapsed().as_millis()),
        move |handle| {
            handle.post(move |shell| {
                let items = vec![Item::Action {
                    id: "x".into(),
                    label: "Fish & chips".into(),
                    enabled: true,
                }];
                let model = TrayModel {
                    state: TrayState::Live,
                    tooltip: "watch".into(),
                    items,
                };
                let icon = |_| ([90, 110, 250, 255].repeat(256), 16, 16);
                if let Err(e) = shell.set_tray(model, icon) {
                    println!("tray: {e}");
                }
                shell.set_detection(true, watched);
                shell.set_media(media);
                let wanted = [("a", "Ctrl+Alt+Shift+F9"), ("b", "nonsense")];
                let wanted = wanted.map(|(id, keys)| (id.to_owned(), keys.to_owned()));
                println!("refused shortcuts: {:?}", shell.set_shortcuts(&wanted));
            });
            std::thread::spawn(move || {
                for second in 1..=seconds {
                    sleep(Duration::from_secs(1));
                    if second == 1 {
                        println!("{:?}", capabilities());
                    }
                    if second % 5 == 0 {
                        println!("idle for {} ms", idle_ms());
                    }
                    if media && (second == seconds / 3 || second == seconds * 2 / 3) {
                        println!("media {}", if second == seconds / 3 { "off" } else { "on" });
                        handle.post(move |shell| shell.set_media(second != seconds / 3));
                    }
                }
                handle.post(|shell| shell.quit());
            });
        },
    )
}
