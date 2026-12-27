# STATE.md

## Current Release & Status

- **Stage:** v0 Wedge — Wave 1 (`sdo-schema-and-core`) implemented and ready for review (PR #2)
- **OpenSpec version verified:** `1.11.0` (`openspec/config.yaml` default schema switched to `sdo`; `openspec/schemas/sdo/` validated)
- **Package / CLI:** `pnpm` workspace + `@sdo/core` (`packages/core/`) built and passing `pnpm verify` (16 unit tests)
- **Git remote:** `git@github.com:gremlin961/spec-driven-orchestration.git`

## Planned v0 Wedge DAG

| Wave | Change ID | Lane | Dependencies | Scope | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `sdo-schema-and-core` | `feature` | — | `openspec/schemas/sdo/`, `coordination.yaml` schema, DAG resolver, contract hasher, TS package scaffold | Ready for review (PR #2) |
| 2 | `github-forge-adapter` | `feature` | `sdo-schema-and-core` (`contract`) | `ForgeAdapter` interface, `gh`-backed `GitHubForgeAdapter`, `GitOnlyAdapter`, PR trailer parser, FSM derivation | Ready for Phase 1 Spec PR |
| 2 | `delta-conflict-checker` | `feature` | `sdo-schema-and-core` (`contract`) | 3-source `(capability, requirement)` delta-spec overlap, `shared_surfaces` overlap, contract-drift detection | Ready for Phase 1 Spec PR |
| 3 | `sdo-cli-and-execute-skill` | `feature` | `github-forge-adapter` (`hard`), `delta-conflict-checker` (`hard`) | 7 CLI commands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`), `sdo-execute` skill, CI workflow | Planned |

## Active / Parked Changes

- `sdo-schema-and-core` — Phase 2 Impl & Archive PR #2 (`sdo/impl/sdo-schema-and-core`), awaiting human merge.

## Open Bugs & Blockers

- None.
