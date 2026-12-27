## Context

See [proposal.md](proposal.md) and [docs/architecture.md](../../../docs/architecture.md) Layer 3. Wave 3 (`sdo-cli-and-execute-skill`) delivered `packages/cli/` with the programmatic `runCli(argv, deps)` entrypoint and `loadRepoPortfolio`. This change adds `packages/mcp/` (`@sdo/mcp`, binary `sdo-mcp`) as a zero-daemon, stateless MCP adapter over `@sdo/cli`.

## Goals / Non-Goals

**Goals:**
- Expose all 7 SDO operations as first-class MCP tools with crisp JSON Schema inputs and deterministic JSON outputs.
- Keep `packages/mcp/` lightweight and dependency-free beyond workspace packages (`@sdo/cli`, `@sdo/core`, `@sdo/forge`, `@sdo/conflicts`) and `zod` (already in the workspace), avoiding third-party MCP SDK peer-dependency bloat.
- Support full in-memory unit testing of both `handleJsonRpcMessage` and `startStdioServer` over Node `PassThrough` streams.

**Non-Goals:**
- HTTP/SSE transport, authentication servers, or stateful background watchers.
- Exposing destructive git/PR actions (`merge`, `delete-branch`, `close-pr`).

## Decisions

1. **Zero-extra-dependency MCP JSON-RPC 2.0 stdio implementation:**
   - *Decision:* Implement MCP protocol framing (`initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`) directly in `packages/mcp/src/protocol.ts` using newline-delimited JSON over `Readable`/`Writable` streams, echoing the client's `protocolVersion` when supported (default `"2025-03-26"`, supporting `"2024-11-05"` and `"2025-03-26"`).
   - *Rationale:* Zero new external packages, zero `zod` version conflicts, instant startup, trivial stream-level unit tests.
2. **Delegate tool execution directly to `@sdo/cli`'s `runCli` in-process:**
   - *Decision:* Each MCP tool validates arguments via `zod`, constructs the corresponding `argv` (always passing `--json`, except `sdo_graph` with `mermaid: true` which passes `--mermaid`), and invokes `runCli(argv, { cwd, runner, adapterFactory, now, stdout, stderr })` in-process!
   - *Rationale:* Guarantees 100% behavioral parity between the `sdo` CLI and `sdo-mcp` with zero duplicated business logic and full testability via injected `CliDependencies`.
3. **Safe-by-default `dryRun: true` on `sdo_claim`:**
   - *Decision:* Default `dryRun` to `true` in `sdo_claim`'s Zod input schema and document it prominently in the tool description.
   - *Rationale:* Prevents exploratory or autonomous MCP agents from accidentally pushing `sdo/impl/*` branches or creating Draft PRs without explicit opt-in (`dryRun: false`).
4. **Never write logs to `stdout`:**
   - *Decision:* All non-protocol diagnostics go strictly to `stderr`; `stdout` is reserved exclusively for newline-delimited JSON-RPC 2.0 messages.

## Interface Contracts

> **Locked Seam Contract for `@sdo/mcp` (`packages/mcp/`).**

```ts
import type { Readable, Writable } from "node:stream";
import type { CliDependencies } from "@sdo/cli";

export const SUPPORTED_MCP_PROTOCOL_VERSIONS = [
  "2025-03-26",
  "2024-11-05",
] as const;

export type SdoMcpToolName =
  | "sdo_graph"
  | "sdo_status"
  | "sdo_ready"
  | "sdo_conflicts"
  | "sdo_check"
  | "sdo_brief"
  | "sdo_claim";

export interface McpToolDefinition {
  name: SdoMcpToolName;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolCallResult {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: unknown;
  isError?: boolean;
}

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface SdoMcpServerOptions {
  defaultCwd?: string;
  cliDeps?: Omit<CliDependencies, "stdout" | "stderr" | "cwd">;
}

export interface SdoMcpServer {
  readonly name: string;
  readonly version: string;
  listTools(): McpToolDefinition[];
  callTool(
    name: string,
    args?: Record<string, unknown>,
  ): Promise<McpToolCallResult>;
  handleMessage(rawLine: string): Promise<JsonRpcResponse | null>;
}

export const SDO_MCP_TOOLS: readonly McpToolDefinition[];

export function createSdoMcpServer(
  options?: SdoMcpServerOptions,
): SdoMcpServer;

export function startStdioServer(
  server: SdoMcpServer,
  input?: Readable,
  output?: Writable,
): Promise<void>;
```

## Risks / Trade-offs

- **Risk:** Large JSON-RPC lines split across multiple `data` chunks on stdin. → **Mitigation:** Buffer chunks in `startStdioServer` and split on `\n` (trimming optional `\r`), processing remaining buffered line on stream `end` and serializing message handling cleanly in order.
- **Risk:** Workspace build order when `@sdo/mcp` imports `@sdo/cli`. → **Mitigation:** Pre-build upstream workspace packages or configure `tsconfig.json` `paths` + Vitest aliases (matching `packages/forge/` and `packages/cli/`) so `rm -rf packages/*/dist && pnpm verify` passes from a clean checkout.
