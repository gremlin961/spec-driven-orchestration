## 1. License & Package Metadata

- [x] 1.1 Add root MIT `LICENSE` (and per-package `LICENSE` files) and update all five `packages/*/package.json` files to `@gremlin961/sdo-{core,conflicts,forge,cli,mcp}` at version `0.1.0` with `license`, `publishConfig`, `repository`, `homepage`, `bugs`, `keywords`, `engines`, and `"files"` including `LICENSE`; verify with `pnpm install` and `pnpm -r typecheck`.

## 2. Workspace Imports, Aliases, Scripts & Lockfile

- [x] 2.1 Update all internal `@sdo/*` module imports, `tsconfig.json` `paths`, `vitest.config.ts` aliases, `pnpm --filter` scripts, and `packages/cli/src/commands/init.ts` fallback name to `@gremlin961/sdo-*` (keeping MCP `serverInfo.name` as `"@sdo/mcp"`); refresh `pnpm-lock.yaml` and verify with `pnpm install --frozen-lockfile && rm -rf packages/*/dist packages/cli/assets && pnpm verify`.
- [x] 2.2 Add manual `release:pack-check` and `release:publish` scripts to root `package.json` and run `pnpm release:pack-check` to inspect all 5 tarballs (verifying `dist/`, `LICENSE`, `assets/` in CLI, resolved dependency versions, and zero test files in published output).

## 3. Documentation, Archive & Verification

- [x] 3.1 Update `README.md`, `STATE.md`, `JOURNAL.md`, and `docs/runbooks/cli-and-forge-adapters.md` with `@gremlin961/sdo-cli` / `@gremlin961/sdo-mcp` npm install instructions and manual release steps; archive `npm-publishing` via `openspec archive npm-publishing -y`, re-verify `pnpm verify`, `openspec validate --all --strict`, `openspec validate --archived --strict`, and `pnpm sdo check --ci --offline`, and open `sdo/chore/npm-publishing` PR.
