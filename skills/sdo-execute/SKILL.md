---
name: sdo-execute
description: Execute a merged SDO change through Phase 2 — atomic lease claim, spec-driven implementation, contract reconciliation, archive, and Draft PR handoff — composing with stock OpenSpec skills. Works in any coding harness, orchestrator, or persistent agent.
---

# SDO Execute (Phase 2 Workstream Loop)

Use this skill when a change's Phase 1 Spec PR is merged to `main` and you are ready to implement it under the Spec-Driven Orchestration (SDO) protocol. It is harness-agnostic: every step uses the `sdo` CLI (`--json` when scripting) or stock `openspec-*` skills.

**Composition with stock OpenSpec skills (do not duplicate their internals):**
- `openspec-apply-change` — work through `tasks.md` and check off completed items.
- `openspec-verify-change` — verify implementation against `specs/` and `tasks.md`.
- `openspec-archive-change` — archive the completed change into `openspec/specs/` and `openspec/changes/archive/`.

**Guardrails:**
- Stay on `sdo/impl/<change-id>` in a fresh worktree off updated `origin/main`. Never work on another actor's branch.
- **Never** force-push or delete another actor's `sdo/impl/*` branch, never rebase after the Draft PR is pushed (always `git fetch origin && git merge origin/main`), and never merge the PR yourself — the human merges.
- `sdo claim` is the normal way to acquire a fresh lease. Do not reuse a stale/orphaned lease without explicit human approval; surface it with `sdo ready --include-stale` and `sdo status`, and only reclaim via operator-authorized `sdo takeover <change> --mode resume|reset`.
- Do not mark the PR ready for review until every gate below passes, including the mandatory `contract` reconciliation gate.

## Step 1 — Pre-flight: confirm eligibility and read the brief

1. Verify the change is genuinely claimable (open Spec PRs never satisfy dependencies until merged to `main`):
   ```bash
   sdo ready --json
   sdo status --json
   ```
   Pick a change in `ready_to_claim` with no blocking conflict errors. If `forgeAvailable` is `false`, authenticate `gh` and retry — offline output must never be treated as claimable.
2. Read the deterministic handoff packet (goal, artifact paths, dependency modes, upstream `## Interface Contracts`, `shared_surfaces`, active warnings, verify command):
   ```bash
   sdo brief <change-id> --json
   ```
   `--offline` is acceptable for reading the brief if `gh` is unavailable.
3. Confirm the worktree is clean and up to date with `origin/main` (`git fetch origin`), and that `openspec/changes/<change-id>/` exists on `origin/main`.

## Step 2 — Acquire the atomic lease

1. Preview first, then claim:
   ```bash
   sdo claim <change-id> --harness <harness-name> --agent <agent-id> --dry-run --json
   sdo claim <change-id> --harness <harness-name> --agent <agent-id> --json
   ```
   `--dry-run` performs zero git/gh mutations and prints the expected `sdo/impl/<change-id>` branch and `upstream_contracts` hashes. A live claim requires a clean working tree, creates the branch off `origin/main` with an empty lease commit (`chore(sdo): claim <change-id>`), pushes with an atomic `--force-with-lease` CAS, and opens a Draft PR carrying the `<!-- sdo:v1 ... -->` trailer.
2. If claim exits `1` (offline, not `ready_to_claim`, blocking conflicts, already claimed, or dirty tree):
   - **Raced / already claimed:** stop and report. Do not force-overwrite the remote branch; a human must resolve stale/orphaned leases.
   - **Not ready / conflicts:** report `sdo conflicts` / `sdo status` output and stop.
3. Switch to the claimed branch (`git checkout sdo/impl/<change-id>`) and confirm the Draft PR exists.

## Step 3 — Implement via `openspec-apply-change`

1. Load and follow the stock **`openspec-apply-change`** skill for `openspec/changes/<change-id>/tasks.md`, starting from the `sdo brief` context (especially the locked upstream `## Interface Contracts`).
2. Keep the change scoped to its declaration; respect declared `shared_surfaces` and avoid touching unrelated packages/files.
3. If a `contract` dependency's upstream Spec PR is merged, build against its `design.md#interface-contracts`; if upstream code is not implemented yet, use minimal local stubs and plan to replace them during reconciliation.
4. Check off completed `tasks.md` items (`- [x]`) only after each task's stated verification passes.
5. **Optional Manager Agent intra-PR task waves** — inspect the scheduler before parallelizing:
   ```bash
   sdo tasks <change-id> --json
   ```
   At the start of Phase 2 you may optionally refine coarse `tasks.md` `<!-- sdo: ... -->` `owns` globs (after reading the codebase) so annotated tasks form disjoint waves; unannotated tasks remain exclusive serial barriers.
6. Dispatch parallel subagents **only** on disjoint parallel waves (preferring isolated sub-worktrees when supported), never on overlapping `owns` globs or serial barriers. Verify each subagent's diff stays in scope:
   ```bash
   sdo tasks <change-id> --check-scope <task-id> --base <ref> --json
   ```
7. Keep `tasks.md` checkbox updates and all branch commits **manager-exclusive**: subagents return diffs/patches, and the manager owns edits to `tasks.md` and commits on `sdo/impl/<change-id>`.

## Step 4 — Flag mid-flight contract amendments

If implementation uncovers a seam or edge case that changes `design.md#interface-contracts`, `specs/`, or `contract_files`:

```bash
sdo conflicts <change-id> --json
```

- Update `design.md` / `specs/` on `sdo/impl/<change-id>` as needed and note the downstream contract impact in the PR / handoff notes.
- Watch for `pending-contract-drift` or `contract-drift` warnings/errors on downstream Impl PRs and report them; do not silently change a published contract.

## Step 5 — Sync with `origin/main` (merge, never rebase)

```bash
git fetch origin
git merge --no-edit origin/main
```

After a Draft PR is pushed, never rebase — always merge. Resolve conflicts, re-run verification if `main` moved, and push.

## Step 6 — Verify and enforce the `contract` reconciliation gate

1. Run the composite gate:
   ```bash
   sdo check <change-id> --json
   ```
   It aggregates DAG/manifest validation, `openspec validate --all --strict --json`, conflict/drift findings, and non-draft `needs_reconcile` gating. Also run the stock **`openspec-verify-change`** skill and repo verification.

2. **Mandatory `contract` reconciliation gate:** If `coordination.yaml` declares any `depends_on` edge with `mode: contract`:
   - Do **not** transition the PR to ready for review until the upstream Impl PR is archived on `main`.
   - Ensure `origin/main` is merged into this branch (`git fetch origin && git merge --no-edit origin/main`, never rebase).
   - Replace local stubs with the landed upstream code, re-verify the contract hash, and refresh `upstream_contracts` hashes in the PR's `<!-- sdo:v1 ... -->` trailer (use `sdo check <change-id> --json` to see reconcile reasons/hashes; `pending-contract-drift` / `upstream-contract-archived` must be clear).
   - `sdo claim` records `upstream_contracts` from the Spec-merged state; update the trailer on the Draft PR when upstream archives so `sdo conflicts` / `sdo check` pass.

3. Confirm the `sdo check` exit status is `0` and all repo commands pass:
   ```bash
   sdo check <change-id> --json
   pnpm verify
   openspec validate --all --strict
   ```

## Step 7 — Archive via `openspec-archive-change`

1. Complete all `tasks.md` items (every checkbox `- [x]`) and ensure specs/design reflect what shipped.
2. Load and follow the stock **`openspec-archive-change`** skill to archive `<change-id>` into `openspec/specs/` and `openspec/changes/archive/YYYY-MM-DD-<change-id>/`.
3. Re-run verification after archiving (archiving touches tracked files):
   ```bash
   pnpm verify
   sdo check --offline
   openspec schema validate sdo
   openspec validate --all --strict
   openspec validate --archived --strict
   ```
4. Commit the archive and implementation changes, push `origin sdo/impl/<change-id>`.

## Step 8 — Mark ready for review and STOP

1. Confirm CI checks are green (`gh pr checks <pr-number>` / GitHub UI) and there are no unresolved conflict or reconcile errors.
2. Mark the Draft PR ready for review (`gh pr ready <pr-number>`).
3. **STOP.** Report the PR URL, head SHA, verification results, and any downstream contract impact. Do **not** merge the PR, delete the worktree/branch, or reclaim another actor's lease — the human performs the final merge.
