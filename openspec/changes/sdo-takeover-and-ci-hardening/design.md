## Context

See `proposal.md`. SDO currently detects `stale` and `orphaned` leases in `@sdo/forge` (`derivePortfolioState`) and enforces the `contract` reconciliation gate in `@sdo/cli` (`sdo check`), but lacks:
1. A CAS-protected operator-gated takeover flow (`sdo takeover` / `sdo_takeover`) for reclaiming abandoned `sdo/impl/<change>` leases without manual Git/GitHub surgery.
2. Hardened CI gating under concurrent contract churn (`ready_for_review` workflow trigger, PR-change-scoped `sdo check <change> --ci`, downstream-scoped drift ownership in `detectPortfolioConflicts`, and fail-closed `FORGE_UNAVAILABLE_IN_CI`).

All changes remain strictly additive over stock OpenSpec (`1.11.0+`), stateless (zero central registry, DB, or daemon), and routed through `ForgeAdapter`.

## Goals / Non-Goals

**Goals:**
- Provide deterministic, CAS-protected lease handoff (`resume` in place or `reset` cleanly off `origin/main`) gated by staleness or explicit `--force`, with safe-by-default `dryRun: true` in MCP.
- Guarantee that a newly revived actor's commit on `sdo/impl/<change>` aborts takeover cleanly with zero PR mutations (`cas-mismatch`).
- Guarantee that Draft-to-Ready transitions always re-run CI and fail if `RECONCILE_GATE_BLOCKED`.
- Guarantee that concurrent downstream drift never deadlocks upstream PRs or post-merge `main` builds.
- Fail closed in online `--ci` mode whenever `ForgeAdapter` cannot reach GitHub.

**Non-Goals:**
- Silent or automated lease stealing in `sdo-dispatch` or worker skills.
- Programmatic modification of GitHub branch-protection rules (documented for repository administrators instead).
- Adding new states to the 9-state SDO lifecycle FSM.

## Decisions

1. **CAS-first ordering in `sdo takeover --mode reset`:**
   - *Decision:* Execute `deleteRemoteBranchWithExpectedSha("sdo/impl/<change>", expectedHeadSha)` **before** commenting on or closing the stale PR, and only after CAS delete succeeds create a fresh branch off `origin/main`, push via `pushLeaseBranchAtomically`, and open the replacement Draft PR.
   - *Rationale:* Closing the PR before CAS delete would leave an active PR closed if the original actor pushed a commit seconds earlier. CAS-deleting the ref first makes the handoff atomic against concurrent pushes. In `GitHubForgeAdapter.closePullRequest`, already-closed PRs (which GitHub auto-closes when a PR's head branch is deleted) are treated cleanly as idempotent success after posting the handoff audit comment.

2. **Resume-in-place via expected-SHA CAS push (`--mode resume`):**
   - *Decision:* Fetch `origin/sdo/impl/<change>`, check out at `expectedHeadSha`, create an empty handoff commit `chore(sdo): takeover <change> (resume)`, push via `pushBranchWithExpectedSha(branch, "refs/heads/" + branch, expectedHeadSha)`, then update the `<!-- sdo:v1 ... -->` PR trailer (preserving existing `upstream_contracts` and replacing `harness`/`agent_id`) and post an audit handoff comment.
   - *Rationale:* Preserves partial implementation commits and PR review threads while resetting `lastCommitAt` (clearing `stale` health) and failing safely with `cas-mismatch` if the previous actor pushed concurrently.

3. **Allowing takeover on `stale` PRs in any open Impl state (`implementing`, `needs_reconcile`, `blocked_exception`, `ready_for_review`):**
   - *Decision:* `sdo takeover` gates on lease presence and `lease.health` (`stale` or `orphaned`, or `active` only with explicit `--force`), rather than requiring zero conflict errors or `ready_to_claim`.
   - *Rationale:* A common reason an agent dies or stalls is hitting `needs_reconcile` or `blocked_exception`. Blocking takeover on `needs_reconcile` would defeat the purpose of reclaiming a wedged workstream so a new actor can run `sdo-reconcile`.

4. **Downstream-owned reconciliation error scoping in `detectPortfolioConflicts`:**
   - *Decision:* When `input.targetChange` is set and a finding has `reconcileChange` (`contract-drift` or `upstream-contract-archived`), include that finding only when `item.reconcileChange === targetChange`. Keep `pending-contract-drift` (`severity: "warning"`, no `reconcileChange`) visible for both upstream and downstream changes.
   - *Rationale:* `contract-drift` and `upstream-contract-archived` are strictly the downstream PR's reconciliation obligation. Including them under `targetChange === upstreamChange` would allow an unreconciled downstream PR to fail CI on the upstream PR that must merge first.

5. **PR-change-scoped online CI + offline `push` to `main`:**
   - *Decision:* In `.github/workflows/sdo-check.yml`, add `types: [opened, synchronize, reopened, ready_for_review]` to `on.pull_request`. When `github.event_name == 'pull_request'` and `github.head_ref` matches `^sdo/(spec|impl|chore)/([a-z0-9]+(-[a-z0-9]+)*)$`, run `pnpm sdo check "$SDO_CHANGE" --ci` online with `GH_TOKEN`. On `push` to `main` or non-SDO branches, run `pnpm sdo check --ci --offline`.
   - *Rationale:* Every SDO PR gets fail-closed online validation (including Draft-to-Ready `RECONCILE_GATE_BLOCKED` enforcement and Spec-PR collision checks) without cross-PR deadlocks, and `main` never turns red after merging an upstream contract change just because downstream Draft PRs haven't reconciled yet.

6. **Fail closed in `sdo check --ci`:**
   - *Decision:* When `command.ci === true && !command.offline && !portfolio.forgeAvailable`, emit an error-severity `FORGE_UNAVAILABLE_IN_CI` diagnostic, set `ok: false`, and exit `1`.
   - *Rationale:* Silent degradation to `GitOnlyAdapter` during an online CI run would skip open-PR conflict and reconciliation checks and falsely return exit `0`.

## Interface Contracts

```ts
// Exported from "@sdo/forge" ("packages/forge/src/index.ts")

export type LeasePushResult =
  | { ok: true; branch: string; headSha: string }
  | {
      ok: false;
      reason: "already-claimed" | "cas-mismatch" | "git-error";
      message: string;
    };

export type LeaseDeleteResult =
  | { ok: true; branch: string }
  | {
      ok: false;
      reason: "cas-mismatch" | "git-error";
      message: string;
    };

export interface ForgeAdapter {
  // Existing methods preserved unchanged:
  // readonly availability: ForgeAvailability;
  // listOpenPullRequests(): Promise<PullRequestSummary[]>;
  // getPullRequestChangedFiles(prId: string, pathPrefix?: string): Promise<string[]>;
  // readFileAtRef(ref: string, filePath: string): Promise<string | null>;
  // listRemoteLeaseBranches(prefix?: string): Promise<RemoteBranchRef[]>;
  // pushLeaseBranchAtomically(branch: string, localRef: string): Promise<LeasePushResult>;
  // createDraftPullRequest(input: CreatePrInput): Promise<PullRequestSummary>;
  // updatePullRequestTrailer(prId: string, meta: SdoPrMeta): Promise<void>;

  // Added CAS & PR handoff primitives:
  pushBranchWithExpectedSha(
    branch: string,
    localRef: string,
    expectedRemoteSha: string,
  ): Promise<LeasePushResult>;
  deleteRemoteBranchWithExpectedSha(
    branch: string,
    expectedRemoteSha: string,
  ): Promise<LeaseDeleteResult>;
  commentOnPullRequest(prId: string, body: string): Promise<void>;
  closePullRequest(prId: string, comment?: string): Promise<void>;
}
```

```ts
// Exported from "@sdo/cli" ("packages/cli/src/index.ts")

export type TakeoverMode = "resume" | "reset";

export interface PreviousLeaseSummary {
  health: "active" | "stale" | "orphaned";
  owner: string;
  harness?: string;
  agentId?: string;
  prNumber?: number;
  prUrl?: string;
  expectedHeadSha: string;
  lastCommitAt: string;
}

export interface TakeoverPayload {
  ok: boolean;
  dryRun: boolean;
  change: ChangeId;
  mode: TakeoverMode;
  branch: string;
  previousLease?: PreviousLeaseSummary;
  closedPrNumber?: number;
  prNumber?: number;
  prUrl?: string;
  headSha?: string;
  upstreamContracts: Record<ChangeId, ContractHash>;
  error?: string;
}
```

```ts
// Exported from "@sdo/mcp" ("packages/mcp/src/tools.ts" & "packages/mcp/src/index.ts")
// Adds "sdo_takeover" to SdoMcpToolName and SDO_MCP_TOOLS (8 tools total).
// Input schema:
// {
//   cwd?: string;
//   change: ChangeId;              // required
//   mode?: "resume" | "reset";     // optional (auto-resolved from lease type)
//   staleAfter?: string;           // optional duration (e.g. "24h")
//   force?: boolean;               // optional (required only for active leases)
//   harness?: string;
//   agent?: string;
//   reason?: string;
//   dryRun?: boolean;              // default: true (safe-by-default guardrail)
// }
```

## Risks / Trade-offs

- **Risk:** A downstream PR passes `sdo check <change> --ci`, then an upstream PR merges a contract amendment before the human clicks Merge on the downstream PR (TOCTOU race after a green check). → **Mitigation:** Document GitHub branch protection **"Require branches to be up to date before merging"** (or GitHub Merge Queue) as a required repository setting alongside `.github/workflows/sdo-check.yml`.
- **Risk:** In `--mode reset`, `deleteRemoteBranchWithExpectedSha` succeeds, GitHub auto-closes the PR, and then opening the replacement Draft PR fails due to a transient network error. → **Mitigation:** Report an explicit actionable error noting the branch was reset and instruct the operator to re-run `sdo claim <change>` (or `sdo takeover <change> --mode reset` if the replacement branch was already pushed).
- **Risk:** Changing `ForgeAdapter` interface adds four required methods that existing test fakes must implement. → **Mitigation:** Update all mock/fake `ForgeAdapter` helpers across `packages/cli` and `packages/mcp` test suites and run full `pnpm verify`.
