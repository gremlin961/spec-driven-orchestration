## Context

See [proposal.md](proposal.md) and [docs/architecture.md](../../../docs/architecture.md) Layer 2. Wave 3 (`sdo-cli-and-execute-skill`) delivered `skills/sdo-execute/SKILL.md` and the 7 `sdo` CLI commands. This change completes the 4-skill SDO orchestration suite (`sdo-plan-portfolio`, `sdo-dispatch`, `sdo-reconcile`, alongside `sdo-execute`) and adds regression tests ensuring skills never drift out of sync with the `sdo` CLI grammar or protocol invariants.

## Goals / Non-Goals

**Goals:**
- Keep every skill concise, deterministic, and harness-agnostic (compatible with Claude Code, Codex, Cursor, Antigravity, T3 Code, Orca, Herdr, and persistent bots).
- Compose cleanly with stock OpenSpec skills (`openspec-explore`, `openspec-propose`, `openspec-apply-change`, `openspec-verify-change`, `openspec-sync-specs`, `openspec-archive-change`) without duplicating their internals.
- Enforce automated frontmatter and CLI-command verification inside `pnpm verify`.

**Non-Goals:**
- Adding runtime CLI commands or modifying `@sdo/core`, `@sdo/forge`, or `@sdo/conflicts`.

## Decisions

1. **Uniform `SKILL.md` layout across all 4 skills:**
   - *Decision:* Standardize YAML frontmatter (`name`, `description`) and sections (`When to Use`, `Preconditions`, `Workflow`, `Guardrails`, `Output Format`) matching `skills/sdo-execute/SKILL.md`.
   - *Rationale:* Makes skills predictable for both humans and automated skill loaders across harnesses.
2. **Place skill contract tests in `packages/cli/src/skills.test.ts`:**
   - *Decision:* Co-locate skill validation tests in `packages/cli` so `pnpm verify` validates skills automatically with zero new workspace packages and zero overlap with parallel sibling `packages/mcp/`.

## Interface Contracts

> **Skill Directory & Frontmatter Contract (`skills/<skill-name>/SKILL.md`).**

- Required directories under `skills/`:
  - `skills/sdo-plan-portfolio/SKILL.md` (`name: sdo-plan-portfolio`)
  - `skills/sdo-dispatch/SKILL.md` (`name: sdo-dispatch`)
  - `skills/sdo-execute/SKILL.md` (`name: sdo-execute`)
  - `skills/sdo-reconcile/SKILL.md` (`name: sdo-reconcile`)
- Frontmatter contract:
  ```yaml
  ---
  name: <kebab-case-skill-name>
  description: <concise 1-2 sentence trigger and scope description>
  ---
  ```
- Valid `sdo` CLI subcommands referenced by skills MUST be a subset of: `graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`.

## Risks / Trade-offs

- **Risk:** Overly verbose skill files bloat agent context windows. → **Mitigation:** Keep each `SKILL.md` tight (~70–130 lines) and delegate artifact-level formatting details to stock `openspec` instructions and `sdo brief`.
