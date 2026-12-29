# JOURNAL.md

## 2026-12-29 — Documentation Refresh: `refresh-docs`

- **Delivered:**
  - Updated `docs/architecture.md` from Wave 3 to the shipped `v0.1.2` architecture: all 5 `@gremlin961/sdo-*` packages, complete 4-skill catalog, accurate `ForgeAdapter` interface (with `availability` and CAS takeover / PR handoff methods), all 10 CLI commands, stateless `@gremlin961/sdo-mcp` stdio server (10 tools, safe `dryRun: true` defaults), operator-gated `sdo takeover`, `sdo init` bootstrap, intra-PR task waves & scope verification (`sdo tasks` + `tasks.md` annotations), CI gate hardening, OIDC Trusted Publishing releases, and workspace package map.
  - Updated `docs/runbooks/cli-and-forge-adapters.md` and `docs/runbooks/openspec-and-sdo.md` to use `@gremlin961/sdo-*` package names and document `sdo init` bundled asset syncing, `sdo tasks` / `sdo_tasks` task waves and shared glob matching, `@gremlin961/sdo-mcp` runtime conventions, and canonical import path guidance in `design.md#interface-contracts`.
  - Removed pre-scaffold wording from `AGENTS.md` (49 lines, well under the 150-line cap) and updated `STATE.md`.

## 2026-12-28 — State Refresh: `update-state`

- **Delivered:**
  - Updated `STATE.md` to reflect the `0.1.2` npm release, OIDC release automation and lockstep bumps (`v0.1.1`, `v0.1.2`), `sdo-task-waves`, README agent install docs, complete archived change DAG, and cleared the stale `npm-publishing` active/parked entry.
  - Backfilled `JOURNAL.md` entries for the `0.1.1`/`0.1.2` release bumps and README agent install docs.

## 2026-12-28 — Agent & Harness Installation Docs: `readme-agent-install`, `readme-agent-prompt-wording`

- **Delivered:**
  - Rewrote `README.md` Quickstart around an Agent & Harness flow: copy-paste human prompt, `sdo init` bootstrap guidance, MCP server registration (`@gremlin961/sdo-mcp`), and verification commands (`openspec schema validate sdo`, `sdo check --offline`, `sdo status`).
  - Clarified the human copy-paste prompt vs. the agent/manual setup steps 1–5 (`PR #34` → `PR #35`).

## 2026-12-28 — Lockstep Releases: `bump-0-1-1` (PR #30), `bump-0-1-2` (PR #33)

- **Delivered:**
  - Lockstep-bumped all five `@gremlin961/sdo-*` packages `0.1.0` → `0.1.1` to validate OIDC Trusted Publishing, then `0.1.1` → `0.1.2` to release `sdo-task-waves`.
  - Tags `v0.1.1` and `v0.1.2` published successfully via `.github/workflows/release.yml` with GitHub Releases.

## 2026-12-28 — Intra-PR Task Waves & Scope Verification: `sdo-task-waves`

- **Delivered:**
  - **Shared glob matcher (`@gremlin961/sdo-core`):** Moved `globsPotentiallyOverlap` into `packages/core/src/glob.ts`, added `globMatchesPath`, exported both from `@gremlin961/sdo-core`, and re-exported `globsPotentiallyOverlap` from `@gremlin961/sdo-conflicts`.
  - **Task-wave engine (`@gremlin961/sdo-core`):** Added `parseTasksMarkdown`, `resolveTaskWaves`, and `checkTaskScope` (`packages/core/src/tasks.ts`) parsing inline and indented `<!-- sdo: ... -->` YAML annotations (`owns`, `depends_on`, `reads`) on `tasks.md` items — ignoring fenced code blocks and inline backtick code spans — with overlapping-`owns` auto-serialization, read-after-write ordering, unannotated serial barriers, manager-exclusive path checks, cycle/dangling/self-dependency diagnostics, and git changed/untracked file scope verification.
  - **CLI integration (`@gremlin961/sdo-cli`):** Added `sdo tasks <change> [--check-scope <task-id>] [--base <ref>] [--json] [--offline]` (10 commands total); extended `sdo brief` with resolved `taskWaves` and `sdo check` to validate active `tasks.md` annotations and emit `TASK_SHARED_SURFACE_OVERLAP` warnings.
  - **MCP integration (`@gremlin961/sdo-mcp`):** Added read-only `sdo_tasks` as the 10th MCP tool (`{ cwd?, change, checkScope?, base?, offline? }`, no `dryRun`).
  - **Schema, skills & docs:** Documented optional `<!-- sdo: ... -->` task-wave annotations and manager-exclusive `tasks.md` ownership in `openspec/schemas/sdo/schema.yaml` and `tasks.md` template, updated `skills/sdo-execute/SKILL.md` with optional Manager Agent intra-PR wave execution + scope checks, added `tasks` to `VALID_SUBCOMMANDS` in `packages/cli/src/skills.test.ts`, and updated `README.md`, `STATE.md`, and `JOURNAL.md`; archived `sdo-task-waves`.
- **Lessons:**
  - When scanning `tasks.md` for `<!-- sdo: ... -->` comments, skip inline backtick code spans as well as fenced code blocks so documentation examples in backticks are never misparsed as real task annotations.
  - Dogfooded the feature during Phase 2: used `sdo tasks --check-scope` to verify each sub-agent's diff stayed within its declared `owns` globs and ran disjoint waves (including parallel documentation/verification work) concurrently.

## 2026-12-28 — OIDC Release Automation & Lockstep Versioning: `release-automation`

- **Delivered:**
  - Added `.github/workflows/release.yml` triggered explicitly on `v[0-9]+.[0-9]+.[0-9]+*` tags or manual `workflow_dispatch` (with `dry_run` option) — preserving `AGENTS.md`'s no-auto-publish-on-merge rule.
  - Uses Node 24 (`npm >= 11.5.1`), `id-token: write`, zero `NPM_TOKEN`/`NODE_AUTH_TOKEN`, `pnpm pack` (rewriting `workspace:*` → exact semver with unresolved-workspace guard), and native `npm publish <tarball> --access public --provenance` in topological order (`core` → `conflicts` → `forge` → `cli` → `mcp`, idempotently skipping already-published versions), followed by `gh release create --generate-notes`.
  - Added `scripts/bump-version.mjs` (`pnpm release:bump <patch|minor|major|x.y.z> [--dry-run]`) for lockstep version bumps across all 5 packages.
  - Added concise lockstep-versioning and OIDC release-reminder rules to `AGENTS.md` (49 lines total, well under the 150-line cap); updated `README.md`, `docs/runbooks/cli-and-forge-adapters.md`, `STATE.md`, and `JOURNAL.md`.

## 2026-12-27 — npm Packaging & Release Prep: `npm-publishing` (`0.1.0`, MIT)

- **Delivered:**
  - Added root MIT `LICENSE` and per-package `LICENSE` copies shipped in every package's `"files"` list.
  - Scoped all 5 workspace packages under `@gremlin961`: `@gremlin961/sdo-core`, `@gremlin961/sdo-conflicts`, `@gremlin961/sdo-forge`, `@gremlin961/sdo-cli` (`bin: sdo`), and `@gremlin961/sdo-mcp` (`bin: sdo-mcp`) at version `0.1.0`, updating all internal imports, `tsconfig.json` `paths`, `vitest.config.ts` aliases, `pnpm --filter` scripts, and `pnpm-lock.yaml`.
  - Preserved MCP protocol `serverInfo.name = "@sdo/mcp"` in `packages/mcp/src/protocol.ts` per `openspec/specs/sdo-mcp/spec.md` so no spec-level behavior changed.
  - Added `"publishConfig": { "access": "public" }`, `repository`, `homepage`, `bugs`, `keywords`, `engines`, and manual root scripts `pnpm release:pack-check` and `pnpm release:publish` (respecting `AGENTS.md`: no auto-publish on merge).
  - Updated `README.md`, `STATE.md`, `JOURNAL.md`, and `docs/runbooks/cli-and-forge-adapters.md`; archived `npm-publishing` chore.

## 2026-12-27 — Repository Bootstrap: `sdo-init-command` (PR #27)

- **Delivered:**
  - **Bundled `@sdo/cli` template assets (`packages/cli/`):** Added `packages/cli/scripts/sync-assets.mjs` mirroring canonical `openspec/schemas/sdo/` (`schema.yaml` + 5 templates) and all 4 canonical SDO skills (`skills/sdo-{plan-portfolio,dispatch,execute,reconcile}/SKILL.md`) into `packages/cli/assets/`, ignored in `.gitignore` and published via `"files": ["dist", "assets"]` in `packages/cli/package.json`. Added `packages/cli/src/assets.test.ts` verifying byte-for-byte parity and zero extra/missing files on every test run.
  - **Non-destructive `sdo init` CLI subcommand (`packages/cli/`):** Added `sdo init [--skills-dir <dir>] [--verify-cmd <cmd>] [--cli-pkg <pkg>] [--no-ci] [--no-skills] [--no-agents] [--force] [--dry-run] [--json]` (`packages/cli/src/commands/init.ts`, `args.ts`, `index.ts`) with Git repo-root validation (`git rev-parse --show-toplevel`), path-traversal validation on `--skills-dir`, npm package specifier validation on `--cli-pkg`, runtime default `--cli-pkg` resolved from `@sdo/cli`'s own `package.json`, deterministic `--verify-cmd` auto-detection (`verify` → `test` across `pnpm`/`yarn`/`npm`/`bun`, fallback `"pnpm verify"` with warning), surgical `openspec/config.yaml` updates preserving comments/`context:`/`rules:`, marker-managed `AGENTS.md` (`<!-- sdo:agents:start -->` ... `<!-- sdo:agents:end -->`) with malformed-marker safety, generated `.github/workflows/sdo-check.yml` (`ready_for_review`, change-scoped online `npx --yes <cli-pkg> check <change> --ci`, `--ci --offline` fallback), `--force`/`--dry-run`/`--json` (`InitPayload`), and 12 integration tests (`packages/cli/src/init.test.ts`).
  - **Safe-by-default `sdo_init` MCP tool (`packages/mcp/`):** Added `sdo_init` as the 9th tool in `SDO_MCP_TOOLS` (`packages/mcp/src/tools.ts`) with `dryRun: true` default, updated `tools.test.ts` and `protocol.test.ts` for 9-tool discovery and `sdo_init` coverage.
  - Added `"init"` to `VALID_SUBCOMMANDS` in `packages/cli/src/skills.test.ts`; updated `README.md`, `STATE.md`, and `JOURNAL.md`; archived `sdo-init-command`.
- **Lessons:**
  - Running `sync-assets.mjs` in `@sdo/cli`'s `test` and `build` scripts (and in `@sdo/mcp`'s `test` script via `pnpm --filter @sdo/cli sync-assets`) guarantees clean checkouts and `rm -rf packages/*/dist && pnpm verify` always have fresh bundled assets without tracking duplicated files in Git.
  - Resolving `packages/cli/assets/` and `packages/cli/package.json` via `new URL("../../...", import.meta.url)` works identically across Vitest TypeScript sources, compiled `dist/`, and packed npm tarballs.

## 2026-12-27 — Concurrency Hardening: `sdo-takeover-and-ci-hardening` (PR #25)

- **Delivered:**
  - **Forge CAS & PR handoff primitives (`@sdo/forge`):** Added `pushBranchWithExpectedSha`, `deleteRemoteBranchWithExpectedSha`, `commentOnPullRequest`, and `closePullRequest` to `ForgeAdapter`, `GitHubForgeAdapter`, and `GitOnlyAdapter`, plus `LeaseDeleteResult` and `"cas-mismatch"` failure classification.
  - **Operator-gated lease takeover (`@sdo/cli` & `@sdo/mcp`):** Added `sdo takeover <change> [--mode resume|reset] [--stale-after <duration>] [--force] [--harness <name>] [--agent <id>] [--reason <text>] [--dry-run] [--json]` and safe-by-default `sdo_takeover` MCP tool (`dryRun: true` default, 8 MCP tools total). `--mode resume` hands off stale Draft PRs in place via CAS push + trailer update + audit comment; `--mode reset` CAS-deletes the remote branch first (so a revived actor's concurrent push aborts before closing any PR), comments/closes the stale PR, and acquires a fresh Draft PR off `origin/main`.
  - **Contract-churn & CI-gate hardening (`@sdo/conflicts`, `@sdo/cli`, `.github/workflows/sdo-check.yml`):**
    - Scoped downstream-owned `contract-drift` / `upstream-contract-archived` errors in `detectPortfolioConflicts` strictly to `targetChange === reconcileChange` while preserving `pending-contract-drift` warnings for visibility on both upstream and downstream changes.
    - Made online `sdo check --ci` fail closed with `FORGE_UNAVAILABLE_IN_CI` (exit `1`) when `forgeAvailable === false` unless `--offline` is explicitly set.
    - Added `types: [opened, synchronize, reopened, ready_for_review]` and PR-change-scoped `pnpm sdo check <change> --ci` on SDO PRs (`--ci --offline` on `push` to `main` and non-SDO branches) in `.github/workflows/sdo-check.yml`.
  - Updated `skills/sdo-dispatch/SKILL.md`, `skills/sdo-execute/SKILL.md`, `docs/runbooks/cli-and-forge-adapters.md`, `STATE.md`, and `JOURNAL.md`.
- **Lessons:**
  - GitHub's default `on: pull_request:` activity types omit `ready_for_review`, so any gate that only tightens when a PR leaves Draft (`RECONCILE_GATE_BLOCKED`) must explicitly subscribe to `ready_for_review`.
  - In `--mode reset`, CAS-deleting the remote branch *before* commenting/closing the PR ensures a race against a newly revived agent aborts with zero PR damage.

## 2026-12-27 — Wave 4B Implementation: `sdo-mcp-server` (`@sdo/mcp`, PR #12)

- **Delivered:**
  - New `@sdo/mcp` workspace package (`packages/mcp/`) depending only on `@sdo/cli`, `@sdo/core`, `@sdo/forge`, `@sdo/conflicts` (`workspace:*`) and `zod` (`^3.24.0`), with `sdo-mcp` bin (`dist/bin.js`) and root `pnpm sdo-mcp` script; tsconfig `paths` + Vitest aliases and pre-building build script keep `rm -rf packages/*/dist && pnpm verify` green from a clean checkout.
  - Zero-dependency newline-delimited JSON-RPC 2.0 MCP stdio server (`protocol.ts`) implementing `initialize` (echoing supported `2025-03-26` / `2024-11-05` protocol versions, defaulting to `2025-03-26`), silent `notifications/initialized`, `ping`, `tools/list`, and `tools/call`, with `-32700`/`-32601`/`-32602` errors, chunked/CRLF/trailing-line buffering over `PassThrough` streams, and strict JSON-only `stdout`.
  - Seven Zod-validated MCP tools (`tools.ts`) delegating in-process to `@sdo/cli` `runCli` with JSON `content` + matching `structuredContent`, `isError: true` on non-zero CLI gate exits, offline degradation preserved, and `sdo_claim` safe-by-default `dryRun: true` (live atomic lease push + Draft PR only on explicit `dryRun: false`).
  - Locked programmatic exports from `packages/mcp/src/index.ts`: `SDO_MCP_TOOLS`, `SUPPORTED_MCP_PROTOCOL_VERSIONS`, `createSdoMcpServer`, `startStdioServer`, and all `Mcp`/`JsonRpc`/`SdoMcpServer` interfaces; executable `src/bin.ts` (`#!/usr/bin/env node`).
  - 32 Vitest tests (`tools.test.ts`, `protocol.test.ts`) covering all 7 tools, validation errors, offline mode, `sdo_claim` dry-run default vs. explicit live claim/already-claimed/offline failure, handshake/tool discovery, chunked `PassThrough` stdio, notifications, and protocol errors.
  - Updated `README.md` (MCP quickstart, client config, tool table), `STATE.md`, and `JOURNAL.md`; archived `sdo-mcp-server` into `openspec/specs/sdo-mcp/spec.md`.
- **Lessons:**
  - `sdo graph --mermaid` prints the offline notice to stdout in human mode, so non-JSON tool output is surfaced as raw text plus `{ output }` structuredContent rather than parsed JSON; JSON-mode read tools remain pure JSON.
  - `tools.ts` validates `.strict()` arguments with Zod and returns structured `isError: true` diagnostics, while `protocol.ts` reserves JSON-RPC `-32602` for malformed `tools/call` params/unknown tools and keeps notifications response-free.
  - `zod` schemas with `.default(...)` (for `sdo_claim` `dryRun`) require `z.ZodTypeAny` + `z.infer` in validation helpers because input/output types differ.

## 2026-12-27 — Wave 4A Implementation: `sdo-orchestration-skills` (PR #11)

- **Delivered:**
  - `skills/sdo-plan-portfolio/SKILL.md` — Phase 1 planning loop: inspect `sdo graph --json` / `sdo status --json`, decompose atomic changes (`hard` default vs. opt-in `contract` with mandatory `## Interface Contracts`), author artifacts via `openspec-explore` + `openspec-propose`, validate with `openspec validate <change> --type change --strict` + `sdo conflicts`, open `sdo/spec/<change>` PRs with `<!-- sdo:v1 ... -->` trailers, and stop for human review.
  - `skills/sdo-dispatch/SKILL.md` — portfolio control loop: `sdo status --json`, `sdo ready --json`, `sdo conflicts --json`, self-contained `sdo brief <change> --json` handoff packets, and explicit triage of `needs_reconcile`, stale/orphaned leases, and `blocked_exception` PRs with no-silent-lease-stealing and no-auto-merge guardrails.
  - `skills/sdo-reconcile/SKILL.md` — drift/conflict loop on `sdo/impl/<change>` Draft PRs: `sdo conflicts <change> --json` diagnosis, `git fetch origin && git merge origin/main` (never rebase pushed Draft PRs), stub-to-landed-code replacement, `openspec-sync-specs` / `openspec-verify-change` composition, `upstream_contracts` trailer SHA refresh, `pnpm verify` + `sdo check <change> --json`, and `sdo:needs-reconcile` removal only when green.
  - `packages/cli/src/skills.test.ts` — 21 Vitest tests validating the complete 4-skill catalog (`sdo-execute`, `sdo-plan-portfolio`, `sdo-dispatch`, `sdo-reconcile`): directory presence, YAML frontmatter `name`/`description` matching directory name, only valid `sdo` CLI subcommands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`), guardrail invariants (no silent lease stealing, merge-not-rebase, mandatory `contract` reconciliation gate, user-only merges), required skill content, and ~70–130 line concision.
  - Archived `sdo-orchestration-skills` into `openspec/specs/sdo-orchestration-skills/spec.md`; updated `README.md`, `STATE.md`, and `JOURNAL.md` with the complete 4-skill catalog.
- **Lessons:**
  - Skill-contract tests can enforce protocol invariants mechanically: scanning `\bsdo\s+([a-z][a-z-]*)` catches invalid CLI subcommands while prose written as "`sdo` CLI" avoids false positives.
  - All four skills must state the merge-not-rebase and contract-reconciliation guardrails explicitly (even planning/dispatch skills that do not themselves sync branches) so every harness loading any skill sees the same invariants.

## 2026-12-27 — Wave 3 Implementation: `sdo-cli-and-execute-skill` (PR #8)

- **Delivered:**
  - New `@sdo/cli` workspace package (`packages/cli/`) depending on `@sdo/core`, `@sdo/forge`, and `@sdo/conflicts` (`workspace:*`), with a `sdo` bin (`dist/bin.js`) and root `pnpm sdo` script.
  - Strict argument parser (`args.ts`) for all 7 subcommands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`), flag validation, `--flag=value` support, help text, duration parsing (`ms|s|m|h|d|w`, default `24h`), and exit code `2` usage errors.
  - Stateless 3-source `loadRepoPortfolio` loader reading committed `origin/main` (fallback `main`/`HEAD`) active changes and normalized `YYYY-MM-DD-<change>` archives, open Spec/Impl PR `openspec/` files via `ForgeAdapter`, remote `sdo/impl/*` refs, and local working-tree pre-PR candidates for targeted reads; computes archived contract hashes, merges Impl PR amendments, auto-falls back to `GitOnlyAdapter` with explicit `offlineReason`, and returns `{ baseRef, forgeAvailable, offlineReason?, snapshot, graph, conflicts, state }`.
  - All 7 commands with human and stable `--json` outputs, offline notices (stderr in JSON mode to keep stdout pure JSON), and exit codes: `graph` (waves/Mermaid, exit 1 on invalid DAG), `status` (portfolio filter, stale-after, lease owners/health, checks, blockers), `ready` (ready + `--include-stale` warnings, empty offline), `conflicts` (provenance findings, exit 1 on errors), `check` (`CheckPayload` aggregating DAG/OpenSpec/conflicts/reconcile gate + `OPENSPEC_CLI_MISSING` diagnostic), `claim` (dry-run receipt with `upstream_contracts`, clean-tree check, atomic `sdo/impl/<change>` lease commit/push via `pushLeaseBranchAtomically`, Draft PR with `<!-- sdo:v1 ... -->` trailer, safe failure/restore on race/offline/not-ready), and `brief` (`BriefPayload` with goal, artifact paths, dependency contracts, shared surfaces, warnings, `pnpm verify`).
  - Locked programmatic exports from `packages/cli/src/index.ts`: `LoadedRepoPortfolio`, `LoadRepoPortfolioOptions`, `loadRepoPortfolio`, `CliDependencies`, `runCli`, `BriefPayload`, `CheckPayload`, `ClaimPayload`.
  - 74 Vitest tests (args, loader, commands, check, claim, brief) using temp git repos with local `user.name`/`user.email`/`commit.gpgsign=false` and mocked `ForgeAdapter`/runner; typecheck/test resolve workspace sources via tsconfig `paths` + Vitest aliases so `pnpm verify` works from a clean checkout without `dist/`.
  - `skills/sdo-execute/SKILL.md` (composable Phase 2 execution loop with lease, amend, merge-not-rebase, reconciliation, archive, and stop-for-human-merge guardrails) and `.github/workflows/sdo-check.yml` (Node 24 + pnpm, frozen lockfile, OpenSpec install, `pnpm verify`, schema/active/archived validation, `pnpm sdo check --ci` with `GH_TOKEN`).
  - Archived `sdo-cli-and-execute-skill` into `openspec/specs/sdo-cli/spec.md` and `openspec/specs/sdo-skills-and-ci/spec.md`; updated `README.md`, `STATE.md`, `docs/architecture.md`.
- **Lessons:**
  - Open Impl PR mid-flight amendments must union the main-tree change files with the PR's changed `openspec/` files when reading content at `headSha`; otherwise missing spec files undercount the amendment `ContractHash` and cause false `pending-contract-drift`.
  - `--force-with-lease=refs/heads/<branch>:` (empty expected value) is the atomic create-only CAS; `sdo claim` creates the branch off the resolved base ref, restores the caller's original branch on any push/checkout failure, and never overwrites a raced remote ref.
  - `upsertSdoPrTrailer`/`parseSdoPrTrailer` validate `upstream_contracts` hashes as `sha256:<64 hex>`; synthetic test hashes must include the `sha256:` prefix or the trailer is treated as invalid.
  - Read commands keep `--json` stdout pure JSON by sending offline notices to stderr; human output prints the notice inline.
  - Temp git repo fixtures must set local `user.name`, `user.email`, and `commit.gpgsign=false` so tests pass on CI runners without global git config.

## 2026-12-27 — Wave 2 Implementation: `github-forge-adapter` (PR #6)

- **Delivered:**
  - New `@sdo/forge` package (`packages/forge/`) depending on `@sdo/core` (`workspace:*`) and `yaml`, with TypeScript/ESM/Vitest conventions matching `packages/core/`.
  - PR metadata trailer codec (`parseSdoPrTrailer`, `upsertSdoPrTrailer`) parsing `<!-- sdo:v1 ... -->` YAML blocks with forward-compatible unknown-key tolerance, strict validation of known fields/contract hashes, and prose-preserving upsert.
  - `ForgeAdapter` contract + `execFile`-based injectable `CommandRunner`, `GitHubForgeAdapter` (paginated open-PR GraphQL scan with mixed `CheckRun`/`StatusContext` check normalization, `openspec/`-scoped changed files, ref file reads returning `null` on 404, paginated remote lease branch listing, atomic `--force-with-lease` CAS push with `already-claimed` detection, Draft PR creation, trailer updates via stdin), and `GitOnlyAdapter` offline fallback (`availability: "offline"`, local `origin/*` ref reading, explicit offline errors on PR mutations).
  - Deterministic `derivePortfolioState` covering all 9 lifecycle states, provenance, lease ownership (`author` + trailer `harness`/`agent_id`), offline conservative gating (`forge-offline`), `contract` reconciliation gate before `ready_for_review`, `staleAfterMs` (default 24h), and `orphanGraceMs` (default 10m).
  - 47 Vitest unit tests with mocked `CommandRunner` and deterministic fixtures; archived `github-forge-adapter` into `openspec/specs/forge-adapter/spec.md` and `openspec/specs/lease-state-machine/spec.md`.
- **Lessons:**
  - `gh api graphql` can exit 0 while returning `{ errors: [...] }`; parse the JSON envelope and surface GraphQL error messages explicitly.
  - `gh pr view --json body` should be parsed as JSON rather than `--jq .body` to preserve exact body whitespace when upserting trailers; write updates via `gh pr edit --body-file -` over stdin.
  - `statusCheckRollup.contexts.nodes` mixes `CheckRun` (`status`/`conclusion`) and `StatusContext` (`state`) union members; normalize both explicitly with failure > pending > passing/unknown precedence.
  - Forge package typecheck/test can resolve `@sdo/core` source via tsconfig `paths` and Vitest alias so `pnpm verify` works before `dist/` exists, while `tsconfig.build.json` uses the built `@sdo/core` declaration output in topological `pnpm -r build` order.

## 2026-12-27 — Wave 2 Implementation: `delta-conflict-checker` (PR #5)

- **Delivered:**
  - Pure/zero-I/O `@sdo/conflicts` workspace package (`packages/conflicts/`) depending only on `@sdo/core` (`workspace:*`).
  - `buildPortfolioSnapshot` merging committed `main` changes, archived changes, open Spec PRs, and mid-flight open Impl PR amendments with provenance preservation, deterministic `ContractHash` digests, `DUPLICATE_SPEC_PR` diagnostics, and forwarded manifest diagnostics.
  - `parseDeltaSpec` parsing `ADDED`/`MODIFIED`/`REMOVED`/`RENAMED` (`FROM:`/`TO:`) requirement blocks while ignoring CommonMark backtick and tilde fenced code blocks.
  - Dependency-free memoized `globsPotentiallyOverlap` supporting `*`, `?`, `**`, and glob-vs-glob intersection.
  - `detectPortfolioConflicts` reporting `delta-requirement-collision`, `capability-co-edit`, `shared-surface-overlap`, `contract-drift`, `pending-contract-drift`, and `upstream-contract-archived` findings with provenance, `reconcileReasonsByChange`, and `targetChange` filtering.
  - 32 new Vitest unit tests across snapshot, delta parser, glob overlap, and detector modules; archived `delta-conflict-checker` into `openspec/specs/portfolio-snapshot/spec.md` and `openspec/specs/conflict-detection/spec.md`.
- **Lessons:**
  - Workspace packages resolving `@sdo/core` through `exports` -> `dist/index.d.ts` need `@sdo/core` built before typecheck/test; `@sdo/conflicts` scripts pre-build `@sdo/core` so `pnpm --filter @sdo/conflicts typecheck` and root `pnpm verify` succeed from a clean checkout.
  - `RENAMED` collision detection must index both the old (`FROM`) and new (`TO`) requirement names case-insensitively so renames collide with other changes' `MODIFIED`/`REMOVED` blocks.

## 2026-12-27 — Wave 1 Implementation: `sdo-schema-and-core` (PR #2)

- **Delivered:**
  - Project-local custom OpenSpec schema at `openspec/schemas/sdo/` (`schema.yaml` + 5 templates), validated cleanly with stock OpenSpec `1.11.0`, and switched `openspec/config.yaml` default schema to `sdo`.
  - Root `pnpm` TypeScript workspace (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`) with `pnpm verify` (`typecheck` + `vitest` + `build`).
  - Stateless `@sdo/core` library (`packages/core/`) implementing `coordination.yaml` Zod validation, multi-source DAG resolution (`hard`/`contract` modes, conservative `open-spec-pr` gating, cycle/dangling detection, waves, Mermaid rendering), deterministic `## Interface Contracts` extraction & `SDO-CONTRACT-V1` SHA-256 contract hashing, and shared SDO protocol constants (`SDO_BRANCH_PREFIXES`, `SDO_TRAILER_VERSION`, `SdoPrMeta`).
  - Archived `sdo-schema-and-core` into `openspec/specs/sdo-schema/spec.md`, `openspec/specs/sdo-core/spec.md`, and `openspec/changes/archive/`.
- **Lessons:**
  - `pnpm 12.14.0` blocks postinstall scripts by default (`ERR_PNPM_IGNORED_BUILDS` for `esbuild` under Vitest) and uses `allowBuilds: { esbuild: true }` in `pnpm-workspace.yaml` (not the legacy `onlyBuiltDependencies` key).
  - Stock OpenSpec `1.11.0` validates custom project-local schemas cleanly via `openspec schema validate sdo` while continuing to validate pre-existing changes using their own `.openspec.yaml` `schema` pin.

## 2026-12-27 — Repository Bootstrap & SDO v0 Architecture Lock-In

- **Context:** Initialized `spec-driven-orchestration` to formalize **Spec-Driven Orchestration (SDO)** as a strictly additive multi-workstream coordination layer on top of stock OpenSpec (`1.11.0`).
- **Key Architecture Decisions:**
  1. **Declarative Git + Derived Forge State:** Avoided a central `portfolio.yaml` (merge-conflict hotspot) and avoided local DBs/daemons. Each change declares its own `openspec/changes/<name>/coordination.yaml`; live state is derived dynamically via a pluggable `ForgeAdapter` (GitHub via `gh` in v0).
  2. **Multi-Human Concurrency (`N humans × M agents`):** Read commands scan a 3-source Portfolio Snapshot (`origin/main` + open Spec PRs + open Impl PRs) so in-flight proposals, leases, and mid-flight contract amendments are visible across developers immediately. Unmerged Spec PRs remain non-authoritative for `sdo ready` dependency gating.
  3. **Deterministic Branch Leasing:** Adopted `sdo/impl/<change-id>` pushed with `--force-with-lease=refs/heads/sdo/impl/<change-id>:` as a zero-infra server-side CAS mutex, paired with a Draft PR carrying a `<!-- sdo:v1 ... -->` trailer. Staleness is derived from last commit timestamp; orphan refs are surfaced explicitly and never silently stolen.
  4. **Strict Change-Level Concurrency:** Deliberately excluded task-slice PR claims (`tasks: [1..3]`) from v0 to preserve the 1:1 branch mutex, prevent `tasks.md` conflicts, and keep interface seams explicit at change boundaries.
  5. **Dual Dependency Modes:** Supported `hard` (code-gated, default) and `contract` (spec-gated, explicit opt-in with mandatory reconciliation gate before `ready-for-review`).
- **Artifacts Created:** Initialized Git (`main`), OpenSpec (`openspec/`), `AGENTS.md`, `STATE.md`, `JOURNAL.md`, `README.md`, `docs/architecture.md`, `docs/upstream-openspec-rfc.md`, and runbook stubs.
