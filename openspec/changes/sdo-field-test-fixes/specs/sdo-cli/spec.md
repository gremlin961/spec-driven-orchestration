## MODIFIED Requirements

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
