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
`sdo check [change] [--ci] [--json] [--offline]` SHALL act as the single pre-PR and GitHub Actions gate combining DAG validation, stock OpenSpec validation, conflict/drift checks, and `contract` reconciliation enforcement.

#### Scenario: `sdo check` fails on DAG errors, OpenSpec errors, conflict errors, or unsatisfied contract reconciliation
- **WHEN** `sdo check` runs and any of the following fail: invalid `coordination.yaml`/DAG, non-zero `openspec validate --all --strict --json`, error-severity `sdo conflicts` findings, or a non-draft Impl PR in `needs_reconcile` state
- **THEN** `sdo check` reports all aggregated diagnostics and exits with status `1`

#### Scenario: `sdo check` succeeds when all gates pass
- **WHEN** DAG validation, `openspec validate --all --strict --json`, conflict error checks, and contract reconciliation gates all pass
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
`sdo brief <change> [--json] [--offline]` SHALL emit a deterministic, self-contained context packet readable by any interactive harness, orchestrator, or persistent background agent.

#### Scenario: Brief includes artifact paths, upstream Interface Contracts, and active warnings
- **WHEN** `sdo brief <change>` runs for a change present on `main` or in an open Spec PR
- **THEN** it outputs the change goal (`proposal.md` Why), artifact file paths, dependency list with `hard`/`contract` mode and extracted upstream `## Interface Contracts` excerpts, declared `shared_surfaces`, any active conflict/drift warnings, and the repository verify command (`pnpm verify`)
