## Why

LinkPulse needs core URL shortening and redirect HTTP endpoints so clients can create short links (auto-generated or custom aliases), list and delete links, and resolve short codes via HTTP `302` redirects while recording click events for analytics.

## What Changes

- Implement `createShortenerRoutes(linkStore, analyticsStore, options?)` in `dummy_app/src/shortener.ts` exposing:
  - `POST /api/links` — validates `url` (`http:`/`https:`) and optional `customCode` (`^[a-zA-Z0-9_-]{3,32}$`), generates a 6-character alphanumeric code when omitted, stores the link, and returns `201` with `LinkRecord` (`400` on invalid payload, `409` on duplicate code).
  - `GET /api/links` — returns `200` `{ links: LinkRecord[] }`.
  - `GET /r/:code` — returns `302` with `Location: <url>`, records a `ClickEvent` (capturing `Referer` and `User-Agent` headers) into `analyticsStore`, or returns `404` when absent.
  - `DELETE /api/links/:code` — deletes the link and returns `204` (`404` when absent).
- Wire `createShortenerRoutes` into `createDefaultServer` in `dummy_app/src/server.ts` and export from `dummy_app/src/index.ts`.
- Add Vitest unit/HTTP tests in `dummy_app/src/shortener.test.ts`.

### Non-Goals

- Click aggregation or top-links reporting endpoints (owned by parallel sibling `linkpulse-analytics-api`).
- Rate-limiting middleware (owned by Wave 3 `linkpulse-rate-limit`).

## Capabilities

### New Capabilities

- `linkpulse-shortener-api`: HTTP endpoints for creating, listing, redirecting (with click capture), and deleting shortened links in LinkPulse.

### Modified Capabilities

*(None.)*

## Impact

- **Files & Packages:** Adds `dummy_app/src/shortener.ts` and `dummy_app/src/shortener.test.ts`. Updates `dummy_app/src/server.ts` and `dummy_app/src/index.ts`.
- **Dependencies:** Depends on `linkpulse-core` (`contract` mode — unblocks as soon as `linkpulse-core`'s Spec PR merges, with mandatory reconciliation once `linkpulse-core`'s Impl PR archives on `main`).
- **Shared Surfaces:** `dummy_app/src/server.ts`, `dummy_app/src/index.ts`.
