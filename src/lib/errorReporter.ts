// Reports uncaught client errors to our own /api/clientlog (self-hosted, no SaaS).
// Throttled so a broken page can't spam the log.
import { api } from "./api";

let count = 0;
let windowStart = Date.now();
function allow(): boolean {
  const t = Date.now();
  if (t - windowStart > 60000) { windowStart = t; count = 0; }
  if (count >= 5) return false;
  count++;
  return true;
}

export function installErrorReporter() {
  if (typeof window === "undefined") return;
  window.addEventListener("error", (e) => {
    if (!allow()) return;
    api.clientLog(String(e.message || "error"), String((e.error && e.error.stack) || ""), location.pathname);
  });
  window.addEventListener("unhandledrejection", (e) => {
    if (!allow()) return;
    const r: any = (e as PromiseRejectionEvent).reason;
    api.clientLog("unhandledrejection: " + String((r && r.message) || r), String((r && r.stack) || ""), location.pathname);
  });
}
