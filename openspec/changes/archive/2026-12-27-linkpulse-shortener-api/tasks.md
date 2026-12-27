## 1. Shortener Route Implementation

- [x] 1.1 Implement `createShortenerRoutes` in `dummy_app/src/shortener.ts` covering `POST /api/links`, `GET /api/links`, `GET /r/:code` (with `AnalyticsStore.recordClick`), and `DELETE /api/links/:code`, and verify URL/custom-code validation and error codes
- [x] 1.2 Add unit and HTTP tests in `dummy_app/src/shortener.test.ts` covering creation, auto-generated codes, custom codes, duplicates (`409`), invalid URLs (`400`), `302` redirect + click capture, listing, and deletion (`204`/`404`)

## 2. Reconciliation & Archive

- [x] 2.1 Wait until `linkpulse-core` is archived on `main`, sync via `git fetch origin && git merge origin/main` (never rebase pushed Draft PR), wire `createShortenerRoutes` into `dummy_app/src/server.ts` and `dummy_app/src/index.ts`, and refresh `upstream_contracts` hashes in the PR trailer
- [x] 2.2 Run `pnpm verify`, `pnpm sdo check linkpulse-shortener-api`, and `openspec validate --all --strict` before and after archiving `linkpulse-shortener-api`
