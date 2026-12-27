## Context

See [proposal.md](proposal.md) and [docs/architecture.md](../../../docs/architecture.md) for the full forge-native SDO execution plane. Wave 1 (`sdo-schema-and-core`) is archived on `main` and provides `@sdo/core` types (`ChangeId`, `SdoPrMeta`, `DependencyGraphResult`, `SDO_BRANCH_PREFIXES`). This change adds `@sdo/forge` (`packages/forge/`) as an independent Wave 2 package consumed by Wave 3 (`sdo-cli-and-execute-skill`).

## Goals / Non-Goals

**Goals:**
- Isolate all `gh` / `git` subprocess interactions behind `ForgeAdapter` and an injectable `CommandRunner` so unit tests run hermetically in milliseconds without hitting GitHub.
- Keep GitHub open-PR scanning fast via a single `gh api graphql` query and on-demand `openspec/` file fetches.
- Derive all 9 FSM states and `active`/`stale`/`orphaned` lease health purely from inputs (deterministic given `now: Date`).

**Non-Goals:**
- Parsing delta-spec Markdown or computing `contract` hashes across PR diffs (owned by `delta-conflict-checker`, which passes `reconcilePendingChanges` / `contractDriftReasons` into `derivePortfolioState`).
- Implementing CLI subcommands or mutating another actor's stale leases.

## Decisions

1. **Separate workspace package `packages/forge/` (`@sdo/forge`):**
   - *Decision:* Place forge adapters and FSM derivation in `packages/forge/` rather than editing `packages/core/src/index.ts`.
   - *Rationale:* Allows parallel Wave 2 development alongside `delta-conflict-checker` (`packages/conflicts/`) with zero source-file merge conflicts, while keeping `@sdo/core` strictly zero-I/O.
2. **`gh` CLI + `git` via injectable `CommandRunner`:**
   - *Decision:* Default `execCommandRunner` spawns `gh` and `git` via `node:child_process` (`execFile`, never shell string interpolation) to reuse existing user authentication with zero token config.
   - *Rationale:* Safe from shell injection, zero external HTTP SDK dependencies, trivially mockable in Vitest.
3. **Trailer parsing tolerance:**
   - *Decision:* `parseSdoPrTrailer` extracts the `<!-- sdo:v1 ... -->` fenced YAML comment, validates known keys (`change`, `phase`, `harness`, `agent_id`, `upstream_contracts`), and strips unknown keys rather than failing (while never adding task-slice fields in v1).
   - *Rationale:* Preserves forward compatibility for future `sdo:v1` minor extensions while enforcing strict change-level concurrency in v0.
4. **Offline safety rule:**
   - *Decision:* `derivePortfolioState` requires `forgeAvailable: true` before emitting `ready_to_claim`; when `forgeAvailable: false` (e.g., `GitOnlyAdapter`), changes with satisfied deps remain in `spec_merged_blocked` with explicit `"forge-offline"` in `blockedReasons`.
   - *Rationale:* Prevents offline agents from mistakenly claiming a change that another developer already claimed on GitHub.

## Interface Contracts

> **Locked Seam Contract for Wave 3 (`sdo-cli-and-execute-skill`) and Snapshot Integrations.**

```ts
import type {
  ChangeId,
  ChangeProvenance,
  DependencyGraphResult,
  ParseResult,
  SdoPrMeta,
} from "@sdo/core";

export type ForgeAvailability = "online" | "offline";

export type ChecksState = "passing" | "failing" | "pending" | "none" | "unknown";

export interface PullRequestSummary {
  id: string;
  number: number;
  url: string;
  title: string;
  headBranch: string;
  baseBranch: string;
  isDraft: boolean;
  author: string;
  labels: string[];
  headSha: string;
  lastCommitAt: string; // ISO-8601 UTC timestamp
  body: string;
  checksState: ChecksState;
}

export interface RemoteBranchRef {
  name: string; // branch name without refs/heads/ or origin/ prefix (e.g., "sdo/impl/auth-v2")
  headSha: string;
  lastCommitAt: string; // ISO-8601 UTC timestamp
}

export type LeasePushResult =
  | { ok: true; branch: string; headSha: string }
  | { ok: false; reason: "already-claimed" | "git-error"; message: string };

export interface CreatePrInput {
  title: string;
  body: string;
  headBranch: string;
  baseBranch: string;
  labels?: string[];
}

export interface ForgeAdapter {
  readonly availability: ForgeAvailability;
  listOpenPullRequests(): Promise<PullRequestSummary[]>;
  getPullRequestChangedFiles(prId: string, pathPrefix?: string): Promise<string[]>;
  readFileAtRef(ref: string, filePath: string): Promise<string | null>;
  listRemoteLeaseBranches(prefix?: string): Promise<RemoteBranchRef[]>;
  pushLeaseBranchAtomically(branch: string, localRef: string): Promise<LeasePushResult>;
  createDraftPullRequest(input: CreatePrInput): Promise<PullRequestSummary>;
  updatePullRequestTrailer(prId: string, meta: SdoPrMeta): Promise<void>;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type CommandRunner = (
  cmd: string,
  args: readonly string[],
  options?: { cwd?: string; stdin?: string },
) => Promise<CommandResult>;

export interface GitHubForgeAdapterOptions {
  cwd: string;
  remote?: string; // default "origin"
  repo?: string;   // optional "owner/name"; auto-detected via gh if omitted
  runner?: CommandRunner;
}

export class GitHubForgeAdapter implements ForgeAdapter {
  readonly availability: "online";
  constructor(options: GitHubForgeAdapterOptions);
  listOpenPullRequests(): Promise<PullRequestSummary[]>;
  getPullRequestChangedFiles(prId: string, pathPrefix?: string): Promise<string[]>;
  readFileAtRef(ref: string, filePath: string): Promise<string | null>;
  listRemoteLeaseBranches(prefix?: string): Promise<RemoteBranchRef[]>;
  pushLeaseBranchAtomically(branch: string, localRef: string): Promise<LeasePushResult>;
  createDraftPullRequest(input: CreatePrInput): Promise<PullRequestSummary>;
  updatePullRequestTrailer(prId: string, meta: SdoPrMeta): Promise<void>;
}

export interface GitOnlyAdapterOptions {
  cwd: string;
  remote?: string; // default "origin"
  runner?: CommandRunner;
}

export class GitOnlyAdapter implements ForgeAdapter {
  readonly availability: "offline";
  constructor(options: GitOnlyAdapterOptions);
  listOpenPullRequests(): Promise<PullRequestSummary[]>;
  getPullRequestChangedFiles(prId: string, pathPrefix?: string): Promise<string[]>;
  readFileAtRef(ref: string, filePath: string): Promise<string | null>;
  listRemoteLeaseBranches(prefix?: string): Promise<RemoteBranchRef[]>;
  pushLeaseBranchAtomically(branch: string, localRef: string): Promise<LeasePushResult>;
  createDraftPullRequest(input: CreatePrInput): Promise<PullRequestSummary>;
  updatePullRequestTrailer(prId: string, meta: SdoPrMeta): Promise<void>;
}

// PR trailer codec
export function parseSdoPrTrailer(body: string): ParseResult<SdoPrMeta | null>;
export function upsertSdoPrTrailer(body: string, meta: SdoPrMeta): string;

// Derived portfolio FSM & leases
export type ChangeLifecycleState =
  | "drafting_spec"
  | "spec_in_review"
  | "spec_merged_blocked"
  | "ready_to_claim"
  | "implementing"
  | "needs_reconcile"
  | "blocked_exception"
  | "ready_for_review"
  | "archived";

export type LeaseHealth = "active" | "stale" | "orphaned";

export interface DerivedLease {
  change: ChangeId;
  health: LeaseHealth;
  owner: string;
  harness?: string;
  agentId?: string;
  prNumber?: number;
  prUrl?: string;
  branch: string;
  lastCommitAt: string;
  ageMs: number;
}

export interface DerivedChangeStatus {
  change: ChangeId;
  state: ChangeLifecycleState;
  provenance: ChangeProvenance;
  lease?: DerivedLease;
  specPr?: PullRequestSummary;
  implPr?: PullRequestSummary;
  checksState: ChecksState;
  forgeAvailable: boolean;
  blockedReasons: string[];
  reconcileReasons: string[];
}

export interface DerivePortfolioStateInput {
  graph: DependencyGraphResult;
  archivedChanges: readonly ChangeId[];
  openPullRequests: readonly PullRequestSummary[];
  remoteLeaseBranches: readonly RemoteBranchRef[];
  forgeAvailable: boolean;
  reconcileReasonsByChange?: Readonly<Record<ChangeId, readonly string[]>>;
  now?: Date;
  staleAfterMs?: number;  // default 24 * 60 * 60 * 1000 (24h)
  orphanGraceMs?: number; // default 10 * 60 * 1000 (10m)
}

export interface DerivedPortfolioState {
  forgeAvailable: boolean;
  changes: DerivedChangeStatus[];
  readyToClaim: ChangeId[];
  staleLeases: DerivedLease[];
  orphanedLeases: DerivedLease[];
}

export function derivePortfolioState(
  input: DerivePortfolioStateInput,
): DerivedPortfolioState;
```

## Risks / Trade-offs

- **Risk:** GitHub GraphQL pagination if a repo exceeds 100 open PRs. → **Mitigation:** Paginate via `pageInfo { hasNextPage endCursor }` inside `listOpenPullRequests()` (still 1 query for <=100 open PRs).
- **Risk:** `gh` CLI version differences in `statusCheckRollup` union types (`CheckRun` vs. `StatusContext`). → **Mitigation:** Normalize both `CheckRun.conclusion`/`status` and `StatusContext.state` explicitly and unit-test mixed check rollups.
- **Risk:** Legacy branch names (`feat/<change>`, `spec/<change>`) alongside deterministic `sdo/impl/<change>` branches. → **Mitigation:** Match PRs first by parsed `<!-- sdo:v1 ... -->` trailer `change` + `phase`, falling back to `SDO_BRANCH_PREFIXES` (`sdo/spec/`, `sdo/impl/`, `sdo/chore/`).
