## 1. Forge CAS & PR Handoff Primitives (`@sdo/forge`)

- [x] 1.1 Extend `ForgeAdapter`, `LeasePushResult`, and `LeaseDeleteResult` in `packages/forge/src/adapter.ts` (and re-export from `packages/forge/src/index.ts`) with `pushBranchWithExpectedSha`, `deleteRemoteBranchWithExpectedSha`, `commentOnPullRequest`, and `closePullRequest`, backed by shared `--force-with-lease=<ref>:<expectedSha>` git helpers; verify with `pnpm --filter @sdo/forge typecheck`.
- [x] 1.2 Implement the four new methods in `packages/forge/src/github.ts` (`gh pr comment --body-file -`, `gh pr close` without `--delete-branch` tolerating already-closed PRs, and CAS push/delete) and explicit offline errors in `packages/forge/src/git-only.ts`; add unit tests in `packages/forge/src/github.test.ts` and `packages/forge/src/git-only.test.ts` and verify with `pnpm --filter @sdo/forge test`.

## 2. Downstream-Scoped Conflict Filtering (`@sdo/conflicts`)

- [x] 2.1 Update `targetChange` filtering in `packages/conflicts/src/detector.ts` so findings with a designated `reconcileChange` (`contract-drift`, `upstream-contract-archived`) are only included when `targetChange === item.reconcileChange`, while keeping `pending-contract-drift` warnings visible for both upstream and downstream changes; add unit tests in `packages/conflicts/src/detector.test.ts` and verify with `pnpm --filter @sdo/conflicts test`.

## 3. CLI Takeover Command & CI Fail-Closed Gate (`@sdo/cli`)

- [x] 3.1 Update `packages/cli/src/commands/check.ts` so `sdo check [change] --ci` (without `--offline`) emits `FORGE_UNAVAILABLE_IN_CI` (`severity: "error"`) and exits `1` when `forgeAvailable === false`, while `sdo check --ci --offline` remains allowed for offline committed-tree checks; add unit tests in `packages/cli/src/cli.test.ts` and verify with `pnpm --filter @sdo/cli test`.
- [x] 3.2 Add `takeover` command parsing and help text in `packages/cli/src/args.ts`, export `TakeoverMode`, `PreviousLeaseSummary`, and `TakeoverPayload` from `packages/cli/src/index.ts`, and implement `packages/cli/src/commands/takeover.ts` supporting `--mode resume|reset`, `--stale-after`, `--force`, `--harness`, `--agent`, `--reason`, `--dry-run`, and `--json` with CAS-first ordering and full rollback on `cas-mismatch`; add comprehensive unit tests in `packages/cli/src/cli.test.ts` and verify with `pnpm --filter @sdo/cli test`.

## 4. MCP `sdo_takeover` Tool (`@sdo/mcp`)

- [x] 4.1 Add `sdo_takeover` (8th tool, safe-by-default `dryRun: true`) to `packages/mcp/src/tools.ts`, update `packages/mcp/src/mcp.test.ts` for tool listing, dry-run default, live opt-in, and argument validation, and verify with `pnpm --filter @sdo/mcp test`.

## 5. CI Workflow, Skills & Documentation

- [x] 5.1 Update `.github/workflows/sdo-check.yml` to add `types: [opened, synchronize, reopened, ready_for_review]` on `pull_request`, derive `<change>` from `github.head_ref` (`sdo/{spec,impl,chore}/<change>`) to run online `pnpm sdo check "$SDO_CHANGE" --ci` on SDO PRs, and run `pnpm sdo check --ci --offline` on `push` to `main` and non-SDO PRs; validate YAML syntax and test the branch-extraction logic.
- [x] 5.2 Update `skills/sdo-dispatch/SKILL.md`, `skills/sdo-execute/SKILL.md`, `docs/runbooks/cli-and-forge-adapters.md`, `STATE.md`, and `JOURNAL.md` to document `sdo takeover` / `sdo_takeover`, scoped CI gating, and GitHub branch protection ("Require branches to be up to date before merging" / Merge Queue) to prevent TOCTOU merge races; verify with `pnpm --filter @sdo/cli test` (including `skills.test.ts`).

## 6. Verification & Archive

- [x] 6.1 Merge `origin/main` (never rebase pushed Draft PR), run `pnpm verify`, `openspec schema validate sdo`, `openspec validate --all --strict`, `openspec validate --archived --strict`, and `pnpm sdo check sdo-takeover-and-ci-hardening --ci --json`, archive the change via `openspec archive sdo-takeover-and-ci-hardening`, re-verify all checks, and mark the Impl PR ready for human merge.
