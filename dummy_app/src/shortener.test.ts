import { afterEach, describe, expect, it } from "vitest";
import { createLinkPulseServer } from "./server.js";
import { InMemoryAnalyticsStore, InMemoryLinkStore } from "./store.js";
import {
  createShortenerRoutes,
  type ShortenerRoutesOptions,
} from "./shortener.js";
import type { LinkPulseApp } from "./types.js";

const runningApps: LinkPulseApp[] = [];

afterEach(async () => {
  await Promise.all(runningApps.splice(0).map((app) => app.close()));
});

async function startServer(options?: ShortenerRoutesOptions) {
  const linkStore = new InMemoryLinkStore();
  const analyticsStore = new InMemoryAnalyticsStore();
  const routes = createShortenerRoutes(linkStore, analyticsStore, options);
  const app = createLinkPulseServer({ linkStore, analyticsStore, routes });
  const { url } = await app.listen(0);
  runningApps.push(app);
  return { linkStore, analyticsStore, baseUrl: url.replace(/\/$/, "") };
}

describe("createShortenerRoutes", () => {
  it("creates a link with an auto-generated 6-character alphanumeric code", async () => {
    const { baseUrl } = await startServer();

    const res = await fetch(`${baseUrl}/api/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/docs" }),
    });

    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      code: string;
      url: string;
      createdAt: string;
    };
    expect(body.code).toMatch(/^[A-Za-z0-9]{6}$/);
    expect(body.url).toBe("https://example.com/docs");
    expect(new Date(body.createdAt).toISOString()).toBe(body.createdAt);
  });

  it("retries auto-generated code collisions before storing", async () => {
    const codes = ["dup123", "dup123", "fresh1"];
    let index = 0;
    const { baseUrl, linkStore } = await startServer({
      generateCode: () => codes[index++] ?? "fresh1",
      now: () => new Date("2026-01-02T03:04:05.000Z"),
    });
    linkStore.create({
      code: "dup123",
      url: "https://existing.example.com",
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await fetch(`${baseUrl}/api/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/docs" }),
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      code: "fresh1",
      url: "https://example.com/docs",
      createdAt: "2026-01-02T03:04:05.000Z",
    });
    expect(linkStore.getByCode("fresh1")).toEqual({
      code: "fresh1",
      url: "https://example.com/docs",
      createdAt: "2026-01-02T03:04:05.000Z",
    });
  });

  it("creates a link with a valid custom code and rejects duplicates with 409", async () => {
    const { baseUrl } = await startServer();

    const first = await fetch(`${baseUrl}/api/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        url: "https://example.com",
        customCode: "docs-v1",
      }),
    });
    expect(first.status).toBe(201);
    const firstBody = (await first.json()) as { code: string; url: string };
    expect(firstBody.code).toBe("docs-v1");
    expect(firstBody.url).toBe("https://example.com");

    const second = await fetch(`${baseUrl}/api/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        url: "https://example.com/other",
        customCode: "docs-v1",
      }),
    });
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({
      error: "Code 'docs-v1' already exists",
    });
  });

  it("rejects non-http(s) or malformed URLs and invalid custom codes with 400", async () => {
    const { baseUrl } = await startServer();

    const invalidPayloads = [
      { url: "javascript:alert(1)" },
      { url: "ftp://example.com/file" },
      { url: "not-a-url" },
      { url: "", customCode: "valid-code" },
      { url: "https://example.com", customCode: "ab" },
      { url: "https://example.com", customCode: "bad code!" },
      { url: "https://example.com", customCode: "a".repeat(33) },
      { url: "https://example.com", customCode: 123 },
      {},
    ];

    for (const payload of invalidPayloads) {
      const res = await fetch(`${baseUrl}/api/links`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: unknown };
      expect(typeof body.error).toBe("string");
    }
  });

  it("redirects with 302 and records a click event with referrer and user agent", async () => {
    const { baseUrl, analyticsStore } = await startServer({
      now: () => new Date("2026-01-02T03:04:05.000Z"),
    });

    const created = await fetch(`${baseUrl}/api/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        url: "https://example.com",
        customCode: "docs-v1",
      }),
    });
    expect(created.status).toBe(201);

    const res = await fetch(`${baseUrl}/r/docs-v1`, {
      method: "GET",
      redirect: "manual",
      headers: {
        Referer: "https://news.ycombinator.com",
        "User-Agent": "LinkPulseTest/1.0",
      },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://example.com");
    expect(analyticsStore.getClicksForCode("docs-v1")).toEqual([
      {
        code: "docs-v1",
        timestamp: "2026-01-02T03:04:05.000Z",
        referrer: "https://news.ycombinator.com",
        userAgent: "LinkPulseTest/1.0",
      },
    ]);
  });

  it("returns 404 for redirecting an unknown code", async () => {
    const { baseUrl } = await startServer();

    const res = await fetch(`${baseUrl}/r/missing`, { redirect: "manual" });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Link not found" });
  });

  it("lists created links", async () => {
    const { baseUrl, linkStore } = await startServer();

    await fetch(`${baseUrl}/api/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://one.example.com", customCode: "one" }),
    });
    await fetch(`${baseUrl}/api/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://two.example.com", customCode: "two" }),
    });

    const res = await fetch(`${baseUrl}/api/links`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ links: linkStore.list() });
  });

  it("deletes an existing link with 204 and returns 404 for missing links", async () => {
    const { baseUrl } = await startServer();

    await fetch(`${baseUrl}/api/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        url: "https://example.com",
        customCode: "docs-v1",
      }),
    });

    const deleted = await fetch(`${baseUrl}/api/links/docs-v1`, {
      method: "DELETE",
    });
    expect(deleted.status).toBe(204);
    expect(await deleted.text()).toBe("");

    const redirect = await fetch(`${baseUrl}/r/docs-v1`, {
      redirect: "manual",
    });
    expect(redirect.status).toBe(404);
    expect(await redirect.json()).toEqual({ error: "Link not found" });

    const deleteMissing = await fetch(`${baseUrl}/api/links/missing`, {
      method: "DELETE",
    });
    expect(deleteMissing.status).toBe(404);
    expect(await deleteMissing.json()).toEqual({ error: "Link not found" });

    const list = await fetch(`${baseUrl}/api/links`);
    expect(await list.json()).toEqual({ links: [] });
  });
});
