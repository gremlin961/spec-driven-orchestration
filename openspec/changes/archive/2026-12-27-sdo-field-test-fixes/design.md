## Context

See [proposal.md](proposal.md). Four targeted fixes discovered during end-to-end multi-workstream field testing of SDO.

## Goals / Non-Goals

**Goals:**
- Eliminate false-positive `pending-contract-drift` warnings on archiving Impl PRs without hiding genuine pre-archive contract edits.
- Suppress `shared-surface-overlap` warnings across transitively `hard`-ordered change pairs while preserving warnings for concurrent siblings and `contract`-mode pairs.
- Preserve archived changes in `sdo status --portfolio <tag>` output.
- Prevent module-path import ambiguity in `## Interface Contracts` via clearer `sdo` schema template and instructions.

**Non-Goals:**
- Altering `coordination.yaml` v1 schema or breaking existing `LoadedRepoPortfolio` fields.

## Decisions

1. **Archive-path fallback in `loadOpenPrContents` (`packages/cli/src/loader.ts`):**
   - *Decision:* When loading an open Impl PR's `inFlightImplAmendment`, inspect `changedFiles` for an archive path matching `^openspec/changes/archive/(\d{4}-\d{2}-\d{2}-<change>)/`. If `openspec/changes/<change>/` yields no files at `pr.headSha` and an archive prefix exists for `<change>`, read `coordination.yaml`, `design.md`, and `specs/**/*.md` from that archive prefix instead.
   - *Rationale:* Preserves exact contract hash equality when `openspec archive` moves files unchanged, while still detecting genuine contract edits made prior to archiving.
2. **Transitive `hard`-first ordering check (`packages/conflicts/src/detector.ts`):**
   - *Decision:* Suppress `shared-surface-overlap` for `(A, B)` iff `isHardOrderedAfter(A, B) || isHardOrderedAfter(B, A)`, where `isHardOrderedAfter(X, Y)` holds when `X` has a direct `mode === "hard"` edge to some `Z` and `Y` is reachable from `Z` via zero or more `hard` or `contract` edges (`X --hard--> Z --(hard|contract)*--> Y`).
   - *Rationale:* `X --hard--> Z` guarantees `X.start > Z.archive`, and `Z --(hard|contract)*--> Y` guarantees `Z.archive > Y.archive` (by the mandatory `contract` reconciliation gate), so `X` and `Y` can never implement concurrently. Conversely, `B --contract--> A` has a `contract` first edge and is NOT suppressed.
3. **Archived portfolio metadata (`packages/cli/src/loader.ts`, `packages/cli/src/index.ts`, `packages/cli/src/commands/status.ts`):**
   - *Decision:* Extend `ArchivedContractInfo` with `portfolios: Record<ChangeId, string>` parsed from each archived change's `coordination.yaml`, expose optional `archivedPortfolios?: Record<ChangeId, string>` on `LoadedRepoPortfolio`, and include matching archived change IDs in `runStatusCommand`'s `--portfolio` filter set.
4. **Canonical import path convention in `openspec/schemas/sdo/`:**
   - *Decision:* Update `schema.yaml` (`design` artifact instruction) and `templates/design.md` (`## Interface Contracts` example) to show canonical barrel/module import comments.

## Interface Contracts

```ts
// packages/cli/src/index.ts (additive optional field on LoadedRepoPortfolio)
export interface LoadedRepoPortfolio {
  baseRef: string;
  forgeAvailable: boolean;
  offlineReason?: string;
  snapshot: PortfolioSnapshot;
  graph: DependencyGraphResult;
  conflicts: ConflictReport;
  state: DerivedPortfolioState;
  archivedPortfolios?: Record<ChangeId, string>;
}
```

## Risks / Trade-offs

- **Risk:** Cyclic dependency graphs during `isHardOrderedAfter` traversal. → **Mitigation:** Track a `visited` `Set<ChangeId>` during BFS/DFS so cycles terminate safely in `O(V + E)`.
