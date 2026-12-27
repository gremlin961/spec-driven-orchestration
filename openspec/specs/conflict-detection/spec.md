# conflict-detection Specification

## Purpose
Defines deterministic structural delta-spec parsing, cross-workstream `(capability, requirement)` and `shared_surfaces` collision detection, and `contract-drift` / `pending-contract-drift` analysis across `main` and open PRs.

## Requirements

### Requirement: Structural OpenSpec delta-spec parsing
`parseDeltaSpec` SHALL parse delta-spec Markdown files into structured `(capability, operation, requirement)` records across `ADDED`, `MODIFIED`, `REMOVED`, and `RENAMED` sections while ignoring Markdown headings inside fenced code blocks.

#### Scenario: Parses all four delta operations including RENAMED pairs
- **WHEN** `parseDeltaSpec("user-auth", markdown)` parses sections `## ADDED Requirements`, `## MODIFIED Requirements`, `## REMOVED Requirements`, and `## RENAMED Requirements` (`FROM:` / `TO:`)
- **THEN** it returns normalized `DeltaRequirementEntry` records for every requirement heading and ignores any `## ` or `### ` lines inside CommonMark backtick or tilde fenced code blocks

### Requirement: Cross-workstream delta-spec collision detection
`detectPortfolioConflicts` SHALL compare parsed delta specs across all concurrent active changes (`main`, open Spec PRs, and open Impl PR amendments) and report collisions with full source provenance.

#### Scenario: Two concurrent changes touching the same capability and requirement produce an error collision
- **WHEN** change `A` (on `main` or an open Spec PR) and change `B` (in an open Spec PR) both declare delta operations targeting the same `(capability, requirement)` (case-insensitive normalized name, including `RENAMED` `FROM:`/`TO:` matches)
- **THEN** `detectPortfolioConflicts` emits a `delta-requirement-collision` finding with `severity: "error"` and provenance for both changes

#### Scenario: Two concurrent changes modifying different requirements in the same capability produce a warning
- **WHEN** change `A` and change `B` both target capability `sdo-core` on disjoint requirement names
- **THEN** `detectPortfolioConflicts` emits a `capability-co-edit` finding with `severity: "warning"` so reviewers notice concurrent capability evolution without blocking unrelated requirements

### Requirement: Shared-surface glob overlap detection
`detectPortfolioConflicts` SHALL flag concurrent active changes whose declared `shared_surfaces` globs can match a common file path, while suppressing noise between changes that cannot implement concurrently due to a transitive `hard`-first dependency order.

#### Scenario: Overlapping directory wildcards and concrete paths are detected
- **WHEN** change `A` declares `shared_surfaces: [".github/workflows/*"]` and change `B` declares `shared_surfaces: [".github/workflows/ci.yml"]` (or both declare `"pnpm-lock.yaml"`) and neither transitively depends on the other via a `hard`-first dependency path
- **THEN** `detectPortfolioConflicts` emits a `shared-surface-overlap` finding with `severity: "warning"` identifying both changes and their overlapping patterns

#### Scenario: Disjoint shared surfaces produce no overlap finding
- **WHEN** change `A` declares `shared_surfaces: ["packages/forge/**"]` and change `B` declares `shared_surfaces: ["packages/conflicts/**"]`
- **THEN** `globsPotentiallyOverlap` returns `false` and no `shared-surface-overlap` finding is emitted

#### Scenario: Transitively hard-ordered changes do not emit shared-surface-overlap warnings
- **WHEN** change `C` depends on `B` (`mode: hard`) and `B` depends on `A` (`mode: contract` or `mode: hard`), and both `C` and `A` (or `C` and `B`) declare the same `shared_surfaces` entry
- **THEN** `detectPortfolioConflicts` suppresses `shared-surface-overlap` for `(C, B)` and `(C, A)` because `C` cannot start until both `B` and `A` are archived
- **AND** `detectPortfolioConflicts` still emits `shared-surface-overlap` for `(B, A)` when `B` depends on `A` in `contract` mode (since `B` and `A` can implement concurrently)

### Requirement: Contract drift and pending-contract-drift detection
`detectPortfolioConflicts` SHALL compare `upstream_contracts` SHAs recorded on open Impl PRs against committed upstream contract hashes, archived upstream status, and in-flight upstream Impl PR amendments, while attributing downstream reconciliation errors strictly to the downstream change when scoped via `targetChange`.

#### Scenario: Committed upstream contract change produces contract-drift error and reconcile reason
- **WHEN** open Impl PR `B` records `upstream_contracts["A"] = "sha256:aaa..."` and `A`'s committed contract hash on `main` is `"sha256:bbb..."`
- **THEN** `detectPortfolioConflicts` emits a `contract-drift` finding with `severity: "error"` and adds an actionable reason to `reconcileReasonsByChange["B"]`

#### Scenario: Unmerged upstream Impl PR contract edit produces pending-contract-drift warning
- **WHEN** open Impl PR `B` matches `A`'s committed `main` contract hash, but `A` has an open Impl PR whose `inFlightImplAmendment.contractHash` differs from `B`'s recorded hash
- **THEN** `detectPortfolioConflicts` emits a `pending-contract-drift` finding with `severity: "warning"` naming `A`'s open Impl PR number before `A` merges

#### Scenario: Archived upstream contract dependency triggers reconciliation requirement
- **WHEN** open Impl PR `B` has a `mode: contract` dependency on `A`, `A` is now present in `archivedChanges`, and `B` has not reconciled against `A`'s final archived contract hash (or `B`'s `baseMainHasArchivedUpstream` is false)
- **THEN** `detectPortfolioConflicts` emits an `upstream-contract-archived` finding with `severity: "error"` and populates `reconcileReasonsByChange["B"]`

#### Scenario: Scoped check on upstream change is not blocked by downstream contract drift
- **WHEN** `detectPortfolioConflicts` is called with `targetChange: "A"` while downstream open Impl PR `B` has a `contract-drift` or `upstream-contract-archived` error referencing upstream `A`
- **THEN** the downstream-owned `contract-drift` / `upstream-contract-archived` error is excluded from `A`'s scoped findings (while remaining an error for `targetChange: "B"` and unscoped portfolio checks)
- **AND** `pending-contract-drift` warnings referencing `A` remain visible for `targetChange: "A"` without failing the error gate
