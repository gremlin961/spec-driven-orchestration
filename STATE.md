# STATE.md

## Current Release & Status

- **Stage:** v0 Wedge — Waves 1–3 archived on `main` (PRs #2, #5, #6, #8); `sdo-orchestration-skills` Phase 2 Impl & Archive PR #11 ready for review (complete 4-skill orchestration catalog)
- **OpenSpec version verified:** `1.11.0` (`openspec/config.yaml` default schema switched to `sdo`; `openspec/schemas/sdo/` validated)
- **Packages:** `pnpm` workspace with `@sdo/core` (`packages/core/`, 16 tests), `@sdo/conflicts` (`packages/conflicts/`, 32 tests), `@sdo/forge` (`packages/forge/`, 47 tests), and `@sdo/cli` (`packages/cli/`, 95 tests including 21 skill-contract tests, `sdo` bin + programmatic exports); `pnpm verify` (typecheck + test + build) passes from a clean checkout
- **Skills & CI:** Complete 4-skill catalog under `skills/` (`sdo-plan-portfolio`, `sdo-dispatch`, `sdo-execute`, `sdo-reconcile`) validated by `packages/cli/src/skills.test.ts`, plus `.github/workflows/sdo-check.yml` (`pnpm verify`, `openspec` schema/active/archived validation, `pnpm sdo check --ci`)
- **Git remote:** `git@github.com:gremlin961/spec-driven-orchestration.git`

## Planned v0 Wedge DAG

| Wave | Change ID | Lane | Dependencies | Scope | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `sdo-schema-and-core` | `feature` | — | `openspec/schemas/sdo/`, `coordination.yaml` schema, DAG resolver, contract hasher, TS package scaffold | Archived on `main` (PR #2) |
| 2 | `delta-conflict-checker` | `feature` | `sdo-schema-and-core` (`hard`) | 3-source `(capability, requirement)` delta-spec overlap, `shared_surfaces` overlap, contract-drift detection | Archived on `main` (PR #5) |
| 2 | `github-forge-adapter` | `feature` | `sdo-schema-and-core` (`hard`) | `ForgeAdapter` interface, `gh`-backed `GitHubForgeAdapter`, `GitOnlyAdapter`, PR trailer parser, FSM derivation | Archived on `main` (PR #6) |
| 3 | `sdo-cli-and-execute-skill` | `feature` | `github-forge-adapter` (`hard`), `delta-conflict-checker` (`hard`) | 7 CLI commands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`), `sdo-execute` skill, CI workflow | Archived on `main` (PR #8) |
| 4A | `sdo-orchestration-skills` | `feature` | `sdo-cli-and-execute-skill` (`hard`) | `sdo-plan-portfolio`, `sdo-dispatch`, `sdo-reconcile` skills, `skills.test.ts` contract tests, 4-skill docs catalog | Ready for review (PR #11) — archive included in PR |
| 4B | `sdo-mcp-server` | `feature` | `sdo-cli-and-execute-skill` (`hard`) | Stateless `@sdo/mcp` stdio server wrapper (Spec PR merged) | Spec merged; implementation pending |

## Active / Parked Changes

- `sdo-orchestration-skills` — Phase 2 Impl & Archive PR #11 (`sdo/impl/sdo-orchestration-skills`), synced with `origin/main`, awaiting human merge.

## Open Bugs & Blockers

- None.
