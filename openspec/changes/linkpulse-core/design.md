## Context

See [proposal.md](proposal.md). LinkPulse lives in `dummy_app/` as a workspace package (`@linkpulse/app`) using Node 24's built-in `node:http` and Vitest (already installed at workspace root), with zero extra runtime dependencies so parallel feature workstreams (`linkpulse-shortener-api`, `linkpulse-analytics-api`, `linkpulse-rate-limit`) stay fast and clean.

## Goals / Non-Goals

**Goals:**
- Provide clean, dependency-free HTTP routing with `:param` extraction and middleware chaining.
- Lock exact TypeScript interfaces for `LinkStore`, `AnalyticsStore`, `RouteDefinition`, `Middleware`, and `createLinkPulseServer` so `linkpulse-shortener-api` and `linkpulse-analytics-api` can build in parallel against this contract.
- Ensure all tests bind to port `0` (ephemeral OS-assigned port) so concurrent worktrees never collide on host ports.

**Non-Goals:**
- Persistent database storage or external HTTP frameworks (Express/Fastify).

## Decisions

1. **Pure `node:http` router + middleware pipeline:**
   - *Decision:* Implement lightweight path-segment matching (`:code` params) and async middleware composition (`(ctx, next) => Promise<void>`) directly in `dummy_app/src/server.ts`.
   - *Rationale:* Zero runtime npm dependencies, full control over headers/status codes, instant startup in unit and integration tests.
2. **Explicit `createDefaultServer()` composition point:**
   - *Decision:* `createLinkPulseServer(options)` wires provided stores, routes, and middlewares; `createDefaultServer(options?)` instantiates default stores and registers feature route/middleware modules.

## Interface Contracts

> **Locked Seam Contract for `linkpulse-shortener-api`, `linkpulse-analytics-api`, and `linkpulse-rate-limit`.**

```ts
import type { IncomingMessage, Server, ServerResponse } from "node:http";

export interface LinkRecord {
  code: string;
  url: string;
  createdAt: string; // ISO-8601 UTC timestamp
}

export interface CreateLinkInput {
  code: string;
  url: string;
  createdAt?: string;
}

export interface ClickEvent {
  code: string;
  timestamp: string; // ISO-8601 UTC timestamp
  referrer?: string;
  userAgent?: string;
}

export interface LinkStats {
  code: string;
  url: string;
  totalClicks: number;
  uniqueReferrers: number;
  clicksByDay: Record<string, number>; // YYYY-MM-DD -> count
}

export interface TopLinkEntry {
  code: string;
  url: string;
  totalClicks: number;
}

export class DuplicateCodeError extends Error {
  readonly code: string;
  constructor(code: string);
}

export interface LinkStore {
  create(input: CreateLinkInput): LinkRecord;
  getByCode(code: string): LinkRecord | null;
  list(): LinkRecord[];
  delete(code: string): boolean;
}

export interface AnalyticsStore {
  recordClick(event: ClickEvent): void;
  getClicksForCode(code: string): ClickEvent[];
  getAllClickCounts(): Map<string, number>;
}

export class InMemoryLinkStore implements LinkStore {
  create(input: CreateLinkInput): LinkRecord;
  getByCode(code: string): LinkRecord | null;
  list(): LinkRecord[];
  delete(code: string): boolean;
}

export class InMemoryAnalyticsStore implements AnalyticsStore {
  recordClick(event: ClickEvent): void;
  getClicksForCode(code: string): ClickEvent[];
  getAllClickCounts(): Map<string, number>;
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RouteContext {
  req: IncomingMessage;
  res: ServerResponse;
  method: string;
  pathname: string;
  query: URLSearchParams;
  params: Record<string, string>;
  readJsonBody<T = unknown>(): Promise<T>;
}

export type RouteHandler = (ctx: RouteContext) => Promise<void> | void;

export interface RouteDefinition {
  method: HttpMethod;
  pattern: string; // e.g., "/api/links/:code/stats"
  handler: RouteHandler;
}

export type Middleware = (
  ctx: RouteContext,
  next: () => Promise<void>,
) => Promise<void> | void;

export interface LinkPulseServerOptions {
  linkStore?: LinkStore;
  analyticsStore?: AnalyticsStore;
  routes?: readonly RouteDefinition[];
  middlewares?: readonly Middleware[];
}

export interface LinkPulseApp {
  server: Server;
  linkStore: LinkStore;
  analyticsStore: AnalyticsStore;
  listen(port?: number): Promise<{ port: number; url: string }>;
  close(): Promise<void>;
}

export function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  headers?: Record<string, string>,
): void;

export function createLinkPulseServer(
  options?: LinkPulseServerOptions,
): LinkPulseApp;

export function createDefaultServer(
  options?: Partial<LinkPulseServerOptions>,
): LinkPulseApp;
```

## Risks / Trade-offs

- **Risk:** `dummy_app/src/server.ts` will be touched by `linkpulse-shortener-api`, `linkpulse-analytics-api`, and `linkpulse-rate-limit` when wiring default routes/middlewares. → **Mitigation:** Keep `createDefaultServer()` modular with clear route/middleware arrays so parallel merges are trivial and explicitly declared in `shared_surfaces`.
