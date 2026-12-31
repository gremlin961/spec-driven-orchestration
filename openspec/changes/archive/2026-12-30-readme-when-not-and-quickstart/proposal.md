## Why

Readers evaluating SDO need quick guidance on when SDO does not fit (such as GitFlow or non-GitHub setups), and the current multi-step Quickstart is verbose compared to a single self-contained prompt they can hand straight to their coding agent.

## What Changes

- Add a concise **When Not to Use SDO** section to `README.md` covering incompatible workflows and current v0 boundaries (GitFlow / multi-branch integration, non-GitHub forges, solo single-agent spikes, and unattended auto-merge pipelines).
- Shorten **Agent & Harness Quickstart** in `README.md` by collapsing steps 1–5 into a single self-contained, pasteable agent prompt (covering OpenSpec check with user approval before installing, `sdo init` with harness-appropriate `--skills-dir`, user approval before registering `@gremlin961/sdo-mcp`, and `sdo check` verification).
- Keep concise manual setup instructions underneath an **Or do it by hand** heading.

### Non-Goals

- No runtime, schema, skill, CLI, MCP, or package version changes (`skip_specs: true`).

## Capabilities

### New Capabilities

<!-- None; documentation chore. -->

### Modified Capabilities

<!-- None; documentation chore. -->

## Impact

- **Files & Packages:** `README.md`.
- **Dependencies:** None.
- **Shared Surfaces:** `README.md`.
