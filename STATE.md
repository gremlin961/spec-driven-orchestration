# STATE.md

## Current Release & Status

- **Stage:** v0 Wedge Complete + Post-Field-Test, Concurrency Hardening & Repo Bootstrap — all v0 wedge waves (PRs #2, #5, #6, #8, #11, #12), field-test fixes (PR #23), concurrency hardening (PR #25), and `sdo-init-command` (PR #27, ready for review) implemented
- **OpenSpec version verified:** `1.11.0` (`openspec/config.yaml` default schema switched to `sdo`; `openspec/schemas/sdo/` validated)
- **Packages:** `pnpm` workspace with `@sdo/core` (`packages/core/`), `@sdo/conflicts` (`packages/conflicts/`), `@sdo/forge` (`packages/forge/`), `@sdo/cli` (`packages/cli/`, 9 commands including `sdo init` with bundled schema/skill assets), and `@sdo/mcp` (`packages/mcp/`, 9 structured tools including safe-by-default `sdo_init`); `pnpm verify` (typecheck + test + build) passes from a clean checkout
- **Skills & CI:** Complete 4-skill catalog under `skills/` (`sdo-plan-portfolio`, `sdo-dispatch`, `sdo-execute`, `sdo-reconcile`) validated by `packages/cli/src/skills.test.ts`, plus `.github/workflows/sdo-check.yml` (`ready_for_review` trigger, PR-change-scoped online `pnpm sdo check <change> --ci` failing closed on forge unavailability, and `--ci --offline` on `push` to `main`)
- **Git remote:** `git@github.com:gremlin961/spec-driven-orchestration.git`

## Planned v0 Wedge DAG

| Wave | Change ID | Lane | Dependencies | Scope | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `sdo-schema-and-core` | `feature` | — | `openspec/schemas/sdo/`, `coordination.yaml` schema, DAG resolver, contract hasher, TS package scaffold | Archived on `main` (PR #2) |
| 2 | `delta-conflict-checker` | `feature` | `sdo-schema-and-core` (`hard`) | 3-source `(capability, requirement)` delta-spec overlap, `shared_surfaces` overlap, contract-drift detection | Archived on `main` (PR #5) |
| 2 | `github-forge-adapter` | `feature` | `sdo-schema-and-core` (`hard`) | `ForgeAdapter` interface, `gh`-backed `GitHubForgeAdapter`, `GitOnlyAdapter`, PR trailer parser, FSM derivation | Archived on `main` (PR #6) |
| 3 | `sdo-cli-and-execute-skill` | `feature` | `github-forge-adapter` (`hard`), `delta-conflict-checker` (`hard`) | 7 CLI commands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`), `sdo-execute` skill, CI workflow | Archived on `main` (PR #8) |
| 4A | `sdo-orchestration-skills` | `feature` | `sdo-cli-and-execute-skill` (`hard`) | `sdo-plan-portfolio`, `sdo-dispatch`, `sdo-reconcile` skills, `skills.test.ts` contract tests, 4-skill docs catalog | Archived on `main` (PR #11) |
| 4B | `sdo-mcp-server` | `feature` | `sdo-cli-and-execute-skill` (`hard`) | Stateless `@sdo/mcp` stdio MCP server (`sdo-mcp`) with structured tools, safe `dryRun: true` defaults, JSON-RPC 2.0 framing | Archived on `main` (PR #12) |
| 5 | `sdo-field-test-fixes` | `feature` | — | Archive-aware Impl PR loading, transitive `hard`-first surface overlap suppression, archived portfolio filter, schema import guidance | Archived on `main` (PR #23) |
| 6 | `sdo-takeover-and-ci-hardening` | `feature` | — | CAS-protected `sdo takeover` (`resume`/`reset`) + `sdo_takeover` MCP tool, downstream-scoped drift filtering, fail-closed `sdo check --ci`, `ready_for_review` + change-scoped CI gate | Archived on `main` (PR #25) |
| 7 | `sdo-init-command` | `feature` | — | Bundled schema/skill assets in `@sdo/cli`, non-destructive `sdo init` bootstrap command, safe-by-default `sdo_init` MCP tool | Implementing / Archive in PR #27 |

## Active / Parked Changes

- `sdo-init-command` — Phase 2 Impl & Archive PR #27 (`sdo/impl/sdo-init-command`), awaiting human merge.

## Open Bugs & Blockers

- None (enable GitHub branch protection "Require branches to be up to date before merging" or Merge Queue on `main` to prevent post-green-check TOCTOU merges).
