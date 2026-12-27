## Why

Before LinkPulse is production-ready, it needs request rate limiting to protect API and redirect endpoints from abuse, plus end-to-end HTTP integration tests verifying the full workflow across link creation, redirection, click analytics, and rate-limit enforcement.

## What Changes

- Implement fixed-window per-client rate-limiting middleware `createRateLimitMiddleware(options)` in `dummy_app/src/rate-limit.ts`:
  - Tracks per-client request counts keyed by `X-Forwarded-For` (first hop) or `req.socket.remoteAddress`, using an injectable `now` clock.
  - Skips `GET /health` so liveness probes are never throttled.
  - Sets `X-RateLimit-Limit` and `X-RateLimit-Remaining` headers on allowed responses.
  - Short-circuits with HTTP `429`, `Retry-After` header (whole seconds >= 1), and `{ "error": "Rate limit exceeded" }` when the window quota is exhausted.
- Wire `createRateLimitMiddleware` into `createDefaultServer` in `dummy_app/src/server.ts` (configurable via optional `rateLimit` options, sensible default e.g. `60` req / `60_000` ms) and export from `dummy_app/src/index.ts`.
- Add full end-to-end HTTP integration tests in `dummy_app/src/integration.test.ts` exercising `GET /health`, `POST /api/links`, `GET /r/:code`, `GET /api/links/:code/stats`, `GET /api/analytics/top`, `DELETE /api/links/:code`, and `429` rate limiting on an ephemeral port.

### Non-Goals

- Distributed Redis rate limiting or authentication/API keys.

## Capabilities

### New Capabilities

- `linkpulse-rate-limit`: Fixed-window per-client HTTP rate-limiting middleware and end-to-end LinkPulse HTTP integration suite.

### Modified Capabilities

*(None.)*

## Impact

- **Files & Packages:** Adds `dummy_app/src/rate-limit.ts`, `dummy_app/src/rate-limit.test.ts`, and `dummy_app/src/integration.test.ts`. Updates `dummy_app/src/server.ts` and `dummy_app/src/index.ts`.
- **Dependencies:** Depends on `linkpulse-shortener-api` (`hard`) and `linkpulse-analytics-api` (`hard`) so integration tests run against both landed API modules.
- **Shared Surfaces:** `dummy_app/src/server.ts`, `dummy_app/src/index.ts`.
