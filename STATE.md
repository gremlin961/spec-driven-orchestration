# STATE.md

## Current Release & Status

- **Stage:** v0 Wedge — Wave 2 (`delta-conflict-checker`) implemented and ready for review (PR #5)
- **OpenSpec version verified:** `1.11.0` (`openspec/config.yaml` default schema switched to `sdo`; `openspec/schemas/sdo/` validated)
- **Package / CLI:** `pnpm` workspace + `@sdo/core` (`packages/core/`, 16 tests) and `@sdo/conflicts` (`packages/conflicts/`, 32 tests) built and passing `pnpm verify`
- **Git remote:** `git@github.com:gremlin961/spec-driven-orchestration.git`

## Planned v0 Wedge DAG

| Wave | Change ID | Lane | Dependencies | Scope | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `sdo-schema-and-core` | `feature` | — | `openspec/schemas/sdo/`, `coordination.yaml` schema, DAG resolver, contract hasher, TS package scaffold | Merged (PR #2) |
| 2 | `github-forge-adapter` | `feature` | `sdo-schema-and-core` (`contract`) | `ForgeAdapter` interface, `gh`-backed `GitHubForgeAdapter`, `GitOnlyAdapter`, PR trailer parser, FSM derivation | Ready for Phase 1 Spec PR |
| 2 | `delta-conflict-checker` | `feature` | `sdo-schema-and-core` (`hard`) | 3-source `(capability, requirement)` delta-spec overlap, `shared_surfaces` overlap, contract-drift detection | Implemented & archived; ready for review (PR #5) |
| 3 | `sdo-cli-and-execute-skill` | `feature` | `github-forge-adapter` (`hard`), `delta-conflict-checker` (`hard`) | 7 CLI commands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`), `sdo-execute` skill, CI workflow | Planned |

## Active / Parked Changes

- `delta-conflict-checker` — Phase 2 Impl & Archive PR #5 (`sdo/impl/delta-conflict-checker`), awaiting human merge.

## Open Bugs & Blockers

- None.
