## Why

`docs/architecture.md` has not been updated since Wave 3 (`sdo-cli-and-execute-skill`), and the runbooks and `AGENTS.md` still contain pre-release references (unscoped `@sdo/*` package names, "once available/scaffolded" caveats, 7 CLI commands instead of 10, an outdated `ForgeAdapter` interface, and missing documentation for `@gremlin961/sdo-mcp`, `sdo takeover`, `sdo init`, `sdo tasks`, and OIDC release automation).

## What Changes

- Update `docs/architecture.md` to accurately document the shipped v0.1.2 architecture: all 5 published `@gremlin961/sdo-*` packages, complete 4-skill catalog, updated `ForgeAdapter` interface (including CAS takeover & PR handoff methods and `availability`), all 10 CLI commands, the stateless `@gremlin961/sdo-mcp` stdio server (10 tools, safe `dryRun: true` defaults), intra-PR task waves & scope verification (`tasks.md` `<!-- sdo: ... -->` annotations + Manager Agent workflow), operator-gated `sdo takeover`, `sdo init` bootstrap, CI gate hardening (`ready_for_review`, fail-closed online `--ci`, downstream-scoped conflict drift), OIDC Trusted Publishing releases, and the completed v0 delivery map.
- Update `docs/runbooks/cli-and-forge-adapters.md` and `docs/runbooks/openspec-and-sdo.md` to use `@gremlin961/sdo-*` package names and document `sdo init` bundled asset syncing, `sdo tasks` / `sdo_tasks` task-wave annotations and shared glob matching, `@gremlin961/sdo-mcp` runtime conventions, and canonical import path guidance in `design.md#interface-contracts`.
- Clean up stale pre-scaffold wording in `AGENTS.md` (staying well under the 150-line cap) and update `STATE.md` and `JOURNAL.md` for this documentation refresh.

### Non-Goals

- No runtime code, OpenSpec schema, skill, workflow, or package version changes (`skip_specs: true`).

## Capabilities

### New Capabilities

<!-- None; documentation chore. -->

### Modified Capabilities

<!-- None; documentation chore. -->

## Impact

- **Files & Packages:** `docs/architecture.md`, `docs/runbooks/cli-and-forge-adapters.md`, `docs/runbooks/openspec-and-sdo.md`, `AGENTS.md`, `STATE.md`, `JOURNAL.md`.
- **Dependencies:** None.
- **Shared Surfaces:** `docs/architecture.md`, `docs/runbooks/*`, `AGENTS.md`, `STATE.md`, `JOURNAL.md`.
