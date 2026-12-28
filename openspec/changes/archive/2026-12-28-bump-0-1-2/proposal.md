## Why

Bump all five `@gremlin961/sdo-*` packages from `0.1.1` to `0.1.2` in lockstep to release the intra-PR task waves and scope verification changes (`sdo-task-waves`, PR #32) via tag-triggered OIDC Trusted Publishing (`.github/workflows/release.yml`).

## What Changes

- Bump `@gremlin961/sdo-{core,conflicts,forge,cli,mcp}` from `0.1.1` to `0.1.2` via `pnpm release:bump patch`.

### Non-Goals

- Runtime code or spec changes (`skip_specs: true`).

## Capabilities

### New Capabilities

<!-- None; version-bump chore. -->

### Modified Capabilities

<!-- None; version-bump chore. -->

## Impact

- **Files & Packages:** `packages/{core,conflicts,forge,cli,mcp}/package.json`.
- **Dependencies:** None.
- **Shared Surfaces:** `packages/*/package.json`.
