## 1. `@sdo/cli` Package Scaffold & Argument Parser

- [ ] 1.1 Scaffold `packages/cli/` (`package.json` with `"bin": { "sdo": "./dist/bin.js" }`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`) depending on `@sdo/core`, `@sdo/forge`, and `@sdo/conflicts` (`workspace:*`), add root `"sdo"` script in `package.json`, and verify `pnpm install && pnpm --filter @sdo/cli typecheck` succeeds
- [ ] 1.2 Implement `packages/cli/src/args.ts` parsing all 7 subcommands, flags (`--json`, `--mermaid`, `--offline`, `--portfolio`, `--stale-after`, `--include-stale`, `--ci`, `--harness`, `--agent`, `--dry-run`, `--help`), and duration strings, and verify unit tests cover valid invocations, unknown flags, and exit code `2` usage errors

## 2. 3-Source Repository Portfolio Loader

- [ ] 2.1 Implement `loadRepoPortfolio` in `packages/cli/src/loader.ts` reading committed `openspec/changes/*` and archived `YYYY-MM-DD-<change>` entries from `origin/main` (fallback `main`/`HEAD`), loading open Spec/Impl PR `openspec/` files and remote `sdo/impl/*` refs via `ForgeAdapter`, handling automatic `GitOnlyAdapter` offline fallback, and assembling `PortfolioSnapshot` + `DependencyGraphResult` + `ConflictReport` + `DerivedPortfolioState`, and verify unit tests against temp git repos and mocked `ForgeAdapter`

## 3. CLI Command Implementations

- [ ] 3.1 Implement `graph`, `status`, `ready`, and `conflicts` commands in `packages/cli/src/commands/` with human-readable and `--json` outputs, and verify unit tests assert exact JSON schemas, `--mermaid`, `--portfolio`, `--stale-after`, `--include-stale`, offline behavior, and exit codes
- [ ] 3.2 Implement `check` command in `packages/cli/src/commands/check.ts` composing DAG validation, `openspec validate --all --strict --json` pass-through, `sdo conflicts`, and non-draft `contract` reconciliation gating, and verify unit tests cover pass (`0`), failure (`1`), and missing `openspec` diagnostics
- [ ] 3.3 Implement `claim` command in `packages/cli/src/commands/claim.ts` supporting `--dry-run`, clean-worktree check, atomic `sdo/impl/<change>` branch lease creation + push, Draft PR opening with `<!-- sdo:v1 ... -->` trailer including computed `upstream_contracts` SHAs, and safe failure on offline/not-ready/raced states, and verify unit tests cover dry-run, live claim, race rejection, and offline refusal
- [ ] 3.4 Implement `brief` command in `packages/cli/src/commands/brief.ts` extracting proposal goal, artifact paths, upstream `## Interface Contracts` excerpts, shared surfaces, active conflict/drift warnings, and verify command, and verify unit tests cover Markdown and `--json` outputs
- [ ] 3.5 Wire `runCli` (`packages/cli/src/index.ts`) and executable entrypoint (`packages/cli/src/bin.ts` with `#!/usr/bin/env node`), verify `pnpm --filter @sdo/cli build`, and smoke-test `pnpm sdo --help` and `pnpm sdo status --offline --json` on this repository

## 4. `sdo-execute` Agent Skill, CI Workflow & Documentation

- [ ] 4.1 Create `skills/sdo-execute/SKILL.md` encoding the harness-agnostic Phase 2 execution loop composing with stock `openspec-apply-change`, `openspec-verify-change`, and `openspec-archive-change`, and verify frontmatter and references match `docs/architecture.md` and CLI command grammar
- [ ] 4.2 Create `.github/workflows/sdo-check.yml` running `pnpm verify`, `openspec schema validate sdo`, `openspec validate --all --strict`, `openspec validate --archived --strict`, and `pnpm sdo check --ci`, and verify YAML syntax is valid
- [ ] 4.3 Update `README.md`, `STATE.md`, and `JOURNAL.md` with CLI usage, quickstart, and completed v0 wedge status

## 5. End-to-End Verification & Archive

- [ ] 5.1 Run `pnpm verify`, `pnpm sdo check --offline`, `openspec schema validate sdo`, `openspec validate --all --strict`, and `openspec validate --archived --strict` before and after archiving `sdo-cli-and-execute-skill`, confirming zero failures
