import { afterEach, describe, expect, it } from "vitest";
import { createRateLimitMiddleware, type RateLimitOptions } from "./rate-limit.js";
import { createLinkPulseServer, sendJson } from "./server.js";
import type { LinkPulseApp, RouteDefinition } from "./types.js";

const apps: LinkPulseApp[] = [];

afterEach(async () => {
  while (apps.length > 0) {
    const app = apps.pop();
    if (app) {
      await app.close();
    }
  }
});

let pingHandlerCalls = 0;

async function start(
  rateLimit: RateLimitOptions,
): Promise<{ url: string }> {
  pingHandlerCalls = 0;
  const routes: RouteDefinition[] = [
    {
      method: "GET",
      pattern: "/api/ping",
      handler: (ctx) => {
        pingHandlerCalls += 1;
        sendJson(ctx.res, 200, { pong: true });
      },
    },
  ];
  const app = createLinkPulseServer({
    routes,
    middlewares: [createRateLimitMiddleware(rateLimit)],
  });
  apps.push(app);
  const { url } = await app.listen(0);
  return { url };
}

describe("createRateLimitMiddleware", () => {
  it("decrements X-RateLimit-Remaining for allowed requests and returns 429 when exhausted", async () => {
    const { url } = await start({
      maxRequests: 2,
      windowMs: 60_000,
      now: () => 1_000_000,
    });

    const first = await fetch(`${url}/api/ping`);
    expect(first.status).toBe(200);
    expect(first.headers.get("x-ratelimit-limit")).toBe("2");
    expect(first.headers.get("x-ratelimit-remaining")).toBe("1");
    expect(await first.json()).toEqual({ pong: true });

    const second = await fetch(`${url}/api/ping`);
    expect(second.status).toBe(200);
    expect(second.headers.get("x-ratelimit-limit")).toBe("2");
    expect(second.headers.get("x-ratelimit-remaining")).toBe("0");

    const third = await fetch(`${url}/api/ping`);
    expect(third.status).toBe(429);
    expect(third.headers.get("content-type")).toBe("application/json");
    expect(third.headers.get("x-ratelimit-limit")).toBe("2");
    expect(third.headers.get("x-ratelimit-remaining")).toBe("0");
    const retryAfter = Number(third.headers.get("retry-after"));
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(await third.json()).toEqual({ error: "Rate limit exceeded" });
    expect(pingHandlerCalls).toBe(2);
  });

  it("resets the quota once the injectable clock advances past the window", async () => {
    let current = 1_000_000;
    const { url } = await start({
      maxRequests: 2,
      windowMs: 5_000,
      now: () => current,
    });

    expect((await fetch(`${url}/api/ping`)).status).toBe(200);
    expect((await fetch(`${url}/api/ping`)).status).toBe(200);

    const blocked = await fetch(`${url}/api/ping`);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("5");

    // Still inside the same window one millisecond before expiry.
    current += 4_999;
    const stillBlocked = await fetch(`${url}/api/ping`);
    expect(stillBlocked.status).toBe(429);
    expect(stillBlocked.headers.get("retry-after")).toBe("1");

    // Crossing the window boundary resets the client's quota.
    current += 1;
    const reset = await fetch(`${url}/api/ping`);
    expect(reset.status).toBe(200);
    expect(reset.headers.get("x-ratelimit-limit")).toBe("2");
    expect(reset.headers.get("x-ratelimit-remaining")).toBe("1");
    expect(pingHandlerCalls).toBe(3);
  });

  it("isolates clients by the first X-Forwarded-For hop and falls back to the socket address", async () => {
    const { url } = await start({
      maxRequests: 1,
      windowMs: 60_000,
      now: () => 1_000_000,
    });

    const first = await fetch(`${url}/api/ping`, {
      headers: { "X-Forwarded-For": "203.0.113.1, 10.0.0.1" },
    });
    expect(first.status).toBe(200);
    expect(first.headers.get("x-ratelimit-remaining")).toBe("0");

    // Same first hop behind a different proxy shares the same bucket.
    const sameClient = await fetch(`${url}/api/ping`, {
      headers: { "X-Forwarded-For": "203.0.113.1, 10.0.0.2" },
    });
    expect(sameClient.status).toBe(429);

    // A distinct client has its own independent quota.
    const otherClient = await fetch(`${url}/api/ping`, {
      headers: { "X-Forwarded-For": "198.51.100.7" },
    });
    expect(otherClient.status).toBe(200);
    expect(otherClient.headers.get("x-ratelimit-remaining")).toBe("0");

    // Without X-Forwarded-For, requests are keyed by socket remote address.
    const socketClient = await fetch(`${url}/api/ping`);
    expect(socketClient.status).toBe(200);
    expect(socketClient.headers.get("x-ratelimit-remaining")).toBe("0");

    const sameSocketClient = await fetch(`${url}/api/ping`);
    expect(sameSocketClient.status).toBe(429);
  });

  it("exempts GET /health from quota consumption and throttling", async () => {
    const { url } = await start({
      maxRequests: 1,
      windowMs: 60_000,
      now: () => 1_000_000,
    });

    for (let i = 0; i < 3; i += 1) {
      const health = await fetch(`${url}/health`);
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({ status: "ok", service: "linkpulse" });
    }

    // The health checks did not consume the single allowed API request.
    const allowed = await fetch(`${url}/api/ping`);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("x-ratelimit-remaining")).toBe("0");

    const blocked = await fetch(`${url}/api/ping`);
    expect(blocked.status).toBe(429);

    const healthAfterExhaustion = await fetch(`${url}/health`);
    expect(healthAfterExhaustion.status).toBe(200);
  });
});
