import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { engineBridge } from "./dev/engine-bridge.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwind(), engineBridge()],
  resolve: { alias: { "@": here("./src"), "@bindings": here("../crates/core/bindings") } },
  server: { port: 5199, strictPort: true, fs: { allow: [here("..")] } },
  // Parallel tests run one server each. A cache of its own keeps them apart.
  cacheDir: process.env.PS_VITE_CACHE,
  build: {
    target: "es2023",
    chunkSizeWarningLimit: 700,
    // The window's rules refuse fonts written into the style sheet, which small files would become.
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
  },
  test: { environment: "jsdom", setupFiles: ["src/test/setup.ts"], include: ["src/**/*.test.{ts,tsx}"] },
});
