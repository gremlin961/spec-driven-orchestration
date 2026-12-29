## Context

See [proposal.md](./proposal.md) for motivation and scope. Currently, `packages/cli/src/args.ts` handles `--help` / `-h` / `help` before subcommand dispatch, while all other leading `-*` tokens fall through to `{ kind: "error", message: "Unknown flag '...'" }`. `packages/cli/src/index.ts` handles `{ kind: "help" }` and `{ kind: "error" }` before constructing `CommandContext` or invoking any Git/forge adapter.

`@gremlin961/sdo-cli` already resolves its own `package.json` metadata at runtime in `packages/cli/src/commands/init.ts` (`resolveDefaultCliPkg`) using `fileURLToPath(new URL(..., import.meta.url))` + `readFileSync`, ensuring the CLI stays synchronized with `pnpm release:bump` lockstep versions without hardcoded strings.

## Goals / Non-Goals

**Goals:**
- Support `sdo --version` and `sdo -v` as strict top-level flags (no trailing arguments) with zero Git or forge I/O.
- Resolve the CLI version at runtime from `packages/cli/package.json` with a safe `"0.0.0"` fallback on read/parse failures.
- Keep `parseArgs` pure and deterministic, exposing `{ kind: "version" }` in `ParseArgsResult`.
- Document `--version, -v` in `TOP_LEVEL_HELP`.

**Non-Goals:**
- Subcommand-level `--version` / `-v` flags or `--json` formatting for `--version`.
- Exposing CLI version via `@gremlin961/sdo-mcp`.
- Modifying `packages/cli/package.json` version or publishing a release.

## Decisions

1. **Top-level-only flag in `parseArgs`:**
   - *Decision:* Check `first === "--version" || first === "-v"` in `parseArgs` right after the `--help` / `-h` / `help` check. If `argv.length > 1`, return `{ kind: "error", message: "Unexpected argument '<argv[1]>' for 'sdo <first>'" }` (so `runCli` exits `2`). Otherwise return `{ kind: "version" }`.
   - *Rationale:* Keeps `--version` / `-v` strictly scoped to top-level invocations without altering subcommand flag tables (`COMMAND_FLAGS`), where subcommand-scoped `--version` / `-v` already fail cleanly as unknown flags with exit code `2`.

2. **Runtime `package.json` resolution via `resolveCliVersion` in `packages/cli/src/index.ts`:**
   - *Decision:* Compute `CLI_PACKAGE_JSON_PATH = fileURLToPath(new URL("../package.json", import.meta.url))` in `packages/cli/src/index.ts` and export `resolveCliVersion(packageJsonPath: string = CLI_PACKAGE_JSON_PATH): string`. Read and parse the JSON synchronously, returning `parsed.version.trim()` when it is a non-empty string, or `"0.0.0"` on any error or invalid value.
   - *Rationale:* Mirrors `resolveDefaultCliPkg` in `packages/cli/src/commands/init.ts`, works identically from both TypeScript source (`packages/cli/src/index.ts` under Vitest) and compiled output (`packages/cli/dist/index.js` when published to npm), and avoids hardcoding versions that drift across lockstep releases.

3. **Short-circuit execution in `runCli` before `CommandContext` creation:**
   - *Decision:* Handle `if (parsed.kind === "version")` immediately after `if (parsed.kind === "help")` in `runCli`, writing `` `${resolveCliVersion()}\n` `` via `stdout` and returning `0`.
   - *Rationale:* Guarantees `sdo --version` and `sdo -v` succeed outside Git repos, offline, and without touching `ForgeAdapter` or `CommandRunner`.

## Interface Contracts

```ts
// Exported from "packages/cli/src/args.ts"
export type ParseArgsResult =
  | { kind: "command"; command: ParsedCommand }
  | { kind: "help"; command?: CommandName }
  | { kind: "version" }
  | { kind: "error"; message: string };
```

```ts
// Exported from "@gremlin961/sdo-cli" ("packages/cli/src/index.ts")
export function resolveCliVersion(packageJsonPath?: string): string;
```

**Observable CLI Contract (`runCli` / `sdo` binary):**
- `runCli(["--version"], deps)` and `runCli(["-v"], deps)`:
  - Write `<version>\n` to `stdout`, where `<version>` equals `resolveCliVersion()` (matching `packages/cli/package.json`'s `version` field in normal installations, or `"0.0.0"` if unreadable).
  - Write nothing to `stderr`.
  - Resolve to exit code `0` without invoking `runner` or `adapterFactory` and without requiring a Git repository.
- `runCli(["--version", ...extra], deps)`, `runCli(["-v", ...extra], deps)`, `runCli(["<command>", "--version"], deps)`, and `runCli(["<command>", "-v"], deps)`:
  - Write a usage error message to `stderr` and nothing to `stdout`.
  - Resolve to exit code `2`.
- `getHelpText()` / `runCli(["--help"], deps)` / `runCli(["-h"], deps)`:
  - Include `--version, -v` in the top-level `Options:` section.

## Risks / Trade-offs

- **Risk:** Path mismatch for `package.json` between Vitest (`src/index.ts`) and compiled output (`dist/index.js`) → **Mitigation:** Both `src/index.ts` and `dist/index.js` sit exactly one directory below `packages/cli/package.json`, so `new URL("../package.json", import.meta.url)` resolves identically in source tests and packaged npm installs; verified via unit tests and built `node packages/cli/dist/bin.js --version`.
- **Risk:** Exhaustive `switch` or narrowing checks on `ParseArgsResult` in callers/tests → **Mitigation:** `ParseArgsResult` is only consumed inside `packages/cli/src/index.ts` and `packages/cli/src/args.test.ts`; full workspace `pnpm verify` (`typecheck`, `build`, `test`) catches any unhandled union member.
