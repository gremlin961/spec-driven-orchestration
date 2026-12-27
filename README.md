# Spec-Driven Orchestration (SDO)

**Spec-Driven Orchestration (SDO)** is an additive multi-workstream orchestration layer built on top of stock [OpenSpec](https://openspec.dev/) (`1.11.0+`). It turns repo-native specs into a deterministic, harness-agnostic coordination plane for `N humans × M agents` working across parallel git worktrees, orchestrators (T3 Code, Orca, Herdr), and persistent background agents.

## What This Repo Ships
- **Custom OpenSpec Schema (`openspec/schemas/sdo/`):** Adds per-change `coordination.yaml` (`hard` vs. `contract` DAG edges, `shared_surfaces`, `lane`) and `## Interface Contracts` seam discipline without patching OpenSpec.
- **Agent Skills (`skills/*/SKILL.md` — complete 4-skill catalog):** Composable orchestration loops layered on stock `openspec-*` skills, validated by `packages/cli/src/skills.test.ts`:
  - [`skills/sdo-plan-portfolio/SKILL.md`](skills/sdo-plan-portfolio/SKILL.md) — Phase 1 planning: DAG inspection, atomic decomposition (`hard` vs. `contract`), Spec PR creation, human review stop gate.
  - [`skills/sdo-dispatch/SKILL.md`](skills/sdo-dispatch/SKILL.md) — portfolio control loop: `status`/`ready`/`conflicts` triage, `brief` handoff packets, stale/orphan/blocked surfacing.
  - [`skills/sdo-execute/SKILL.md`](skills/sdo-execute/SKILL.md) — Phase 2 worker loop: atomic lease → implement → reconcile → archive → ready-for-review.
  - [`skills/sdo-reconcile/SKILL.md`](skills/sdo-reconcile/SKILL.md) — drift/conflict resolution: merge-not-rebase sync, stub replacement, contract trailer SHA refresh, re-verification.
- **Stateless TypeScript/Node CLI (`sdo`) & workspace packages:** Zero-daemon, zero-DB tooling:
  - `@sdo/core` (`packages/core/`) — `coordination.yaml` schema, DAG resolver, contract hasher.
  - `@sdo/conflicts` (`packages/conflicts/`) — 3-source portfolio snapshot, delta-spec & surface overlap, contract-drift detection.
  - `@sdo/forge` (`packages/forge/`) — `ForgeAdapter`, `GitHubForgeAdapter` (`gh`), `GitOnlyAdapter` offline fallback, FSM derivation.
  - `@sdo/cli` (`packages/cli/`) — the `sdo` binary and programmatic `loadRepoPortfolio` / `runCli` exports.
- **CI Gate (`.github/workflows/sdo-check.yml`):** Runs `pnpm verify`, schema/OpenSpec validation (active + archived), and `pnpm sdo check --ci` on pull requests and pushes to `main`.

## CLI Quickstart

Requires Node `>=22` (CI uses 24), `pnpm` 12, and `openspec` `1.11.0+` on `PATH` (`npm install -g @fission-ai/openspec`). GitHub-backed features shell out to the `gh` CLI; when `gh` is unavailable or `--offline` is passed, read commands fall back to `GitOnlyAdapter` and report `forgeAvailable: false` without fabricating `ready_to_claim` status.

```bash
pnpm install
pnpm verify                      # typecheck + tests + build
pnpm sdo --help                  # runs packages/cli/dist/bin.js

# Portfolio inspection (all read commands support --json and --offline)
pnpm sdo graph [--mermaid] [--json] [--offline]
pnpm sdo status [--portfolio <tag>] [--stale-after 24h] [--json] [--offline]
pnpm sdo ready [--include-stale] [--json] [--offline]
pnpm sdo conflicts [change] [--json] [--offline]
pnpm sdo check [change] [--ci] [--json] [--offline]

# Lease acquisition and handoff
pnpm sdo claim <change> [--harness <name>] [--agent <id>] [--dry-run] [--json]
pnpm sdo brief <change> [--json] [--offline]
```

Exit codes: `0` success / gates passed; `1` domain failure (invalid DAG, OpenSpec validation error, error-severity conflicts, blocked `contract` reconcile gate, ineligible/raced `claim`); `2` usage or unexpected runtime error. `sdo status`/`sdo ready`/etc. emit human output by default and pure JSON with `--json` (offline notices go to stderr in `--json` mode).

### Phase 2 Workstream Loop

1. `sdo ready --json` → pick a `ready_to_claim` change.
2. `sdo brief <change> --json` → read goal, artifact paths, upstream `## Interface Contracts`, shared surfaces, warnings.
3. `sdo claim <change> --dry-run --json` → then `sdo claim <change> --harness <name> --agent <id> --json` to acquire `sdo/impl/<change>` atomically and open a Draft PR with the `<!-- sdo:v1 ... -->` trailer.
4. Follow `openspec-apply-change` / `openspec-verify-change`; flag contract amendments with `sdo conflicts`.
5. `git fetch origin && git merge origin/main` (never rebase after pushing).
6. Satisfy any `contract` reconciliation gate, then `sdo check <change> --json`.
7. Archive via `openspec-archive-change`, re-verify, push, mark the PR ready for human review, and stop.

Agent instructions live under `skills/`: plan with [sdo-plan-portfolio](skills/sdo-plan-portfolio/SKILL.md), dispatch with [sdo-dispatch](skills/sdo-dispatch/SKILL.md), implement with [sdo-execute](skills/sdo-execute/SKILL.md), and resolve drift with [sdo-reconcile](skills/sdo-reconcile/SKILL.md).

## Key Documentation
- [AGENTS.md](AGENTS.md) — Agent workflow rules and product invariants
- [docs/architecture.md](docs/architecture.md) — Canonical SDO protocol, state machine, schema, skills, and CLI design
- [docs/upstream-openspec-rfc.md](docs/upstream-openspec-rfc.md) — Tracked upstream OpenSpec proposals
- [STATE.md](STATE.md) — Live v0 wedge status and change DAG
- [JOURNAL.md](JOURNAL.md) — Dated architectural decisions and milestones
