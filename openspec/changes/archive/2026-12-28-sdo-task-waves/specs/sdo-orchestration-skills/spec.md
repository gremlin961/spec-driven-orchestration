## MODIFIED Requirements

### Requirement: Automated skill-contract test suite
The workspace test suite SHALL validate all four SDO skills (`sdo-execute`, `sdo-plan-portfolio`, `sdo-dispatch`, `sdo-reconcile`) during `pnpm verify` to prevent drift between skills and CLI commands.

#### Scenario: Skill validation tests verify frontmatter, required guardrails, and valid CLI subcommands
- **WHEN** `pnpm verify` executes `packages/cli/src/skills.test.ts`
- **THEN** it verifies every directory under `skills/` contains a `SKILL.md` with matching `name:` and non-empty `description:` frontmatter, references only valid `sdo` CLI subcommands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `takeover`, `brief`, `tasks`, `init`), enforces `sdo-execute` coverage of `sdo tasks`, and preserves key protocol guardrails (no silent lease stealing, merge-not-rebase, user-only merges)
