## Context

See [proposal.md](proposal.md). Consumes the `LinkStore`, `AnalyticsStore`, `RouteDefinition`, and `sendJson` contracts defined by `linkpulse-core` (`contract` dependency).

## Goals / Non-Goals

**Goals:**
- Provide clean, testable route factories (`createShortenerRoutes`) with optional injectable `generateCode` and `now` helpers for deterministic testing.
- Validate URLs strictly (`http:` or `https:` protocol only) to prevent unsafe redirect schemes.

**Non-Goals:**
- Analytics aggregation queries (handled by `linkpulse-analytics-api`).

## Decisions

1. **Injectable code generator & clock:**
   - *Decision:* Accept optional `{ generateCode?: () => string; now?: () => Date }` in `createShortenerRoutes` (defaulting to `crypto.randomBytes` base62-like 6-char codes and `new Date()`).
   - *Rationale:* Deterministic tests without flakiness; retries on rare auto-generated code collision.

## Interface Contracts

```ts
import type { AnalyticsStore, LinkStore, RouteDefinition } from "./types.js";

export interface ShortenerRoutesOptions {
  generateCode?: () => string;
  now?: () => Date;
}

export function createShortenerRoutes(
  linkStore: LinkStore,
  analyticsStore: AnalyticsStore,
  options?: ShortenerRoutesOptions,
): RouteDefinition[];
```

## Risks / Trade-offs

- **Risk:** Concurrent edits to `dummy_app/src/server.ts` and `dummy_app/src/index.ts` alongside `linkpulse-analytics-api`. → **Mitigation:** Keep changes to `server.ts`/`index.ts` to single-line route registration additions and resolve via `git merge origin/main` during reconciliation.
