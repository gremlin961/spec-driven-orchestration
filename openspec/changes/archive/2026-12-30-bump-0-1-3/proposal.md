## Why

Bump all five `@gremlin961/sdo-*` packages from `0.1.2` to `0.1.3` in lockstep to release `sdo --version` / `-v` (`sdo-cli-version-flag`, PR #40) and README overview/quickstart improvements (PR #39) via tag-triggered OIDC Trusted Publishing (`.github/workflows/release.yml`).

## What Changes

- Bump `@gremlin961/sdo-{core,conflicts,forge,cli,mcp}` from `0.1.2` to `0.1.3` via `pnpm release:bump patch`.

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
