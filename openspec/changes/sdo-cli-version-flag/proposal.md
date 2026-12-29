## Why

Users and automation agents running `sdo` need a standard `--version` / `-v` flag to inspect the installed CLI version and immediately catch stale global installs or `npx` caches compared against published `@gremlin961/sdo-cli` npm releases. Today `sdo --version` and `sdo -v` fail with exit code `2` (`Unknown flag`), forcing manual inspection of `package.json` or npm metadata.

## What Changes

- Add top-level `--version` and `-v` parsing to `parseArgs` in `@gremlin961/sdo-cli` (`packages/cli/src/args.ts`), returning a dedicated `{ kind: "version" }` result and rejecting trailing arguments or subcommand-scoped `--version`/`-v` flags with exit code `2`.
- Add runtime package version resolution via exported `resolveCliVersion(packageJsonPath?)` in `packages/cli/src/index.ts` (mirroring `resolveDefaultCliPkg` in `packages/cli/src/commands/init.ts`, with graceful `"0.0.0"` fallback if unreadable).
- Handle `{ kind: "version" }` in `runCli` (`packages/cli/src/index.ts`) to print `<version>\n` to stdout and exit `0` without requiring a Git repository or forge access.
- Update top-level help text (`TOP_LEVEL_HELP` in `packages/cli/src/args.ts`) to document `--version, -v`.
- Add unit tests covering argument parsing, help output, `resolveCliVersion`, and `runCli` stdout/stderr/exit-code contracts in `packages/cli/src/args.test.ts` and `packages/cli/src/commands.test.ts`.

### Non-Goals

- Adding an MCP tool or modifying `@gremlin961/sdo-mcp`.
- Adding subcommand-level `--version` or `-v` flags (e.g., `sdo status --version` remains a usage error).
- Bumping lockstep package versions, tagging, or publishing to npm.

## Capabilities

### New Capabilities

<!-- None. -->

### Modified Capabilities

- `sdo-cli`: Add top-level `--version` / `-v` CLI version flag, runtime `package.json` version resolution, and top-level help documentation.

## Impact

- **Files & Packages:** `@gremlin961/sdo-cli` (`packages/cli/src/args.ts`, `packages/cli/src/index.ts`, `packages/cli/src/args.test.ts`, `packages/cli/src/commands.test.ts`).
- **Dependencies:** None (`depends_on: []`); unblocks no downstream changes.
- **Shared Surfaces:** `packages/cli/src/args.ts`, `packages/cli/src/index.ts`.
