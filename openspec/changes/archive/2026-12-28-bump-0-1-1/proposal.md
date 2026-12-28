## Why

Bump all five `@gremlin961/sdo-*` packages from `0.1.0` to `0.1.1` in lockstep to cut the first OIDC Trusted Publishing release via `.github/workflows/release.yml` and validate npm Trusted Publisher configurations before expiration.

## What Changes

- Bump `@gremlin961/sdo-{core,conflicts,forge,cli,mcp}` from `0.1.0` to `0.1.1` via `pnpm release:bump patch`.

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
