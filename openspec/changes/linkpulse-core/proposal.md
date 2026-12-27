## Why

We are building **LinkPulse**, a lightweight TypeScript HTTP URL shortener and click-analytics web service in `dummy_app/`. Establishing the workspace package, domain types, in-memory storage interfaces, and pluggable HTTP router/server foundation first locks the contracts so the shortener and analytics API endpoints can be built in parallel without interface drift.

## What Changes

- Scaffold `dummy_app/` as a workspace package (`@linkpulse/app`) and register `"dummy_app"` in `pnpm-workspace.yaml` so root `pnpm verify` builds and tests it automatically.
- Define core domain models (`LinkRecord`, `CreateLinkInput`, `ClickEvent`, `LinkStats`, `TopLinkEntry`) and storage interfaces (`LinkStore`, `AnalyticsStore`) in `dummy_app/src/types.ts`.
- Implement `InMemoryLinkStore` and `InMemoryAnalyticsStore` in `dummy_app/src/store.ts`.
- Implement a lightweight `node:http` router and server factory (`createLinkPulseServer`, `createDefaultServer`, `sendJson`) in `dummy_app/src/server.ts` with a built-in `GET /health` endpoint, pluggable route registration, and middleware pipeline support.
- Export the core public surface from `dummy_app/src/index.ts` and add unit tests covering stores, routing, path params, error handling, and `GET /health`.

### Non-Goals

- Short-link CRUD and redirect endpoints (`POST /api/links`, `GET /r/:code`, etc. — owned by `linkpulse-shortener-api`).
- Analytics reporting endpoints (`GET /api/links/:code/stats`, `GET /api/analytics/top` — owned by `linkpulse-analytics-api`).
- Rate-limiting middleware and full end-to-end integration tests (owned by `linkpulse-rate-limit`).

## Capabilities

### New Capabilities

- `linkpulse-core`: Core domain models, in-memory link and click-analytics stores, and pluggable `node:http` server/router with `GET /health` for the LinkPulse web service in `dummy_app/`.

### Modified Capabilities

*(None.)*

## Impact

- **Files & Packages:** Adds `dummy_app/` (`package.json`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `src/types.ts`, `src/store.ts`, `src/server.ts`, `src/index.ts`, tests). Updates `pnpm-workspace.yaml`.
- **Dependencies:** None (Wave 1 foundation). Unblocks `linkpulse-shortener-api` (`contract`) and `linkpulse-analytics-api` (`contract`) once this Spec PR merges.
- **Shared Surfaces:** `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `dummy_app/src/server.ts`.
