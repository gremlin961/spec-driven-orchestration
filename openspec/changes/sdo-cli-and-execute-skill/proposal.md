## Why

Waves 1 and 2 delivered the custom `sdo` OpenSpec schema and the three stateless domain packages (`@sdo/core`, `@sdo/forge`, `@sdo/conflicts`), but developers, orchestrators, and background agents still lack a runnable CLI, a composable Phase 2 worker skill, and an automated CI gate. Completing Wave 3 (`sdo-cli-and-execute-skill`) finishes the v0 SDO wedge so any multi-workstream OpenSpec repository can immediately run `sdo graph`, `status`, `ready`, `conflicts`, `check`, `claim`, and `brief` locally and in GitHub Actions.

## What Changes

- Add workspace package `packages/cli/` (`@sdo/cli`, binary `sdo`) depending on `@sdo/core`, `@sdo/forge`, and `@sdo/conflicts`, plus root `pnpm sdo` convenience script.
- Implement the 3-source repository snapshot loader (`loadRepoPortfolio`) bridging local Git (`origin/main` active changes + `openspec/changes/archive/*` archived changes) and `ForgeAdapter` (open Spec/Impl PRs, `openspec/` PR files, remote `sdo/impl/*` refs) with explicit `--offline` / automatic `GitOnlyAdapter` fallback when `gh` is unavailable.
- Implement all 7 stateless CLI commands with human-readable formatting, deterministic `--json` output, and stable exit codes (`0` ok, `1` gate/conflict/validation failure, `2` usage/runtime error):
  - `sdo graph [--mermaid] [--json] [--offline]`
  - `sdo status [--portfolio <tag>] [--stale-after <duration>] [--json] [--offline]`
  - `sdo ready [--include-stale] [--json] [--offline]`
  - `sdo conflicts [change] [--json] [--offline]`
  - `sdo check [change] [--ci] [--json] [--offline]`
  - `sdo claim <change> [--harness <name>] [--agent <id>] [--dry-run] [--json]`
  - `sdo brief <change> [--json] [--offline]`
- Author the harness-agnostic Phase 2 worker skill at `skills/sdo-execute/SKILL.md` composing with stock `openspec-apply-change`, `openspec-verify-change`, and `openspec-archive-change`.
- Add `.github/workflows/sdo-check.yml` CI workflow validating `pnpm verify`, `openspec schema validate sdo`, `openspec validate --all --strict`, `openspec validate --archived --strict`, and `sdo check --ci`.
- Update `README.md` with concise CLI usage and quickstart documentation.

### Non-Goals

- Additional orchestration skills (`sdo-plan-portfolio`, `sdo-dispatch`, `sdo-reconcile`) beyond the v0 wedge's `sdo-execute` skill (post-v0 follow-ups).
- MCP server wrapper (`@sdo/mcp`) over `@sdo/core`/`@sdo/forge`/`@sdo/conflicts` (deferred to post-v0).
- Auto-publishing to npm on merge or automatic closing/stealing of stale leases.

## Capabilities

### New Capabilities

- `sdo-cli`: Stateless `sdo` CLI executable and programmatic runner implementing the 3-source repository snapshot loader and the 7 SDO commands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`) with `--json` output and offline degradation.
- `sdo-skills-and-ci`: Composable `skills/sdo-execute/SKILL.md` agent skill for Phase 2 workstream execution and `.github/workflows/sdo-check.yml` GitHub Actions CI gate.

### Modified Capabilities

*(None.)*

## Impact

- **Files & Packages:** Adds `packages/cli/` (`@sdo/cli`), `skills/sdo-execute/SKILL.md`, and `.github/workflows/sdo-check.yml`. Updates root `package.json` (adds `"sdo"` script) and `README.md`.
- **Dependencies:** Depends on `github-forge-adapter` (`hard`, archived on `main`) and `delta-conflict-checker` (`hard`, archived on `main`).
- **Shared Surfaces:** `package.json`, `pnpm-lock.yaml`, `README.md`, `.github/workflows/*`.
