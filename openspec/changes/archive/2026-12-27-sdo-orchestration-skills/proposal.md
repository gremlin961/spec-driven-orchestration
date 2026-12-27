## Why

Wave 3 delivered `skills/sdo-execute/SKILL.md` for single-change Phase 2 worker execution, leaving the other three orchestration roles defined in `docs/architecture.md`—portfolio planning (`sdo-plan-portfolio`), portfolio dispatch/triage (`sdo-dispatch`), and drift/conflict reconciliation (`sdo-reconcile`)—unspecified as reusable agent skills. Shipping all four composable skills completes the harness-agnostic skill layer so humans, orchestrators (T3 Code, Orca, Herdr), and persistent background bots can run the full SDO lifecycle consistently.

## What Changes

- Author `skills/sdo-plan-portfolio/SKILL.md` for decomposing an initiative into atomic changes, classifying `hard` vs. `contract` dependencies, drafting Phase 1 Spec PRs via stock `openspec-explore` + `openspec-propose`, running `sdo conflicts` and `sdo check`, and stopping at the Phase 1 human review gate.
- Author `skills/sdo-dispatch/SKILL.md` for running the portfolio control loop (`sdo status --json`, `sdo ready --json`, `sdo conflicts --json`), emitting deterministic `sdo brief <change>` handoff packets for newly unblocked work, and surfacing `needs_reconcile`, `stale`/`orphaned` leases, and `blocked_exception` triage without ever silently stealing leases or merging PRs.
- Author `skills/sdo-reconcile/SKILL.md` for resolving `needs_reconcile` and `sdo:conflict` states on an open `sdo/impl/<change>` PR via `git merge origin/main` (never rebasing pushed Draft PRs), replacing contract stubs with landed upstream implementations, syncing delta specs (`openspec-sync-specs` / `openspec-verify-change`), refreshing `upstream_contracts` SHAs in the `<!-- sdo:v1 ... -->` trailer, and re-running `pnpm verify` + `sdo check`.
- Add automated skill-contract validation tests in `packages/cli/src/skills.test.ts` validating all four skills under `skills/*/SKILL.md` (frontmatter schema, required workflow sections, valid `sdo` CLI subcommand references, and invariant guardrails).
- Update `README.md`, `STATE.md`, and `JOURNAL.md` with the complete 4-skill catalog.

### Non-Goals

- Changing `@sdo/core`, `@sdo/forge`, `@sdo/conflicts`, or `@sdo/cli` runtime behavior.
- Implementing the stateless MCP server wrapper (owned by parallel sibling `sdo-mcp-server`).
- Vendor-specific prompt files tightly coupled to a single agent harness.

## Capabilities

### New Capabilities

- `sdo-orchestration-skills`: Complete suite of composable SDO portfolio skills (`sdo-plan-portfolio`, `sdo-dispatch`, `sdo-reconcile`) paired with automated skill-contract verification tests covering all four SDO skills.

### Modified Capabilities

*(None.)*

## Impact

- **Files & Packages:** Adds `skills/sdo-plan-portfolio/SKILL.md`, `skills/sdo-dispatch/SKILL.md`, `skills/sdo-reconcile/SKILL.md`, and `packages/cli/src/skills.test.ts`. Updates `README.md`, `STATE.md`, `JOURNAL.md`.
- **Dependencies:** Depends on `sdo-cli-and-execute-skill` (`hard`, archived on `main`).
- **Shared Surfaces:** `README.md`, `STATE.md`, `JOURNAL.md`.
