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

  constructor(code: string) {
    super(`Link code already exists: ${code}`);
    this.name = "DuplicateCodeError";
    this.code = code;
  }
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
