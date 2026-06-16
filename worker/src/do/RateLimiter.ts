// Sliding-window rate limiter Durable Object. One instance per (bucket, IP) key —
// because DOs are single-threaded, counting is race-free. SQLite-backed (free plan).
import type { Env } from "../index";

export class RateLimiter {
  constructor(private state: DurableObjectState, private env: Env) {}

  async fetch(req: Request): Promise<Response> {
    const { limit, windowMs } = (await req.json().catch(() => ({}))) as { limit: number; windowMs: number };
    const now = Date.now();
    let hits = ((await this.state.storage.get<number[]>("hits")) || []).filter((t) => t > now - windowMs);
    if (hits.length >= limit) {
      const retryAfter = Math.ceil((hits[0] + windowMs - now) / 1000);
      return new Response(JSON.stringify({ allowed: false, retryAfter }), { headers: { "content-type": "application/json" } });
    }
    hits.push(now);
    await this.state.storage.put("hits", hits);
    // let storage expire when the window passes (keeps instances from lingering)
    this.state.storage.setAlarm(now + windowMs);
    return new Response(JSON.stringify({ allowed: true }), { headers: { "content-type": "application/json" } });
  }

  async alarm() {
    await this.state.storage.deleteAll();
  }
}
