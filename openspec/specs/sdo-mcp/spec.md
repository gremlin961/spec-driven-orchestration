# sdo-mcp Specification

## Purpose
Defines the thin, stateless Model Context Protocol (MCP) stdio server (`packages/mcp/`, `@sdo/mcp`, binary `sdo-mcp`) wrapping SDO's core libraries and CLI operations for MCP-enabled agent harnesses and orchestrators.

## Requirements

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

### Requirement: Safe-by-default `sdo_claim` MCP guardrail
`sdo_claim` SHALL default `dryRun` to `true` so agents invoking MCP tools cannot push remote lease branches or open Draft PRs accidentally without explicitly opting into mutation.

#### Scenario: Calling `sdo_claim` without `dryRun` performs a dry-run validation only
- **WHEN** a client calls `sdo_claim` with `{ change: "example-change" }` (omitting `dryRun`)
- **THEN** the server executes `sdo claim example-change --dry-run --json`, performs zero Git pushes or PR mutations, and returns the dry-run receipt with `dryRun: true`

#### Scenario: Calling `sdo_claim` with explicit `dryRun: false` performs live atomic claim
- **WHEN** a client calls `sdo_claim` with `{ change: "example-change", harness: "mcp-agent", agent: "bot-1", dryRun: false }`
- **THEN** the server delegates to live `sdo claim` atomic lease acquisition and returns the lease receipt (or `isError: true` if offline, not ready, or already claimed)

### Requirement: Safe-by-default `sdo_takeover` MCP guardrail
`sdo_takeover` SHALL default `dryRun` to `true` so agents invoking MCP tools cannot reclaim, resume, or reset another actor's lease branch or PR accidentally without explicit operator-authorized opt-in (`dryRun: false`).

#### Scenario: Calling `sdo_takeover` without `dryRun` performs a dry-run validation only
- **WHEN** a client calls `sdo_takeover` with `{ change: "example-change" }` (omitting `dryRun`)
- **THEN** the server executes `sdo takeover example-change --dry-run --json`, performs zero Git pushes or PR mutations, and returns the takeover dry-run receipt with `dryRun: true`

#### Scenario: Calling `sdo_takeover` with explicit `dryRun: false` delegates to live CAS takeover
- **WHEN** a client calls `sdo_takeover` with `{ change: "example-change", mode: "resume", harness: "mcp-agent", agent: "bot-2", dryRun: false }`
- **THEN** the server delegates to live `sdo takeover` and returns the structured takeover receipt (or `isError: true` if offline, active without `force: true`, or CAS-mismatched)

### Requirement: Safe-by-default `sdo_init` MCP guardrail
`sdo_init` SHALL default `dryRun` to `true` so agents invoking MCP tools cannot scaffold or modify repository files accidentally without explicitly opting into writes (`dryRun: false`).

#### Scenario: Calling `sdo_init` without `dryRun` performs a dry-run preview only
- **WHEN** a client calls `sdo_init` with `{}` or `{ cwd: "/path/to/repo" }` (omitting `dryRun`)
- **THEN** the server executes `sdo init --dry-run --json`, performs zero filesystem writes, and returns the structured `InitPayload` preview with `dryRun: true`

#### Scenario: Calling `sdo_init` with explicit `dryRun: false` delegates to live `sdo init`
- **WHEN** a client calls `sdo_init` with `{ cwd: "/path/to/repo", skillsDir: ".agents/skills", verifyCmd: "npm test", dryRun: false }`
- **THEN** the server delegates to live `sdo init --skills-dir .agents/skills --verify-cmd "npm test" --json` and returns the structured `InitPayload` (or `isError: true` if the target directory is not a Git repository or arguments are invalid)
