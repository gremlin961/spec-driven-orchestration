# sdo-cli Specification

## Purpose
Defines the stateless `sdo` CLI (`packages/cli/`, `@sdo/cli`), the 3-source repository portfolio loader, and the observable contracts, exit codes, and JSON output of all seven SDO commands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`).

## Requirements

### Requirement: Stateless 3-source portfolio loader and offline degradation
The `sdo` CLI SHALL derive live portfolio state on every invocation without a local database or daemon by loading committed `main` changes, archived changes (`YYYY-MM-DD-<change>`), open Spec/Impl PR `openspec/` files, and remote `sdo/impl/*` refs via `ForgeAdapter`.

#### Scenario: Automatic offline fallback reports forge unavailability explicitly
- **WHEN** a read command (`graph`, `status`, `ready`, `conflicts`, `check`, `brief`) is run with `--offline` or when `gh` authentication/network access fails
- **THEN** the CLI falls back to `GitOnlyAdapter`, sets `forgeAvailable: false` in JSON output, prints an explicit offline notice in human output, and never fabricates `ready_to_claim` status

#### Scenario: Archived changes are normalized to logical change IDs
- **WHEN** `openspec/changes/archive/` contains folders named `YYYY-MM-DD-<change-id>`
- **THEN** the loader strips the `YYYY-MM-DD-` date prefix to emit `<change-id>` in `archivedChanges`, computes archived contract hashes when needed for reconciliation checks, and extracts optional `portfolio` tags from archived `coordination.yaml` files

#### Scenario: Open Impl PR that archived its change resolves specs from the archive path
- **WHEN** an open Impl PR moves `openspec/changes/<change>/` to `openspec/changes/archive/YYYY-MM-DD-<change>/` via `openspec archive` without changing its contract content
- **THEN** `loadRepoPortfolio` reads the change's `specs/`, `design.md`, and `coordination.yaml` from the archived path at `pr.headSha` so its `inFlightImplAmendment.contractHash` matches `main` and emits zero false-positive `pending-contract-drift` warnings

### Requirement: Portfolio inspection commands (`graph`, `status`, `ready`, `conflicts`)
The `sdo` CLI SHALL provide `graph`, `status`, `ready`, and `conflicts` commands supporting both concise terminal output and stable `--json` payloads.

#### Scenario: `sdo graph` renders topological waves or Mermaid diagram
- **WHEN** a user runs `sdo graph --json` or `sdo graph --mermaid`
- **THEN** `sdo graph` resolves the multi-source DAG across `main` and open Spec PRs, outputs `DependencyGraphResult` JSON (or `flowchart TD` Mermaid), and exits `1` if the graph has error-severity diagnostics (`valid === false`)

#### Scenario: `sdo status` surfaces multi-human FSM state, leases, and staleness
- **WHEN** a user runs `sdo status [--portfolio <tag>] [--stale-after 24h] [--json]`
- **THEN** it filters both active and archived changes by the optional portfolio tag, reports derived lifecycle state, lease owner (`@author` + harness/agent), `active`/`stale`/`orphaned` lease health, CI check state, and reconcile/block reasons

#### Scenario: `sdo ready` lists only safely claimable changes
- **WHEN** a user runs `sdo ready [--include-stale] [--json]`
- **THEN** it returns changes in `ready_to_claim` state (plus stale-leased changes only when `--include-stale` is set), annotated with any in-flight open-PR conflict warnings, and returns an empty claimable list when offline

#### Scenario: `sdo conflicts` reports structural overlaps and contract drift
- **WHEN** a user runs `sdo conflicts [change] [--json]`
- **THEN** it runs `detectPortfolioConflicts` across `main`, open Spec PRs, and open Impl PR amendments, prints findings with provenance, and exits `1` when `hasErrors === true` (`0` when only warnings or zero findings exist)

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

### Requirement: Atomic lease acquisition (`sdo claim`)
`sdo claim <change> [--harness <name>] [--agent <id>] [--dry-run] [--json]` SHALL atomically acquire a change-level lease and open a Draft PR carrying the `<!-- sdo:v1 ... -->` metadata trailer.

#### Scenario: Dry-run validates eligibility without mutating Git or GitHub
- **WHEN** `sdo claim <change> --dry-run --json` runs on a `ready_to_claim` change
- **THEN** it verifies eligibility, computes expected branch `sdo/impl/<change>` and `upstream_contracts` SHAs for any `contract` dependencies, performs zero Git pushes or PR creations, and exits `0`

#### Scenario: Live claim executes atomic CAS push and opens Draft PR
- **WHEN** `sdo claim <change> --harness codex --agent thread-1 --json` runs online on a `ready_to_claim` change with no blocking conflict errors
- **THEN** it creates `sdo/impl/<change>` off `origin/main` with an empty lease commit (`chore(sdo): claim <change>`), pushes via `ForgeAdapter.pushLeaseBranchAtomically`, opens a Draft PR containing the `<!-- sdo:v1 ... -->` trailer (with `upstream_contracts` hashes), and outputs a JSON lease receipt

#### Scenario: Claim fails safely when offline, not ready, or raced
- **WHEN** `sdo claim <change>` runs offline, on a change not in `ready_to_claim`, or when `pushLeaseBranchAtomically` returns `already-claimed`
- **THEN** it exits with status `1`, prints an actionable reason, and never force-pushes or overwrites an existing remote lease

### Requirement: Harness-agnostic handoff brief (`sdo brief`)
`sdo brief <change> [--json] [--offline]` SHALL emit a deterministic, self-contained context packet readable by any interactive harness, orchestrator, or persistent background agent, including resolved intra-PR `taskWaves` when `tasks.md` is present.

#### Scenario: Brief includes artifact paths, upstream Interface Contracts, and active warnings
- **WHEN** `sdo brief <change>` runs for a change present on `main` or in an open Spec PR
- **THEN** it outputs the change goal (`proposal.md` Why), artifact file paths, dependency list with `hard`/`contract` mode and extracted upstream `## Interface Contracts` excerpts, declared `shared_surfaces`, any active conflict/drift warnings, and the repository verify command (`pnpm verify`)

#### Scenario: Brief includes resolved intra-PR `taskWaves` when `tasks.md` is present
- **WHEN** `sdo brief <change> [--json]` runs for a change with `openspec/changes/<change>/tasks.md`
- **THEN** `BriefPayload.taskWaves` includes the resolved deterministic execution waves, source provenance, validity flag, and any task-wave diagnostics alongside the standard brief sections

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

### Requirement: Bundled SDO schema and skill assets in `@sdo/cli`
The `@sdo/cli` package SHALL bundle the canonical `sdo` OpenSpec schema and four SDO agent skills into `packages/cli/assets/` during build, publish `"files": ["dist", "assets"]`, and resolve them package-relative so `sdo init` works identically from monorepo checkouts and npm installs.

#### Scenario: Build step bundles canonical schema and skills into `@sdo/cli` package assets
- **WHEN** `pnpm --filter @sdo/cli build` runs
- **THEN** `packages/cli/assets/schemas/sdo/` contains `schema.yaml` and all 5 template files (`proposal.md`, `coordination.yaml`, `spec.md`, `design.md`, `tasks.md`) and `packages/cli/assets/skills/` contains `SKILL.md` for `sdo-plan-portfolio`, `sdo-dispatch`, `sdo-execute`, and `sdo-reconcile`, matching the canonical repository files byte-for-byte with no stale leftover files

#### Scenario: Automated verification enforces parity between bundled assets and canonical repository files
- **WHEN** the `@sdo/cli` test suite runs
- **THEN** tests verify that `packages/cli/package.json` includes both `"dist"` and `"assets"` in `"files"` and that every file under `packages/cli/assets/` matches the canonical `openspec/schemas/sdo/` and `skills/sdo-*` files byte-for-byte

### Requirement: Non-destructive repository bootstrap (`sdo init`)
`sdo init [--skills-dir <dir>] [--verify-cmd <cmd>] [--cli-pkg <pkg>] [--no-ci] [--no-skills] [--no-agents] [--force] [--dry-run] [--json]` SHALL bootstrap any existing Git repository with SDO schema, configuration, agent skills, GitHub Actions CI gate, and `AGENTS.md` protocol instructions without silently clobbering user files.

#### Scenario: Initializing a clean Git repository scaffolds all SDO files and returns structured JSON
- **WHEN** `sdo init --json` runs inside a clean Git repository without existing SDO files
- **THEN** it copies `openspec/schemas/sdo/` (`schema.yaml` + 5 templates), creates `openspec/config.yaml` with `schema: sdo`, copies the 4 SDO skills into `skills/sdo-*/SKILL.md`, writes `.github/workflows/sdo-check.yml` (with `ready_for_review` trigger, change-scoped online `npx --yes <cli-pkg> check <change> --ci` on SDO PRs, `--ci --offline` on `push` to `main` and non-SDO branches, and the resolved verify command), creates `AGENTS.md` with `<!-- sdo:agents:start -->` ... `<!-- sdo:agents:end -->` markers, prints JSON `{ ok: true, dryRun: false, cwd, actions, warnings, nextSteps }`, and exits `0`

#### Scenario: Defaults auto-detect `--verify-cmd` and resolve `--cli-pkg` at runtime
- **WHEN** `sdo init` runs without `--verify-cmd` or `--cli-pkg`
- **THEN** `--skills-dir` defaults to `"skills"`, `--verify-cmd` auto-detects from the target repository's `package.json` scripts (`verify` preferred over `test`, respecting detected package manager, falling back to `"pnpm verify"` with a warning when neither script is present), and `--cli-pkg` defaults at runtime to `@sdo/cli`'s own `package.json` `name` field rather than a hardcoded string

#### Scenario: Non-destructive re-run preserves user config, updates managed `AGENTS.md` markers, and skips differing unmanaged files
- **WHEN** `sdo init` runs without `--force` in a repository that already has `openspec/config.yaml` (with existing `context:`/`rules:` sections), an `AGENTS.md` file (either without markers or with an outdated `<!-- sdo:agents:start -->` ... `<!-- sdo:agents:end -->` block), and a user-modified `.github/workflows/sdo-check.yml` or skill file
- **THEN** it updates `openspec/config.yaml` to set `schema: sdo` while preserving existing `context:` and `rules:` verbatim, idempotently appends or replaces only the `<!-- sdo:agents:start -->` ... `<!-- sdo:agents:end -->` section in `AGENTS.md`, records differing unmanaged files as `status: "skipped"` with an explanatory `reason` instead of overwriting them, and exits `0`
- **AND** immediately re-running `sdo init` reports every managed file as `status: "skipped"` (`already up to date`)

#### Scenario: `--force` overwrites differing files and opt-out flags omit optional artifacts
- **WHEN** `sdo init --force --no-ci --no-skills --no-agents --json` runs
- **THEN** it omits `.github/workflows/sdo-check.yml`, the skills directory, and `AGENTS.md` completely, overwrites any differing files under `openspec/schemas/sdo/` reporting `status: "updated"`, and exits `0`

#### Scenario: `--dry-run` previews all planned actions with zero filesystem writes
- **WHEN** `sdo init --dry-run --json` runs inside a Git repository
- **THEN** it computes and emits the full `InitPayload` (`ok: true`, `dryRun: true`, `actions` showing each planned `"created"` / `"updated"` / `"skipped"` entry, `warnings`, and `nextSteps`) while performing zero filesystem mutations and exits `0`

#### Scenario: Fails cleanly outside a Git repository
- **WHEN** `sdo init [--dry-run] [--json]` runs in a directory where `git rev-parse --show-toplevel` fails
- **THEN** it performs zero filesystem writes, reports an actionable error (structured JSON `{ ok: false, error, ... }` in `--json` mode or concise stderr message in human mode), and exits with status `1`

### Requirement: Intra-PR task wave planning and scope verification (`sdo tasks`)
`sdo tasks <change> [--check-scope <task-id>] [--base <ref>] [--json] [--offline]` SHALL compute deterministic intra-PR execution waves from `openspec/changes/<change>/tasks.md` (preferring the local working tree during Phase 2 refinement) and mechanically verify git diffs against a task's declared `owns` globs.

#### Scenario: `sdo tasks <change> --json` emits deterministic execution waves
- **WHEN** a Manager Agent runs `sdo tasks <change> --json` (online or with `--offline`)
- **THEN** it loads `openspec/changes/<change>/tasks.md` (preferring the local working tree if present, otherwise `baseRef` or open Spec PR), resolves waves via `resolveTaskWaves`, outputs `TaskWavesPayload` JSON (`ok`, `change`, `source`, `tasks`, `waves`, `diagnostics`), and exits `0` when valid (`1` when task annotations or dependencies contain error-severity diagnostics)

#### Scenario: `sdo tasks <change> --check-scope <task-id>` verifies git diff against declared `owns` globs
- **WHEN** a Manager Agent runs `sdo tasks <change> --check-scope 1.1 [--base <ref>] --json`
- **THEN** it collects repo-relative changed and untracked files relative to `--base` (defaulting to `HEAD` so both committed sub-worktree diffs and uncommitted local edits are checked), evaluates them via `checkTaskScope`, outputs `TaskScopePayload` JSON (`ok`, `change`, `taskId`, `baseRef`, `owns`, `changedFiles`, `allowedFiles`, `violations`, `diagnostics`), and exits `0` when in scope or `1` on any violation

### Requirement: CLI version flag (`--version`, `-v`)
The `sdo` CLI (`@gremlin961/sdo-cli`) SHALL support top-level `--version` and `-v` flags to print the installed CLI package version resolved at runtime from `package.json`, document the flag in top-level help output, and reject trailing arguments or subcommand-scoped `--version`/`-v` invocations as usage errors.

#### Scenario: Top-level `sdo --version` and `sdo -v` print package version and exit 0
- **WHEN** a user or agent runs `sdo --version` or `sdo -v` (inside or outside a Git repository and without forge/network access)
- **THEN** the CLI resolves the `version` field from `@gremlin961/sdo-cli`'s `package.json` at runtime, writes `<version>\n` to stdout, writes nothing to stderr, and exits with status `0`

#### Scenario: Top-level help output documents `--version, -v`
- **WHEN** a user runs `sdo --help`, `sdo -h`, or `sdo help`
- **THEN** the top-level `Options:` section lists `--version, -v` alongside `--help, -h`

#### Scenario: `resolveCliVersion` resolves `package.json` at runtime with graceful fallback
- **WHEN** `resolveCliVersion(packageJsonPath?)` is called with a readable `package.json` containing a non-empty string `version`
- **THEN** it returns the trimmed `version` string
- **AND** when the target `package.json` is missing, unreadable, invalid JSON, or lacks a non-empty string `version`, `resolveCliVersion` returns `"0.0.0"` without throwing

#### Scenario: Trailing arguments and subcommand-scoped `--version`/`-v` fail with usage error
- **WHEN** a user runs `sdo --version` or `sdo -v` with trailing arguments (for example `sdo --version extra` or `sdo -v --json`) or passes `--version` / `-v` to a subcommand (for example `sdo status --version` or `sdo graph -v`)
- **THEN** `parseArgs` returns `{ kind: "error", message }`, `runCli` writes the usage error to stderr, writes nothing to stdout, and exits with status `2`
