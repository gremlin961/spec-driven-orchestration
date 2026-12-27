## Context

See [proposal.md](proposal.md) for motivation and [docs/architecture.md](../../../docs/architecture.md) for the full SDO v0 protocol. This change is Wave 1 of the v0 wedge: it creates the custom `sdo` OpenSpec schema and scaffolds the stateless `@sdo/core` TypeScript package (`pnpm` workspace, Node v24+). Wave 2 changes (`github-forge-adapter` and `delta-conflict-checker`) depend on this change in `contract` mode, so the exported types and function signatures below form the locked seam contract.

## Goals / Non-Goals

**Goals:**
- Ship a stock-OpenSpec-valid `openspec/schemas/sdo/` workflow schema and switch `openspec/config.yaml` default schema to `sdo`.
- Establish a clean, fast `pnpm` TypeScript workspace with ESM output (`NodeNext`), strict TypeScript checking, unit testing (`vitest`), and a root `pnpm verify` command.
- Keep `@sdo/core` 100% pure/stateless (no child-process calls, no network I/O, no filesystem side effects in core domain functions) so downstream adapters and conflict checkers can compose it deterministically.

**Non-Goals:**
- Executing `git` or `gh` subprocesses (owned by `github-forge-adapter`).
- Scanning filesystem trees or GitHub PR diffs (owned by `delta-conflict-checker` and `github-forge-adapter`).
- Implementing CLI argument parsing or skills (owned by `sdo-cli-and-execute-skill`).

## Decisions

1. **Workspace layout (`pnpm` monorepo with `packages/core`):**
   - *Decision:* Use `pnpm-workspace.yaml` with `packages/*`, placing `@sdo/core` at `packages/core/`.
   - *Rationale:* Wave 2/3 can cleanly add `packages/cli` (and future `packages/mcp`) without restructuring imports or build configs.
   - *Alternative considered:* Single flat package. Rejected because keeping `@sdo/core` cleanly separable from CLI/MCP entrypoints enforces zero-I/O domain purity.

2. **YAML & schema validation (`yaml` + `zod`):**
   - *Decision:* Parse YAML with the `yaml` package and validate with `zod` v3/v4, mapping `ZodError` issues into stable `SdoDiagnostic` records.
   - *Rationale:* Zero native bindings, strict TypeScript inference, crisp field-level path diagnostics.

3. **Pure domain functions in `@sdo/core`:**
   - *Decision:* `parseCoordinationManifest`, `resolveDependencyGraph`, `extractInterfaceContracts`, and `computeContractHash` accept in-memory strings/objects rather than reading disk directly.
   - *Rationale:* Allows the exact same functions to operate on files read from `origin/main`, open Spec PRs, open Impl PRs, or unit tests with zero mocking of `fs`.

4. **Canonical contract-hash framing (`SDO-CONTRACT-V1`):**
   - *Decision:* Normalize line endings (`\r\n`/`\r` → `\n`), strip trailing horizontal whitespace per line, sort file entries by POSIX path (`/`), and feed length-prefixed UTF-8 frames into Node's `node:crypto` SHA-256 (`createHash("sha256")`).
   - *Rationale:* Prevents path/content boundary collisions (e.g., concatenating two files ambiguously) and guarantees identical hashes across macOS, Linux, and Windows.

5. **Duplicate change IDs across sources in `resolveDependencyGraph`:**
   - *Decision:* If an active change appears in multiple sources (e.g., `main` and an `open-impl-pr` amending its spec), callers pass the authoritative snapshot node or distinct entries; `resolveDependencyGraph` rejects duplicate `change` IDs in `activeNodes` with a `DUPLICATE_CHANGE_ID` diagnostic so snapshot-merging precedence remains explicit in the caller (`delta-conflict-checker` / `github-forge-adapter`).

## Interface Contracts

> **Locked Seam Contract for Wave 2 (`github-forge-adapter`, `delta-conflict-checker`) and Wave 3 (`sdo-cli-and-execute-skill`).**

### 1. Package Export Surface (`@sdo/core`)

```ts
// Logical identifiers & provenance
export type ChangeId = string; // /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export type ChangeSource = "main" | "open-spec-pr" | "open-impl-pr";

export interface ChangeProvenance {
  source: ChangeSource;
  prNumber?: number;
  prUrl?: string;
  author?: string;
  headSha?: string;
}

// Coordination manifest (openspec/changes/<name>/coordination.yaml)
export type Lane = "feature" | "chore";
export type DependencyMode = "hard" | "contract";

export interface DependencyEdge {
  change: ChangeId;
  mode: DependencyMode; // defaults to "hard"
  reason: string;
}

export interface CoordinationManifest {
  version: 1;
  portfolio?: string;
  lane: Lane;
  depends_on: DependencyEdge[];
  shared_surfaces: string[];
  contract_files: string[];
}

// Diagnostics & ParseResult
export type DiagnosticSeverity = "error" | "warning";

export interface SdoDiagnostic {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  change?: ChangeId;
  path?: string;
}

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; diagnostics: SdoDiagnostic[] };

// Manifest parsing
export function parseCoordinationManifest(
  yamlText: string,
  contextChangeId?: ChangeId,
): ParseResult<CoordinationManifest>;

export function validateCoordinationManifest(
  input: unknown,
  contextChangeId?: ChangeId,
): ParseResult<CoordinationManifest>;

// Multi-source DAG resolution
export interface GraphInputNode {
  change: ChangeId;
  manifest: CoordinationManifest;
  provenance: ChangeProvenance;
  hasInterfaceContracts: boolean;
}

export interface ResolveGraphInput {
  activeNodes: readonly GraphInputNode[];
  archivedChanges: readonly ChangeId[];
}

export type SatisfactionReason =
  | "archived-on-main"
  | "spec-merged-on-main"
  | "unmerged-spec-pr"
  | "upstream-not-archived"
  | "missing-interface-contracts"
  | "missing-upstream";

export interface ResolvedEdge {
  from: ChangeId;
  to: ChangeId;
  mode: DependencyMode;
  reason: string;
  satisfied: boolean;
  satisfactionReason: SatisfactionReason;
}

export interface ResolvedGraphNode {
  change: ChangeId;
  manifest: CoordinationManifest;
  provenance: ChangeProvenance;
  hasInterfaceContracts: boolean;
  dependencies: ResolvedEdge[];
  allDependenciesSatisfied: boolean;
  wave: number | null; // null if graph is cyclic
}

export interface DependencyGraphResult {
  nodes: ResolvedGraphNode[];
  edges: ResolvedEdge[];
  waves: ChangeId[][];
  cycles: ChangeId[][];
  diagnostics: SdoDiagnostic[];
  valid: boolean;
}

export function resolveDependencyGraph(
  input: ResolveGraphInput,
): DependencyGraphResult;

export function renderGraphMermaid(graph: DependencyGraphResult): string;

// Interface contracts extraction & deterministic SHA-256 hashing
export interface ContractFileEntry {
  path: string; // POSIX relative path (e.g., "specs/sdo-core/spec.md")
  content: string;
}

export interface ContractHashInput {
  specs: readonly ContractFileEntry[];
  interfaceContractsMarkdown: string | null;
  contractFiles?: readonly ContractFileEntry[];
}

export type ContractHash = `sha256:${string}`;

export function extractInterfaceContracts(designMarkdown: string): string | null;
export function computeContractHash(input: ContractHashInput): ContractHash;

// Shared SDO protocol constants & PR trailer shape (for ForgeAdapter & CLI)
export const SDO_BRANCH_PREFIXES = {
  spec: "sdo/spec/",
  impl: "sdo/impl/",
  chore: "sdo/chore/",
} as const;

export const SDO_TRAILER_VERSION = "v1" as const;

export type SdoPhase = "spec" | "impl" | "chore";

export interface SdoPrMeta {
  version: typeof SDO_TRAILER_VERSION;
  change: ChangeId;
  phase: SdoPhase;
  harness?: string;
  agent_id?: string;
  upstream_contracts?: Record<ChangeId, ContractHash>;
}
```

### 2. Stable Diagnostic Codes
- `YAML_SYNTAX_ERROR`: Invalid YAML syntax in `coordination.yaml`.
- `INVALID_MANIFEST`: Schema validation failure on `coordination.yaml`.
- `SELF_DEPENDENCY`: Change lists itself in `depends_on`.
- `DUPLICATE_CHANGE_ID`: Duplicate `change` ID provided in `activeNodes`.
- `DANGLING_DEPENDENCY`: `depends_on` target is absent from both `activeNodes` and `archivedChanges`.
- `DEPENDENCY_CYCLE`: One or more cycles detected in active dependency edges.
- `MISSING_INTERFACE_CONTRACTS`: A `contract`-mode dependency targets an active `main` change lacking a non-empty `## Interface Contracts` section.

### 3. `coordination.yaml` File Contract
- Required keys: `version: 1`, `lane: "feature" | "chore"`.
- Optional keys: `portfolio` (non-empty string), `depends_on` (array of `{ change, mode?: "hard" | "contract", reason }`, default `[]`), `shared_surfaces` (array of non-empty glob strings, default `[]`), `contract_files` (array of relative POSIX path strings, default `[]`).
- Unknown top-level keys are rejected (`strict()` Zod object) in v1 to catch typos early.

## Risks / Trade-offs

- **Risk:** Switching `openspec/config.yaml` default schema to `sdo` during Wave 1 implementation could affect changes created with `spec-driven`. → **Mitigation:** Existing changes store `schema: spec-driven` in their own `.openspec.yaml`, so stock OpenSpec continues validating them with `spec-driven` while new changes default to `sdo`.
- **Risk:** Strict unknown-key rejection in `coordination.yaml` could break forward compatibility if a future `v2` adds fields. → **Mitigation:** `version` is explicitly discriminated (`version: 1`); future versions bump `version: 2` cleanly while `<!-- sdo:v1 ... -->` PR trailers stay lenient on unknown keys.
- **Risk:** Markdown fenced-code edge cases in `extractInterfaceContracts` (tilde `~~~` vs. backtick `` ``` `` fences). → **Mitigation:** Handle both `` ``` `` and `~~~` fences with length matching per CommonMark and cover both in unit tests.
