import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { createAnalyticsRoutes } from "./analytics.js";
import {
  createRateLimitMiddleware,
  type RateLimitOptions,
} from "./rate-limit.js";
import { InMemoryAnalyticsStore, InMemoryLinkStore } from "./store.js";
import { createShortenerRoutes } from "./shortener.js";
import type {
  AnalyticsStore,
  HttpMethod,
  LinkPulseApp,
  LinkPulseServerOptions,
  LinkStore,
  Middleware,
  RouteContext,
  RouteDefinition,
  RouteHandler,
} from "./types.js";

export type {
  AnalyticsStore,
  ClickEvent,
  CreateLinkInput,
  HttpMethod,
  LinkPulseApp,
  LinkPulseServerOptions,
  LinkRecord,
  LinkStats,
  LinkStore,
  Middleware,
  RouteContext,
  RouteDefinition,
  RouteHandler,
  TopLinkEntry,
} from "./types.js";
export { DuplicateCodeError } from "./types.js";
export { InMemoryAnalyticsStore, InMemoryLinkStore } from "./store.js";

export function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  headers?: Record<string, string>,
): void {
  let hasContentType = false;
  if (headers) {
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === "content-type") {
        hasContentType = true;
        break;
      }
    }
  }
  if (!hasContentType) {
    res.setHeader("Content-Type", "application/json");
  }
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      res.setHeader(key, value);
    }
  }
  res.statusCode = statusCode;
  res.end(body === undefined ? "" : JSON.stringify(body));
}

function splitPath(path: string): string[] {
  return path.split("/").filter((segment) => segment.length > 0);
}

function matchPattern(
  patternSegments: readonly string[],
  pathSegments: readonly string[],
): Record<string, string> | null {
  if (patternSegments.length !== pathSegments.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < patternSegments.length; i += 1) {
    const patternSegment = patternSegments[i]!;
    const pathSegment = pathSegments[i]!;
    if (patternSegment.startsWith(":")) {
      const name = patternSegment.slice(1);
      if (name.length === 0) return null;
      try {
        params[name] = decodeURIComponent(pathSegment);
      } catch {
        params[name] = pathSegment;
      }
    } else if (patternSegment !== pathSegment) {
      return null;
    }
  }
  return params;
}

interface CompiledRoute {
  method: string;
  segments: string[];
  handler: RouteHandler;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer | string) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
    req.on("aborted", () => reject(new Error("Request aborted")));
  });
}

function compose(
  middlewares: readonly Middleware[],
  finalHandler: RouteHandler,
): (ctx: RouteContext) => Promise<void> {
  return async (ctx: RouteContext): Promise<void> => {
    let lastIndex = -1;
    const dispatch = async (index: number): Promise<void> => {
      if (index <= lastIndex) {
        throw new Error("next() called multiple times");
      }
      lastIndex = index;
      if (index === middlewares.length) {
        await finalHandler(ctx);
        return;
      }
      const middleware = middlewares[index]!;
      await middleware(ctx, () => dispatch(index + 1));
    };
    await dispatch(0);
  };
}

const healthRoute: RouteDefinition = {
  method: "GET",
  pattern: "/health",
  handler: (ctx) => {
    sendJson(ctx.res, 200, { status: "ok", service: "linkpulse" });
  },
};

const defaultRoutes: RouteDefinition[] = [];
const defaultMiddlewares: Middleware[] = [];

export function createLinkPulseServer(
  options: LinkPulseServerOptions = {},
): LinkPulseApp {
  const linkStore = options.linkStore ?? new InMemoryLinkStore();
  const analyticsStore = options.analyticsStore ?? new InMemoryAnalyticsStore();
  const middlewares = [...(options.middlewares ?? [])];
  const routes: CompiledRoute[] = [...(options.routes ?? []), healthRoute].map(
    (route) => ({
      method: route.method.toUpperCase(),
      segments: splitPath(route.pattern),
      handler: route.handler,
    }),
  );

  const handleRequest = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      sendJson(res, 400, { error: "Bad request" });
      return;
    }
    const method = (req.method ?? "GET").toUpperCase();
    const pathname = url.pathname;
    const pathSegments = splitPath(pathname);

    let matched: { route: CompiledRoute; params: Record<string, string> } | null = null;
    for (const route of routes) {
      if (route.method !== method) continue;
      const params = matchPattern(route.segments, pathSegments);
      if (params) {
        matched = { route, params };
        break;
      }
    }

    let bodyPromise: Promise<string> | null = null;
    const getBody = (): Promise<string> => {
      if (!bodyPromise) bodyPromise = readBody(req);
      return bodyPromise;
    };

    const ctx: RouteContext = {
      req,
      res,
      method,
      pathname,
      query: url.searchParams,
      params: matched?.params ?? {},
      async readJsonBody<T = unknown>(): Promise<T> {
        const raw = await getBody();
        if (raw.trim().length === 0) return undefined as T;
        return JSON.parse(raw) as T;
      },
    };

    const finalHandler: RouteHandler = matched
      ? matched.route.handler
      : (context) => {
          sendJson(context.res, 404, { error: "Not found" });
        };

    try {
      await compose(middlewares, finalHandler)(ctx);
      if (!res.writableEnded) {
        if (!res.headersSent) {
          sendJson(res, 404, { error: "Not found" });
        } else {
          res.end();
        }
      }
    } catch (error) {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (error instanceof SyntaxError) {
        sendJson(res, 400, { error: "Invalid JSON body" });
      } else {
        sendJson(res, 500, { error: "Internal server error" });
      }
    }
  };

  const server: Server = createServer((req, res) => {
    void handleRequest(req, res);
  });

  return {
    server,
    linkStore,
    analyticsStore,
    listen(port = 0): Promise<{ port: number; url: string }> {
      return new Promise((resolve, reject) => {
        const onError = (error: Error): void => {
          server.off("listening", onListening);
          reject(error);
        };
        const onListening = (): void => {
          server.off("error", onError);
          const address = server.address() as AddressInfo | string | null;
          const boundPort =
            address && typeof address === "object" ? address.port : port;
          resolve({ port: boundPort, url: `http://127.0.0.1:${boundPort}` });
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, "127.0.0.1");
      });
    },
    close(): Promise<void> {
      if (!server.listening) return Promise.resolve();
      return new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
        server.closeAllConnections();
      });
    },
  };
}

const defaultRateLimitOptions: RateLimitOptions = {
  maxRequests: 60,
  windowMs: 60_000,
};

export interface DefaultServerOptions extends Partial<LinkPulseServerOptions> {
  rateLimit?: RateLimitOptions | false;
}

export function createDefaultServer(
  options: DefaultServerOptions = {},
): LinkPulseApp {
  const linkStore = options.linkStore ?? new InMemoryLinkStore();
  const analyticsStore = options.analyticsStore ?? new InMemoryAnalyticsStore();
  const rateLimitOptions = options.rateLimit ?? defaultRateLimitOptions;
  const middlewares: Middleware[] = [];
  if (rateLimitOptions !== false) {
    middlewares.push(createRateLimitMiddleware(rateLimitOptions));
  }
  return createLinkPulseServer({
    linkStore,
    analyticsStore,
    routes: [
      ...createShortenerRoutes(linkStore, analyticsStore),
      ...createAnalyticsRoutes(linkStore, analyticsStore),
      ...defaultRoutes,
      ...(options.routes ?? []),
    ],
    middlewares: [
      ...middlewares,
      ...defaultMiddlewares,
      ...(options.middlewares ?? []),
    ],
  });
}
