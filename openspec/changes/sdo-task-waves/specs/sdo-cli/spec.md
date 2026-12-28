## ADDED Requirements

### Requirement: Intra-PR task wave planning and scope verification (`sdo tasks`)
`sdo tasks <change> [--check-scope <task-id>] [--base <ref>] [--json] [--offline]` SHALL compute deterministic intra-PR execution waves from `openspec/changes/<change>/tasks.md` (preferring the local working tree during Phase 2 refinement) and mechanically verify git diffs against a task's declared `owns` globs.

#### Scenario: `sdo tasks <change> --json` emits deterministic execution waves
- **WHEN** a Manager Agent runs `sdo tasks <change> --json` (online or with `--offline`)
- **THEN** it loads `openspec/changes/<change>/tasks.md` (preferring the local working tree if present, otherwise `baseRef` or open Spec PR), resolves waves via `resolveTaskWaves`, outputs `TaskWavesPayload` JSON (`ok`, `change`, `source`, `tasks`, `waves`, `diagnostics`), and exits `0` when valid (`1` when task annotations or dependencies contain error-severity diagnostics)

#### Scenario: `sdo tasks <change> --check-scope <task-id>` verifies git diff against declared `owns` globs
- **WHEN** a Manager Agent runs `sdo tasks <change> --check-scope 1.1 [--base <ref>] --json`
- **THEN** it collects repo-relative changed and untracked files relative to `--base` (defaulting to `HEAD` so both committed sub-worktree diffs and uncommitted local edits are checked), evaluates them via `checkTaskScope`, outputs `TaskScopePayload` JSON (`ok`, `change`, `taskId`, `baseRef`, `owns`, `changedFiles`, `allowedFiles`, `violations`, `diagnostics`), and exits `0` when in scope or `1` on any violation

## MODIFIED Requirements

### Requirement: Composite verification gate (`sdo check`)
`sdo check [change] [--ci] [--json] [--offline]` SHALL act as the single pre-PR and GitHub Actions gate combining DAG validation, stock OpenSpec validation, conflict/drift checks, `contract` reconciliation enforcement, and inline `tasks.md` task-wave validation, failing closed in `--ci` mode when forge access is unavailable unless `--offline` is explicitly requested.

#### Scenario: `sdo check` fails on DAG errors, OpenSpec errors, conflict errors, or unsatisfied contract reconciliation
- **WHEN** `sdo check` runs and any of the following fail: invalid `coordination.yaml`/DAG, non-zero `openspec validate --all --strict --json`, error-severity `sdo conflicts` findings, or a non-draft Impl PR in `needs_reconcile` state
- **THEN** `sdo check` reports all aggregated diagnostics and exits with status `1`

#### Scenario: `sdo check` fails on invalid inline `tasks.md` annotations or task-wave errors
- **WHEN** `sdo check` runs and an active change's `tasks.md` contains malformed `<!-- sdo: ... -->` YAML, unknown keys, duplicate task IDs, cyclic/dangling task dependencies, or manager-exclusive `owns` paths
- **THEN** `sdo check` reports all aggregated task-wave diagnostics and exits with status `1`

#### Scenario: `sdo check` warns when a task's `owns` globs overlap another active change's `shared_surfaces`
- **WHEN** an active change's `tasks.md` declares task `owns` globs that overlap another active change's `coordination.yaml` `shared_surfaces`
- **THEN** `sdo check` emits a `warning`-severity `TASK_SHARED_SURFACE_OVERLAP` diagnostic without blocking exit code `0` on warnings alone

#### Scenario: `sdo check --ci` fails closed when forge access is unavailable without explicit `--offline`
- **WHEN** `sdo check [change] --ci` runs without `--offline` and `ForgeAdapter` degrades offline (`forgeAvailable === false`)
- **THEN** `sdo check` emits an error-severity `FORGE_UNAVAILABLE_IN_CI` diagnostic, sets `ok: false`, and exits with status `1` rather than silently skipping open-PR and reconciliation gates

#### Scenario: `sdo check --ci --offline` explicitly allows offline committed-tree verification
- **WHEN** `sdo check --ci --offline` runs (for example on a `push` to `main` or a non-SDO branch)
- **THEN** it validates DAG integrity, `openspec validate --all --strict --json`, committed-tree conflicts, and active `tasks.md` task-wave metadata without emitting `FORGE_UNAVAILABLE_IN_CI`

#### Scenario: `sdo check` succeeds when all gates pass
- **WHEN** DAG validation, `openspec validate --all --strict --json`, conflict error checks, contract reconciliation gates, active `tasks.md` task-wave validation, and (in online `--ci` mode) forge availability all pass
- **THEN** `sdo check` exits with status `0`

### Requirement: Harness-agnostic handoff brief (`sdo brief`)
`sdo brief <change> [--json] [--offline]` SHALL emit a deterministic, self-contained context packet readable by any interactive harness, orchestrator, or persistent background agent, including resolved intra-PR `taskWaves` when `tasks.md` is present.

#### Scenario: Brief includes artifact paths, upstream Interface Contracts, and active warnings
- **WHEN** `sdo brief <change>` runs for a change present on `main` or in an open Spec PR
- **THEN** it outputs the change goal (`proposal.md` Why), artifact file paths, dependency list with `hard`/`contract` mode and extracted upstream `## Interface Contracts` excerpts, declared `shared_surfaces`, any active conflict/drift warnings, and the repository verify command (`pnpm verify`)

#### Scenario: Brief includes resolved intra-PR `taskWaves` when `tasks.md` is present
- **WHEN** `sdo brief <change> [--json]` runs for a change with `openspec/changes/<change>/tasks.md`
- **THEN** `BriefPayload.taskWaves` includes the resolved deterministic execution waves, source provenance, validity flag, and any task-wave diagnostics alongside the standard brief sections
