# linkpulse-analytics-api Specification

## Purpose
Defines the HTTP API endpoints for querying per-link click statistics (total clicks, unique referrers, daily UTC buckets) and top-performing links in the LinkPulse web service.

## Requirements

### Requirement: Per-link statistics endpoint (`GET /api/links/:code/stats`)
The analytics API SHALL aggregate recorded `ClickEvent` entries for an existing link and return deterministic `LinkStats` JSON.

#### Scenario: Returns click totals, unique referrers, and UTC daily buckets
- **WHEN** a client requests `GET /api/links/docs-v1/stats` for a link with 3 recorded clicks across 2 distinct non-empty referrers and 2 UTC dates (`2026-12-26` and `2026-12-27`)
- **THEN** the server responds with HTTP `200` and `{ "code": "docs-v1", "url": "...", "totalClicks": 3, "uniqueReferrers": 2, "clicksByDay": { "2026-12-26": 1, "2026-12-27": 2 } }`

#### Scenario: Returns zeroed stats for an existing link with no clicks and 404 for unknown codes
- **WHEN** a client requests `GET /api/links/unused/stats` for an existing link with zero clicks
- **THEN** the server responds with HTTP `200`, `totalClicks: 0`, `uniqueReferrers: 0`, and `clicksByDay: {}`
- **AND** requesting stats for a non-existent code returns HTTP `404` with `{ "error": "Link not found" }`

### Requirement: Top links leaderboard endpoint (`GET /api/analytics/top`)
The analytics API SHALL return links ranked descending by total click count with deterministic tie-breaking and validated `limit` query parameter.

#### Scenario: Ranks links by click count descending and tie-breaks lexicographically by code
- **WHEN** links `beta` (5 clicks), `alpha` (5 clicks), and `gamma` (2 clicks) exist and a client requests `GET /api/analytics/top?limit=2`
- **THEN** the server responds with HTTP `200` and `{ "items": [ { "code": "alpha", "totalClicks": 5, ... }, { "code": "beta", "totalClicks": 5, ... } ] }`

#### Scenario: Rejects invalid limit parameter with 400
- **WHEN** a client requests `GET /api/analytics/top?limit=0` or `GET /api/analytics/top?limit=abc` or `GET /api/analytics/top?limit=101`
- **THEN** the server responds with HTTP `400` and `{ "error": "Query parameter 'limit' must be an integer between 1 and 100" }`
