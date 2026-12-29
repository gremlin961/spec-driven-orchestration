## ADDED Requirements

### Requirement: CLI version flag (`--version`, `-v`)
The `sdo` CLI (`@gremlin961/sdo-cli`) SHALL support top-level `--version` and `-v` flags to print the installed CLI package version resolved at runtime from `package.json`, document the flag in top-level help output, and reject trailing arguments or subcommand-scoped `--version`/`-v` invocations as usage errors.

#### Scenario: Top-level `sdo --version` and `sdo -v` print package version and exit 0
- **WHEN** a user or agent runs `sdo --version` or `sdo -v` (inside or outside a Git repository and without forge/network access)
- **THEN** the CLI resolves the `version` field from `@gremlin961/sdo-cli`'s `package.json` at runtime, writes `<version>\n` to stdout, writes nothing to stderr, and exits with status `0`

#### Scenario: Top-level help output documents `--version, -v`
- **WHEN** a user runs `sdo --help`, `sdo -h`, or `sdo help`
- **THEN** the top-level `Options:` section lists `--version, -v` alongside `--help, -h`

#### Scenario: `resolveCliVersion` resolves `package.json` at runtime with graceful fallback
- **WHEN** `resolveCliVersion(packageJsonPath?)` is called with a readable `package.json` containing a non-empty string `version`
- **THEN** it returns the trimmed `version` string
- **AND** when the target `package.json` is missing, unreadable, invalid JSON, or lacks a non-empty string `version`, `resolveCliVersion` returns `"0.0.0"` without throwing

#### Scenario: Trailing arguments and subcommand-scoped `--version`/`-v` fail with usage error
- **WHEN** a user runs `sdo --version` or `sdo -v` with trailing arguments (for example `sdo --version extra` or `sdo -v --json`) or passes `--version` / `-v` to a subcommand (for example `sdo status --version` or `sdo graph -v`)
- **THEN** `parseArgs` returns `{ kind: "error", message }`, `runCli` writes the usage error to stderr, writes nothing to stdout, and exits with status `2`
