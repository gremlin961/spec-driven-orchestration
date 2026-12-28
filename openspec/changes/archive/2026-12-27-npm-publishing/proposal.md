## Why

The five SDO workspace packages (`core`, `conflicts`, `forge`, `cli`, `mcp`) are currently scoped under unowned `@sdo/*` at `0.0.1` without an MIT `LICENSE`, npm metadata, `publishConfig`, or tarball verification—preventing public npm publication for standalone `npx` / global installation in external repositories.

## What Changes

- Add root MIT `LICENSE` (and per-package `"license": "MIT"` + `LICENSE` inclusion in published tarballs).
- Scope all five workspace packages under the owner's npm scope `@gremlin961`:
  - `@gremlin961/sdo-core`
  - `@gremlin961/sdo-conflicts`
  - `@gremlin961/sdo-forge`
  - `@gremlin961/sdo-cli` (bin: `sdo`)
  - `@gremlin961/sdo-mcp` (bin: `sdo-mcp`)
- Update internal workspace imports, `tsconfig.json` `paths`, `vitest.config.ts` aliases, `pnpm --filter` build/test scripts, and `pnpm-lock.yaml` to match `@gremlin961/sdo-*` while keeping MCP protocol `serverInfo.name` (`"@sdo/mcp"`) unchanged.
- Bump all five packages to `0.1.0`, add `"publishConfig": { "access": "public" }`, `repository`, `homepage`, `bugs`, `keywords`, and `engines` metadata, and add manual `release:pack-check` / `release:publish` root scripts (no auto-publish on merge).
- Update `README.md`, `STATE.md`, `JOURNAL.md`, and `docs/runbooks/cli-and-forge-adapters.md` with npm install (`npm install -g @gremlin961/sdo-cli`, `npx @gremlin961/sdo-cli init`) and manual release instructions.

### Non-Goals

- Auto-publishing on merge to `main` (explicitly prohibited by `AGENTS.md`).
- Changing any OpenSpec capability behavior, CLI command semantics, or MCP protocol `serverInfo.name`.

## Capabilities

### New Capabilities

<!-- None; packaging chore (`skip_specs: true`). -->

### Modified Capabilities

<!-- None; packaging chore (`skip_specs: true`). -->

## Impact

- **Files & Packages:** Root `LICENSE`, `package.json`, `pnpm-lock.yaml`, `README.md`, `STATE.md`, `JOURNAL.md`, `docs/runbooks/cli-and-forge-adapters.md`, and all 5 `packages/*` (`package.json`, `tsconfig.json`, `vitest.config.ts`, `src/**`).
- **Dependencies:** None (`sdo-init-command` is archived on `main`).
- **Shared Surfaces:** `package.json`, `pnpm-lock.yaml`, `README.md`, `STATE.md`, `JOURNAL.md`.
