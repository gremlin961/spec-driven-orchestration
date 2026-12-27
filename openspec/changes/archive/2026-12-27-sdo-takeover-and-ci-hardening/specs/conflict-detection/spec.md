## MODIFIED Requirements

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
