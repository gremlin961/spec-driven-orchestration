## Context

See `proposal.md`. Lockstep patch bump to `0.1.2` using `pnpm release:bump patch` to ship `sdo-task-waves` (PR #32).

## Goals / Non-Goals

**Goals:**
- Advance all 5 packages in lockstep to `0.1.2` so pushing tag `v0.1.2` triggers OIDC Trusted Publishing on npmjs.org.

**Non-Goals:**
- Any runtime or specification change.

## Decisions

1. **Lockstep patch version `0.1.2`:**
   - *Decision:* Run `pnpm release:bump patch` across all 5 packages.
   - *Rationale:* Satisfies `.github/workflows/release.yml`'s lockstep + tag match gate.

## Risks / Trade-offs

- **Risk:** None (version-only chore). → **Mitigation:** Verified with `pnpm release:pack-check` (`pnpm verify` + `npm pack --dry-run`) and `openspec validate --all --strict`.
