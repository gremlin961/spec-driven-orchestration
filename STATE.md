# STATE.md

## Current Release & Status

- **Stage:** v0 Wedge — Waves 1–3 and Wave 4A (`sdo-orchestration-skills`) archived on `main` (PRs #2, #5, #6, #8, #11); Wave 4B `sdo-mcp-server` (`@sdo/mcp` stateless stdio MCP server) ready for review (PR #12)
- **OpenSpec version verified:** `1.11.0` (`openspec/config.yaml` default schema switched to `sdo`; `openspec/schemas/sdo/` validated)
- **Packages:** `pnpm` workspace with `@sdo/core` (`packages/core/`, 16 tests), `@sdo/conflicts` (`packages/conflicts/`, 32 tests), `@sdo/forge` (`packages/forge/`, 47 tests), `@sdo/cli` (`packages/cli/`, 95 tests including 21 skill-contract tests, `sdo` bin + programmatic exports), and `@sdo/mcp` (`packages/mcp/`, 32 tests, `sdo-mcp` bin + programmatic `createSdoMcpServer`/`startStdioServer`/`SDO_MCP_TOOLS` exports); `pnpm verify` (typecheck + test + build) passes from a clean checkout
- **Skills & CI:** Complete 4-skill catalog under `skills/` (`sdo-plan-portfolio`, `sdo-dispatch`, `sdo-execute`, `sdo-reconcile`) validated by `packages/cli/src/skills.test.ts`, plus `.github/workflows/sdo-check.yml` (`pnpm verify`, `openspec` schema/active/archived validation, `pnpm sdo check --ci`)
- **Git remote:** `git@github.com:gremlin961/spec-driven-orchestration.git`

## Planned v0 Wedge DAG

| Wave | Change ID | Lane | Dependencies | Scope | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `sdo-schema-and-core` | `feature` | — | `openspec/schemas/sdo/`, `coordination.yaml` schema, DAG resolver, contract hasher, TS package scaffold | Archived on `main` (PR #2) |
| 2 | `delta-conflict-checker` | `feature` | `sdo-schema-and-core` (`hard`) | 3-source `(capability, requirement)` delta-spec overlap, `shared_surfaces` overlap, contract-drift detection | Archived on `main` (PR #5) |
| 2 | `github-forge-adapter` | `feature` | `sdo-schema-and-core` (`hard`) | `ForgeAdapter` interface, `gh`-backed `GitHubForgeAdapter`, `GitOnlyAdapter`, PR trailer parser, FSM derivation | Archived on `main` (PR #6) |
| 3 | `sdo-cli-and-execute-skill` | `feature` | `github-forge-adapter` (`hard`), `delta-conflict-checker` (`hard`) | 7 CLI commands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`), `sdo-execute` skill, CI workflow | Archived on `main` (PR #8) |
| 4A | `sdo-orchestration-skills` | `feature` | `sdo-cli-and-execute-skill` (`hard`) | `sdo-plan-portfolio`, `sdo-dispatch`, `sdo-reconcile` skills, `skills.test.ts` contract tests, 4-skill docs catalog | Archived on `main` (PR #11) |
| 4B | `sdo-mcp-server` | `feature` | `sdo-cli-and-execute-skill` (`hard`) | Stateless `@sdo/mcp` stdio MCP server (`sdo-mcp`) with 7 structured tools, safe `dryRun: true` claim default, JSON-RPC 2.0 framing, tests, docs | Ready for review (PR #12) — archive included in PR |

## Active / Parked Changes

- `sdo-mcp-server` — Phase 2 Impl & Archive PR #12 (`sdo/impl/sdo-mcp-server`), synced with `origin/main`, awaiting human merge.

## Open Bugs & Blockers

- None.
