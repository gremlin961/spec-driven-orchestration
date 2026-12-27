# lease-state-machine Specification

## Purpose
Defines the forward-compatible `<!-- sdo:v1 ... -->` PR metadata trailer codec and the deterministic state machine that derives change lifecycle state, lease ownership, staleness, and orphaned leases from Git and forge inputs.

## Requirements

### Requirement: Forward-compatible SDO PR metadata trailer parsing and upserting
The library SHALL parse and upsert `<!-- sdo:v1 ... -->` YAML comment blocks in PR bodies strictly at change granularity while preserving surrounding PR text and tolerating unknown future keys.

#### Scenario: Parse valid v1 trailer with upstream contract hashes
- **WHEN** `parseSdoPrTrailer` receives a PR body containing a `<!-- sdo:v1 ... -->` comment with `change`, `phase: impl`, `harness`, `agent_id`, and `upstream_contracts`
- **THEN** it returns `{ ok: true, value }` matching `SdoPrMeta` with `version: "v1"`

#### Scenario: Unknown future fields in a v1 trailer are ignored rather than failing
- **WHEN** `parseSdoPrTrailer` encounters a `<!-- sdo:v1 ... -->` block containing an unrecognized optional key
- **THEN** parsing succeeds and returns the recognized `SdoPrMeta` fields without error

#### Scenario: Upserting trailer preserves human-authored PR description
- **WHEN** `upsertSdoPrTrailer(body, meta)` runs on a PR body with or without an existing `<!-- sdo:v1 ... -->` block
- **THEN** it inserts or replaces only the `<!-- sdo:v1 ... -->` block while leaving all other PR body content intact

### Requirement: Deterministic multi-human change lifecycle state derivation
`derivePortfolioState` SHALL deterministically map each change to its live SDO lifecycle state using `DependencyGraphResult`, open Spec/Impl PRs, archived changes, contract-drift flags, and remote `sdo/impl/*` refs.

#### Scenario: Spec merged with satisfied dependencies and no active lease is ready to claim
- **WHEN** a change exists on `main` with `allDependenciesSatisfied === true`, `forgeAvailable === true`, and no open Impl PR or remote `sdo/impl/<change>` ref
- **THEN** `derivePortfolioState` derives state `"ready_to_claim"`

#### Scenario: Offline forge never fabricates ready-to-claim status
- **WHEN** `derivePortfolioState` runs with `forgeAvailable: false`
- **THEN** changes on `main` are NOT marked `"ready_to_claim"` and instead report forge unavailability in `blockedReasons`

#### Scenario: Active Draft Impl PR establishes lease and transitions on reconcile or block signals
- **WHEN** a change has an open Draft Impl PR on `sdo/impl/<change>` (or a PR carrying a matching `<!-- sdo:v1 ... -->` trailer)
- **THEN** `derivePortfolioState` derives `"implementing"` with lease owner derived from PR `author` plus trailer `harness`/`agent_id`
- **AND** transitions to `"needs_reconcile"` when `reconcilePendingChanges` includes the change (e.g., upstream `contract` dep archived or contract hash drifted) or PR carries label `sdo:needs-reconcile`
- **AND** transitions to `"blocked_exception"` when PR carries label `sdo:blocked`

#### Scenario: Contract dependency blocks ready-for-review until upstream archives and reconciles
- **WHEN** a non-draft Impl PR exists for a change that has an unarchived `contract` dependency or pending contract reconciliation
- **THEN** `derivePortfolioState` reports `"needs_reconcile"` rather than `"ready_for_review"` and includes an explicit reconciliation reason

### Requirement: Lease staleness and orphaned branch detection without silent stealing
`derivePortfolioState` SHALL classify lease health as `active`, `stale`, or `orphaned` using last commit timestamps so operators can triage abandoned leases explicitly.

#### Scenario: Stale draft PR detected from last commit timestamp
- **WHEN** an open Draft Impl PR's `lastCommitAt` is older than `staleAfterMs` (default `24h`) relative to `now`
- **THEN** its derived lease reports `health: "stale"` while keeping the PR and branch untouched

#### Scenario: Orphaned remote lease branch detected past grace window
- **WHEN** a remote branch `sdo/impl/<change>` exists with no matching open Impl PR and its tip commit is older than `orphanGraceMs` (default `10m`) relative to `now`
- **THEN** `derivePortfolioState` reports an orphaned lease with `health: "orphaned"` and prevents `ready_to_claim` until explicitly resolved by a human
