---
name: sdo-plan-portfolio
description: Plan a multi-change SDO initiative — inspect the portfolio DAG, decompose work into atomic changes with hard vs. contract edges, author Phase 1 Spec PRs via stock OpenSpec skills, validate conflicts, and stop for human merge. Works in any coding harness, orchestrator, or persistent agent.
---

# SDO Plan Portfolio (Phase 1 Planning Loop)

Use this skill when a human or orchestrator asks you to break an initiative into parallelizable Spec-Driven Orchestration (SDO) workstreams and open their Phase 1 Spec PR(s). It is harness-agnostic: every step uses the `sdo` CLI (`--json` when scripting) or stock `openspec-*` skills.

## When to Use

- A new initiative spans multiple capabilities or workstreams that should ship as atomic changes.
- Existing `coordination.yaml` files need new `depends_on` edges, `shared_surfaces`, or `portfolio` tags.
- You are verifying whether proposed changes collide with in-flight Spec or Impl PRs before authoring artifacts.

**Composition with stock OpenSpec skills (do not duplicate their internals):**
- `openspec-explore` — think through requirements, capabilities, and seams before proposing a change.
- `openspec-propose` — generate proposal, specs, design, tasks, and `coordination.yaml` via the `sdo` schema instructions (never freehand OpenSpec artifacts).
- `openspec-validate` conventions remain stock: run `openspec validate <change> --type change --strict` before opening a PR.

**Guardrails:**
- Never commit a central `portfolio.yaml`, mutable leases, or claim tables — declarations live only in per-change `coordination.yaml`.
- Open Spec PRs are visible for collision detection but **never** satisfy `hard` or `contract` dependencies until merged to `main`.
- Default to `mode: hard`; use `mode: contract` only when downstream work can genuinely build against `design.md#interface-contracts` before upstream code lands, and include a `## Interface Contracts` section.
- Never silently steal a lease, force-push another actor's branch, or merge a PR — only the human merges. Never rebase pushed Draft PRs; always sync with `git fetch origin && git merge origin/main`.
- Do not mark or merge a Phase 1 Spec PR yourself; stop at the human review gate.

## Preconditions

- A clean worktree based on updated `origin/main` (`git fetch origin`).
- `openspec` (`1.11.0+`) and `gh` are on `PATH`; `sdo graph --json` / `sdo status --json` report `forgeAvailable: true` for accurate open-PR visibility.
- Read `AGENTS.md`, `docs/architecture.md`, and the current `openspec/changes/` tree before decomposing.

## Workflow

### Step 1 — Inspect the live portfolio

```bash
sdo graph --json
sdo status --json
```

Review topological waves, active/parked changes, open Spec and Impl PRs, declared `shared_surfaces`, and existing `contract` edges. Call out any capability, seam, or surface overlap before writing.

### Step 2 — Decompose into atomic changes

- Split the initiative into changes that can each ship as `1 change = 1 sdo/impl/<change> = 1 Impl PR` (no task-slice claims in v0).
- Keep `lane: feature` (Spec PR + Impl PR) unless the work is doc/chore-only (`lane: chore`, `skip_specs: true`, single `sdo/chore/<name>` PR).
- Classify each edge: `hard` (default; requires upstream implementation archived) vs. opt-in `contract` (parallel implementation allowed after upstream Spec PR merges, but mandatory reconciliation gate applies).
- Declare high-contention globs in `shared_surfaces` and keep `contract_files` minimal or empty.

### Step 3 — Draft artifacts via stock OpenSpec skills

For each change, load and follow `openspec-explore` to settle requirements and seams, then `openspec-propose` to generate the SDO artifacts under `openspec/changes/<change>/`:

- `coordination.yaml` (`version: 1`, `lane`, `depends_on`, `shared_surfaces`, `contract_files`).
- `design.md` with `## Interface Contracts` whenever the change exposes a cross-workstream seam or is the upstream of a `contract` edge.
- `specs/**/spec.md`, `proposal.md`, and `tasks.md` using the discovered requirements.

### Step 4 — Validate and check conflicts

```bash
openspec validate <change> --type change --strict
sdo conflicts --json
sdo conflicts <change> --json
```

Resolve error-severity overlap findings, missing `## Interface Contracts`, and invalid DAG edges before opening PRs. Use `sdo check --offline` as an extra local sanity check when forge access is unavailable.

### Step 5 — Open Phase 1 Spec PR(s)

1. Create a branch `sdo/spec/<change>` off updated `origin/main` for each change.
2. Commit only `openspec/changes/<change>/` (plus declared `contract_files` if explicitly opted in).
3. Open a PR targeting `main` whose body carries the `<!-- sdo:v1 ... -->` metadata trailer (`change`, `phase: spec`, `harness`, optional `agent_id`).
4. Report the PR URL(s), DAG waves, dependency modes, and any overlap warnings.

### Step 6 — STOP at the Phase 1 review gate

- **STOP.** Do not implement, open an Impl PR, claim a lease, merge the Spec PR, or delete branches/worktrees.
- Hand back the decomposition, validation output, and PR URLs so the human can review and merge.

## Output Format

Return a concise summary containing: proposed changes (IDs, lanes, dependency modes, `shared_surfaces`), overlap/conflict findings, validation exit status, `<!-- sdo:v1 ... -->`-tagged PR URLs, and the explicit Phase 1 stop notice.
