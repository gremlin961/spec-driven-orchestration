## Why

`docs/architecture.md` specifies a thin, stateless MCP wrapper (`@sdo/mcp`) over the same core SDO libraries so MCP-capable agent harnesses, IDEs, and persistent background bots can query portfolio state, check conflicts, read handoff briefs, and perform safe claim checks natively as structured MCP tools without shelling out to CLI commands. Shipping `@sdo/mcp` completes the Layer 3 adapter architecture with zero daemon or local database.

## What Changes

- Add workspace package `packages/mcp/` (`@sdo/mcp`, binary `sdo-mcp`) depending on `@sdo/core`, `@sdo/forge`, `@sdo/conflicts`, `@sdo/cli`, and `zod` (zero extra third-party MCP server framework dependencies).
- Implement a clean, spec-compliant stateless JSON-RPC 2.0 stdio MCP server (`protocol.ts`, `tools.ts`, `server.ts`, `bin.ts`) handling `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call` over newline-delimited JSON stdio streams.
- Expose 7 structured MCP tools mirroring the `sdo` CLI 1-to-1:
  - `sdo_graph` (`{ cwd?, mermaid?, offline? }`)
  - `sdo_status` (`{ cwd?, portfolio?, staleAfter?, offline? }`)
  - `sdo_ready` (`{ cwd?, includeStale?, offline? }`)
  - `sdo_conflicts` (`{ cwd?, change?, offline? }`)
  - `sdo_check` (`{ cwd?, change?, ci?, offline? }`)
  - `sdo_brief` (`{ cwd?, change, offline? }`)
  - `sdo_claim` (`{ cwd?, change, harness?, agent?, dryRun? }` — **defaults `dryRun: true`** so live remote branch pushes and Draft PR creation require explicit `dryRun: false`)
- Add root `"sdo-mcp"` convenience script in `package.json` and document MCP client setup in `README.md`.
- Add comprehensive Vitest unit tests covering JSON-RPC protocol negotiation, `tools/list` JSON schemas, all 7 `tools/call` handlers (including `sdo_claim` default `dryRun: true` safety and structured error payloads), and stdio stream round-trips.

### Non-Goals

- Running a persistent background HTTP/SSE daemon or caching portfolio state in memory between tool calls (every tool call derives fresh state statelessly).
- Modifying `@sdo/core`, `@sdo/forge`, `@sdo/conflicts`, `@sdo/cli`, or any `skills/*/SKILL.md` files (zero overlap with parallel sibling `sdo-orchestration-skills`).
- Adding destructive lease-stealing or PR-merging MCP tools.

## Capabilities

### New Capabilities

- `sdo-mcp`: Stateless stdio MCP server (`@sdo/mcp`, `sdo-mcp`) exposing the seven SDO operations as structured MCP tools with `dryRun: true` default safety on `sdo_claim`.

### Modified Capabilities

*(None.)*

## Impact

- **Files & Packages:** Adds `packages/mcp/` (`@sdo/mcp`). Updates root `package.json` (`"sdo-mcp"` script), `pnpm-lock.yaml`, `README.md`, `STATE.md`, `JOURNAL.md`.
- **Dependencies:** Depends on `sdo-cli-and-execute-skill` (`hard`, archived on `main`).
- **Shared Surfaces:** `package.json`, `pnpm-lock.yaml`, `README.md`, `STATE.md`, `JOURNAL.md`.
