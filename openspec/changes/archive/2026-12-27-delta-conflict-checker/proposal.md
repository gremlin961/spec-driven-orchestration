## Why

In a multi-human, multi-agent workflow, waiting until `git merge` or `openspec archive` to discover overlapping delta specs, shared-surface collisions, or mid-flight interface contract edits causes expensive integration thrash. Implementing the 3-source Portfolio Snapshot builder and structural conflict/drift checker in `@sdo/conflicts` shifts collision detection left to Phase 1 Spec PRs and in-flight Impl PRs across `main`, open Spec PRs, and open Impl PRs.

## What Changes

- Add workspace package `packages/conflicts/` (`@sdo/conflicts`) depending solely on `@sdo/core` (zero forge/network I/O, zero overlap with parallel sibling `github-forge-adapter`).
- Implement `buildPortfolioSnapshot` merging committed `main` changes, archived changes, open Spec PR changes, and open Impl PR mid-flight `openspec/` amendments into a single deterministic `PortfolioSnapshot` with explicit provenance and computed `ContractHash` digests.
- Implement `parseDeltaSpec` to parse OpenSpec delta spec Markdown (`ADDED`, `MODIFIED`, `REMOVED`, `RENAMED` requirements) cleanly while ignoring headings inside CommonMark fenced code blocks.
- Implement `globsPotentiallyOverlap` for deterministic static overlap checks between `shared_surfaces` glob patterns.
- Implement `detectPortfolioConflicts` producing structured `ConflictReport` findings (with provenance per involved change) for:
  - `(capability-path, requirement-name)` collisions (`delta-requirement-collision`, error) and same-capability concurrent edits (`capability-co-edit`, warning).
  - Concurrent `shared_surfaces` glob overlaps (`shared-surface-overlap`, warning).
  - Committed upstream contract changes (`contract-drift`, error), archived upstream `contract` deps awaiting reconciliation (`upstream-contract-archived`, error), and unmerged upstream Impl PR contract edits (`pending-contract-drift`, warning).
- Emit `reconcileReasonsByChange` directly consumable by `@sdo/forge`'s `derivePortfolioState`.

### Non-Goals

- GitHub API / `gh` CLI calls, Git subprocess execution, PR trailer parsing, or live branch leasing (owned by parallel sibling `github-forge-adapter`).
- CLI command wiring (`sdo conflicts`, `sdo check`), CI GitHub Actions workflows, or agent skills (owned by Wave 3 `sdo-cli-and-execute-skill`).
- LLM-based semantic diffing (v0 conflict detection is strictly deterministic and structural).

## Capabilities

### New Capabilities

- `portfolio-snapshot`: Deterministic 3-source Portfolio Snapshot assembly across `main`, open Spec PRs, and open Impl PRs with provenance tracking and contract hashing.
- `conflict-detection`: Structural `(capability, requirement)` delta-spec overlap analysis, `shared_surfaces` glob overlap detection, and `contract-drift` / `pending-contract-drift` detection.

### Modified Capabilities

*(None.)*

## Impact

- **Files & Packages:** Adds `packages/conflicts/` (`@sdo/conflicts`). Zero source-file overlap with parallel sibling `github-forge-adapter`.
- **Dependencies:** Depends on `sdo-schema-and-core` (`hard`, already archived on `main`). Required as a `hard` dependency by Wave 3 `sdo-cli-and-execute-skill`.
- **Shared Surfaces:** `pnpm-lock.yaml` (if workspace lockfile refreshes during install).
