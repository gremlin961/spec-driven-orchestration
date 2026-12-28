## Context

See `proposal.md`. Documentation-only wording improvement for `README.md`'s **Agent & Harness Quickstart** intro.

## Goals / Non-Goals

**Goals:**
- Make it immediately obvious that humans paste a single prompt and let the coding agent execute steps 1–5.

**Non-Goals:**
- Any runtime or specification change.

## Decisions

1. **Separate human prompt from agent directive:**
   - *Decision:* Provide a quoted copy-paste prompt for humans followed by an explicit agent/manual setup directive.
   - *Rationale:* Removes ambiguity about who runs steps 1–5.

## Risks / Trade-offs

- **Risk:** None (doc-only chore). → **Mitigation:** Verified with `openspec validate --all --strict`, `openspec validate --archived --strict`, and `sdo check`.
