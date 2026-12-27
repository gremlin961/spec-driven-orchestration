# portfolio-snapshot Specification

## Purpose
Defines the deterministic 3-source Portfolio Snapshot assembly that merges committed `main` changes, archived changes, open Spec PRs, and open Impl PR mid-flight spec amendments with explicit provenance and contract hashes.

## Requirements

### Requirement: Unified 3-source portfolio snapshot assembly
`buildPortfolioSnapshot` SHALL merge change data from `main`, open Spec PRs, and open Impl PRs deterministically while preserving source provenance and never allowing unmerged Spec PRs to overwrite committed `main` entries.

#### Scenario: Main and open Spec PRs are merged with distinct provenance
- **WHEN** `buildPortfolioSnapshot` receives active change `A` from `main` and in-flight change `B` from an `open-spec-pr` (PR #12 by `@alice`)
- **THEN** the returned snapshot contains both `A` (`provenance.source === "main"`) and `B` (`provenance.source === "open-spec-pr"`, `prNumber: 12`, `author: "alice"`) with parsed `CoordinationManifest` and computed `ContractHash`

#### Scenario: Open Impl PR spec edits are captured as mid-flight amendments without mutating main baseline
- **WHEN** change `A` exists on `main` and an open Impl PR for `A` modifies `specs/` or `design.md`
- **THEN** `A` retains its committed `main` provenance and baseline `contractHash`, AND attaches `inFlightImplAmendment` carrying the PR metadata and the amended `contractHash`

#### Scenario: Duplicate open Spec PRs for the same change ID emit a diagnostic
- **WHEN** two distinct open Spec PRs propose the same `change` ID
- **THEN** `buildPortfolioSnapshot` records an `error`-severity diagnostic with code `DUPLICATE_SPEC_PR` naming both PR numbers rather than silently dropping one

#### Scenario: Invalid coordination.yaml in any source surfaces structured diagnostics
- **WHEN** a change on `main` or in an open Spec PR contains malformed or schema-invalid `coordination.yaml`
- **THEN** `buildPortfolioSnapshot` forwards the `@sdo/core` diagnostics tagged with the change ID and continues processing remaining valid changes
