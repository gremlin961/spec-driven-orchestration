## Context

See `proposal.md`. Documentation-only refresh of the live status and history docs after the `0.1.1` and `0.1.2` releases.

## Goals / Non-Goals

**Goals:**
- Make `STATE.md` accurately reflect the current `0.1.2` release, shipped features, and archived change history.
- Backfill `JOURNAL.md` entries for merged work that was not recorded.

**Non-Goals:**
- Any runtime or specification change.

## Decisions

1. **Append missing DAG rows chronologically after existing waves:**
   - *Decision:* Keep existing wave numbers and append `release-automation`, `bump-0-1-1`, `bump-0-1-2`, `readme-agent-install`, and `readme-agent-prompt-wording`.
   - *Rationale:* Preserves historical references while making the full delivered history visible.

## Risks / Trade-offs

- **Risk:** None (doc-only chore). → **Mitigation:** Verified with `openspec validate --all --strict`, `openspec validate --archived --strict`, and doc review against `origin/main`.
