---
name: sdo-dispatch
description: Run the harness-agnostic SDO portfolio control loop — inspect status/ready/conflicts, emit self-contained brief packets for ready changes, and triage needs_reconcile, stale/orphaned leases, and blocked exceptions without stealing leases or merging PRs. Works in any orchestrator or persistent agent.
---

# SDO Dispatch (Portfolio Control Loop)

Use this skill when an orchestrator (T3 Code, Orca, Herdr, etc.) or persistent background agent polls the portfolio to route unblocked work to workers and surface exceptions for a human operator. It is harness-agnostic: every step uses the `sdo` CLI (`--json` when scripting) and stock OpenSpec skill names.

## When to Use

- You are running a periodic portfolio tick to discover newly unblocked changes.
- You need to produce deterministic, self-contained handoff packets for workers.
- You must triage `needs_reconcile`, `stale`/`orphaned` leases, or `blocked_exception` / `sdo:blocked` / `sdo:conflict` PRs for operator action.

**Composition with stock OpenSpec skills (do not duplicate their internals):**
- Dispatch never authors or edits OpenSpec artifacts; route planning to `sdo-plan-portfolio` (`openspec-explore` / `openspec-propose`).
- Route worker execution to `sdo-execute` (`openspec-apply-change` / `openspec-verify-change` / `openspec-archive-change`).
- Route drift fixes to `sdo-reconcile` (`openspec-sync-specs` / `openspec-verify-change`).

**Guardrails:**
- **No silent lease stealing:** never force-push, delete, overwrite, or reuse another actor's `sdo/impl/*` branch or stale/orphaned lease; surface it for explicit human action.
- Never run `sdo claim` on behalf of another actor or claim a change yourself when acting purely as dispatcher; workers claim their own leases.
- Never rebase pushed Draft PRs — any sync uses `git fetch origin && git merge origin/main`; the mandatory `contract` reconciliation gate must clear before ready-for-review.
- Never merge a PR, mark a PR ready for review, or close another actor's PR/branch — only the human merges and resolves exceptions.
- Treat offline output (`forgeAvailable: false`) as non-authoritative: never report work as `ready_to_claim` or unclaimed when forge data is unavailable.

## Preconditions

- `gh` is authenticated for live portfolio visibility; `sdo status --json`, `sdo ready --json`, and `sdo conflicts --json` must report `forgeAvailable: true` before dispatching.
- A clean read-only checkout at (or near) `origin/main`; dispatch makes no branch or file mutations.

## Workflow

### Step 1 — Snapshot the portfolio

```bash
sdo status --json
sdo ready --json
sdo conflicts --json
```

- If `forgeAvailable` is `false`, stop dispatching and report the offline reason and remediation (authenticate `gh`), rather than guessing lease ownership or readiness.
- Build the list of `ready_to_claim` changes, active leases, `needs_reconcile` PRs, `stale`/`orphaned` leases, and blocking conflicts.

### Step 2 — Generate handoff packets for unblocked work

For each dispatchable `ready_to_claim` change (respecting `--include-stale` only as a warning, never as auto-reclaim):

```bash
sdo brief <change> --json
```

- Emit the self-contained brief packet (goal, artifact paths, dependency modes, upstream `## Interface Contracts`, `shared_surfaces`, warnings, verify command) to a fresh worker.
- Instruct the worker to follow `sdo-execute`: `sdo claim <change>` with its own harness/agent identity, then implement in a fresh worktree.
- Do not dispatch changes with unresolved error-severity conflicts, unmet dependencies, or an active lease owned by another actor.

### Step 3 — Surface exceptions for operator action

Report each exception explicitly with provenance, PR number/URL, owner, and recommended next step:

- **`needs_reconcile`:** upstream `contract` archive landed or contract hash drifted — route owner to `sdo-reconcile` and mention the mandatory reconciliation gate.
- **`stale` / `orphaned` leases:** list branch, owner (`author` + trailer `harness`/`agent_id`), last commit timestamp, and PR link. Recommend explicit human-authorized reclamation via `sdo takeover <change> --dry-run` followed by `sdo takeover <change> --mode resume|reset`; do not reclaim or delete silently.
- **`blocked_exception` / `sdo:blocked` / `sdo:conflict`:** surface the seam flaw, ambiguity, or conflict details for human resolution.
- **Pending contract drift / duplicate Spec PRs / shared-surface overlaps:** summarize findings from `sdo conflicts --json`.

### Step 4 — Verify no unsafe dispatch occurred

- Confirm every dispatched brief targets a `ready_to_claim` change with no blocking conflicts and no active lease.
- Confirm no lease was stolen, no branch was modified, no rebase was suggested, and no PR was merged or marked ready.

### Step 5 — STOP and report

- **STOP.** Dispatch is advisory: it emits briefs and triage reports only. The human operator approves lease reclamation, blocked-exception resolution, and all merges.

## Output Format

Return a concise dispatch report: live/offline status, dispatched changes with brief payload links or inline summaries, exception table (`state`, change, owner, PR, recommended action), conflict warnings, and an explicit notice that no leases were stolen and no PRs were merged.
