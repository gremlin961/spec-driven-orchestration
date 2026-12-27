---
name: sdo-reconcile
description: Resolve needs_reconcile and sdo:conflict drift on an in-flight sdo/impl/<change> Draft PR — merge origin/main (never rebase), replace contract stubs with landed upstream code, sync delta specs, refresh upstream_contracts trailer SHAs, and re-verify gates before clearing sdo:needs-reconcile. Works in any coding harness or persistent agent.
---

# SDO Reconcile (Drift & Conflict Resolution Loop)

Use this skill when an open `sdo/impl/<change>` Draft PR is flagged `needs_reconcile` or `sdo:conflict`, or when an upstream `contract` dependency has archived on `main` and the branch must absorb landed upstream code before transitioning to ready-for-review. It is harness-agnostic: every step uses the `sdo` CLI (`--json` when scripting), git, stock `openspec-*` skills, and repo verification commands.

## When to Use

- `sdo conflicts <change> --json` reports `contract-drift`, `pending-contract-drift`, `upstream-contract-archived`, or structural conflicts on your branch.
- `sdo check <change> --json` fails the mandatory `contract` reconciliation gate or reports `needs_reconcile`.
- The upstream Impl PR for a `contract` dependency has been archived on `main` and merged code must replace local stubs.

**Composition with stock OpenSpec skills (do not duplicate their internals):**
- `openspec-sync-specs` — sync delta specs from `openspec/changes/<change>/specs/` into main specs when needed.
- `openspec-verify-change` — verify implementation matches `specs/`, `design.md#interface-contracts`, and `tasks.md`.
- `openspec-archive-change` — archive only via `sdo-execute` once every gate is green.

**Guardrails:**
- Work only on your own `sdo/impl/<change-id>` branch in its worktree; never touch another actor's lease or silently steal/force-push/delete another actor's branch.
- **Merge, never rebase:** after the Draft PR is pushed, always sync with `git fetch origin && git merge origin/main`. Never run `git rebase` on a pushed Draft PR.
- Never clear `sdo:needs-reconcile`, mark the PR ready for review, or merge the PR yourself until the mandatory `contract` reconciliation gate passes; only the human merges.
- Never fabricate `upstream_contracts` hashes or edit a published interface contract silently; flag downstream contract impact on the PR if a seam changes.

## Preconditions

- Your `sdo/impl/<change-id>` branch is checked out in a clean worktree and tracks its open Draft PR (created via `sdo claim <change-id>` with the `<!-- sdo:v1 ... -->` trailer).
- You own the lease (matches PR `author` + trailer `harness`/`agent_id`); if ownership is unclear, stop and ask a human.
- `gh` is authenticated and `openspec` (`1.11.0+`) is on `PATH`.

## Workflow

### Step 1 — Diagnose drift and conflicts

```bash
sdo conflicts <change-id> --json
sdo check <change-id> --json
```

Inspect each finding's provenance, `reconcileReasons`, target upstream change, and current vs. expected contract hashes. If the failure is an unresolved seam ambiguity rather than drift, label `sdo:blocked` and stop for human input.

### Step 2 — Merge `origin/main` (never rebase)

```bash
git fetch origin
git merge --no-edit origin/main
```

Resolve merge conflicts, preserving upstream changes and your change's declared scope. Never rebase or force-push a pushed Draft PR.

### Step 3 — Replace stubs with landed upstream code

- Locate the upstream capability's archived implementation on `main` (via the upstream Spec/Impl PR and `sdo brief <upstream-change> --json`).
- Replace local contract stubs/shims with the real landed types, functions, and behavior, updating imports and tests to match the landed `## Interface Contracts`.
- Remove temporary stub notes and adjust `tasks.md`/`design.md` only if implementation legitimately changed; flag downstream contract impact if contracts moved.

### Step 4 — Reconcile delta specs and verify behavior

1. Load and follow `openspec-sync-specs` if delta specs need syncing with landed main specs.
2. Load and follow `openspec-verify-change` to confirm implementation, specs, design contracts, and tasks align.
3. Run repository verification:
   ```bash
   pnpm verify
   ```
   Confirm typecheck, tests, and build pass.

### Step 5 — Refresh `upstream_contracts` trailer SHAs

- Recompute the upstream contract hashes from the landed `main` state (as reported by `sdo check <change-id> --json` / `sdo conflicts <change-id> --json`).
- Update the `<!-- sdo:v1 ... -->` metadata trailer in the Draft PR body with refreshed `upstream_contracts` hashes (`<upstream-change>: sha256:<64 hex>`) and any updated contract impact notes, preserving the rest of the PR body.
- Re-run `sdo conflicts <change-id> --json` to confirm `upstream-contract-archived` and drift findings clear.

### Step 6 — Re-verify the reconciliation gate

```bash
sdo check <change-id> --json
```

Confirm exit status `0`: DAG/manifest validation, `openspec validate --all --strict`, conflicts/drift, and the mandatory `contract` reconciliation gate all pass. Commit your reconciliation changes and push to `sdo/impl/<change-id>`.

### Step 7 — Clear the reconcile label only when green

- Remove the `sdo:needs-reconcile` label only after `pnpm verify` and `sdo check <change-id> --json` both pass and the refreshed trailer is on the PR.
- If the PR is still `sdo:conflict` or blocked on human resolution, leave labels intact and report the remaining findings.
- **STOP.** Do not merge the PR, mark it ready for review on the human's behalf, delete branches/worktrees, or steal another lease.

## Output Format

Report: diagnosis findings (before/after), merge commit SHA, stub replacements made, spec-sync/verify results, refreshed `upstream_contracts` hashes, `pnpm verify` and `sdo check <change-id> --json` exit statuses, label changes, and remaining operator actions.
