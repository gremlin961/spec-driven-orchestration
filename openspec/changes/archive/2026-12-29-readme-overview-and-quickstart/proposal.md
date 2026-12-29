## Why

Newcomers and OpenSpec maintainers reading `README.md` currently jump straight from a one-paragraph intro into setup commands without a quick visual overview of what SDO solves or how the two-phase workflow operates. In addition, real brownfield setup testing surfaced stale-CLI `npx` pitfalls and brownfield OpenSpec onboarding gotchas that should be documented in the Quickstart.

## What Changes

- Add a concise **Why SDO / How It Works** section near the top of `README.md` (immediately after the opening paragraph, before **Agent & Harness Quickstart**) containing:
  - Four tight bullets summarizing SDO's core value (`N humans × M agents` parallel worktrees, strictly additive over stock OpenSpec `1.11.0+` with zero daemon/DB, atomic `sdo/impl/*` branch leases, structural delta-spec/surface collision detection, and contract reconciliation gating).
  - A GitHub-compatible Mermaid workflow diagram illustrating Phase 1 (`sdo/spec/<change>` Spec PR → merge to `main`) and Phase 2 (`sdo ready` / `sdo claim` atomic Draft PR → parallel worktrees and optional intra-PR `sdo tasks` waves → `sdo conflicts` + contract reconcile gate + `sdo check --ci` → archive & merge).
  - A brief, authentic `sdo status` / `sdo ready` CLI output snippet matching the real `@gremlin961/sdo-cli` formatting.
- Update **Agent & Harness Quickstart** in `README.md`:
  - Pin `@gremlin961/sdo-cli@latest` in `npm install -g @gremlin961/sdo-cli@latest` and `npx -y @gremlin961/sdo-cli@latest ...` commands so stale global installs are not silently picked up.
  - Add a concise **Brownfield OpenSpec repos** note under Step 5 covering pre-existing `openspec validate --all --strict` warnings, reconciling pre-existing `AGENTS.md` Git workflow instructions with the managed `<!-- sdo:agents:start -->` block, and running `openspec update` when stock skills like `openspec-verify-change` are missing.

### Non-Goals

- No runtime, CLI, MCP, schema, skill, or package version changes (`skip_specs: true`).
- Do not document `--version` in Quickstart Step 1 until a CLI release containing it is published on npm.

## Capabilities

### New Capabilities

<!-- None; documentation chore. -->

### Modified Capabilities

<!-- None; documentation chore. -->

## Impact

- **Files & Packages:** `README.md`.
- **Dependencies:** None.
- **Shared Surfaces:** `README.md`.
