# STATE.md

## Current Release & Status

- **Stage:** v0 Wedge — Wave 2 (`github-forge-adapter`) implemented and ready for review (PR #6); Wave 1 (`sdo-schema-and-core`) archived on `main` (PR #2)
- **OpenSpec version verified:** `1.11.0` (`openspec/config.yaml` default schema switched to `sdo`; `openspec/schemas/sdo/` validated)
- **Packages:** `pnpm` workspace with `@sdo/core` (`packages/core/`, 16 tests) and `@sdo/forge` (`packages/forge/`, 47 tests); `pnpm verify` (typecheck + test + build) passes
- **Git remote:** `git@github.com:gremlin961/spec-driven-orchestration.git`

## Planned v0 Wedge DAG

| Wave | Change ID | Lane | Dependencies | Scope | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `sdo-schema-and-core` | `feature` | — | `openspec/schemas/sdo/`, `coordination.yaml` schema, DAG resolver, contract hasher, TS package scaffold | Archived on `main` (PR #2) |
| 2 | `github-forge-adapter` | `feature` | `sdo-schema-and-core` (`hard`) | `ForgeAdapter` interface, `gh`-backed `GitHubForgeAdapter`, `GitOnlyAdapter`, PR trailer parser, FSM derivation | Ready for review (PR #6) |
| 2 | `delta-conflict-checker` | `feature` | `sdo-schema-and-core` (`contract`) | 3-source `(capability, requirement)` delta-spec overlap, `shared_surfaces` overlap, contract-drift detection | Spec proposed (PR #4) |
| 3 | `sdo-cli-and-execute-skill` | `feature` | `github-forge-adapter` (`hard`), `delta-conflict-checker` (`hard`) | 7 CLI commands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`), `sdo-execute` skill, CI workflow | Planned |

## Active / Parked Changes

- `github-forge-adapter` — Phase 2 Impl & Archive PR #6 (`sdo/impl/github-forge-adapter`), awaiting human merge.
- `delta-conflict-checker` — Phase 1 Spec PR #4 merged proposal on `main`, awaiting implementation.

## Open Bugs & Blockers

- None.
