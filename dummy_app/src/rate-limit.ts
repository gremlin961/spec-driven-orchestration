import { sendJson } from "./server.js";
import type { IncomingMessage } from "node:http";
import type { Middleware } from "./types.js";

export interface RateLimitOptions {
  maxRequests: number;
  windowMs: number;
  now?: () => number;
}

interface WindowState {
  count: number;
  windowStart: number;
}

function clientKey(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof raw === "string") {
    const firstHop = raw.split(",")[0]?.trim();
    if (firstHop && firstHop.length > 0) {
      return firstHop;
    }
  }
  return req.socket.remoteAddress ?? "unknown";
}

export function createRateLimitMiddleware(
  options: RateLimitOptions,
): Middleware {
  const { maxRequests, windowMs } = options;
  const now = options.now ?? (() => Date.now());
  const windows = new Map<string, WindowState>();

  return async (ctx, next) => {
    if (ctx.method === "GET" && ctx.pathname === "/health") {
      await next();
      return;
    }

    const timestamp = now();
    const key = clientKey(ctx.req);
    let state = windows.get(key);
    if (!state || timestamp - state.windowStart >= windowMs) {
      state = { count: 0, windowStart: timestamp };
      windows.set(key, state);
    }

    ctx.res.setHeader("X-RateLimit-Limit", String(maxRequests));

    if (state.count >= maxRequests) {
      const remainingMs = state.windowStart + windowMs - timestamp;
      const retryAfterSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
      ctx.res.setHeader("X-RateLimit-Remaining", "0");
      ctx.res.setHeader("Retry-After", String(retryAfterSeconds));
      sendJson(ctx.res, 429, { error: "Rate limit exceeded" });
      return;
    }

    state.count += 1;
    const remaining = Math.max(0, maxRequests - state.count);
    ctx.res.setHeader("X-RateLimit-Remaining", String(remaining));
    await next();
  };
}
