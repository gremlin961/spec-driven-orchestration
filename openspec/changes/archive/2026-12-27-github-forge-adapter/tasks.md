## 1. `@sdo/forge` Package Scaffold

- [x] 1.1 Scaffold `packages/forge/` (`package.json`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `src/index.ts`) depending on `@sdo/core` (`workspace:*`) and verify `pnpm install && pnpm --filter @sdo/forge typecheck` succeeds

## 2. PR Metadata Trailer Codec

- [x] 2.1 Implement `parseSdoPrTrailer` and `upsertSdoPrTrailer` in `packages/forge/src/trailer.ts` supporting `<!-- sdo:v1 ... -->` YAML blocks, forward-compatible unknown-key tolerance, and prose preservation, and verify unit tests cover valid trailers, malformed trailers, unknown keys, insert, and in-place replacement

## 3. ForgeAdapter Implementations (`GitHubForgeAdapter` & `GitOnlyAdapter`)

- [x] 3.1 Implement `ForgeAdapter` types and default `execFile`-based `CommandRunner` in `packages/forge/src/adapter.ts` and verify TypeScript compilation passes cleanly
- [x] 3.2 Implement `GitHubForgeAdapter` in `packages/forge/src/github.ts` with paginated GraphQL open-PR fetching, `openspec/`-scoped changed files, ref file reads (`null` on missing), remote `sdo/impl/*` branch listing, atomic `--force-with-lease=refs/heads/<branch>:` lease push, Draft PR creation, and trailer update, and verify unit tests with mocked `CommandRunner` cover all paths including race rejection (`already-claimed`) and mixed `statusCheckRollup` entries
- [x] 3.3 Implement `GitOnlyAdapter` in `packages/forge/src/git-only.ts` with `availability: "offline"`, local `origin/*` ref reading, and explicit offline errors on PR mutations, and verify unit tests cover offline behavior

## 4. Derived Portfolio FSM & Lease Health

- [x] 4.1 Implement `derivePortfolioState` in `packages/forge/src/state-machine.ts` handling all 9 lifecycle states, `contract` reconciliation gating before `ready_for_review`, offline conservative gating, lease staleness (`staleAfterMs`), and orphan branch detection (`orphanGraceMs`), and verify unit tests cover every state transition and edge case

## 5. Verification & Archive

- [x] 5.1 Export the complete `@sdo/forge` contract surface from `packages/forge/src/index.ts`, verify `dist/index.d.ts` matches `design.md#interface-contracts`, and run `pnpm verify` and `openspec validate --all --strict`
- [x] 5.2 Update `STATE.md`, `JOURNAL.md`, and `docs/runbooks/cli-and-forge-adapters.md` with verified GraphQL/`gh` lessons before archiving
