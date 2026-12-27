## 1. `@sdo/mcp` Package Scaffold

- [x] 1.1 Scaffold `packages/mcp/` (`package.json` with `"bin": { "sdo-mcp": "./dist/bin.js" }`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`) depending on `@sdo/cli`, `@sdo/core`, `@sdo/forge`, `@sdo/conflicts` (`workspace:*`), and `zod`, add root `"sdo-mcp"` script in `package.json`, and verify `pnpm install && pnpm --filter @sdo/mcp typecheck` succeeds

## 2. MCP Tool Definitions & Handlers

- [x] 2.1 Implement `packages/mcp/src/tools.ts` defining `SDO_MCP_TOOLS` (all 7 JSON Schemas) and Zod-validated dispatchers invoking `runCli` in-process with `dryRun: true` default on `sdo_claim`, structured JSON `content` + `structuredContent`, and `isError: true` on non-zero exit codes, and verify unit tests cover all 7 tools, validation errors, offline mode, and `sdo_claim` dry-run default vs. explicit `dryRun: false`

## 3. JSON-RPC 2.0 Stdio Protocol & Binary Entrypoint

- [x] 3.1 Implement `packages/mcp/src/protocol.ts` (`createSdoMcpServer`, `startStdioServer`) handling `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`, chunked newline buffering, and `-32700`/`-32601`/`-32602` JSON-RPC errors, and verify unit tests over `PassThrough` streams cover handshake, chunked input, notifications, errors, and tool calls
- [x] 3.2 Export the locked `@sdo/mcp` surface from `packages/mcp/src/index.ts`, add executable `packages/mcp/src/bin.ts` (`#!/usr/bin/env node`), verify `packages/mcp/dist/index.d.ts` matches `design.md#interface-contracts`, and smoke-test an `initialize` + `tools/list` stdio round-trip via `pnpm sdo-mcp`

## 4. Docs, End-to-End Verification & Archive

- [x] 4.1 Update `README.md`, `STATE.md`, and `JOURNAL.md` with `@sdo/mcp` setup/usage and roadmap completion status
- [x] 4.2 Run `rm -rf packages/*/dist && pnpm verify`, `pnpm sdo check --offline`, `openspec schema validate sdo`, `openspec validate --all --strict`, and `openspec validate --archived --strict` before and after archiving `sdo-mcp-server`, confirming zero failures
