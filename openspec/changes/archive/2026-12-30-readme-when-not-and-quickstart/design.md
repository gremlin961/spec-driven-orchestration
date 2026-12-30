## Context

See `proposal.md`. Documentation-only update to `README.md` to add a short applicability/non-fit section and streamline installation into a single self-contained agent prompt plus compact manual fallback.

## Goals / Non-Goals

**Goals:**
- Prevent teams on GitFlow, rebase-only PR workflows, non-GitHub forges, or single-agent spikes from adopting SDO where it breaks or adds unnecessary overhead.
- Give users one self-contained copy-paste prompt that handles preflight/OpenSpec (asking approval before installing), `sdo init` with the right `--skills-dir`, MCP registration (asking approval first), and `sdo check` verification.
- Keep manual steps accessible under an explicit **Or do it by hand** heading without bloating the README.

**Non-Goals:**
- Any runtime, CLI, MCP, schema, or skill behavior change.

## Decisions

1. **Place `## When Not to Use SDO` immediately after `## Why SDO / How It Works`:**
   - *Decision:* Surface disqualifiers right before Quickstart in four concise bullets.
   - *Rationale:* Readers should know whether SDO fits their branching model and forge before starting setup.
2. **Self-contained copy-paste prompt + compact `### Or do it by hand`:**
   - *Decision:* Put all setup instructions inside one fenced `text` prompt block (with explicit approval gates for installing OpenSpec and registering the MCP server) and consolidate manual commands underneath `### Or do it by hand`.
   - *Rationale:* Eliminates extra indirection for agent users while keeping manual reference commands intact and concise.

## Risks / Trade-offs

- **Risk:** None (doc-only chore). → **Mitigation:** Verified with `openspec validate --all --strict`, `openspec validate --archived --strict`, `pnpm verify`, and `pnpm sdo check`.
