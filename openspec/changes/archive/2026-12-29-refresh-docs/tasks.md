## 1. Documentation Refresh

- [x] 1.1 Update `docs/architecture.md` to reflect the shipped v0.1.2 architecture (5 `@gremlin961/sdo-*` packages, 4 skills, accurate `ForgeAdapter` contract, 10 CLI commands, `@gremlin961/sdo-mcp` 10-tool stdio server, operator-gated `sdo takeover`, `sdo init` bootstrap, intra-PR task waves & scope checks, CI hardening, OIDC releases, and shipped package map); verify against `packages/forge/src/adapter.ts`, `packages/cli/src/args.ts`, and `packages/mcp/src/tools.ts`.
- [x] 1.2 Update `docs/runbooks/cli-and-forge-adapters.md` and `docs/runbooks/openspec-and-sdo.md` with `@gremlin961/sdo-*` package names, `sdo init` bundled asset sync, `sdo tasks` / `sdo_tasks` task-wave annotations and shared glob matching, `@gremlin961/sdo-mcp` notes, and `design.md#interface-contracts` canonical import path guidance; verify accuracy against workspace configs and tests.
- [x] 1.3 Clean up pre-scaffold wording in `AGENTS.md` (keeping it under 150 lines) and record this chore in `STATE.md` and `JOURNAL.md`; verify `wc -l AGENTS.md` is well under 150.

## 2. Verification & Archive

- [x] 2.1 Archive `refresh-docs` via `openspec archive refresh-docs --yes`, then confirm `openspec schema validate sdo`, `openspec validate --all --strict`, `openspec validate --archived --strict`, `pnpm verify`, and `pnpm sdo check --offline` all pass.
