## MODIFIED Requirements

### Requirement: Composite verification gate (`sdo check`)
`sdo check [change] [--ci] [--json] [--offline]` SHALL act as the single pre-PR and GitHub Actions gate combining DAG validation, stock OpenSpec validation, conflict/drift checks, and `contract` reconciliation enforcement, failing closed in `--ci` mode when forge access is unavailable unless `--offline` is explicitly requested.

#### Scenario: `sdo check` fails on DAG errors, OpenSpec errors, conflict errors, or unsatisfied contract reconciliation
- **WHEN** `sdo check` runs and any of the following fail: invalid `coordination.yaml`/DAG, non-zero `openspec validate --all --strict --json`, error-severity `sdo conflicts` findings, or a non-draft Impl PR in `needs_reconcile` state
- **THEN** `sdo check` reports all aggregated diagnostics and exits with status `1`

#### Scenario: `sdo check --ci` fails closed when forge access is unavailable without explicit `--offline`
- **WHEN** `sdo check [change] --ci` runs without `--offline` and `ForgeAdapter` degrades offline (`forgeAvailable === false`)
- **THEN** `sdo check` emits an error-severity `FORGE_UNAVAILABLE_IN_CI` diagnostic, sets `ok: false`, and exits with status `1` rather than silently skipping open-PR and reconciliation gates

#### Scenario: `sdo check --ci --offline` explicitly allows offline committed-tree verification
- **WHEN** `sdo check --ci --offline` runs (for example on a `push` to `main` or a non-SDO branch)
- **THEN** it validates DAG integrity, `openspec validate --all --strict --json`, and committed-tree conflicts without emitting `FORGE_UNAVAILABLE_IN_CI`

#### Scenario: `sdo check` succeeds when all gates pass
- **WHEN** DAG validation, `openspec validate --all --strict --json`, conflict error checks, contract reconciliation gates, and (in online `--ci` mode) forge availability all pass
- **THEN** `sdo check` exits with status `0`

## ADDED Requirements

### Requirement: Operator-gated stale and orphaned lease takeover (`sdo takeover`)
`sdo takeover <change> [--mode resume|reset] [--stale-after <duration>] [--force] [--harness <name>] [--agent <id>] [--reason <text>] [--dry-run] [--json]` SHALL provide an explicit, CAS-protected handoff mechanic for reclaiming `stale` or `orphaned` `sdo/impl/<change>` leases without silent lease stealing.

#### Scenario: Active lease is refused unless `--force` is explicitly provided
- **WHEN** `sdo takeover <change>` runs on a change with an `active` lease (`ageMs <= staleAfterMs`) without `--force`
- **THEN** the command performs zero mutations, exits with status `1`, and reports that the lease is still active (requiring staleness or explicit `--force`)

#### Scenario: Dry-run validates takeover eligibility and reports previous lease metadata without mutating Git or GitHub
- **WHEN** `sdo takeover <change> --dry-run --json` runs online on a change with a `stale` Impl PR or `orphaned` remote lease branch
- **THEN** it resolves the effective mode (`resume` default for stale open Impl PR, `reset` default for orphaned remote branch), reports `previousLease` (including `expectedHeadSha`, `health`, `owner`, and optional `prNumber`/`prUrl`), performs zero Git pushes or PR mutations, and exits `0`

#### Scenario: Resume mode hands off a stale Draft PR in place via CAS push
- **WHEN** `sdo takeover <change> --mode resume --harness <name> --agent <id> --json` runs online on a stale Impl PR in a clean working tree
- **THEN** it fetches `origin/sdo/impl/<change>`, checks out the branch at `expectedHeadSha`, creates a lease-handoff commit (`chore(sdo): takeover <change> (resume)`), pushes via `pushBranchWithExpectedSha` pinned to `expectedHeadSha`, updates the PR `<!-- sdo:v1 ... -->` trailer (preserving `upstream_contracts` and setting the new `harness`/`agent_id`), posts a handoff audit comment on the PR, and exits `0`
- **AND** if `pushBranchWithExpectedSha` returns `cas-mismatch`, it restores the original branch, makes zero PR edits, and exits `1`

#### Scenario: Reset mode CAS-deletes the remote branch before closing the stale PR and re-claiming off `origin/main`
- **WHEN** `sdo takeover <change> --mode reset --harness <name> --agent <id> --json` runs online on a `stale` Impl PR or `orphaned` lease branch in a clean working tree
- **THEN** it first calls `deleteRemoteBranchWithExpectedSha("sdo/impl/<change>", expectedHeadSha)`; if that returns `cas-mismatch`, it aborts with exit `1` without closing any PR
- **AND** after CAS delete succeeds, it comments on and closes the stale PR (if one existed), creates a fresh `sdo/impl/<change>` branch off `origin/main` with a lease-handoff commit, pushes atomically via `pushLeaseBranchAtomically`, opens a fresh Draft PR with current `upstream_contracts` hashes, and exits `0`

#### Scenario: Resume mode rejects orphaned leases lacking an open PR
- **WHEN** `sdo takeover <change> --mode resume` runs on an `orphaned` remote lease branch with no open Impl PR
- **THEN** it performs zero mutations, exits with status `1`, and directs the operator to use `--mode reset`
