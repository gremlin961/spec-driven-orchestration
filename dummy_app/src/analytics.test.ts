import { afterEach, describe, expect, it } from "vitest";
import { createAnalyticsRoutes } from "./analytics.js";
import { createLinkPulseServer } from "./server.js";
import { InMemoryAnalyticsStore, InMemoryLinkStore } from "./store.js";
import type { LinkPulseApp } from "./types.js";

function startServer(
  linkStore: InMemoryLinkStore,
  analyticsStore: InMemoryAnalyticsStore,
): Promise<{ app: LinkPulseApp; baseUrl: string }> {
  const app = createLinkPulseServer({
    linkStore,
    analyticsStore,
    routes: createAnalyticsRoutes(linkStore, analyticsStore),
  });
  return app.listen(0).then(({ url }) => ({
    app,
    baseUrl: url.replace(/\/$/, ""),
  }));
}

function recordClicks(
  analyticsStore: InMemoryAnalyticsStore,
  code: string,
  count: number,
  startDay = 1,
): void {
  for (let i = 0; i < count; i++) {
    analyticsStore.recordClick({
      code,
      timestamp: `2026-12-${String(startDay).padStart(2, "0")}T12:00:00.000Z`,
      referrer: "https://referrer.example/",
    });
  }
}

describe("createAnalyticsRoutes", () => {
  const apps: LinkPulseApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) {
        await app.close();
      }
    }
  });

  it("registers the stats and top-links GET routes", () => {
    const routes = createAnalyticsRoutes(
      new InMemoryLinkStore(),
      new InMemoryAnalyticsStore(),
    );

    expect(routes).toHaveLength(2);
    expect(routes.map((route) => [route.method, route.pattern])).toEqual([
      ["GET", "/api/links/:code/stats"],
      ["GET", "/api/analytics/top"],
    ]);
  });

  it("aggregates totals, unique non-empty referrers, and UTC daily buckets for stats", async () => {
    const linkStore = new InMemoryLinkStore();
    const analyticsStore = new InMemoryAnalyticsStore();
    linkStore.create({ code: "docs-v1", url: "https://example.com/docs" });
    analyticsStore.recordClick({
      code: "docs-v1",
      timestamp: "2026-12-26T10:00:00.000Z",
      referrer: "https://ref.example/a",
    });
    analyticsStore.recordClick({
      code: "docs-v1",
      timestamp: "2026-12-27T01:00:00.000Z",
      referrer: "https://ref.example/b",
    });
    analyticsStore.recordClick({
      code: "docs-v1",
      timestamp: "2026-12-27T23:59:59.000Z",
      referrer: "  https://ref.example/a  ",
    });

    const { app, baseUrl } = await startServer(linkStore, analyticsStore);
    apps.push(app);

    const response = await fetch(`${baseUrl}/api/links/docs-v1/stats`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      code: "docs-v1",
      url: "https://example.com/docs",
      totalClicks: 3,
      uniqueReferrers: 2,
      clicksByDay: {
        "2026-12-26": 1,
        "2026-12-27": 2,
      },
    });
  });

  it("ignores missing and whitespace-only referrers when counting unique referrers", async () => {
    const linkStore = new InMemoryLinkStore();
    const analyticsStore = new InMemoryAnalyticsStore();
    linkStore.create({ code: "refs", url: "https://example.com/refs" });
    analyticsStore.recordClick({
      code: "refs",
      timestamp: "2026-12-27T00:00:00.000Z",
      referrer: " https://ref.example/a ",
    });
    analyticsStore.recordClick({
      code: "refs",
      timestamp: "2026-12-27T00:00:01.000Z",
      referrer: "https://ref.example/a",
    });
    analyticsStore.recordClick({
      code: "refs",
      timestamp: "2026-12-27T00:00:02.000Z",
      referrer: "   ",
    });
    analyticsStore.recordClick({
      code: "refs",
      timestamp: "2026-12-27T00:00:03.000Z",
    });

    const { app, baseUrl } = await startServer(linkStore, analyticsStore);
    apps.push(app);

    const response = await fetch(`${baseUrl}/api/links/refs/stats`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      code: "refs",
      url: "https://example.com/refs",
      totalClicks: 4,
      uniqueReferrers: 1,
      clicksByDay: { "2026-12-27": 4 },
    });
  });

  it("returns zeroed stats for an existing link with no clicks", async () => {
    const linkStore = new InMemoryLinkStore();
    const analyticsStore = new InMemoryAnalyticsStore();
    linkStore.create({ code: "unused", url: "https://example.com/unused" });

    const { app, baseUrl } = await startServer(linkStore, analyticsStore);
    apps.push(app);

    const response = await fetch(`${baseUrl}/api/links/unused/stats`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      code: "unused",
      url: "https://example.com/unused",
      totalClicks: 0,
      uniqueReferrers: 0,
      clicksByDay: {},
    });
  });

  it("returns 404 for stats of an unknown code", async () => {
    const linkStore = new InMemoryLinkStore();
    const analyticsStore = new InMemoryAnalyticsStore();

    const { app, baseUrl } = await startServer(linkStore, analyticsStore);
    apps.push(app);

    const response = await fetch(`${baseUrl}/api/links/missing/stats`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Link not found" });
  });

  it("ranks top links by clicks descending and tie-breaks lexicographically by code", async () => {
    const linkStore = new InMemoryLinkStore();
    const analyticsStore = new InMemoryAnalyticsStore();
    linkStore.create({ code: "beta", url: "https://example.com/beta" });
    linkStore.create({ code: "alpha", url: "https://example.com/alpha" });
    linkStore.create({ code: "gamma", url: "https://example.com/gamma" });
    recordClicks(analyticsStore, "beta", 5);
    recordClicks(analyticsStore, "alpha", 5);
    recordClicks(analyticsStore, "gamma", 2);

    const { app, baseUrl } = await startServer(linkStore, analyticsStore);
    apps.push(app);

    const limited = await fetch(`${baseUrl}/api/analytics/top?limit=2`);
    expect(limited.status).toBe(200);
    expect(await limited.json()).toEqual({
      items: [
        { code: "alpha", url: "https://example.com/alpha", totalClicks: 5 },
        { code: "beta", url: "https://example.com/beta", totalClicks: 5 },
      ],
    });

    const all = await fetch(`${baseUrl}/api/analytics/top`);
    expect(all.status).toBe(200);
    expect(await all.json()).toEqual({
      items: [
        { code: "alpha", url: "https://example.com/alpha", totalClicks: 5 },
        { code: "beta", url: "https://example.com/beta", totalClicks: 5 },
        { code: "gamma", url: "https://example.com/gamma", totalClicks: 2 },
      ],
    });
  });

  it.each(["0", "abc", "101", "-1", "1.5"])(
    "returns 400 for invalid limit=%s",
    async (limit) => {
      const linkStore = new InMemoryLinkStore();
      const analyticsStore = new InMemoryAnalyticsStore();

      const { app, baseUrl } = await startServer(linkStore, analyticsStore);
      apps.push(app);

      const response = await fetch(
        `${baseUrl}/api/analytics/top?limit=${encodeURIComponent(limit)}`,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "Query parameter 'limit' must be an integer between 1 and 100",
      });
    },
  );

  it("accepts boundary limits 1 and 100", async () => {
    const linkStore = new InMemoryLinkStore();
    const analyticsStore = new InMemoryAnalyticsStore();
    linkStore.create({ code: "one", url: "https://example.com/one" });
    recordClicks(analyticsStore, "one", 1);

    const { app, baseUrl } = await startServer(linkStore, analyticsStore);
    apps.push(app);

    for (const limit of [1, 100]) {
      const response = await fetch(
        `${baseUrl}/api/analytics/top?limit=${limit}`,
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        items: [{ code: "one", url: "https://example.com/one", totalClicks: 1 }],
      });
    }
  });
});
