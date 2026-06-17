import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  build: { target: "es2020", sourcemap: false },
  // dev: proxy API calls (incl. WebSocket) to the local Worker (wrangler dev on :8787)
  server: { proxy: { "/api": { target: "http://localhost:8787", ws: true } } },
  // vitest runs engine unit tests only; the e2e/ suite is driven by Playwright
  test: { include: ["src/**/*.{test,spec}.{ts,tsx}"] },
});
