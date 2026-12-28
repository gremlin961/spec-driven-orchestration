## 1. Bundled Template Assets (`@sdo/cli`)

- [ ] 1.1 Create `packages/cli/scripts/sync-assets.mjs` to cleanly copy canonical `openspec/schemas/sdo/` (`schema.yaml` + 5 templates) into `packages/cli/assets/schemas/sdo/` and the 4 SDO skills (`skills/sdo-{plan-portfolio,dispatch,execute,reconcile}/SKILL.md`) into `packages/cli/assets/skills/`, removing any stale files in `packages/cli/assets/`; add `packages/cli/assets/` to `.gitignore`; update `packages/cli/package.json` with `"files": ["dist", "assets"]` and wire `sync-assets.mjs` into `sync-assets`, `build`, and `test` scripts; verify with `pnpm --filter @sdo/cli build` and `pnpm --filter @sdo/cli pack --dry-run` (or `npm pack --dry-run` in `packages/cli`) confirming `assets/schemas/sdo/` and `assets/skills/` are packaged.
- [ ] 1.2 Add an asset-bundling parity test (e.g., `packages/cli/src/assets.test.ts`) verifying `packages/cli/package.json` includes `"dist"` and `"assets"` in `"files"` and asserting byte-for-byte parity (and zero extra/missing files) between `packages/cli/assets/` and canonical `openspec/schemas/sdo/` and `skills/sdo-*`; verify with `pnpm --filter @sdo/cli test`.

## 2. CLI `sdo init` Subcommand (`@sdo/cli`)

- [ ] 2.1 Add `"init"` to `COMMAND_NAMES`, `InitCommand`, flag parsing (`--skills-dir`, `--verify-cmd`, `--cli-pkg`, `--no-ci`, `--no-skills`, `--no-agents`, `--force`, `--dry-run`, `--json`), path-traversal validation on `--skills-dir`, and help text in `packages/cli/src/args.ts`; add unit tests in `packages/cli/src/args.test.ts` and verify with `pnpm --filter @sdo/cli test`.
- [ ] 2.2 Export `InitActionStatus`, `InitAction`, and `InitPayload` from `packages/cli/src/index.ts`, wire `"init"` dispatch in `runCli`, and implement `packages/cli/src/commands/init.ts`:
  - Check Git repository root via `git rev-parse --show-toplevel` (fail cleanly with exit `1` and zero writes if outside a Git repo).
  - Resolve bundled assets relative to `packages/cli` (`new URL("../../assets/", import.meta.url)`), resolve default `--cli-pkg` at runtime from `packages/cli/package.json` `name`, and auto-detect `--verify-cmd` from target `package.json` scripts (`verify` → `test`, falling back to `"pnpm verify"` with a warning).
  - Non-destructively copy `openspec/schemas/sdo/`, create/update `openspec/config.yaml` (`schema: sdo` preserving existing `context:`/`rules:`), copy skills into `--skills-dir` (unless `--no-skills`), generate `.github/workflows/sdo-check.yml` with `ready_for_review` + change-scoped online `npx --yes <cli-pkg> check <change> --ci` + `--ci --offline` fallback + `--verify-cmd` (unless `--no-ci`), and create/update `AGENTS.md` via `<!-- sdo:agents:start -->` ... `<!-- sdo:agents:end -->` markers (unless `--no-agents`), honoring `--force`, `--dry-run` (zero writes), and `--json` (`InitPayload`).
  - Add thorough unit and temp-git-repo integration tests in `packages/cli/src/init.test.ts` covering fresh repo, idempotent re-run, existing `openspec/config.yaml` preservation, `AGENTS.md` append/update/malformed-marker handling, `--force`, opt-out flags, `--dry-run` zero writes, auto-detected `--verify-cmd`, runtime `--cli-pkg`, and non-Git directory exit `1`; verify with `pnpm --filter @sdo/cli test`.

## 3. MCP `sdo_init` Tool (`@sdo/mcp`)

- [ ] 3.1 Add `"sdo_init"` as the 9th tool in `SdoMcpToolName`, `SDO_MCP_TOOLS`, and `executeSdoMcpTool` in `packages/mcp/src/tools.ts` with **`dryRun: true` default** (matching `sdo_claim` and `sdo_takeover`) delegating to `sdo init --json`; update `packages/mcp/src/tools.test.ts` and `packages/mcp/src/protocol.test.ts` for 9-tool listing, safe dry-run default, explicit `dryRun: false` writes, and argument validation; verify with `pnpm --filter @sdo/mcp test`.

## 4. Skills Test & Documentation

- [ ] 4.1 Add `"init"` to `VALID_SUBCOMMANDS` in `packages/cli/src/skills.test.ts` and update `README.md` to document `sdo init` (CLI Quickstart + adopting SDO in an existing repo) and `sdo_init` (MCP tools table, including `dryRun: true` default); verify with `pnpm --filter @sdo/cli test`.

## 5. Verification & Archive

- [ ] 5.1 Merge `origin/main` (never rebase pushed Draft PR), run `pnpm verify`, `openspec schema validate sdo`, `openspec validate --all --strict`, `openspec validate --archived --strict`, and `pnpm sdo check sdo-init-command --ci --json`, archive the change via `openspec archive sdo-init-command`, re-verify all checks, confirm CI is green, and mark the Impl PR ready for human merge.
