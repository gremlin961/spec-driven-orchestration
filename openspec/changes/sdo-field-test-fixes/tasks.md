## 1. Conflict Detection (`@sdo/conflicts`)

- [ ] 1.1 Update `detectPortfolioConflicts` in `packages/conflicts/src/detector.ts` to suppress `shared-surface-overlap` for pairs ordered by a transitive `hard`-first dependency path (`X --hard--> Z --(hard|contract)*--> Y`) with cycle-safe traversal, and add unit tests in `packages/conflicts/src/detector.test.ts` verifying suppression for direct `hard` and `hard -> contract` chains while preserving warnings for `contract`-only pairs and siblings

## 2. Portfolio Loader & Status Filtering (`@sdo/cli`)

- [ ] 2.1 Update `loadOpenPrContents` in `packages/cli/src/loader.ts` to fall back to `openspec/changes/archive/YYYY-MM-DD-<change>/` when an open Impl PR archives its change folder, and add unit tests verifying zero false-positive `pending-contract-drift` on unchanged archived PRs while still catching real pre-archive contract edits
- [ ] 2.2 Extract `portfolios` in `loadArchivedContractInfo` (`packages/cli/src/loader.ts`), expose `archivedPortfolios` on `LoadedRepoPortfolio` (`packages/cli/src/index.ts`), update `runStatusCommand` (`packages/cli/src/commands/status.ts`) to include matching archived changes in `--portfolio` filtering, and add unit tests in `packages/cli/src/commands.test.ts`

## 3. SDO Schema Template & Instructions

- [ ] 3.1 Update `openspec/schemas/sdo/schema.yaml` and `openspec/schemas/sdo/templates/design.md` to guide authors to specify canonical module or barrel import paths inside `## Interface Contracts`, and verify `openspec schema validate sdo` exits `0`

## 4. Verification & Archive

- [ ] 4.1 Run `rm -rf packages/*/dist && pnpm verify`, `pnpm sdo check --offline`, `openspec schema validate sdo`, `openspec validate --all --strict`, and `openspec validate --archived --strict` before and after archiving `sdo-field-test-fixes`
