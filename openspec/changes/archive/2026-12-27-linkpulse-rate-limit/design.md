## Context

See [proposal.md](proposal.md). Depends in `hard` mode on both `linkpulse-shortener-api` and `linkpulse-analytics-api` so `createDefaultServer()` and `integration.test.ts` test the complete LinkPulse service end-to-end.

## Goals / Non-Goals

**Goals:**
- Provide deterministic, zero-dependency fixed-window rate limiting with injectable clock (`now?: () => number`).
- Verify end-to-end HTTP interoperability across all LinkPulse modules on an ephemeral port (`0`).

**Non-Goals:**
- Persistent/shared multi-process rate-limit storage.

## Decisions

1. **Client key extraction:**
   - *Decision:* Use the first comma-separated trimmed value of `X-Forwarded-For` header if present, otherwise `req.socket.remoteAddress ?? "unknown"`.
   - *Rationale:* Works cleanly both behind proxies and in local HTTP tests simulating multiple clients via `X-Forwarded-For`.

## Interface Contracts

```ts
import type { Middleware } from "./types.js";

export interface RateLimitOptions {
  maxRequests: number;
  windowMs: number;
  now?: () => number;
}

export function createRateLimitMiddleware(
  options: RateLimitOptions,
): Middleware;
```

## Risks / Trade-offs

- **Risk:** Fixed-window boundary bursts. → **Mitigation:** Acceptable for an in-memory v0 service; interface allows swapping to sliding-window later without changing callers.
