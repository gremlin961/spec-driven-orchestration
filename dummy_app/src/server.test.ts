import type { ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import {
  InMemoryAnalyticsStore,
  InMemoryLinkStore,
  createDefaultServer,
  createLinkPulseServer,
  sendJson,
  type LinkPulseApp,
  type Middleware,
  type RouteDefinition,
} from "./index.js";

const apps: LinkPulseApp[] = [];

async function start(routes: RouteDefinition[] = [], middlewares: Middleware[] = []): Promise<{
  app: LinkPulseApp;
  url: string;
  port: number;
}> {
  const app = createLinkPulseServer({ routes, middlewares });
  apps.push(app);
  const { port, url } = await app.listen(0);
  return { app, url, port };
}

afterEach(async () => {
  while (apps.length > 0) {
    const app = apps.pop()!;
    await app.close();
  }
});

describe("GET /health", () => {
  it("returns 200 OK JSON from createLinkPulseServer", async () => {
    const { url } = await start();
    const res = await fetch(`${url}/health`);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.json()).toEqual({ status: "ok", service: "linkpulse" });
  });

  it("returns 200 OK JSON from createDefaultServer", async () => {
    const app = createDefaultServer();
    apps.push(app);
    const { url } = await app.listen(0);
    const res = await fetch(`${url}/health`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", service: "linkpulse" });
  });
});

describe("routing", () => {
  it("returns 404 JSON for unmatched paths and methods", async () => {
    const { url } = await start([
      {
        method: "GET",
        pattern: "/api/ping",
        handler: (ctx) => sendJson(ctx.res, 200, { pong: true }),
      },
    ]);

    const missingPath = await fetch(`${url}/does-not-exist`);
    expect(missingPath.status).toBe(404);
    expect(missingPath.headers.get("content-type")).toBe("application/json");
    expect(await missingPath.json()).toEqual({ error: "Not found" });

    const wrongMethod = await fetch(`${url}/api/ping`, { method: "POST" });
    expect(wrongMethod.status).toBe(404);
    expect(await wrongMethod.json()).toEqual({ error: "Not found" });

    const headHealth = await fetch(`${url}/health`, { method: "POST" });
    expect(headHealth.status).toBe(404);
    expect(await headHealth.json()).toEqual({ error: "Not found" });
  });

  it("matches routes in registration order and supports all HTTP methods", async () => {
    const { url } = await start([
      {
        method: "POST",
        pattern: "/echo",
        handler: (ctx) => sendJson(ctx.res, 201, { method: ctx.method }),
      },
      {
        method: "PUT",
        pattern: "/echo",
        handler: (ctx) => sendJson(ctx.res, 200, { method: ctx.method }),
      },
      {
        method: "PATCH",
        pattern: "/echo",
        handler: (ctx) => sendJson(ctx.res, 200, { method: ctx.method }),
      },
      {
        method: "DELETE",
        pattern: "/echo",
        handler: (ctx) => sendJson(ctx.res, 200, { method: ctx.method }),
      },
    ]);

    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      const res = await fetch(`${url}/echo`, { method });
      expect(res.status).toBe(method === "POST" ? 201 : 200);
      expect(await res.json()).toEqual({ method });
    }
  });

  it("extracts :param segments, query params, and decodes values", async () => {
    const { url } = await start([
      {
        method: "GET",
        pattern: "/api/links/:code/stats",
        handler: (ctx) => {
          sendJson(ctx.res, 200, {
            code: ctx.params.code,
            params: ctx.params,
            pathname: ctx.pathname,
            query: Object.fromEntries(ctx.query.entries()),
          });
        },
      },
      {
        method: "GET",
        pattern: "/r/:namespace/:code",
        handler: (ctx) => sendJson(ctx.res, 200, { params: ctx.params }),
      },
    ]);

    const res = await fetch(`${url}/api/links/a%20b/stats?limit=5&sort=asc`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      code: "a b",
      params: { code: "a b" },
      pathname: "/api/links/a%20b/stats",
      query: { limit: "5", sort: "asc" },
    });

    const nested = await fetch(`${url}/r/team/xyz`);
    expect(await nested.json()).toEqual({ params: { namespace: "team", code: "xyz" } });
  });

  it("does not match when segment counts differ", async () => {
    const { url } = await start([
      {
        method: "GET",
        pattern: "/r/:code",
        handler: (ctx) => sendJson(ctx.res, 200, { code: ctx.params.code }),
      },
    ]);

    expect((await fetch(`${url}/r`)).status).toBe(404);
    expect((await fetch(`${url}/r/a/b`)).status).toBe(404);
    expect((await fetch(`${url}/r/a/`)).status).toBe(200);
  });

  it("parses JSON request bodies", async () => {
    const { url } = await start([
      {
        method: "POST",
        pattern: "/api/links",
        handler: async (ctx) => {
          const body = await ctx.readJsonBody<{ url: string; code?: string }>();
          sendJson(ctx.res, 201, body);
        },
      },
      {
        method: "POST",
        pattern: "/api/empty",
        handler: async (ctx) => {
          const body = await ctx.readJsonBody();
          sendJson(ctx.res, 200, { body: body ?? null });
        },
      },
    ]);

    const res = await fetch(`${url}/api/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com", code: "abc" }),
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ url: "https://example.com", code: "abc" });

    const empty = await fetch(`${url}/api/empty`, { method: "POST" });
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ body: null });
  });

  it("responds with 400 JSON for invalid JSON bodies", async () => {
    const { url } = await start([
      {
        method: "POST",
        pattern: "/api/links",
        handler: async (ctx) => {
          await ctx.readJsonBody();
          sendJson(ctx.res, 201, { ok: true });
        },
      },
    ]);

    const res = await fetch(`${url}/api/links`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not-json",
    });
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.json()).toEqual({ error: "Invalid JSON body" });
  });

  it("responds with 500 JSON when a route handler throws", async () => {
    const { url } = await start([
      {
        method: "GET",
        pattern: "/boom",
        handler: () => {
          throw new Error("boom");
        },
      },
    ]);

    const res = await fetch(`${url}/boom`);
    expect(res.status).toBe(500);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.json()).toEqual({ error: "Internal server error" });
  });
});

describe("middleware pipeline", () => {
  it("executes middlewares in registration order before the route handler and can set headers", async () => {
    const order: string[] = [];
    const middlewares: Middleware[] = [
      async (ctx, next) => {
        order.push("first:before");
        ctx.res.setHeader("X-First", "1");
        await next();
        order.push("first:after");
      },
      async (ctx, next) => {
        order.push("second:before");
        ctx.res.setHeader("X-Second", "2");
        await next();
        order.push("second:after");
      },
    ];
    const { url } = await start(
      [
        {
          method: "GET",
          pattern: "/order",
          handler: (ctx) => {
            order.push("handler");
            sendJson(ctx.res, 200, { ok: true });
          },
        },
      ],
      middlewares,
    );

    const res = await fetch(`${url}/order`);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-first")).toBe("1");
    expect(res.headers.get("x-second")).toBe("2");
    expect(await res.json()).toEqual({ ok: true });
    expect(order).toEqual([
      "first:before",
      "second:before",
      "handler",
      "second:after",
      "first:after",
    ]);
  });

  it("runs middleware for unmatched routes and still returns 404", async () => {
    let seenPath: string | undefined;
    const { url } = await start([], [
      async (ctx, next) => {
        seenPath = ctx.pathname;
        await next();
      },
    ]);

    const res = await fetch(`${url}/missing`);
    expect(res.status).toBe(404);
    expect(seenPath).toBe("/missing");
  });

  it("allows middleware to short-circuit without invoking downstream handlers", async () => {
    let handlerCalled = false;
    let secondMiddlewareCalled = false;
    const middlewares: Middleware[] = [
      (ctx) => {
        ctx.res.setHeader("X-Blocked", "yes");
        sendJson(ctx.res, 429, { error: "Too many requests" });
      },
      async (_ctx, next) => {
        secondMiddlewareCalled = true;
        await next();
      },
    ];
    const { url } = await start(
      [
        {
          method: "GET",
          pattern: "/health",
          handler: (ctx) => {
            handlerCalled = true;
            sendJson(ctx.res, 200, { status: "ok", service: "linkpulse" });
          },
        },
      ],
      middlewares,
    );

    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(429);
    expect(res.headers.get("x-blocked")).toBe("yes");
    expect(await res.json()).toEqual({ error: "Too many requests" });
    expect(handlerCalled).toBe(false);
    expect(secondMiddlewareCalled).toBe(false);
  });
});

describe("server factory and lifecycle", () => {
  it("creates default in-memory stores and preserves custom stores", async () => {
    const app = createLinkPulseServer();
    apps.push(app);
    expect(app.linkStore).toBeInstanceOf(InMemoryLinkStore);
    expect(app.analyticsStore).toBeInstanceOf(InMemoryAnalyticsStore);

    const linkStore = new InMemoryLinkStore();
    const analyticsStore = new InMemoryAnalyticsStore();
    const custom = createLinkPulseServer({ linkStore, analyticsStore });
    apps.push(custom);
    expect(custom.linkStore).toBe(linkStore);
    expect(custom.analyticsStore).toBe(analyticsStore);
  });

  it("createDefaultServer supports route and middleware overrides without duplicating health", async () => {
    const app = createDefaultServer({
      routes: [
        {
          method: "GET",
          pattern: "/custom",
          handler: (ctx) => sendJson(ctx.res, 200, { custom: true }),
        },
      ],
      middlewares: [
        async (ctx, next) => {
          ctx.res.setHeader("X-Default", "yes");
          await next();
        },
      ],
    });
    apps.push(app);
    const { url, port } = await app.listen(0);

    expect(port).toBeGreaterThan(0);
    expect(url).toBe(`http://127.0.0.1:${port}`);

    const health = await fetch(`${url}/health`);
    expect(health.status).toBe(200);
    expect(health.headers.get("x-default")).toBe("yes");

    const custom = await fetch(`${url}/custom`);
    expect(await custom.json()).toEqual({ custom: true });
  });

  it("binds to ephemeral ports and closes the listening socket", async () => {
    const { app, url, port } = await start();
    expect(port).toBeGreaterThan(0);
    expect(url).toBe(`http://127.0.0.1:${port}`);
    expect((await fetch(`${url}/health`)).status).toBe(200);

    await app.close();
    apps.splice(apps.indexOf(app), 1);
    await expect(fetch(`${url}/health`)).rejects.toThrow();

    // Closing an already-closed server is safe.
    await app.close();
  });
});

describe("sendJson", () => {
  it("serializes JSON with custom headers and status codes", () => {
    const headers: Record<string, string> = {};
    let endedWith: string | undefined;
    const res = {
      setHeader(key: string, value: string) {
        headers[key.toLowerCase()] = value;
      },
      end(body?: string) {
        endedWith = body;
      },
    } as unknown as ServerResponse;

    sendJson(res, 202, { accepted: true }, { "X-Custom": "value" });
    const statusCode = (res as unknown as { statusCode: number }).statusCode;

    expect(statusCode).toBe(202);
    expect(headers["content-type"]).toBe("application/json");
    expect(headers["x-custom"]).toBe("value");
    expect(endedWith).toBe(JSON.stringify({ accepted: true }));
  });

  it("lets custom headers override the default content type", () => {
    const headers: Record<string, string> = {};
    const res = {
      setHeader(key: string, value: string) {
        headers[key.toLowerCase()] = value;
      },
      end() {},
    } as unknown as ServerResponse;

    sendJson(res, 200, "ok", { "Content-Type": "text/plain" });
    expect(headers["content-type"]).toBe("text/plain");
  });
});
