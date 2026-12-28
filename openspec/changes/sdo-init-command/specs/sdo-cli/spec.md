## ADDED Requirements

### Requirement: Bundled SDO schema and skill assets in `@sdo/cli`
The `@sdo/cli` package SHALL bundle the canonical SDO OpenSpec schema (`openspec/schemas/sdo/` including `schema.yaml` and all 5 templates) and all four SDO agent skills (`skills/sdo-plan-portfolio`, `skills/sdo-dispatch`, `skills/sdo-execute`, `skills/sdo-reconcile`) into `packages/cli/assets/` during build, ship `"files": ["dist", "assets"]` in `packages/cli/package.json`, and resolve those bundled assets relative to the `@sdo/cli` package so `sdo init` works identically from monorepo checkouts and standalone npm installs (`npm install -g` / `npx`).

#### Scenario: Build step bundles canonical schema and skills into `@sdo/cli` package assets
- **WHEN** `pnpm --filter @sdo/cli build` runs
- **THEN** `packages/cli/assets/schemas/sdo/` contains `schema.yaml` and all 5 template files (`proposal.md`, `coordination.yaml`, `spec.md`, `design.md`, `tasks.md`) and `packages/cli/assets/skills/` contains `SKILL.md` for `sdo-plan-portfolio`, `sdo-dispatch`, `sdo-execute`, and `sdo-reconcile`, matching the canonical repository files byte-for-byte with no stale leftover files

#### Scenario: Automated verification enforces parity between bundled assets and canonical repository files
- **WHEN** the `@sdo/cli` test suite runs
- **THEN** tests verify that `packages/cli/package.json` includes both `"dist"` and `"assets"` in `"files"` and that every file under `packages/cli/assets/` matches the canonical `openspec/schemas/sdo/` and `skills/sdo-*` files byte-for-byte

### Requirement: Non-destructive repository bootstrap (`sdo init`)
`sdo init [--skills-dir <dir>] [--verify-cmd <cmd>] [--cli-pkg <pkg>] [--no-ci] [--no-skills] [--no-agents] [--force] [--dry-run] [--json]` SHALL bootstrap any existing Git repository with SDO schema, configuration, agent skills, GitHub Actions CI gate, and `AGENTS.md` protocol instructions without silently clobbering user files.

#### Scenario: Initializing a clean Git repository scaffolds all SDO files and returns structured JSON
- **WHEN** `sdo init --json` runs inside a clean Git repository without existing SDO files
- **THEN** it copies `openspec/schemas/sdo/` (`schema.yaml` + 5 templates), creates `openspec/config.yaml` with `schema: sdo`, copies the 4 SDO skills into `skills/sdo-*/SKILL.md`, writes `.github/workflows/sdo-check.yml` (with `ready_for_review` trigger, change-scoped online `npx --yes <cli-pkg> check <change> --ci` on SDO PRs, `--ci --offline` on `push` to `main` and non-SDO branches, and the resolved verify command), creates `AGENTS.md` with `<!-- sdo:agents:start -->` ... `<!-- sdo:agents:end -->` markers, prints JSON `{ ok: true, dryRun: false, cwd, actions, warnings, nextSteps }`, and exits `0`

#### Scenario: Defaults auto-detect `--verify-cmd` and resolve `--cli-pkg` at runtime
- **WHEN** `sdo init` runs without `--verify-cmd` or `--cli-pkg`
- **THEN** `--skills-dir` defaults to `"skills"`, `--verify-cmd` auto-detects from the target repository's `package.json` scripts (`verify` preferred over `test`, respecting detected package manager, falling back to `"pnpm verify"` with a warning when neither script is present), and `--cli-pkg` defaults at runtime to `@sdo/cli`'s own `package.json` `name` field rather than a hardcoded string

#### Scenario: Non-destructive re-run preserves user config, updates managed `AGENTS.md` markers, and skips differing unmanaged files
- **WHEN** `sdo init` runs without `--force` in a repository that already has `openspec/config.yaml` (with existing `context:`/`rules:` sections), an `AGENTS.md` file (either without markers or with an outdated `<!-- sdo:agents:start -->` ... `<!-- sdo:agents:end -->` block), and a user-modified `.github/workflows/sdo-check.yml` or skill file
- **THEN** it updates `openspec/config.yaml` to set `schema: sdo` while preserving existing `context:` and `rules:` verbatim, idempotently appends or replaces only the `<!-- sdo:agents:start -->` ... `<!-- sdo:agents:end -->` section in `AGENTS.md`, records differing unmanaged files as `status: "skipped"` with an explanatory `reason` instead of overwriting them, and exits `0`
- **AND** immediately re-running `sdo init` reports every managed file as `status: "skipped"` (`already up to date`)

#### Scenario: `--force` overwrites differing files and opt-out flags omit optional artifacts
- **WHEN** `sdo init --force --no-ci --no-skills --no-agents --json` runs
- **THEN** it omits `.github/workflows/sdo-check.yml`, the skills directory, and `AGENTS.md` completely, overwrites any differing files under `openspec/schemas/sdo/` reporting `status: "updated"`, and exits `0`

#### Scenario: `--dry-run` previews all planned actions with zero filesystem writes
- **WHEN** `sdo init --dry-run --json` runs inside a Git repository
- **THEN** it computes and emits the full `InitPayload` (`ok: true`, `dryRun: true`, `actions` showing each planned `"created"` / `"updated"` / `"skipped"` entry, `warnings`, and `nextSteps`) while performing zero filesystem mutations and exits `0`

#### Scenario: Fails cleanly outside a Git repository
- **WHEN** `sdo init [--dry-run] [--json]` runs in a directory where `git rev-parse --show-toplevel` fails
- **THEN** it performs zero filesystem writes, reports an actionable error (structured JSON `{ ok: false, error, ... }` in `--json` mode or concise stderr message in human mode), and exits with status `1`
