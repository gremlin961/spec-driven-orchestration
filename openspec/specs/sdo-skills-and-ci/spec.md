# sdo-skills-and-ci Specification

## Purpose
Defines the composable `sdo-execute` agent skill for Phase 2 workstream execution across heterogeneous harnesses and the GitHub Actions `sdo-check.yml` CI gate enforcing repo and SDO protocol invariants on pull requests.

## Requirements

### Requirement: Composable `sdo-execute` agent skill
The repository SHALL ship `skills/sdo-execute/SKILL.md` describing a deterministic, harness-agnostic Phase 2 execution loop that composes with stock OpenSpec skills (`openspec-apply-change`, `openspec-verify-change`, `openspec-archive-change`) without duplicating their internals.

#### Scenario: Skill encodes full SDO Phase 2 lease, reconcile, and archive guardrails
- **WHEN** an agent reads `skills/sdo-execute/SKILL.md`
- **THEN** it includes valid frontmatter (`name: sdo-execute`, `description`) and step-by-step instructions covering: pre-flight `sdo ready` / `sdo brief`, atomic lease acquisition via `sdo claim`, implementation via `openspec-apply-change`, mid-flight contract amendment flagging via `sdo conflicts`, merge-not-rebase syncing with `origin/main`, mandatory `contract` reconciliation verification via `sdo check`, archiving via `openspec-archive-change`, and stopping after marking the PR ready for human merge

### Requirement: GitHub Actions SDO verification workflow
The repository SHALL provide `.github/workflows/sdo-check.yml` running automated verification on pull requests and pushes to `main`.

#### Scenario: CI workflow validates packages, custom schema, OpenSpec, and SDO check
- **WHEN** a pull request targeting `main` or a push to `main` triggers `.github/workflows/sdo-check.yml`
- **THEN** the workflow installs Node `24` and `pnpm`, installs workspace dependencies with frozen lockfile, installs `@fission-ai/openspec`, runs `pnpm verify`, runs `openspec schema validate sdo`, runs `openspec validate --all --strict` and `openspec validate --archived --strict`, and runs `pnpm sdo check --ci --offline` (or online with `GITHUB_TOKEN` when available) without auto-publishing any package
