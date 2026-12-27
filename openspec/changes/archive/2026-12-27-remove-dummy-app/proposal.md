## Why

The `dummy_app/` LinkPulse web service and its temporary OpenSpec specs/archives were created to run a real-world multi-workstream field test of SDO. Now that the test is complete and its findings are captured, removing `dummy_app/` restores this repository cleanly to SDO packages, schemas, skills, and documentation.

## What Changes

- Delete the `dummy_app/` directory.
- Remove `"dummy_app"` from `pnpm-workspace.yaml` and refresh `pnpm-lock.yaml`.
- Remove temporary LinkPulse specs (`openspec/specs/linkpulse-*`) and archived LinkPulse changes (`openspec/changes/archive/2026-12-27-linkpulse-*`).

### Non-Goals

- Modifying any SDO runtime package (`@sdo/core`, `@sdo/conflicts`, `@sdo/forge`, `@sdo/cli`, `@sdo/mcp`) or SDO specs.

## Capabilities

### New Capabilities

*(None — chore with `skip_specs: true`.)*

### Modified Capabilities

*(None.)*

## Impact

- **Files & Packages:** Removes `dummy_app/`, `openspec/specs/linkpulse-*`, and `openspec/changes/archive/2026-12-27-linkpulse-*`; updates `pnpm-workspace.yaml` and `pnpm-lock.yaml`.
- **Dependencies:** None.
- **Shared Surfaces:** `pnpm-workspace.yaml`, `pnpm-lock.yaml`.
