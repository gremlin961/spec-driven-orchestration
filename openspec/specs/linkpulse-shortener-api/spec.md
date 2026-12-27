# linkpulse-shortener-api Specification

## Purpose
Defines the HTTP API endpoints for creating, listing, resolving (`302` redirect with click recording), and deleting shortened links in the LinkPulse web service.

## Requirements

### Requirement: Create short link endpoint (`POST /api/links`)
The shortener API SHALL validate incoming URLs and optional custom codes, persist new links in `LinkStore`, and return structured HTTP responses for success and validation/conflict errors.

#### Scenario: Create link with auto-generated code
- **WHEN** a client sends `POST /api/links` with `{ "url": "https://example.com/docs" }`
- **THEN** the server responds with HTTP `201` and a `LinkRecord` containing a 6-character alphanumeric `code`, the original `url`, and an ISO-8601 `createdAt` timestamp

#### Scenario: Create link with valid custom code and reject duplicates
- **WHEN** a client sends `POST /api/links` with `{ "url": "https://example.com", "customCode": "docs-v1" }` twice
- **THEN** the first request returns HTTP `201` with `code: "docs-v1"` and the second returns HTTP `409` with `{ "error": "Code 'docs-v1' already exists" }`

#### Scenario: Invalid URL scheme or custom code is rejected
- **WHEN** a client sends `POST /api/links` with a non-HTTP(S) URL (such as `javascript:alert(1)`) or an invalid `customCode`
- **THEN** the server responds with HTTP `400` and a JSON `{ "error": "..." }` message

### Requirement: List, redirect, and delete endpoints
The shortener API SHALL expose `GET /api/links`, `GET /r/:code` (recording a `ClickEvent`), and `DELETE /api/links/:code`.

#### Scenario: Redirect resolves target URL and records click event
- **WHEN** a client sends `GET /r/docs-v1` with `Referer: https://news.ycombinator.com` and `User-Agent: LinkPulseTest/1.0`
- **THEN** the server responds with HTTP `302`, header `Location: https://example.com`, and records a `ClickEvent` in `AnalyticsStore` with `code: "docs-v1"`, `referrer: "https://news.ycombinator.com"`, and `userAgent: "LinkPulseTest/1.0"`

#### Scenario: Missing short code returns 404 on redirect and delete
- **WHEN** a client sends `GET /r/missing` or `DELETE /api/links/missing`
- **THEN** the server responds with HTTP `404` and `{ "error": "Link not found" }`

#### Scenario: Deleting an existing link removes it from list and redirect
- **WHEN** a client sends `DELETE /api/links/docs-v1` for an existing link
- **THEN** the server responds with HTTP `204` and subsequent `GET /r/docs-v1` returns `404`
