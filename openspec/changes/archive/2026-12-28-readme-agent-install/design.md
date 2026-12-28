## Context

See `proposal.md`. Documentation-only chore improving first-run onboarding in `README.md` for local coding harnesses adopting SDO in external repositories.

## Goals / Non-Goals

**Goals:**
- Make `README.md` self-sufficient for any local coding harness to install and verify SDO + `@gremlin961/sdo-mcp` in one shot.

**Non-Goals:**
- Any runtime or specification behavior changes.

## Decisions

1. **Adopter-first layout in `README.md`:**
   - *Decision:* Lead `README.md` with **Agent & Harness Quickstart (One-Shot Setup)** and place monorepo `pnpm` commands under **Local Development & CLI Reference**.
   - *Rationale:* External adopters and agents reading top-to-bottom immediately see `npx @gremlin961/sdo-cli init` and MCP setup instead of monorepo-only `pnpm sdo` commands.

## Risks / Trade-offs

- **Risk:** None (doc-only chore). → **Mitigation:** Verified with `openspec validate --all --strict`, `openspec validate --archived --strict`, and `sdo check`.
