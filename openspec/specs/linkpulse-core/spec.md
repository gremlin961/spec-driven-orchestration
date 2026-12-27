# linkpulse-core Specification

## Purpose
Defines the core domain types, in-memory link and click-analytics stores, and pluggable HTTP router/server foundation with `GET /health` for the LinkPulse web service in `dummy_app/`.

## Requirements

### Requirement: In-memory link and analytics stores
The LinkPulse core library SHALL provide deterministic `InMemoryLinkStore` and `InMemoryAnalyticsStore` implementations supporting CRUD operations on links and click event recording/querying.

#### Scenario: Creating, retrieving, listing, and deleting a link
- **WHEN** a link is created in `InMemoryLinkStore` with a unique `code` and target `url`
- **THEN** `getByCode(code)` returns the stored `LinkRecord`, `list()` includes it ordered by creation timestamp then code, attempting to create a duplicate `code` throws a `DuplicateCodeError`, and `delete(code)` removes it and returns `true` (`false` if absent)

#### Scenario: Recording and querying click events
- **WHEN** `InMemoryAnalyticsStore.recordClick(event)` records click events for a link `code`
- **THEN** `getClicksForCode(code)` returns all recorded `ClickEvent` entries in chronological order and `getAllClickCounts()` returns a map of link codes to total click counts

### Requirement: Pluggable HTTP server with health endpoint
`createLinkPulseServer` SHALL build a `node:http` server supporting path parameter routing (`:param`), JSON body parsing, ordered middleware execution, and a built-in `GET /health` endpoint.

#### Scenario: Health check returns 200 OK JSON
- **WHEN** an HTTP client sends `GET /health` to a running LinkPulse server
- **THEN** the server responds with HTTP `200`, `Content-Type: application/json`, and `{ "status": "ok", "service": "linkpulse" }`

#### Scenario: Unmatched routes return 404 JSON
- **WHEN** an HTTP client requests an unregistered method or path
- **THEN** the server responds with HTTP `404` and `{ "error": "Not found" }`

#### Scenario: Middleware can inspect, annotate headers, or short-circuit requests
- **WHEN** a middleware is registered in `createLinkPulseServer({ middlewares })`
- **THEN** middlewares execute in registration order before route handlers, can attach response headers, and can short-circuit execution without invoking downstream handlers
