## Why

LinkPulse users need click analytics endpoints to inspect per-link engagement (total clicks, unique referrers, daily click counts) and discover top-performing shortened links across the service.

## What Changes

- Implement `createAnalyticsRoutes(linkStore, analyticsStore)` in `dummy_app/src/analytics.ts` exposing:
  - `GET /api/links/:code/stats` — returns `200` `LinkStats` (`code`, `url`, `totalClicks`, `uniqueReferrers`, `clicksByDay` keyed by UTC `YYYY-MM-DD`), or `404` when the link does not exist.
  - `GET /api/analytics/top?limit=N` — returns `200` `{ items: TopLinkEntry[] }` sorted descending by `totalClicks` (tie-broken lexicographically by `code`), clamping `limit` (default `10`, valid range `1..100`, `400` on invalid non-positive/non-integer `limit`).
- Wire `createAnalyticsRoutes` into `createDefaultServer` in `dummy_app/src/server.ts` and export from `dummy_app/src/index.ts`.
- Add Vitest unit/HTTP tests in `dummy_app/src/analytics.test.ts`.

### Non-Goals

- Creating/redirecting/deleting short links (owned by parallel sibling `linkpulse-shortener-api`).
- Rate limiting (owned by Wave 3 `linkpulse-rate-limit`).

## Capabilities

### New Capabilities

- `linkpulse-analytics-api`: HTTP endpoints for per-link click statistics and top-links ranking in the LinkPulse web service.

### Modified Capabilities

*(None.)*

## Impact

- **Files & Packages:** Adds `dummy_app/src/analytics.ts` and `dummy_app/src/analytics.test.ts`. Updates `dummy_app/src/server.ts` and `dummy_app/src/index.ts`.
- **Dependencies:** Depends on `linkpulse-core` (`contract` mode — unblocks once `linkpulse-core`'s Spec PR merges, with mandatory reconciliation after `linkpulse-core` archives on `main`).
- **Shared Surfaces:** `dummy_app/src/server.ts`, `dummy_app/src/index.ts`.
