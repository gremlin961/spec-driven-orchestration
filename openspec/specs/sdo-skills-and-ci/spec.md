# sdo-skills-and-ci Specification

## Purpose
Defines the composable `sdo-execute` agent skill for Phase 2 workstream execution across heterogeneous harnesses and the GitHub Actions `sdo-check.yml` CI gate enforcing repo and SDO protocol invariants on pull requests.

## Requirements

### Requirement: Composable `sdo-execute` agent skill
The repository SHALL ship `skills/sdo-execute/SKILL.md` describing a deterministic, harness-agnostic Phase 2 execution loop that composes with stock OpenSpec skills (`openspec-apply-change`, `openspec-verify-change`, `openspec-archive-change`) without duplicating their internals, including optional Manager Agent intra-PR task-wave execution and scope verification.

#### Scenario: Skill encodes full SDO Phase 2 lease, reconcile, and archive guardrails
- **WHEN** an agent reads `skills/sdo-execute/SKILL.md`
- **THEN** it includes valid frontmatter (`name: sdo-execute`, `description`) and step-by-step instructions covering: pre-flight `sdo ready` / `sdo brief`, atomic lease acquisition via `sdo claim`, implementation via `openspec-apply-change`, mid-flight contract amendment flagging via `sdo conflicts`, merge-not-rebase syncing with `origin/main`, mandatory `contract` reconciliation verification via `sdo check`, archiving via `openspec-archive-change`, and stopping after marking the PR ready for human merge

#### Scenario: Skill documents optional Manager Agent intra-PR task-wave execution and scope verification
- **WHEN** an agent reads `skills/sdo-execute/SKILL.md`
- **THEN** it documents inspecting `sdo tasks <change> --json`, optionally refining `tasks.md` `<!-- sdo: ... -->` `owns` globs at the start of Phase 2, dispatching parallel subagents only on disjoint parallel waves (preferring isolated sub-worktrees), verifying each subagent's diff with `sdo tasks <change> --check-scope <id>`, and keeping `tasks.md` updates and PR commits manager-exclusive

### Requirement: GitHub Actions SDO verification workflow
The repository SHALL provide `.github/workflows/sdo-check.yml` running automated verification on pull requests (including Draft-to-Ready transitions) and pushes to `main` without cross-PR CI deadlocks.

#### Scenario: CI workflow validates packages, custom schema, OpenSpec, and SDO check
- **WHEN** a pull request targeting `main` is opened, synchronized, reopened, or marked `ready_for_review` from an `sdo/{spec,impl,chore}/<change>` branch
- **THEN** `.github/workflows/sdo-check.yml` installs Node `24`, `pnpm`, workspace dependencies (`--frozen-lockfile`), and `@fission-ai/openspec`, runs `pnpm verify`, `openspec schema validate sdo`, `openspec validate --all --strict`, and `openspec validate --archived --strict`, and runs `pnpm sdo check <change> --ci` online with `GH_TOKEN` (failing closed if forge access is unavailable) without auto-publishing any package

#### Scenario: CI workflow runs offline committed-tree check on `push` to `main` and non-SDO pull requests
- **WHEN** a push lands on `main` or a pull request originates from a non-`sdo/*` branch
- **THEN** `.github/workflows/sdo-check.yml` runs `pnpm sdo check --ci --offline` so committed DAG/OpenSpec validation runs without failing `main` due to unreconciled open downstream Draft PRs
