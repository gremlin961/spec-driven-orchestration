# Spec-Driven Orchestration (SDO)

**Spec-Driven Orchestration (SDO)** is an additive multi-workstream orchestration layer built on top of stock [OpenSpec](https://openspec.dev/) (`1.11.0+`). It turns repo-native specs into a deterministic, harness-agnostic coordination plane for `N humans × M agents` working across parallel git worktrees, orchestrators (T3 Code, Orca, Herdr), and persistent background agents.

## Why SDO / How It Works

- **Strictly additive over stock OpenSpec (`1.11.0+`):** Zero patches to `openspec`, zero daemon, and zero local DB or central `portfolio.yaml`. Per-change `coordination.yaml` artifacts live in Git, while live portfolio state is derived deterministically from `main`, open PRs, and `sdo/*` refs.
- **Collision-free `N humans × M agents` worktrees:** Each change acquires an atomic `sdo/impl/<change>` branch lease via server-side `--force-with-lease` CAS push and a Draft PR trailer—preventing duplicate claims across humans, harnesses, and background agents without silent lease stealing.
- **Structural conflict & surface detection:** `sdo conflicts` scans `main` plus open Spec and Impl PRs (including drafts) to catch overlapping delta-spec requirements, `shared_surfaces` globs, and mid-flight contract drift before merge.
- **Parallel DAGs with a contract reconciliation gate:** Declare `hard` (sequential) or opt-in `contract` (parallel against `## Interface Contracts`) dependencies. Downstream `contract` workstreams can implement in parallel once upstream specs merge, while CI (`sdo check --ci`) blocks `ready_for_review` until upstream archives on `main`, `origin/main` is merged, and contract hashes are reconciled.

```mermaid
flowchart TD
  subgraph P1["Phase 1: Spec PR (shared contract plane)"]
    S1["Propose change + coordination.yaml on sdo/spec/change-id"] --> S2["Human review and merge Spec PR to main"]
  end

  subgraph P2["Phase 2: Parallel Implementation and Archive"]
    I1["sdo ready + sdo claim: atomic sdo/impl/change-id Draft PR lease"] --> I2["Implement in parallel worktrees (optional intra-PR sdo tasks waves)"]
    I2 --> I3["sdo conflicts + contract reconcile gate + sdo check --ci"]
    I3 --> I4["openspec archive + mark ready + human merge to main"]
  end

  S2 --> I1
```

```text
$ sdo status
Portfolio status (forge: online)
- session-store [implementing] source=main checks=passing lease=@alice (harness=claude-code, agent=w1) health=active branch=sdo/impl/session-store
- oauth-refresh [ready_to_claim] source=main checks=none
- audit-export [spec_merged_blocked] source=main checks=none
    blocked: hard-dependency:session-store:upstream-not-archived
- rate-limiter [spec_in_review] source=open-spec-pr #45 @bob checks=passing

$ sdo ready
Ready to claim (forge: online):
- oauth-refresh [ready_to_claim]
```

## When Not to Use SDO

- **GitFlow or multi-branch integration workflows:** SDO assumes trunk-based development targeting `main` (`origin/main` is the canonical contract plane and merge base). Long-lived `develop` / `release/*` branches or rebase-only/force-push PR policies break SDO's snapshot, lease, and reconciliation model.
- **Non-GitHub forges (for now):** v0 ships `GitHubForgeAdapter` (via `gh`) plus an offline `GitOnlyAdapter`. Offline read commands work anywhere, but PR-backed leases, live conflict scanning, and `sdo ready` require GitHub.
- **Solo, single-agent work or throwaway spikes:** If one person is running one agent serially, stock OpenSpec (or plain PRs) is lighter—SDO pays off once parallel worktrees or multiple humans/agents risk colliding.
- **Unattended auto-merge pipelines:** SDO is human-in-the-loop by design: humans review Spec PRs, merge Impl PRs, and explicitly authorize stale-lease takeovers (`sdo takeover`).

## Agent & Harness Quickstart

Open your target Git repository in your coding agent (Claude Code, Codex, Cursor, OpenCode, Antigravity, or T3 Code) and paste this prompt. You do **not** need to clone this repository—`@gremlin961/sdo-cli` bundles the SDO schema, skills, CI workflow, and `AGENTS.md` block.

```text
Set up Spec-Driven Orchestration (SDO) in this Git repository:

1. Preflight & OpenSpec: Verify Node >= 22 (`node -v`) and check `gh auth status` (optional; needed for online PR/lease features). Check `openspec --version` (requires 1.11.0+): if `openspec` is missing, ask for my approval before running `npm install -g @fission-ai/openspec`. If `openspec/` is not initialized in this repo yet, run `openspec init` for your harness so stock `openspec-*` skills are installed.
2. Bootstrap SDO: Pick the `--skills-dir` for the harness you are running in:
   - Claude Code: `.claude/skills`
   - Codex / OpenCode / Antigravity / T3 Code: `.agents/skills`
   - Cursor: `.cursor/skills`
   - Other / repo-local default: `skills`
   Preview with `npx -y @gremlin961/sdo-cli@latest init --skills-dir <dir> --dry-run`, then run it without `--dry-run`.
3. Register SDO MCP server: Ask for my approval before modifying MCP config to register `@gremlin961/sdo-mcp` (`claude mcp add sdo -- npx -y @gremlin961/sdo-mcp` for Claude Code, `codex mcp add sdo -- npx -y @gremlin961/sdo-mcp` for Codex, or `{"mcpServers":{"sdo":{"command":"npx","args":["-y","@gremlin961/sdo-mcp"]}}}` / your harness's MCP settings).
4. Verify: Run `openspec schema validate sdo`, `npx -y @gremlin961/sdo-cli@latest check --offline`, and `npx -y @gremlin961/sdo-cli@latest status`.
5. Finish: Report any pre-existing brownfield OpenSpec validation warnings or `AGENTS.md` Git-workflow overlaps to reconcile before opening a PR, and remind me to enable "Require branches to be up to date before merging" (or GitHub Merge Queue) on `main`.
```

### Or do it by hand

Requires **Node `>=22`**, **`openspec` `1.11.0+`** on `PATH`, and **`gh`** (authenticated via `gh auth login` for online PR/lease features; read commands degrade cleanly with `--offline`).

```bash
# 1. Preflight & stock OpenSpec init (skip `openspec init` if openspec/ already exists)
node -v && (openspec --version || npm install -g @fission-ai/openspec)
gh auth status                  # optional; required for live PR/lease commands
openspec init                   # installs stock openspec-* skills for your harness

# 2. Bootstrap SDO (skills-dir: .claude/skills | .agents/skills | .cursor/skills | skills)
npx -y @gremlin961/sdo-cli@latest init --skills-dir <dir> --dry-run
npx -y @gremlin961/sdo-cli@latest init --skills-dir <dir>

# 3. Verify
openspec schema validate sdo
npx -y @gremlin961/sdo-cli@latest check --offline
npx -y @gremlin961/sdo-cli@latest status
```

- **Register `@gremlin961/sdo-mcp` (recommended):** Run `claude mcp add sdo -- npx -y @gremlin961/sdo-mcp` (Claude Code), `codex mcp add sdo -- npx -y @gremlin961/sdo-mcp` (Codex), or add `{"mcpServers":{"sdo":{"command":"npx","args":["-y","@gremlin961/sdo-mcp"]}}}` to your Cursor / OpenCode / Antigravity / T3 Code MCP config.
- **Safe defaults & opt-outs:** `sdo init` is non-destructive and idempotent (preserving `openspec/config.yaml` comments/`context`/`rules` and updating `AGENTS.md` only inside `<!-- sdo:agents:start -->` ... `<!-- sdo:agents:end -->`). `--verify-cmd` auto-detects `scripts.verify` → `scripts.test`; pass `--no-ci`, `--no-skills`, `--no-agents`, or `--force` as needed.
- **Branch protection & brownfield repos:** Commit the scaffolded files on a branch/PR; once `.github/workflows/sdo-check.yml` merges to `main`, enable **"Require branches to be up to date before merging"** (or GitHub Merge Queue) on `main`. For brownfield OpenSpec repos, fix any pre-existing `openspec validate --all --strict` warnings, reconcile any pre-existing Git-workflow section in `AGENTS.md`, and run `openspec update` if stock skills are missing.

---

## What This Repo Ships
- **Custom OpenSpec Schema (`openspec/schemas/sdo/`):** Adds per-change `coordination.yaml` (`hard` vs. `contract` DAG edges, `shared_surfaces`, `lane`) and `## Interface Contracts` seam discipline without patching OpenSpec.
- **Agent Skills (`skills/*/SKILL.md` — complete 4-skill catalog):** Composable orchestration loops layered on stock `openspec-*` skills, validated by `packages/cli/src/skills.test.ts`:
  - [`skills/sdo-plan-portfolio/SKILL.md`](skills/sdo-plan-portfolio/SKILL.md) — Phase 1 planning: DAG inspection, atomic decomposition (`hard` vs. `contract`), Spec PR creation, human review stop gate.
  - [`skills/sdo-dispatch/SKILL.md`](skills/sdo-dispatch/SKILL.md) — portfolio control loop: `status`/`ready`/`conflicts` triage, `brief` handoff packets, stale/orphan/blocked surfacing.
  - [`skills/sdo-execute/SKILL.md`](skills/sdo-execute/SKILL.md) — Phase 2 worker loop: atomic lease → implement (optional Manager Agent intra-PR task waves) → reconcile → archive → ready-for-review.
  - [`skills/sdo-reconcile/SKILL.md`](skills/sdo-reconcile/SKILL.md) — drift/conflict resolution: merge-not-rebase sync, stub replacement, contract trailer SHA refresh, re-verification.
- **Stateless TypeScript/Node CLI (`sdo`) & published npm packages (`@gremlin961/sdo-*`, MIT):** Zero-daemon, zero-DB tooling:
  - `@gremlin961/sdo-core` (`packages/core/`) — `coordination.yaml` schema, DAG resolver, contract hasher, shared glob matcher, and `tasks.md` intra-PR task-wave parser/solver/scope checker.
  - `@gremlin961/sdo-conflicts` (`packages/conflicts/`) — 3-source portfolio snapshot, delta-spec & surface overlap (re-exporting the shared glob matcher), contract-drift detection.
  - `@gremlin961/sdo-forge` (`packages/forge/`) — `ForgeAdapter`, `GitHubForgeAdapter` (`gh`), `GitOnlyAdapter` offline fallback, FSM derivation.
  - `@gremlin961/sdo-cli` (`packages/cli/`) — the `sdo` binary with 10 commands including `sdo tasks`, bundled SDO schema/skill assets, and `sdo init`, plus programmatic `loadRepoPortfolio` / `runCli` exports.
  - `@gremlin961/sdo-mcp` (`packages/mcp/`) — stateless stdio MCP server (`sdo-mcp` binary) exposing all ten SDO operations (including read-only `sdo_tasks`) as structured JSON-RPC 2.0 MCP tools with zero daemon or database.
- **CI Gate (`.github/workflows/sdo-check.yml`):** Runs repo verification, schema/OpenSpec validation (active + archived), and change-scoped online `sdo check <change> --ci` on SDO pull requests (including `ready_for_review` transitions, failing closed if forge access is unavailable) plus `--ci --offline` on `push` to `main`.

## Phase 2 Workstream Loop

1. `sdo ready --json` → pick a `ready_to_claim` change.
2. `sdo brief <change> --json` → read goal, artifact paths, upstream `## Interface Contracts`, shared surfaces, resolved `taskWaves`, warnings.
3. `sdo claim <change> --dry-run --json` → then `sdo claim <change> --harness <name> --agent <id> --json` to acquire `sdo/impl/<change>` atomically and open a Draft PR with the `<!-- sdo:v1 ... -->` trailer.
4. Follow `openspec-apply-change` / `openspec-verify-change`. For larger changes, `tasks.md` may carry inline `<!-- sdo: ... -->` task-wave annotations (`owns`, `depends_on`, `reads`); plan deterministic intra-PR waves with `sdo tasks <change> --json`, let a Manager Agent fan out parallel subagents only across disjoint waves (unannotated tasks are serial barriers; `tasks.md` and branch commits stay manager-exclusive), verify each subagent's diff with `sdo tasks <change> --check-scope <task-id> --base <ref> --json`, and flag contract amendments with `sdo conflicts`.
5. `git fetch origin && git merge origin/main` (never rebase after pushing).
6. Satisfy any `contract` reconciliation gate, then `sdo check <change> --json`.
7. Archive via `openspec-archive-change`, re-verify, push, mark the PR ready for human review, and stop.

## Local Development & CLI Reference

For developing inside this monorepo (requires Node `>=22`, `pnpm` 12, and `openspec` `1.11.0+`):

```bash
pnpm install
pnpm verify                      # typecheck + tests + build
pnpm sdo --help                  # runs packages/cli/dist/bin.js

# Repository bootstrap (non-destructive; run inside any existing Git repo)
pnpm sdo init [--skills-dir <dir>] [--verify-cmd <cmd>] [--cli-pkg <pkg>] [--no-ci] [--no-skills] [--no-agents] [--force] [--dry-run] [--json]

# Portfolio inspection (all read commands support --json and --offline)
pnpm sdo graph [--mermaid] [--json] [--offline]
pnpm sdo status [--portfolio <tag>] [--stale-after 24h] [--json] [--offline]
pnpm sdo ready [--include-stale] [--json] [--offline]
pnpm sdo conflicts [change] [--json] [--offline]
pnpm sdo check [change] [--ci] [--json] [--offline]
pnpm sdo tasks <change> [--check-scope <task-id>] [--base <ref>] [--json] [--offline]

# Lease acquisition, operator-gated takeover, and handoff
pnpm sdo claim <change> [--harness <name>] [--agent <id>] [--dry-run] [--json]
pnpm sdo takeover <change> [--mode resume|reset] [--stale-after 24h] [--force] [--harness <name>] [--agent <id>] [--reason <text>] [--dry-run] [--json]
pnpm sdo brief <change> [--json] [--offline]
```

Exit codes: `0` success / gates passed; `1` domain failure (invalid DAG, OpenSpec validation error, error-severity conflicts, blocked `contract` reconcile gate, ineligible/raced `claim`); `2` usage or unexpected runtime error. `sdo status`/`sdo ready`/etc. emit human output by default and pure JSON with `--json` (offline notices go to stderr in `--json` mode).

## MCP Server Reference (`@gremlin961/sdo-mcp`)

`@gremlin961/sdo-mcp` is a thin, stateless, newline-delimited JSON-RPC 2.0 MCP stdio server over the same `@gremlin961/sdo-cli` `runCli` pipeline (no external MCP SDK dependency). Supported MCP protocol versions: `2025-03-26` (default) and `2024-11-05`. `stdout` carries strictly newline-delimited JSON-RPC 2.0 messages; diagnostics go to `stderr`.

Quick smoke test from a local checkout (`pnpm verify` / `pnpm --filter @gremlin961/sdo-mcp build`):

```bash
printf '%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | pnpm sdo-mcp
```

Exposed tools mirror the `sdo` CLI 1-to-1 and accept an optional `cwd` per call:

| MCP tool | Inputs | CLI equivalent |
| --- | --- | --- |
| `sdo_graph` | `{ cwd?, mermaid?, offline? }` | `sdo graph [--mermaid] [--json] [--offline]` |
| `sdo_status` | `{ cwd?, portfolio?, staleAfter?, offline? }` | `sdo status [--portfolio <tag>] [--stale-after <duration>] [--json] [--offline]` |
| `sdo_ready` | `{ cwd?, includeStale?, offline? }` | `sdo ready [--include-stale] [--json] [--offline]` |
| `sdo_conflicts` | `{ cwd?, change?, offline? }` | `sdo conflicts [change] [--json] [--offline]` |
| `sdo_check` | `{ cwd?, change?, ci?, offline? }` | `sdo check [change] [--ci] [--json] [--offline]` |
| `sdo_brief` | `{ cwd?, change, offline? }` | `sdo brief <change> [--json] [--offline]` |
| `sdo_tasks` | `{ cwd?, change, checkScope?, base?, offline? }` | `sdo tasks <change> [--check-scope <task-id>] [--base <ref>] [--json] [--offline]` |
| `sdo_claim` | `{ cwd?, change, harness?, agent?, dryRun? }` | `sdo claim <change> [--harness <name>] [--agent <id>] [--dry-run] [--json]` |
| `sdo_takeover` | `{ cwd?, change, mode?, staleAfter?, force?, harness?, agent?, reason?, dryRun? }` | `sdo takeover <change> [--mode resume|reset] [--stale-after <duration>] [--force] [--harness <name>] [--agent <id>] [--reason <text>] [--dry-run] [--json]` |
| `sdo_init` | `{ cwd?, skillsDir?, verifyCmd?, cliPkg?, noCi?, noSkills?, noAgents?, force?, dryRun? }` | `sdo init [--skills-dir <dir>] [--verify-cmd <cmd>] [--cli-pkg <pkg>] [--no-ci] [--no-skills] [--no-agents] [--force] [--dry-run] [--json]` |

Every tool returns serialized JSON in MCP `content` plus matching `structuredContent` (`isError: true` on non-zero CLI gate failures). Read tools with `offline: true` preserve `forgeAvailable: false` and never fabricate `ready_to_claim` status. **`sdo_claim`, `sdo_takeover`, and `sdo_init` default `dryRun` to `true`** — pass `dryRun: false` explicitly to push an atomic `sdo/impl/<change>` lease branch, perform a CAS takeover, open a Draft PR, or write scaffolded repository files. `sdo_tasks` is read-only and takes no `dryRun`. The programmatic surface (`SDO_MCP_TOOLS`, `createSdoMcpServer`, `startStdioServer`, `SUPPORTED_MCP_PROTOCOL_VERSIONS`) is exported from `@gremlin961/sdo-mcp`.

## npm Release Process (OIDC Trusted Publishing)

Merging to `main` never auto-publishes packages. Releases run via [`.github/workflows/release.yml`](.github/workflows/release.yml) using **npm Trusted Publishing (OIDC)** with Sigstore `--provenance` (no long-lived `NPM_TOKEN` secrets), triggered only by an explicit semver tag (`vX.Y.Z`) or manual `workflow_dispatch`:

```bash
# 1. Bump all 5 packages in lockstep (patch | minor | major | x.y.z) on a chore PR
pnpm release:bump patch --dry-run
pnpm release:bump patch
pnpm release:pack-check

# 2. Merge the version-bump PR to main, then tag to trigger OIDC release + GitHub Release
git checkout main && git pull --ff-only
git tag v0.1.3 && git push origin v0.1.3
```

*(For local emergency publishes without GitHub Actions, `pnpm release:publish` remains available.)*

## Key Documentation
- [AGENTS.md](AGENTS.md) — Agent workflow rules and product invariants
- [docs/architecture.md](docs/architecture.md) — Canonical SDO protocol, state machine, schema, skills, and CLI design
- [docs/upstream-openspec-rfc.md](docs/upstream-openspec-rfc.md) — Tracked upstream OpenSpec proposals
- [STATE.md](STATE.md) — Live v0 wedge status and change DAG
- [JOURNAL.md](JOURNAL.md) — Dated architectural decisions and milestones
