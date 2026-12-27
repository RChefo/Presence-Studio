# Performance

Measured on Windows 11 Pro (build 26200), Ryzen 7 5700X, 48 GB, on 26 December 2026, with the programs as they are shipped. How to repeat it: [BENCHMARKS.md](BENCHMARKS.md). Nothing here is estimated.

The tables are for version 0.1.0. The redesigned app, which became version 0.2.0, is compared with it in a [section of its own](#the-redesign-against-010).

## Against the targets

| Target | Measured | |
|---|---|---|
| Background memory under 30 MB | 12 to 14 MB working set, 1.5 MB of it private. About 17 MB once the tray menu was used or with 2,000 profiles, 21 MB in heavy use | met |
| Idle CPU under 0.5 % | 0.001 to 0.03 % of one core | met |
| Background start under 500 ms | 21 to 22 ms until it answers. The very first start of a new file took up to 0.5 s, while security software looks at it | met |
| No WebView in the background | One process, no WebView | met |
| Window under 150 MB | **It depends on how you count.** 88 to 99 MB private working set, which is what Task Manager shows. The working sets of all seven processes add up to 370 to 387 MB, but count shared memory several times | met by the first measure, not by the second |
| Small installer | 2.8 MB | met |
| 60 frames per second | On a 180 Hz screen a frame came every 5.6 ms, 99 % within 11.1 ms and the slowest in 11.2 ms, while changing pages, typing and scrolling 2,000 profiles. No task took longer than 50 ms | met |

## In the background

| State | Working set | Private working set | CPU, of one core |
|---|---|---|---|
| Discord closed | 12.2 MB | 1.5 MB | 0.001 % |
| Fixed presence | 12.5 MB | 1.5 MB | 0.001 % |
| App detection on | 13.8 MB | 1.5 MB | 0.01 to 0.03 %, the more windows change, the more |
| Clock in the text | 12.6 MB | 1.5 MB | 0.001 % |
| Changing profile each minute | 12.6 MB | 1.6 MB | 0.001 % |
| 2,000 profiles, just imported | 15.5 MB | 4.4 MB | 0.001 % |
| 2,000 profiles, after a restart | 16.8 MB | 5.6 MB | 0.002 % |

Showing media adds about 0.7 MB private memory while it is on. With apps to switch between and changes every 20 seconds, the working set grows to about 21 MB, see the long run.

It waits for events: windows, power, session, Discord's pipe, the tray. Three things need a clock, and only while they matter: looking for a Discord that is closed (every 5 seconds, after 10 minutes every 20), the next minute if a text or rule depends on the time, and a check for input every 4 seconds if "away" is used.

## The window

| | |
|---|---|
| First opening | 0.6 s. An earlier run took 1.0 s |
| Opening again, middle of 11 | 0.5 s, the slowest 2.3 s |
| Opening with 2,000 profiles | 0.7 s |
| Closing | 0.3 s, then all WebView processes are gone |

| State | Private working set, 7 processes | CPU, of one core |
|---|---|---|
| Nothing moves | 89 MB | 0.2 % |
| Minimised | 88 MB | 1.0 %, with a short peak of 6 % |
| A timer runs | 93 MB | 0.8 % |
| 2,000 profiles | 97 MB | 0.9 % |

After opening and closing it 13 times, the background part had one thread less, one more handle, and 1.0 MB more private memory (0.5 MB in another run).

## The redesign against 0.1.0

Measured on 27 December 2026 on the same computer, both programs in turn, with a build of the redesign made before the release of 0.2.0. The numbers of the window are the middle of three rounds. Other programs used about a third of the processor during those, so the times are longer than in the tables above, and differences in opening time below about 0.2 s mean nothing.

| | 0.1.0 | Redesign |
|---|---|---|
| Background, connected: working set | 12.6 MB | 12.6 MB |
| Background, detection on | 14.0 MB | 14.0 MB |
| Background, 2,000 profiles | 15.6 MB | 15.4 MB |
| Background CPU, of one core | 0.001 to 0.005 % | 0.001 to 0.005 % |
| Background start, middle of seven | 29 ms | 32 ms |
| Background start with 2,000 profiles, one run | 46 ms | 63 ms |
| First opening of the window | 0.81 s | 0.79 s |
| Opening again, middle of three times 11 | 0.79 s | 0.74 s |
| Opening with 2,000 profiles | 0.73 s | 0.94 s |
| Closing | 0.36 s | 0.41 s |
| Window, nothing moves: private working set | 92 MB | 98 MB |
| Window, 2,000 profiles | 97 MB | 100 MB |
| Window, nothing moves: CPU, of one core | 0.2 % | **1.1 %** |
| Window, a timer runs | 0.7 % | 0.9 % |
| Window, 2,000 profiles | 0.8 % | 1.1 % |
| Window, minimised for two minutes, middle of 24 samples | 0.17 % | 0.23 % |
| GPU, window open | 0 to 0.04 % | 0.04 to 0.08 % |
| After closing | no WebView process left | no WebView process left |
| Private memory of the background after 13 openings | 0.7 MB more | 0.8 MB more |
| Program of the window | 5.68 MB | 5.89 MB |
| Installer | 2.97 MB | 3.08 MB |

An open window costs more now because its preview counts the seconds as Discord does, also for an activity without a timer of its own. It stops when the window is minimised or closed.

Frames were measured at another time than those of 0.1.0, when the screen ran at 120 Hz instead of 180 Hz. A frame came every 8.3 ms, 99 % within 8.5 ms (16.7 ms while scrolling 2,000 profiles), the slowest after 18.1 ms. No task took longer than 50 ms. So both kept up with the screen, but the times can't be compared.

The files are in `bench/results/0.1.0` (`…-again`) and `bench/results/redesign`.

## Looking for updates

Measured in a Windows 11 test machine with a server beside it, so the time on the internet is not included. Middle of ten:

| | |
|---|---|
| One look | 84 ms |
| Processor time | 62 ms, every six hours |
| Memory at most | 13.5 MB, for that moment, without a WebView |

The background part itself has no network code. It only starts this short helper and goes on sleeping.

## Why there are two programs

The usual way is one Tauri program that hides its window. We built four versions and measured before deciding:

| | Processes | Working set | Private working set |
|---|---|---|---|
| Native, chosen | 1 | 9.8 MB | 1.0 MB |
| Tauri without a window | 1 | 15.2 MB | 1.6 MB |
| Tauri with a hidden window | 7 | 329 MB | 65 MB |
| Tauri with an open window | 7 | 335 MB | 67 MB |

A hidden window costs nearly as much as an open one. So the window is its own program, and it ends when you close it.

## The long run

Two background parts ran side by side for 130 minutes on 26 December 2026, with the final programs, their own data and a stand-in for Discord. No problem was recorded, and both were connected at the end.

| | Busy | Calm |
|---|---|---|
| What happened | 389 profiles picked, a rotation each minute, detection and media on, Discord restarted 25 times, the window opened and closed 9 times | One profile, nothing else |
| Working set, average and highest | 20.2 and 20.5 MB | 12.5 and 12.8 MB |
| Private memory, start and end | 2.93 and 2.84 MB | 2.15 and 2.07 MB |
| CPU, share of one core | 0.026 % | 0.0007 % |
| Handles, start and end | 208 and 196 | 161 and 160 |

Memory did not grow: the trend is 0.013 MB an hour for the busy one and none for the calm one. Tests ran on the same computer during the first hour.

The build before the update system had the same run with nearly the same numbers. There the calm one grew once, to 17 MB working set, around the time its tray menu was opened, and then stayed flat.

## Linux

Measured in a Debian 12 container under X11: the engine needs 3.6 to 3.9 MB (PSS), answers after 6 to 7 ms and wakes up 2 to 3 times a minute. The window opened and worked there, but its memory was not measured. macOS was not measured.

## What is not covered

Battery use, a real sleep and wake cycle, slow computers, and WebView2 versions other than the installed one.
