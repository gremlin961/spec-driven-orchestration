# STATE.md

## Current Release & Status

- **Stage:** v0 Bootstrap (architecture locked; ready to draft Phase 1 Spec PR for v0 wedge)
- **OpenSpec version verified:** `1.11.0` (`openspec/config.yaml` initialized with `spec-driven`; will switch default to `sdo` once `sdo-schema-and-core` lands)
- **Package / CLI:** Not yet scaffolded (TypeScript/Node + `pnpm`, stateless `@sdo/core` + `sdo` CLI)
- **Git remote:** Not yet configured

## Planned v0 Wedge DAG

| Wave | Change ID | Lane | Dependencies | Scope | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `sdo-schema-and-core` | `feature` | — | `openspec/schemas/sdo/`, `coordination.yaml` schema, DAG resolver, contract hasher, TS package scaffold | Planned (next) |
| 2 | `github-forge-adapter` | `feature` | `sdo-schema-and-core` (`contract`) | `ForgeAdapter` interface, `gh`-backed `GitHubForgeAdapter`, `GitOnlyAdapter`, PR trailer parser, FSM derivation | Planned |
| 2 | `delta-conflict-checker` | `feature` | `sdo-schema-and-core` (`contract`) | 3-source `(capability, requirement)` delta-spec overlap, `shared_surfaces` overlap, contract-drift detection | Planned |
| 3 | `sdo-cli-and-execute-skill` | `feature` | `github-forge-adapter` (`hard`), `delta-conflict-checker` (`hard`) | 7 CLI commands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`), `sdo-execute` skill, CI workflow | Planned |

## Active / Parked Changes

- None yet.

## Open Bugs & Blockers

- None yet.
