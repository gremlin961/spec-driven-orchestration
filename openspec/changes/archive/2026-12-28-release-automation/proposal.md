## Why

All five `@gremlin961/sdo-*` packages are now published at `0.1.0`, so future changes to `packages/`, `openspec/schemas/sdo/`, or `skills/` need a repeatable, token-free release path that honors `AGENTS.md`'s no-auto-publish-on-merge invariant and reminds maintainers when unreleased package changes land.

## What Changes

- Add tag-triggered / manual `workflow_dispatch` GitHub Actions release workflow (`.github/workflows/release.yml`) using **npm Trusted Publishing (OIDC)** with `--provenance` (`pnpm pack` to resolve `workspace:*` + native `npm publish --access public --provenance` on Node 24, idempotent per-package skip on retry, lockstep version/tag assertion, and automatic GitHub Release creation).
- Add `scripts/bump-version.mjs` and root script `pnpm release:bump <patch|minor|major|x.y.z> [--dry-run]` to bump all 5 `packages/*/package.json` versions in lockstep cleanly.
- Add concise lockstep-versioning and release-reminder rules to `AGENTS.md` under `Release & Publishing Policy` (keeping `AGENTS.md` well under 150 lines).
- Update `README.md`, `docs/runbooks/cli-and-forge-adapters.md`, `STATE.md`, and `JOURNAL.md` with the OIDC release workflow and Trusted Publisher setup reference.

### Non-Goals

- Auto-publishing on merge to `main` (explicitly prohibited by `AGENTS.md`).
- Changing any CLI, MCP, or core library runtime behavior (`skip_specs: true`).

## Capabilities

### New Capabilities

<!-- None; release automation chore (`skip_specs: true`). -->

### Modified Capabilities

<!-- None; release automation chore (`skip_specs: true`). -->

## Impact

- **Files & Packages:** `.github/workflows/release.yml`, `scripts/bump-version.mjs`, `package.json`, `AGENTS.md`, `README.md`, `docs/runbooks/cli-and-forge-adapters.md`, `STATE.md`, `JOURNAL.md`.
- **Dependencies:** None (`npm-publishing` chore is archived on `main`).
- **Shared Surfaces:** `AGENTS.md`, `package.json`, `README.md`, `STATE.md`, `JOURNAL.md`.
