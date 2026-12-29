# AGENTS.md

## File Hygiene (Keep This File Small)

- Keep `AGENTS.md` under **150 lines** — only always-relevant, non-discoverable, high-cost-of-error rules.
- Route everything else to its home: `JOURNAL.md` (dated decision/release history), `STATE.md` (live status, active/parked work, open bugs), `docs/runbooks/<topic>.md` (deep domain lessons, indexed below), and user-level global instructions outside Git (local workstation/toolchain quirks).

## Git Workflow (Trunk-Based, Concurrent OpenSpec / SDO)

- **Branch/worktree check (`git branch --show-current`):** Never edit or commit directly on `main` (or on a detached HEAD without switching to a new branch). Stay in the current non-`main` worktree, except when moving from a merged Phase 1 `sdo/spec/` PR to Phase 2 `sdo/impl/` — always start Phase 2 in a fresh worktree off updated `origin/main`.
- **Phase 1 — Spec PR (`sdo/spec/<change-name>`):** Fetch `origin/main` and branch/worktree off it. Run `openspec list`, `gh pr list --state open`, and `pnpm sdo conflicts`; call out any capability, seam, or `shared_surfaces` overlap before writing. Generate artifacts via `/opsx-propose` or `openspec instructions` (never freehand OpenSpec artifacts). Run `openspec validate <change> --type change --strict`, commit only `openspec/changes/<change-name>/` (plus declared `contract_files` if explicitly opted in), open a Spec PR targeting `main`, and **STOP** until merged (unless the user explicitly asks for a single PR).
- **Phase 2 — Implementation & Archive PR (`sdo/impl/<change-name>`):** Start in a fresh worktree off updated `origin/main` containing the merged spec. Verify no active lease exists, acquire the deterministic branch lease atomically (`git push --force-with-lease=refs/heads/sdo/impl/<change-name>: origin HEAD:refs/heads/sdo/impl/<change-name>`), and open a **Draft PR** immediately with the `<!-- sdo:v1 ... -->` metadata trailer. Implement via `/opsx-apply`; if seam/edge cases surface, update `design.md`/`specs/` on this branch and flag downstream contract impact. Sync with `git fetch origin && git merge origin/main` (always `merge`, never `rebase`, after pushing a Draft PR), satisfy any `contract` dependency reconciliation gates, and run `pnpm verify` plus `openspec validate --all --strict`. Archive via `/opsx-archive`, re-run validation if archiving touches tracked files, confirm all `gh pr checks` are green, mark ready for review, and **STOP** — the user is the only one who merges; never merge or delete worktrees/branches yourself.
- **Chores & doc-only work (`sdo/chore/<name>`):** Work with no spec-level behavior change still uses an OpenSpec change (`skip_specs: true`, `lane: chore`) and ships as a single `sdo/chore/<name>` PR — proposed, applied, and archived in that same PR; no separate Spec PR.
- **Parallel safety:** Worktrees isolate files, not host ports or shared local services. Prefer unit tests during concurrent sessions, sequence dependent merges foundation-first, and avoid editing shared workflow files in parallel PRs.

## What This Repo Is

- **Spec-Driven Orchestration (SDO)** — an additive multi-workstream orchestration layer built on stock OpenSpec (`1.11.0+`), shipping custom OpenSpec schemas, agent skills, protocol docs, a thin stateless TypeScript/Node CLI (`sdo`), and a stateless stdio MCP server (`sdo-mcp`) backed by a pluggable `ForgeAdapter` (GitHub via `gh` in v0). Scripts and verification commands live in `package.json` and `README.md`.

## Release & Publishing Policy

- **No auto-publish on merge:** Merging to `main` validates specs, tests, and builds only; it does not auto-publish npm packages or cut releases.
- **Lockstep versioning & release reminder:** All 5 `@gremlin961/sdo-*` packages share one lockstep semver version (`pnpm release:bump <patch|minor|major|x.y.z>`). Whenever a PR modifies runtime code under `packages/` or bundled assets under `openspec/schemas/sdo/` or `skills/`, remind the user at handoff that `main` will have unreleased package changes once merged (never bump, tag, or publish without explicit approval).
- **OIDC tag-triggered releases:** Publish releases by pushing a matching `vX.Y.Z` tag (or manual `workflow_dispatch`) to `.github/workflows/release.yml`, which uses npm Trusted Publishing (OIDC) with `--provenance` (never store long-lived npm tokens in Git).
- **Tiers for external actions:**
  1. **No extra approval:** anything shipping via a merged PR; read-only GitHub/OpenSpec inspection (`gh pr list`, `sdo status/ready/conflicts/check`).
  2. **Pre-approved by the plan:** opening/updating Draft PRs and `<!-- sdo:v1 ... -->` trailers for a claimed change via `sdo claim` or active task execution.
  3. **Ask first:** publishing packages (`npm publish`), tagging releases, modifying repo settings/branch protections, or closing/deleting another actor's stale or orphaned `sdo/impl/*` branch/PR.

## Runbook Index (Read On Demand)

| Task area | Read first |
| --- | --- |
| Live releases, active/parked changes, open bugs, wedge status | [STATE.md](STATE.md) |
| Dated architectural decisions and milestone history | [JOURNAL.md](JOURNAL.md) |
| Canonical SDO protocol, state machine, schema, skills, CLI | [docs/architecture.md](docs/architecture.md) |
| Tracked upstream OpenSpec proposals (non-blocking for v0) | [docs/upstream-openspec-rfc.md](docs/upstream-openspec-rfc.md) |
| Custom `sdo` schema, `coordination.yaml`, OpenSpec `1.11.0+` quirks | [docs/runbooks/openspec-and-sdo.md](docs/runbooks/openspec-and-sdo.md) |
| `@gremlin961/sdo-*`, `sdo` CLI, `sdo-mcp`, `ForgeAdapter`, GraphQL/`gh`, leases | [docs/runbooks/cli-and-forge-adapters.md](docs/runbooks/cli-and-forge-adapters.md) |

## Product Invariants

- **Strictly additive over stock OpenSpec:** Never require patches to upstream `openspec` or inject unknown keys into `.openspec.yaml`. Store orchestration metadata in dedicated `coordination.yaml` artifacts under `openspec/changes/<name>/` so `openspec validate --all --strict` always passes.
- **Declarative Git, derived live state (zero central registry, zero DB/daemon):** Never commit mutable leases, claim tables, or a central `portfolio.yaml` file to Git. Derive all live portfolio state deterministically from `main` + open PRs + `sdo/*` refs via `ForgeAdapter`.
- **Multi-human open-PR visibility with conservative gating:** Read commands (`graph`, `status`, `ready`, `conflicts`, `check`, `brief`, `tasks`) MUST scan open Spec and Impl PRs (including drafts) alongside `main`, but unmerged Spec PRs MUST NEVER satisfy `hard` or `contract` dependencies for `sdo ready`.
- **Change-level atomic leasing & no silent lease stealing:** Concurrency is strictly change-level (`1 change = 1 sdo/impl/<change> branch = 1 Impl PR`); never add task-slice PR metadata in v0. Acquire leases via atomic `--force-with-lease=refs/heads/sdo/impl/<change>:` push and never silently delete or steal another actor's stale/orphaned lease.
- **Mandatory `contract` reconciliation gate:** A `contract`-dependent change may implement in parallel once upstream's Spec PR merges to `main`, but MUST NOT transition to `ready-for-review` until upstream's Impl PR is archived on `main`, `origin/main` is merged, and `upstream_contracts` hashes are reconciled and verified.
- **Adapter isolation & offline degradation:** Route all forge/GitHub I/O through `ForgeAdapter`; when offline, `GitOnlyAdapter` must report forge-derived fields as unavailable rather than silently fabricating ready/unclaimed status.
- **Normative specs & design overview:** Treat archived capability specs under `openspec/specs/` as normative alongside [docs/architecture.md](docs/architecture.md) for the overall protocol design.
