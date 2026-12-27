## Context

See [proposal.md](proposal.md). Consumes the `LinkStore`, `AnalyticsStore`, `LinkStats`, `TopLinkEntry`, `RouteDefinition`, and `sendJson` contracts defined by `linkpulse-core` (`contract` dependency).

## Goals / Non-Goals

**Goals:**
- Compute deterministic click aggregations purely from `AnalyticsStore.getClicksForCode` and `AnalyticsStore.getAllClickCounts`.
- Keep route handlers self-contained so they can be tested standalone or wired into `createDefaultServer`.

**Non-Goals:**
- Persisting rollups across restarts or modifying shortener redirect logic.

## Decisions

1. **UTC day bucketing (`timestamp.slice(0, 10)`):**
   - *Decision:* Derive daily buckets from the normalized UTC ISO-8601 date (`new Date(event.timestamp).toISOString().slice(0, 10)`) sorted lexicographically by key.
   - *Rationale:* Timezone-independent determinism across machines and CI runners.
2. **Unique referrer counting:**
   - *Decision:* Count distinct trimmed non-empty `event.referrer` values (ignoring `undefined` or whitespace-only referrers).

## Interface Contracts

```ts
import type { AnalyticsStore, LinkStore, RouteDefinition } from "./types.js";

export function createAnalyticsRoutes(
  linkStore: LinkStore,
  analyticsStore: AnalyticsStore,
): RouteDefinition[];
```

## Risks / Trade-offs

- **Risk:** Concurrent edits to `dummy_app/src/server.ts` and `dummy_app/src/index.ts` alongside `linkpulse-shortener-api`. → **Mitigation:** Keep server wiring additive and resolve cleanly via `git merge origin/main`.
