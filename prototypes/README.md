# Architecture prototypes

Throwaway programs used to choose the background architecture. They are kept so the
measurements in `BENCHMARKS.md` can be reproduced. They are not part of the product.

- `native`: Win32 tray icon and message loop, no WebView, no async runtime.
- `tauri-bg`: Tauri 2 with a tray icon. `--hidden` creates a hidden window, `--none` creates no window.
