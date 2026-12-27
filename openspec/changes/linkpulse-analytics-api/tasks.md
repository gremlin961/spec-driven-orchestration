## 1. Analytics Route Implementation

- [ ] 1.1 Implement `createAnalyticsRoutes` in `dummy_app/src/analytics.ts` covering `GET /api/links/:code/stats` and `GET /api/analytics/top` (with `limit` validation `1..100`, UTC day bucketing, unique non-empty referrers, and deterministic tie-breaking)
- [ ] 1.2 Add unit and HTTP tests in `dummy_app/src/analytics.test.ts` covering stats aggregation, zero clicks, `404` unknown code, top-links ordering/tie-breaking, and `400` invalid `limit`

## 2. Reconciliation & Archive

- [ ] 2.1 Wait until `linkpulse-core` is archived on `main`, sync via `git fetch origin && git merge origin/main` (never rebase pushed Draft PR), wire `createAnalyticsRoutes` into `dummy_app/src/server.ts` and `dummy_app/src/index.ts`, and refresh `upstream_contracts` hashes in the PR trailer
- [ ] 2.2 Run `pnpm verify`, `pnpm sdo check linkpulse-analytics-api`, and `openspec validate --all --strict` before and after archiving `linkpulse-analytics-api`
