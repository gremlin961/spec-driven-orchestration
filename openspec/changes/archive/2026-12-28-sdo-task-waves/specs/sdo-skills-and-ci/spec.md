## MODIFIED Requirements

### Requirement: Composable `sdo-execute` agent skill
The repository SHALL ship `skills/sdo-execute/SKILL.md` describing a deterministic, harness-agnostic Phase 2 execution loop that composes with stock OpenSpec skills (`openspec-apply-change`, `openspec-verify-change`, `openspec-archive-change`) without duplicating their internals, including optional Manager Agent intra-PR task-wave execution and scope verification.

#### Scenario: Skill encodes full SDO Phase 2 lease, reconcile, and archive guardrails
- **WHEN** an agent reads `skills/sdo-execute/SKILL.md`
- **THEN** it includes valid frontmatter (`name: sdo-execute`, `description`) and step-by-step instructions covering: pre-flight `sdo ready` / `sdo brief`, atomic lease acquisition via `sdo claim`, implementation via `openspec-apply-change`, mid-flight contract amendment flagging via `sdo conflicts`, merge-not-rebase syncing with `origin/main`, mandatory `contract` reconciliation verification via `sdo check`, archiving via `openspec-archive-change`, and stopping after marking the PR ready for human merge

#### Scenario: Skill documents optional Manager Agent intra-PR task-wave execution and scope verification
- **WHEN** an agent reads `skills/sdo-execute/SKILL.md`
- **THEN** it documents inspecting `sdo tasks <change> --json`, optionally refining `tasks.md` `<!-- sdo: ... -->` `owns` globs at the start of Phase 2, dispatching parallel subagents only on disjoint parallel waves (preferring isolated sub-worktrees), verifying each subagent's diff with `sdo tasks <change> --check-scope <id>`, and keeping `tasks.md` updates and PR commits manager-exclusive
