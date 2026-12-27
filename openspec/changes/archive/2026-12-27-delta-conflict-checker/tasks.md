## 1. `@sdo/conflicts` Package Scaffold

- [x] 1.1 Scaffold `packages/conflicts/` (`package.json`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `src/index.ts`) depending on `@sdo/core` (`workspace:*`) and verify `pnpm install && pnpm --filter @sdo/conflicts typecheck` succeeds

## 2. Unified 3-Source Portfolio Snapshot Builder

- [x] 2.1 Implement `buildPortfolioSnapshot` in `packages/conflicts/src/snapshot.ts` merging `mainChanges`, `archivedChanges`, `openSpecPrChanges`, and `openImplAmendments` with manifest validation, `ContractHash` computation, and `DUPLICATE_SPEC_PR` diagnostics, and verify unit tests cover all three sources, mid-flight amendments, and invalid manifests

## 3. Structural Delta-Spec Parser & Glob Overlap Matcher

- [x] 3.1 Implement `parseDeltaSpec` in `packages/conflicts/src/delta-parser.ts` handling `ADDED`, `MODIFIED`, `REMOVED`, and `RENAMED` (`FROM:`/`TO:`) blocks while ignoring CommonMark fenced code blocks, and verify unit tests cover all four operations and fenced-heading edge cases
- [x] 3.2 Implement `globsPotentiallyOverlap` in `packages/conflicts/src/glob-overlap.ts` using memoized segment/character intersection for `*`, `?`, and `**`, and verify unit tests cover exact matches, directory wildcards, `**` globs, and disjoint paths

## 4. Portfolio Conflict & Contract-Drift Analyzer

- [x] 4.1 Implement `detectPortfolioConflicts` in `packages/conflicts/src/detector.ts` detecting `delta-requirement-collision`, `capability-co-edit`, `shared-surface-overlap`, `contract-drift`, `pending-contract-drift`, and `upstream-contract-archived`, populating `reconcileReasonsByChange` and supporting `targetChange` filtering, and verify unit tests cover every conflict kind and provenance output

## 5. Verification & Archive

- [x] 5.1 Export the complete `@sdo/conflicts` contract surface from `packages/conflicts/src/index.ts`, verify `dist/index.d.ts` matches `design.md#interface-contracts`, and run `pnpm verify` and `openspec validate --all --strict`
- [x] 5.2 Update `STATE.md` and `JOURNAL.md` with implementation status before archiving
