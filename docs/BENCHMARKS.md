# Benchmarks

Everything in [PERFORMANCE.md](PERFORMANCE.md) can be measured again with the scripts in `bench/`. They need Windows and Python 3.12 or newer, `frames.mjs` needs the development setup.

```
node app/dev/package.mjs                                  # the programs as they are shipped
cargo build -p presence-discord --example mock            # stand-in for Discord
python bench/engine.py                                    # background part, seven states, about a minute
python bench/window.py                                    # the window, about a minute
python bench/minimised.py target/dist 120                 # the window while it is minimised, over two minutes
node app/dev/frames.mjs                                   # how smoothly the window draws, 30 seconds
python bench/soak.py 130                                  # stability, 130 minutes
```

Results are written to `bench/results/*.json`. Every script uses its own data folder and the stand-in, so your data and your Discord are never touched. `window.py` and `soak.py` open the real window from time to time.

## How it is measured

One system call (`NtQuerySystemInformation`) returns the numbers of all processes at the same instant. `bench/proctree.py` adds up the program and everything it started, so WebView processes count.

| Column | Meaning |
|---|---|
| Working set | All memory in RAM, with parts that other programs share. Adding it up over several processes counts shared parts several times |
| Private working set | Memory in RAM that only this program has. This is what Task Manager shows |
| Private | Memory this program asked for, in RAM or not. Best to see growth |
| CPU | Processor cycles, in percent of **one** core. Divide by the number of cores to compare with Task Manager |

## Scenarios

| Scenario | Script |
|---|---|
| Start, cold and with a large library | `engine.py`, `window.py` |
| Discord closed, connected, restarted | `engine.py`, `soak.py` |
| Fixed presence, clock in the text, rotation | `engine.py`, `soak.py` |
| Detection on | `engine.py`, `soak.py` |
| 2,000 profiles | `engine.py`, `window.py` |
| Window open, minimised, closed, opened again and again | `window.py`, `soak.py` |
| Hours of use | `soak.py` |
| Four designs compared (needs the programs in `prototypes/`) | `architectures.py` |

Not covered: sleep and wake of a real computer, battery, and other systems than Windows. The engine's reaction to the system's sleep message is covered by tests.

## Limits of the numbers

One computer, one Windows version. "Cold" means a new process, not a computer that was just started. The first start after a restart of the computer reads more from disk and takes longer.

## Installer

`bench/install/wine.sh` installs, upgrades and removes the Windows installer in a container without network and checks files, registry and processes. `wine-preview.sh` does the same for the preview of an unreleased build, beside an installed release that has to stay as it is. `linux-build.sh` and `linux-run.sh` beside it build and try the Linux packages.

## Updates

| Script | What it does |
|---|---|
| `node app/dev/update-test.mjs` | The packaged window looks, refuses and downloads, with an installer that does nothing. In `app`, after `npx vite build` |
| `node bench/upgrade/updater.mjs` | The Windows updater with small stand-in installers: one that works, one that fails, an engine that never answers, one killed in the middle, a file that is in use, an updater that cannot start, and programs started too early |
| `node bench/upgrade/run.mjs` | Real packages of three versions in a Windows 11 of its own, from installing the old one to a power cut during the update. [How to set it up](../bench/upgrade/machine/README.md) |
| `bench/upgrade/linux.mjs` | Real deb and AppImage packages in a Debian container and the rpm in Fedora, also an AppImage that does not start and one whose engine never answers |

The test packages differ from the shipped ones in the version number and the key, which is made for the test. They ask the real address on GitHub. Inside the test machine that name leads to a server of the test, so nothing goes to the internet.
