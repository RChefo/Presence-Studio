# Architecture prototypes

Small programs used to choose the background architecture. They are kept so that the
measurements in [PERFORMANCE.md](../docs/PERFORMANCE.md#why-there-are-two-programs) can be
repeated with `bench/architectures.py`. They are not part of the app.

- `native`: Win32 tray icon and message loop, no WebView, no async runtime.
- `tauri-bg`: Tauri 2 with a tray icon. `--hidden` creates a hidden window, `--none` creates no window.
