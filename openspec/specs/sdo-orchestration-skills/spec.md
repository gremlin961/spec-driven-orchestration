# sdo-orchestration-skills Specification

## Purpose
Defines the three remaining composable SDO orchestration agent skills (`sdo-plan-portfolio`, `sdo-dispatch`, and `sdo-reconcile`) and automated skill-contract tests verifying all four SDO skills align with the `sdo` CLI and protocol invariants.

## Requirements

### Requirement: Portfolio planning skill (`sdo-plan-portfolio`)
The repository SHALL ship `skills/sdo-plan-portfolio/SKILL.md` guiding coordinators and agents through multi-change decomposition and Phase 1 Spec PR creation without freehanding OpenSpec artifacts.

#### Scenario: Skill enforces decomposition, seam contracts, conflict checking, and Phase 1 stop gate
- **WHEN** an agent reads `skills/sdo-plan-portfolio/SKILL.md`
- **THEN** it has valid YAML frontmatter (`name: sdo-plan-portfolio`, `description`) and instructs the agent to inspect `sdo graph --json` and `sdo status --json`, decompose work into atomic changes (`hard` default vs. opt-in `contract` with mandatory `## Interface Contracts`), author artifacts via `openspec-explore` and `openspec-propose`, validate with `openspec validate <change> --type change --strict` and `sdo conflicts`, open `sdo/spec/<change>` PR(s) with `<!-- sdo:v1 ... -->` trailers, and STOP for human merge

### Requirement: Portfolio dispatch and triage skill (`sdo-dispatch`)
The repository SHALL ship `skills/sdo-dispatch/SKILL.md` implementing the harness-agnostic portfolio control loop for dispatching ready changes and triaging exceptions.

#### Scenario: Skill dispatches ready briefs and surfaces exceptions without stealing leases or merging
- **WHEN** an agent reads `skills/sdo-dispatch/SKILL.md`
- **THEN** it has valid YAML frontmatter (`name: sdo-dispatch`, `description`) and instructs the agent to run `sdo status --json`, `sdo ready --json`, and `sdo conflicts --json`, generate self-contained `sdo brief <change>` packets for `ready_to_claim` workstreams, surface `needs_reconcile`, `stale`/`orphaned` leases, and `blocked_exception` PRs for operator action, and explicitly forbids silently stealing stale leases or merging PRs

### Requirement: Drift and conflict reconciliation skill (`sdo-reconcile`)
The repository SHALL ship `skills/sdo-reconcile/SKILL.md` guiding workers through resolving `needs_reconcile` and `sdo:conflict` states on in-flight `sdo/impl/<change>` PRs.

#### Scenario: Skill enforces merge-not-rebase reconciliation and contract SHA refresh
- **WHEN** an agent reads `skills/sdo-reconcile/SKILL.md`
- **THEN** it has valid YAML frontmatter (`name: sdo-reconcile`, `description`) and instructs the agent to inspect `sdo conflicts <change> --json`, sync with `git fetch origin && git merge origin/main` (explicitly forbidding `git rebase` on pushed Draft PRs), replace stubs with landed upstream code, reconcile delta specs via `openspec-sync-specs` / `openspec-verify-change`, refresh `upstream_contracts` SHAs in the `<!-- sdo:v1 ... -->` trailer, verify with `pnpm verify` and `sdo check <change>`, and remove `sdo:needs-reconcile` only once checks pass

### Requirement: Automated skill-contract test suite
The workspace test suite SHALL validate all four SDO skills (`sdo-execute`, `sdo-plan-portfolio`, `sdo-dispatch`, `sdo-reconcile`) during `pnpm verify` to prevent drift between skills and CLI commands.

#### Scenario: Skill validation tests verify frontmatter, required guardrails, and valid CLI subcommands
- **WHEN** `pnpm verify` executes `packages/cli/src/skills.test.ts`
- **THEN** it verifies every directory under `skills/` contains a `SKILL.md` with matching `name:` and non-empty `description:` frontmatter, references only valid `sdo` CLI subcommands (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `takeover`, `brief`, `tasks`, `init`), enforces `sdo-execute` coverage of `sdo tasks`, and preserves key protocol guardrails (no silent lease stealing, merge-not-rebase, user-only merges)
