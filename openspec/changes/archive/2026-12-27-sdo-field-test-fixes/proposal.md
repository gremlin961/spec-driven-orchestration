## Why

Real-world multi-workstream testing of SDO uncovered four concrete rough edges: false-positive `pending-contract-drift` warnings when an upstream Impl PR archives its change, noisy `shared-surface-overlap` warnings across transitively `hard`-ordered changes that cannot run concurrently, `sdo status --portfolio <tag>` omitting archived changes from that portfolio, and module-path ambiguity in `## Interface Contracts` templates. Fixing all four sharpens SDO's signal-to-noise ratio for multi-agent workflows.

## What Changes

- **Archive-aware Impl PR amendment loading (`@sdo/cli`):** When an open Impl PR moves `openspec/changes/<change>/` to `openspec/changes/archive/YYYY-MM-DD-<change>/` via `openspec archive`, `loadRepoPortfolio` reads the archived folder at `pr.headSha` so unchanged contracts compute the identical `ContractHash` and do not emit false-positive `pending-contract-drift` warnings (while real pre-archive contract edits are still detected).
- **Transitive `hard`-dependency filtering for `shared-surface-overlap` (`@sdo/conflicts`):** `detectPortfolioConflicts` suppresses `shared-surface-overlap` warnings between any pair of changes `(A, B)` where one transitively depends on the other starting with a `hard` dependency edge (`X --hard--> Z --(hard|contract)*--> Y`), since those two changes can never execute concurrently.
- **Portfolio tag visibility for archived changes (`@sdo/cli`):** `loadArchivedContractInfo` extracts `portfolio` from each archived change's `coordination.yaml`, exposes `archivedPortfolios` on `LoadedRepoPortfolio`, and `sdo status --portfolio <tag>` includes matching archived changes alongside active changes.
- **Canonical module import guidance in `sdo` schema (`openspec/schemas/sdo/`):** Update `openspec/schemas/sdo/templates/design.md` and `openspec/schemas/sdo/schema.yaml` to instruct authors to document canonical module/barrel import paths (e.g., `// Exported from "./index.js"` or explicit per-module subheadings) inside `## Interface Contracts`.

### Non-Goals

- Changing `sdo` CLI command names, exit codes, or `coordination.yaml` v1 schema keys.
- Suppressing `shared-surface-overlap` for `contract`-mode dependencies (which *do* implement concurrently and still benefit from overlap warnings).

## Capabilities

### New Capabilities

*(None.)*

### Modified Capabilities

- `conflict-detection`: Suppress `shared-surface-overlap` warnings across change pairs ordered by a transitive `hard`-first dependency path.
- `sdo-cli`: Resolve archived change folders on open Impl PRs when computing in-flight amendments, and include matching archived changes in `sdo status --portfolio <tag>`.
- `sdo-schema`: Guide authors to include canonical module/barrel import paths in `## Interface Contracts`.

## Impact

- **Files & Packages:** Updates `packages/conflicts/src/detector.ts`, `packages/cli/src/loader.ts`, `packages/cli/src/index.ts`, `packages/cli/src/commands/status.ts`, `openspec/schemas/sdo/schema.yaml`, `openspec/schemas/sdo/templates/design.md`, and unit tests.
- **Dependencies:** None.
- **Shared Surfaces:** `openspec/schemas/sdo/schema.yaml`, `packages/cli/src/index.ts`.
