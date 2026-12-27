# linkpulse-rate-limit Specification

## Purpose
Defines fixed-window per-client HTTP rate-limiting middleware and full end-to-end HTTP integration coverage across the LinkPulse shortener, analytics, and health endpoints.

## Requirements

### Requirement: Per-client fixed-window rate-limiting middleware
`createRateLimitMiddleware` SHALL enforce per-client request quotas per time window, expose standard rate-limit headers, exempt `GET /health`, and reject excess traffic with HTTP `429`.

#### Scenario: Allowed requests decrement X-RateLimit-Remaining and excess requests return 429
- **WHEN** `createRateLimitMiddleware({ maxRequests: 2, windowMs: 60000 })` handles 3 requests from the same client within one window
- **THEN** the first two succeed with `X-RateLimit-Limit: 2` and `X-RateLimit-Remaining: 1` then `0`
- **AND** the third is short-circuited with HTTP `429`, `Retry-After` >= `1`, `X-RateLimit-Remaining: 0`, and `{ "error": "Rate limit exceeded" }`

#### Scenario: Window expiration resets quota and health checks are exempt
- **WHEN** the injectable `now` clock advances past `windowMs`
- **THEN** the client's quota resets to `maxRequests`
- **AND** `GET /health` requests never consume quota and never receive `429`

### Requirement: End-to-end LinkPulse HTTP integration flow
The default LinkPulse server (`createDefaultServer`) SHALL wire shortener routes, analytics routes, health check, and rate-limiting middleware together cleanly.

#### Scenario: Full link lifecycle from creation through redirect, analytics, and throttling
- **WHEN** an HTTP client creates a link via `POST /api/links`, follows `GET /r/:code` with a `Referer` header, queries `GET /api/links/:code/stats` and `GET /api/analytics/top`, and exceeds the configured rate limit
- **THEN** every endpoint returns the specified status codes and payloads and rate-limiting returns `429` once the quota is exhausted
