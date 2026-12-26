# Development checklist

Status: `[x]` done and verified, `[~]` in progress, `[ ]` not started. "Verified" means a test or a real run, not a code review.

- [x] 1. Open-source research and architecture (`docs/research`, `docs/ARCHITECTURE.md`)
- [x] 2. Rust background engine
- [~] 3. Discord Rich Presence. Client tested against a stand-in; real client: handshake and refusal of an unknown application ID confirmed. **Showing an activity in the real Discord is not verified**, it needs an application ID from the owner
- [x] 4. Background resource benchmarks (`bench/results/architectures.json`, `engine.json`)
- [x] 5. Visual identity: three directions (`design`), "Control room" chosen
- [x] 6. Desktop interface, checked in the packaged window on Windows
- [x] 7. Presence editor and profiles
- [~] 8. Activity detection. Windows and Linux (X11, Sway, Hyprland) run; macOS is written and type-checked (background part on both processors, window on one), but nobody has linked or run it
- [x] 9. Automations and variables
- [x] 10. Startup and tray. The startup entry was only tried in containers, by request of the owner
- [x] 11. Templates and integrations
- [~] 12. Browser and editor extensions: tested in real Chromium, Firefox and Chefo IDE, store IDs missing
- [x] 13. Performance optimisation: engine and window measured, 130-minute run on the final build without a problem
- [~] 14. Packaging. Windows: the installer in a clean Windows 11 and under Wine (22 of 22), the packaged app on Windows 11 (17 of 17). Linux: deb and AppImage in Debian 12, rpm in Fedora 43. macOS not built
- [x] 14a. Updates. Real packages updated from an older to a newer version: Windows 11 (4 scenarios, 53 checks, with a power cut in the middle), deb, rpm and AppImage (5 scenarios, 59 checks). Not on macOS, and not from the real GitHub, because nothing is published
- [x] 15. Independent QA: engine and interface each reviewed by someone who did not write them, engine fixes reviewed a second time. All findings fixed, attack scripts and end-to-end tests run again. Nobody has used a screen reader
- [x] 16. Documentation, website and release preparation. Nothing is published
