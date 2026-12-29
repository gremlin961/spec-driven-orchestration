## Context

See `proposal.md`. This documentation-only chore improves `README.md` clarity for first-time readers and captures practical brownfield onboarding lessons from real repository tests.

## Goals / Non-Goals

**Goals:**
- Give newcomers and OpenSpec maintainers a 15-second grasp of SDO's architecture and two-phase loop via concise bullets, a valid GitHub Flavored Markdown Mermaid flowchart, and authentic `sdo status` / `sdo ready` terminal output.
- Prevent stale global CLI resolution in Quickstart commands by pinning `@gremlin961/sdo-cli@latest` with `npx -y`.
- Surface brownfield OpenSpec onboarding checks directly under Step 5.

**Non-Goals:**
- Any change to `packages/`, `skills/`, `openspec/schemas/`, or published package versions.
- Documenting unreleased CLI flags (`--version`).

## Decisions

1. **GitHub-safe Mermaid flowchart (`flowchart TD`):**
   - *Decision:* Use `flowchart TD` with two subgraphs (Phase 1 and Phase 2), single-line quoted labels, and no HTML tags or angle brackets.
   - *Rationale:* Renders reliably in GitHub's Mermaid engine without tiny horizontal compression or accidental HTML-tag parsing.

2. **Authentic CLI output snippet:**
   - *Decision:* Format the `sdo status` and `sdo ready` snippet directly against `packages/cli/src/commands/status.ts`, `ready.ts`, and `shared.ts`.
   - *Rationale:* Keeps documentation grounded in real CLI output rather than hand-waved mockups.

3. **Explicit `@latest` pinning in Quickstart:**
   - *Decision:* Use `npm install -g @gremlin961/sdo-cli@latest` and `npx -y @gremlin961/sdo-cli@latest ...` across Quickstart steps 1, 3, and 5.
   - *Rationale:* Avoids `npx` silently running an outdated globally installed version during brownfield adoption.

## Risks / Trade-offs

- **Risk:** Mermaid syntax issues on GitHub or unintended drift in non-README files. → **Mitigation:** Avoid HTML tags and unquoted special characters in Mermaid labels; verify `git diff` touches only `README.md` and the archived chore change; run `pnpm verify`, `openspec validate --all --strict`, and `pnpm sdo check --offline`.
