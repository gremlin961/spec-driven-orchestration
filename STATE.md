# STATE.md

## Current Release & Status

- **Stage:** v0.1.0 Published on npm + OIDC Release Automation — all 5 `@gremlin961/sdo-*` packages live at `0.1.0` (MIT), plus tag-triggered OIDC `.github/workflows/release.yml` and `pnpm release:bump` (`release-automation` chore)
- **OpenSpec version verified:** `1.11.0` (`openspec/config.yaml` default schema switched to `sdo`; `openspec/schemas/sdo/` validated)
- **Packages (`0.1.0`, MIT):** `pnpm` workspace with `@gremlin961/sdo-core` (`packages/core/`), `@gremlin961/sdo-conflicts` (`packages/conflicts/`), `@gremlin961/sdo-forge` (`packages/forge/`), `@gremlin961/sdo-cli` (`packages/cli/`, 10 commands including `sdo tasks` and `sdo init` with bundled schema/skill assets), and `@gremlin961/sdo-mcp` (`packages/mcp/`, 10 structured tools including read-only `sdo_tasks` and safe-by-default `sdo_init`); `pnpm verify` and `pnpm release:pack-check` pass from a clean checkout
- **Skills & CI:** Complete 4-skill catalog under `skills/` (`sdo-plan-portfolio`, `sdo-dispatch`, `sdo-execute`, `sdo-reconcile`) validated by `packages/cli/src/skills.test.ts`, plus `.github/workflows/sdo-check.yml` (`ready_for_review` trigger, PR-change-scoped online `pnpm sdo check <change> --ci` failing closed on forge unavailability, and `--ci --offline` on `push` to `main`) and GitHub `main` branch protection (`strict: true`, `Verify & SDO gate` required)
- **Git remote:** `git@github.com:gremlin961/spec-driven-orchestration.git`

## Planned v0 Wedge DAG

| Wave | Change ID | Lane | Dependencies | Scope | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `sdo-schema-and-core` | `feature` | — | `openspec/schemas/sdo/`, `coordination.yaml` schema, DAG resolver, contract hasher, TS package scaffold | Archived on `main` (PR #2) |
| 2 | `delta-conflict-checker` | `feature` | `sdo-schema-and-core` (`hard`) | 3-source `(capability, requirement)` delta-spec overlap, `shared_surfaces` overlap, contract-drift detection | Archived on `main` (PR #5) |
| 2 | `github-forge-adapter` | `feature` | `sdo-schema-and-core` (`hard`) | `ForgeAdapter` interface, `gh`-backed `GitHubForgeAdapter`, `GitOnlyAdapter`, PR trailer parser, FSM derivation | Archived on `main` (PR #6) |
| 3 | `sdo-cli-and-execute-skill` | `feature` | `github-forge-adapter` (`hard`), `delta-conflict-checker` (`hard`) | 7 CLI commands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`), `sdo-execute` skill, CI workflow | Archived on `main` (PR #8) |
| 4A | `sdo-orchestration-skills` | `feature` | `sdo-cli-and-execute-skill` (`hard`) | `sdo-plan-portfolio`, `sdo-dispatch`, `sdo-reconcile` skills, `skills.test.ts` contract tests, 4-skill docs catalog | Archived on `main` (PR #11) |
| 4B | `sdo-mcp-server` | `feature` | `sdo-cli-and-execute-skill` (`hard`) | Stateless MCP stdio server (`sdo-mcp`) with structured tools, safe `dryRun: true` defaults, JSON-RPC 2.0 framing | Archived on `main` (PR #12) |
| 5 | `sdo-field-test-fixes` | `feature` | — | Archive-aware Impl PR loading, transitive `hard`-first surface overlap suppression, archived portfolio filter, schema import guidance | Archived on `main` (PR #23) |
| 6 | `sdo-takeover-and-ci-hardening` | `feature` | — | CAS-protected `sdo takeover` (`resume`/`reset`) + `sdo_takeover` MCP tool, downstream-scoped drift filtering, fail-closed `sdo check --ci`, `ready_for_review` + change-scoped CI gate | Archived on `main` (PR #25) |
| 7 | `sdo-init-command` | `feature` | — | Bundled schema/skill assets in CLI, non-destructive `sdo init` bootstrap command, safe-by-default `sdo_init` MCP tool | Archived on `main` (PR #27) |
| 8 | `npm-publishing` | `chore` | — | MIT `LICENSE`, `@gremlin961/sdo-*` package scope at `0.1.0`, `publishConfig` + npm metadata, manual `release:pack-check` / `release:publish` scripts | Chore PR (`sdo/chore/npm-publishing`) |
| 9 | `sdo-task-waves` | `feature` | — | Shared glob matcher + `tasks.md` inline `<!-- sdo: ... -->` task-wave parser/solver/scope checker in `@gremlin961/sdo-core`, `sdo tasks` CLI with `brief`/`check` integration, `sdo_tasks` 10th MCP tool, schema/template/`sdo-execute` docs | Archived on `main` (PR #32) |

## Active / Parked Changes

- `npm-publishing` — `sdo/chore/npm-publishing` single chore PR, awaiting human merge before manual `0.1.0` npm publish.

## Open Bugs & Blockers

- None.
