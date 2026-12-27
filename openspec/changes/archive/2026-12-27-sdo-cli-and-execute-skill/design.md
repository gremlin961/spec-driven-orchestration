## Context

See [proposal.md](proposal.md) and [docs/architecture.md](../../../docs/architecture.md) for the complete v0 wedge design. Waves 1 and 2 are archived on `main` and export:
- `@sdo/core`: `parseCoordinationManifest`, `resolveDependencyGraph`, `renderGraphMermaid`, `extractInterfaceContracts`, `computeContractHash`, `SDO_BRANCH_PREFIXES`, `SDO_TRAILER_VERSION`, `SdoPrMeta`
- `@sdo/forge`: `ForgeAdapter`, `GitHubForgeAdapter`, `GitOnlyAdapter`, `execCommandRunner`, `parseSdoPrTrailer`, `upsertSdoPrTrailer`, `derivePortfolioState`
- `@sdo/conflicts`: `buildPortfolioSnapshot`, `parseDeltaSpec`, `globsPotentiallyOverlap`, `detectPortfolioConflicts`

This change adds `packages/cli/` (`@sdo/cli`, binary `sdo`), `skills/sdo-execute/SKILL.md`, and `.github/workflows/sdo-check.yml` to complete the v0 wedge.

## Goals / Non-Goals

**Goals:**
- Keep `packages/cli/` thin, stateless, and dependency-light (zero heavy CLI frameworks needed or minimal pure argument parser; Node `>=22` native ESM).
- Make every command testable in-process via an exported `runCli(argv, deps)` entrypoint with injectable `ForgeAdapter`, `CommandRunner`, `stdout`/`stderr` writers, and `cwd`.
- Ensure `sdo` can be run both directly in this repo (`pnpm sdo <cmd>`) and as an installed bin (`sdo <cmd>`).

**Non-Goals:**
- Interactive TUI prompts or daemon/watch loops.
- Automatic PR comments posted by CI in v0 (keep `.github/workflows/sdo-check.yml` read-only with `permissions: contents: read, pull-requests: read` so fork PRs and default tokens work cleanly with zero write-permission risk).

## Decisions

1. **Zero-dependency CLI parser + structured `runCli(argv, deps)` architecture:**
   - *Decision:* Implement a crisp, strongly typed argument parser in `packages/cli/src/args.ts` rather than adding external CLI frameworks, and route `bin/sdo.ts` directly into `runCli(process.argv.slice(2))`.
   - *Rationale:* Zero extra supply-chain dependencies, instant startup (<30ms), deterministic `--help` / exit-code `2` handling on unknown flags, and 100% unit-testable without spawning subprocesses.
2. **Reading committed `main` baseline via `git` (`origin/main` preferred, fallback `main`/`HEAD`):**
   - *Decision:* `loadRepoPortfolio` reads committed `openspec/changes/*` and `openspec/changes/archive/*` from `origin/main` (falling back to local `main`, then `HEAD` when no remote exists) using `git ls-tree` and `git show`, rather than reading the developer's dirty working tree as `main`.
   - *Rationale:* Prevents local uncommitted edits in a feature worktree from masquerading as committed `main` specs; ensures `sdo status`/`sdo ready` reflects true trunk state even when run inside a feature branch!
   - *Local working-tree note for `sdo check` on a Spec PR branch:* When `sdo check [change]` runs locally on a branch `sdo/spec/<change>` before the PR exists or is pushed (or in CI on a PR checkout), `loadRepoPortfolio` ALSO checks if the current `HEAD` has local `openspec/changes/<change>/` edits not yet on `origin/main` and merges them as a local in-flight candidate when not already represented by an open PR, so pre-PR `sdo check` catches collisions *before* pushing!
3. **Duration parser for `--stale-after`:**
   - *Decision:* Support concise duration strings (`30m`, `12h`, `24h`, `7d`) defaulting to `24h`, returning exit code `2` on invalid duration formats.
4. **Online/offline adapter resolution:**
   - *Decision:* Unless `--offline` is passed, probe `GitHubForgeAdapter` (via `gh auth status` or `listOpenPullRequests()`). If `gh` is missing, unauthenticated, or offline, transparently construct `GitOnlyAdapter`, record `offlineReason`, and set `forgeAvailable: false`. For `sdo claim`, offline mode fails fast with exit code `1`.
5. **CI workflow (`sdo-check.yml`) permissions & mode:**
   - *Decision:* Grant minimal `contents: read` and `pull-requests: read`. Run `pnpm verify`, `openspec schema validate sdo`, `openspec validate --all --strict`, `openspec validate --archived --strict`, and `pnpm sdo check --ci --offline` (or online when `GH_TOKEN` is present and `pull_request` is not from a restricted fork). Using `GH_TOKEN: ${{ github.token }}` lets `sdo check --ci` scan open PRs in the same repo natively via `gh api graphql`, falling back cleanly to `--offline` if token scope is unavailable!

## Interface Contracts

> **Locked CLI & Programmatic Contract for `@sdo/cli` (`packages/cli/`) and Future `@sdo/mcp` Wrapper.**

### 1. Exit Codes
- `0`: Command succeeded; all checks/gates passed.
- `1`: Domain failure — invalid DAG/manifest, `openspec validate` error, error-severity conflicts/drift, unsatisfied `contract` reconciliation gate, ineligible/raced `sdo claim`.
- `2`: Usage error (unknown command/flag, missing required argument, invalid `--stale-after` duration) or unexpected runtime error.

### 2. Programmatic Exports (`@sdo/cli`)

```ts
import type {
  ChangeId,
  ContractHash,
  DependencyGraphResult,
  SdoDiagnostic,
} from "@sdo/core";
import type {
  CommandRunner,
  DerivedPortfolioState,
  ForgeAdapter,
} from "@sdo/forge";
import type {
  ConflictReport,
  PortfolioSnapshot,
} from "@sdo/conflicts";

export interface LoadedRepoPortfolio {
  baseRef: string; // e.g., "origin/main" | "main" | "HEAD"
  forgeAvailable: boolean;
  offlineReason?: string;
  snapshot: PortfolioSnapshot;
  graph: DependencyGraphResult;
  conflicts: ConflictReport;
  state: DerivedPortfolioState;
}

export interface LoadRepoPortfolioOptions {
  cwd: string;
  offline?: boolean;
  staleAfterMs?: number;
  orphanGraceMs?: number;
  targetChange?: ChangeId;
  now?: Date;
  adapter?: ForgeAdapter;
  runner?: CommandRunner;
}

export function loadRepoPortfolio(
  options: LoadRepoPortfolioOptions,
): Promise<LoadedRepoPortfolio>;

export interface CliDependencies {
  cwd?: string;
  now?: () => Date;
  stdout?: (chunk: string) => void;
  stderr?: (chunk: string) => void;
  adapterFactory?: (options: {
    cwd: string;
    offline: boolean;
    runner: CommandRunner;
  }) => Promise<{ adapter: ForgeAdapter; offlineReason?: string }>;
  runner?: CommandRunner;
}

export function runCli(
  argv: readonly string[],
  deps?: CliDependencies,
): Promise<number>; // resolves to exit code 0 | 1 | 2

// Stable JSON payload types for commands
export interface BriefPayload {
  change: ChangeId;
  source: string;
  goal: string;
  artifactPaths: {
    proposal: string;
    coordination: string;
    design: string;
    tasks: string;
    specs: string[];
  };
  dependencies: Array<{
    change: ChangeId;
    mode: "hard" | "contract";
    reason: string;
    satisfied: boolean;
    interfaceContracts: string | null;
    contractHash?: ContractHash;
  }>;
  sharedSurfaces: string[];
  warnings: string[];
  verifyCommand: string;
}

export interface CheckPayload {
  ok: boolean;
  forgeAvailable: boolean;
  offlineReason?: string;
  dagValid: boolean;
  openspecValid: boolean;
  conflictErrors: number;
  conflictWarnings: number;
  reconcileGateBlocked: ChangeId[];
  diagnostics: SdoDiagnostic[];
  conflicts: ConflictReport;
}

export interface ClaimPayload {
  ok: boolean;
  dryRun: boolean;
  change: ChangeId;
  branch: string;
  prNumber?: number;
  prUrl?: string;
  headSha?: string;
  upstreamContracts: Record<ChangeId, ContractHash>;
  error?: string;
}
```

### 3. CLI Command Grammar
```text
sdo graph [--mermaid] [--json] [--offline]
sdo status [--portfolio <tag>] [--stale-after <duration>] [--json] [--offline]
sdo ready [--include-stale] [--json] [--offline]
sdo conflicts [change] [--json] [--offline]
sdo check [change] [--ci] [--json] [--offline]
sdo claim <change> [--harness <name>] [--agent <id>] [--dry-run] [--json]
sdo brief <change> [--json] [--offline]
```

## Risks / Trade-offs

- **Risk:** Running `openspec validate --all --strict --json` inside `sdo check` depends on `openspec` being installed on `PATH`. → **Mitigation:** Report a clear diagnostic (`OPENSPEC_CLI_MISSING`) if `openspec` cannot be spawned, and install `@fission-ai/openspec` explicitly in `.github/workflows/sdo-check.yml`.
- **Risk:** `sdo claim` mutating the caller's current checkout branch unexpectedly if they run it on dirty files. → **Mitigation:** Check `git status --porcelain` before creating/switching branches during live `sdo claim` and abort cleanly with exit code `1` if the working tree has uncommitted changes (not triggered on `--dry-run`).
- **Risk:** `sdo-cli` tests running `git` in temp dirs on CI where global git `user.name`/`user.email` may be unset. → **Mitigation:** Set local `user.name` and `user.email` inside temp repo fixtures in unit/integration tests.
