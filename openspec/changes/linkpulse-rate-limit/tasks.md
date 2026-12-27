## 1. Rate-Limiting Middleware

- [ ] 1.1 Implement `createRateLimitMiddleware` in `dummy_app/src/rate-limit.ts` with per-client fixed-window tracking, `X-RateLimit-Limit`/`X-RateLimit-Remaining`/`Retry-After` headers, `429` JSON response, and `GET /health` exemption
- [ ] 1.2 Add unit tests in `dummy_app/src/rate-limit.test.ts` verifying quota decrement, `429` enforcement, window reset via injectable clock, client isolation via `X-Forwarded-For`, and `/health` exemption

## 2. Default Server Wiring & End-to-End Integration Suite

- [ ] 2.1 Wire `createRateLimitMiddleware` into `createDefaultServer` in `dummy_app/src/server.ts` (with optional `rateLimit?: RateLimitOptions | false`) and export from `dummy_app/src/index.ts`
- [ ] 2.2 Add end-to-end HTTP integration tests in `dummy_app/src/integration.test.ts` exercising `/health`, `POST /api/links`, `GET /r/:code`, `GET /api/links/:code/stats`, `GET /api/analytics/top`, `DELETE /api/links/:code`, and `429` rate limiting on ephemeral port `0`

## 3. Verification & Archive

- [ ] 3.1 Run `pnpm verify`, `pnpm sdo check linkpulse-rate-limit`, `openspec validate --all --strict`, and `openspec validate --archived --strict` before and after archiving `linkpulse-rate-limit`
