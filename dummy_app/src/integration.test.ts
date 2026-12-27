import { afterEach, describe, expect, it } from "vitest";
import { createDefaultServer, type LinkPulseApp } from "./index.js";

const apps: LinkPulseApp[] = [];

afterEach(async () => {
  while (apps.length > 0) {
    const app = apps.pop();
    if (app) {
      await app.close();
    }
  }
});

async function startDefaultApp(
  options?: Parameters<typeof createDefaultServer>[0],
): Promise<{ app: LinkPulseApp; url: string; port: number }> {
  const app = createDefaultServer(options);
  apps.push(app);
  const { port, url } = await app.listen(0);
  expect(port).toBeGreaterThan(0);
  expect(url).toBe(`http://127.0.0.1:${port}`);
  return { app, url, port };
}

describe("LinkPulse end-to-end HTTP integration", () => {
  it("exercises health, link creation, redirect, analytics, deletion, and 429 throttling", async () => {
    const { url } = await startDefaultApp({
      rateLimit: { maxRequests: 6, windowMs: 60_000 },
    });

    const health = await fetch(`${url}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok", service: "linkpulse" });

    const created = await fetch(`${url}/api/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        url: "https://example.com/integration",
        customCode: "integration",
      }),
    });
    expect(created.status).toBe(201);
    expect(created.headers.get("x-ratelimit-limit")).toBe("6");
    expect(created.headers.get("x-ratelimit-remaining")).toBe("5");
    const record = (await created.json()) as {
      code: string;
      url: string;
      createdAt: string;
    };
    expect(record.code).toBe("integration");
    expect(record.url).toBe("https://example.com/integration");
    expect(new Date(record.createdAt).toISOString()).toBe(record.createdAt);

    const redirect = await fetch(`${url}/r/integration`, {
      method: "GET",
      redirect: "manual",
      headers: {
        Referer: "https://news.ycombinator.com/item?id=1",
        "User-Agent": "LinkPulseIntegration/1.0",
      },
    });
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get("location")).toBe(
      "https://example.com/integration",
    );
    expect(redirect.headers.get("x-ratelimit-remaining")).toBe("4");
    expect(await redirect.text()).toBe("");

    const stats = await fetch(`${url}/api/links/integration/stats`);
    expect(stats.status).toBe(200);
    expect(stats.headers.get("x-ratelimit-remaining")).toBe("3");
    const statsBody = (await stats.json()) as {
      code: string;
      url: string;
      totalClicks: number;
      uniqueReferrers: number;
      clicksByDay: Record<string, number>;
    };
    expect(statsBody).toMatchObject({
      code: "integration",
      url: "https://example.com/integration",
      totalClicks: 1,
      uniqueReferrers: 1,
    });
    const dayKeys = Object.keys(statsBody.clicksByDay);
    expect(dayKeys).toHaveLength(1);
    expect(dayKeys[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Object.values(statsBody.clicksByDay)).toEqual([1]);

    const top = await fetch(`${url}/api/analytics/top`);
    expect(top.status).toBe(200);
    expect(top.headers.get("x-ratelimit-remaining")).toBe("2");
    expect(await top.json()).toEqual({
      items: [
        {
          code: "integration",
          url: "https://example.com/integration",
          totalClicks: 1,
        },
      ],
    });

    const deleted = await fetch(`${url}/api/links/integration`, {
      method: "DELETE",
    });
    expect(deleted.status).toBe(204);
    expect(deleted.headers.get("x-ratelimit-remaining")).toBe("1");
    expect(await deleted.text()).toBe("");

    const redirectAfterDelete = await fetch(`${url}/r/integration`, {
      redirect: "manual",
    });
    expect(redirectAfterDelete.status).toBe(404);
    expect(redirectAfterDelete.headers.get("x-ratelimit-remaining")).toBe("0");
    expect(await redirectAfterDelete.json()).toEqual({
      error: "Link not found",
    });

    const throttled = await fetch(`${url}/api/analytics/top`);
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("content-type")).toBe("application/json");
    expect(throttled.headers.get("x-ratelimit-limit")).toBe("6");
    expect(throttled.headers.get("x-ratelimit-remaining")).toBe("0");
    const retryAfter = Number(throttled.headers.get("retry-after"));
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(await throttled.json()).toEqual({ error: "Rate limit exceeded" });

    // Liveness checks stay reachable even after the client quota is exhausted.
    const healthAfterThrottle = await fetch(`${url}/health`);
    expect(healthAfterThrottle.status).toBe(200);
    expect(await healthAfterThrottle.json()).toEqual({
      status: "ok",
      service: "linkpulse",
    });
  });

  it("applies the default 60-request quota per client and isolates X-Forwarded-For clients", async () => {
    const { url } = await startDefaultApp();

    const firstClient = await fetch(`${url}/api/links`, {
      headers: { "X-Forwarded-For": "203.0.113.10" },
    });
    expect(firstClient.status).toBe(200);
    expect(firstClient.headers.get("x-ratelimit-limit")).toBe("60");
    expect(firstClient.headers.get("x-ratelimit-remaining")).toBe("59");

    const otherClient = await fetch(`${url}/api/links`, {
      headers: { "X-Forwarded-For": "198.51.100.20, 10.0.0.5" },
    });
    expect(otherClient.status).toBe(200);
    expect(otherClient.headers.get("x-ratelimit-limit")).toBe("60");
    expect(otherClient.headers.get("x-ratelimit-remaining")).toBe("59");
  });

  it("allows disabling rate limiting via rateLimit: false", async () => {
    const { url } = await startDefaultApp({ rateLimit: false });

    const res = await fetch(`${url}/api/analytics/top`);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-ratelimit-limit")).toBeNull();
    expect(res.headers.get("x-ratelimit-remaining")).toBeNull();
    expect(await res.json()).toEqual({ items: [] });
  });
});
