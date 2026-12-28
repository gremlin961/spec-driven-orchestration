## Context

See `proposal.md`. SDO packages need public npm metadata, an MIT license, and an owned npm scope (`@gremlin961/sdo-*`) so external repositories can install and run `npx @gremlin961/sdo-cli init` and `npx @gremlin961/sdo-mcp` directly from the npm registry.

## Goals / Non-Goals

**Goals:**
- Publish all 5 packages cleanly at `0.1.0` under `@gremlin961/sdo-{core,conflicts,forge,cli,mcp}` using `pnpm -r publish --access public` (which resolves `workspace:*` dependencies to exact published versions automatically).
- Ensure tarballs contain only `dist/` (plus `assets/` for `@gremlin961/sdo-cli`), `package.json`, and `LICENSE` (no test files or source clutter).
- Keep manual release strictly opt-in via explicit root scripts (`pnpm release:pack-check` and `pnpm release:publish`) — never auto-publishing on merge.

**Non-Goals:**
- Changing runtime behavior or MCP `serverInfo.name` (`"@sdo/mcp"`).
- Adding automated publish triggers in GitHub Actions.

## Decisions

1. **Scope under owner's npm username (`@gremlin961/sdo-*`):**
   - *Decision:* Rename `@sdo/{core,conflicts,forge,cli,mcp}` to `@gremlin961/sdo-{core,conflicts,forge,cli,mcp}`.
   - *Rationale:* Unscoped `sdo` is taken on npm, `@gremlin961` is already owned by the maintainer with zero org setup, and `sdo init` resolves its default `--cli-pkg` from `packages/cli/package.json` `name` at runtime so generated CI workflows automatically use `@gremlin961/sdo-cli`.
2. **MIT `LICENSE` bundled in every published package:**
   - *Decision:* Add root `LICENSE` (MIT) and copy/include it (or ship `LICENSE` in each package dir via `files`) so every npm tarball carries the MIT license file alongside `"license": "MIT"`.
   - *Rationale:* `pnpm pack` packages files inside each workspace package directory; keeping a `LICENSE` file in each package (or copying it during build) ensures npm displays the license cleanly on every package page.
3. **Preserve `"@sdo/mcp"` as MCP protocol `serverInfo.name`:**
   - *Decision:* Keep `SERVER_NAME = "@sdo/mcp"` in `packages/mcp/src/protocol.ts` while publishing the npm package as `@gremlin961/sdo-mcp`.
   - *Rationale:* `openspec/specs/sdo-mcp/spec.md` pins `serverInfo.name === "@sdo/mcp"`, keeping this chore strictly free of spec-level behavior changes.

## Risks / Trade-offs

- **Risk:** `pnpm-lock.yaml` must stay in sync with renamed workspace package names so `pnpm install --frozen-lockfile` passes in CI. → **Mitigation:** Run `pnpm install` to refresh `pnpm-lock.yaml` and verify `pnpm install --frozen-lockfile && pnpm verify` cleanly.
- **Risk:** Test files compiled into `dist/` if `tsconfig.build.json` includes `*.test.ts`. → **Mitigation:** Verify `pnpm pack --dry-run` on all 5 packages before opening the PR.
