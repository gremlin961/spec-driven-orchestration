## Context

See `proposal.md`. Lockstep patch bump to `0.1.1` using `pnpm release:bump patch`.

## Goals / Non-Goals

**Goals:**
- Advance all 5 packages in lockstep to `0.1.1` so pushing tag `v0.1.1` validates OIDC Trusted Publishing on npmjs.org.

**Non-Goals:**
- Any runtime or specification change.

## Decisions

1. **Lockstep patch version `0.1.1`:**
   - *Decision:* Run `pnpm release:bump patch` across all 5 packages.
   - *Rationale:* Satisfies `.github/workflows/release.yml`'s lockstep + tag match gate.

## Risks / Trade-offs

- **Risk:** None (version-only chore). → **Mitigation:** Verified with `pnpm verify` and `openspec validate --all --strict`.
