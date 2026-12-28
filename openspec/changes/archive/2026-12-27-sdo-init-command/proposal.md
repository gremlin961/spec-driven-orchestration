## Why

Adopting Spec-Driven Orchestration (SDO) in an existing Git/GitHub repository currently requires manually copying the custom `openspec/schemas/sdo/` schema, configuring `openspec/config.yaml`, copying the four SDO agent skills, authoring `.github/workflows/sdo-check.yml`, and adding SDO workflow instructions to `AGENTS.md`. Furthermore, `@sdo/cli` currently ships only `dist/` without bundling the canonical schema and skill files, so standalone npm installs (`npm install -g` / `npx`) cannot bootstrap repositories at all.

## What Changes

- **Bundled template assets in `@sdo/cli` (`packages/cli/`):**
  - Add a build/sync script (`packages/cli/scripts/sync-assets.mjs`) that copies the canonical SDO OpenSpec schema (`openspec/schemas/sdo/` including `schema.yaml` and all 5 templates) and all 4 SDO skills (`skills/sdo-plan-portfolio`, `skills/sdo-dispatch`, `skills/sdo-execute`, `skills/sdo-reconcile`) into `packages/cli/assets/`.
  - Update `packages/cli/package.json` to ship `"files": ["dist", "assets"]` and run the asset sync step during build/test, with an automated test verifying byte-for-byte parity between `packages/cli/assets/` and the repository's canonical schema and skill files.
- **Non-destructive `sdo init` CLI subcommand (`packages/cli/`):**
  - Add `sdo init [--skills-dir <dir>] [--verify-cmd <cmd>] [--cli-pkg <pkg>] [--no-ci] [--no-skills] [--no-agents] [--force] [--dry-run] [--json]` implemented in `packages/cli/src/commands/init.ts`, wired into `packages/cli/src/args.ts` and `packages/cli/src/index.ts`.
  - Verify the target directory is inside a Git repository (`git rev-parse --show-toplevel`); fail cleanly with exit `1` and zero writes otherwise.
  - Default `--skills-dir` to `"skills"`, auto-detect `--verify-cmd` from target `package.json` scripts (`verify` → `test`, falling back to `"pnpm verify"`), and default `--cli-pkg` at runtime from `@sdo/cli`'s own `package.json` `name` field so scope renames work automatically without hardcoding.
  - Non-destructively bootstrap:
    - `openspec/schemas/sdo/` (`schema.yaml` + 5 templates) from bundled assets;
    - `openspec/config.yaml` (creating or updating `schema: sdo` while preserving existing `context:` and `rules:` sections);
    - the 4 SDO skills into `<skills-dir>/sdo-*/SKILL.md` unless `--no-skills`;
    - `.github/workflows/sdo-check.yml` (with `ready_for_review` trigger, change-scoped online `npx --yes <cli-pkg> check <change> --ci` on SDO PRs, `--ci --offline` on `push` to `main` and non-SDO branches, and `<verify-cmd>`) unless `--no-ci`;
    - `AGENTS.md` using idempotent managed marker comments (`<!-- sdo:agents:start -->` ... `<!-- sdo:agents:end -->`) unless `--no-agents`.
  - Skip differing pre-existing unmanaged files unless `--force` is set, perform zero filesystem writes when `--dry-run` is set, and emit stable JSON (`InitPayload`) in `--json` mode.
- **Safe-by-default `sdo_init` MCP tool (`packages/mcp/`):**
  - Add `sdo_init` as the 9th tool in `SDO_MCP_TOOLS` with **`dryRun: true` default** (matching `sdo_claim` and `sdo_takeover`), delegating to `sdo init --json`.
- **Tests & Documentation:**
  - Add `"init"` to `VALID_SUBCOMMANDS` in `packages/cli/src/skills.test.ts`, add comprehensive unit/integration tests for asset bundling, `sdo init`, and `sdo_init`, and document `sdo init` / `sdo_init` in `README.md`.

### Non-Goals

- Running `git init`, `git commit`, `git push`, or modifying GitHub repository settings / branch-protection rules automatically (branch-protection guidance is surfaced in `nextSteps` and docs).
- Installing `@fission-ai/openspec` globally or mutating the user's package manager lockfile.
- Introducing interactive prompts (keeping `sdo init` deterministic, scriptable, and agent/MCP-friendly).
- Adding any database, daemon, or central `portfolio.yaml` registry.

## Capabilities

### New Capabilities

<!-- None; this change extends existing SDO CLI and MCP capabilities. -->

### Modified Capabilities

- `sdo-cli`: Bundle canonical schema/skill assets into `@sdo/cli` and add the non-destructive `sdo init` bootstrap command.
- `sdo-mcp`: Add safe-by-default `sdo_init` tool (`dryRun: true` default), bringing the MCP server to 9 tools.

## Impact

- **Files & Packages:**
  - `packages/cli/` (`package.json`, `scripts/sync-assets.mjs`, `src/args.ts`, `src/index.ts`, `src/commands/init.ts`, `src/skills.test.ts`, new `init.test.ts` / `assets.test.ts`)
  - `packages/mcp/` (`src/tools.ts`, `src/tools.test.ts`, `src/protocol.test.ts`)
  - `.gitignore`, `README.md`
- **Dependencies:** None (all foundational SDO packages and skills are archived on `main`).
- **Shared Surfaces:** `packages/cli/package.json`, `packages/cli/src/args.ts`, `packages/cli/src/index.ts`, `packages/cli/src/skills.test.ts`, `packages/mcp/src/tools.ts`, `README.md`.
