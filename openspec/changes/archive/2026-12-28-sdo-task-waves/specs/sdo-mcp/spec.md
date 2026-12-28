## MODIFIED Requirements

### Requirement: Stateless JSON-RPC 2.0 MCP stdio protocol handling
The `@sdo/mcp` server SHALL implement stateless MCP over newline-delimited JSON-RPC 2.0 stdio streams supporting `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call` without maintaining mutable portfolio caches between requests.

#### Scenario: Client completes MCP initialize handshake and lists tools
- **WHEN** an MCP client sends JSON-RPC requests for `initialize`, `notifications/initialized`, and `tools/list`
- **THEN** the server responds to `initialize` with `protocolVersion`, `serverInfo` (`name: "@sdo/mcp"`), and `capabilities: { tools: {} }`, sends no response to the `notifications/initialized` notification, and returns all 10 SDO tool definitions with valid JSON Schema `inputSchema` objects for `tools/list`

#### Scenario: Unknown method or malformed JSON returns standard JSON-RPC error
- **WHEN** the server receives malformed JSON or an unsupported JSON-RPC method name
- **THEN** it returns a JSON-RPC error response with code `-32700` (Parse error) or `-32601` (Method not found) and keeps the stdio stream alive for subsequent requests

### Requirement: Structured SDO MCP tools matching CLI semantics
The `@sdo/mcp` server SHALL expose `sdo_graph`, `sdo_status`, `sdo_ready`, `sdo_conflicts`, `sdo_check`, `sdo_brief`, `sdo_tasks`, `sdo_claim`, `sdo_takeover`, and `sdo_init` delegating to the same stateless core/CLI pipeline and returning deterministic JSON payloads.

#### Scenario: Read tools return structured JSON content and preserve offline degradation
- **WHEN** a client calls `sdo_status`, `sdo_graph`, `sdo_ready`, `sdo_conflicts`, `sdo_check`, `sdo_brief`, or `sdo_tasks` with `offline: true` (or when forge access is unavailable)
- **THEN** the tool returns MCP `content` containing serialized JSON (and `structuredContent` matching the parsed object) with `forgeAvailable: false` where applicable and never fabricates `ready_to_claim` status

#### Scenario: `sdo_tasks` supports wave planning and `--check-scope` verification
- **WHEN** a client calls `sdo_tasks` with `{ change: "example-change" }` or `{ change: "example-change", checkScope: "1.1", base: "origin/main" }`
- **THEN** the server delegates to `sdo tasks example-change [--check-scope 1.1] [--base origin/main] --json` and returns structured JSON (`isError: true` when wave validation or scope verification fails)

#### Scenario: `sdo_check` and `sdo_conflicts` surface gate failures cleanly
- **WHEN** `sdo_check` or `sdo_conflicts` encounters error-severity findings or failed validation gates
- **THEN** the tool returns the full JSON diagnostic payload with `isError: true` so MCP clients can distinguish failing gates from clean passes while still inspecting structured findings
