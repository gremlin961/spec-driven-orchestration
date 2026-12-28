## Context

See `proposal.md`. SDO currently ships its custom OpenSpec schema at repo root (`openspec/schemas/sdo/`), its four agent skills at repo root (`skills/sdo-*`), and `@sdo/cli` (`packages/cli/`) with `"files": ["dist"]`. Because published npm installs (`npm install -g` / `npx`) only receive files declared in `packages/cli/package.json`'s `"files"` array, adopting SDO in an external repository currently requires manual file copying and workflow authoring.

All changes remain strictly additive over stock OpenSpec (`1.11.0+`), stateless (zero central registry, DB, or daemon), and non-destructive by default.

## Goals / Non-Goals

**Goals:**
- Bundle the canonical SDO schema (`openspec/schemas/sdo/`) and all four SDO skills (`skills/sdo-*`) inside `@sdo/cli` (`packages/cli/assets/`) during build, shipping `"files": ["dist", "assets"]` with automated parity verification against repo canonical files.
- Provide a single, deterministic, idempotent, non-destructive `sdo init` CLI command that works identically from monorepo checkouts and published npm installations.
- Auto-detect `--verify-cmd` from target `package.json` scripts (`verify` → `test`, fallback `"pnpm verify"`) and resolve the default `--cli-pkg` dynamically from `@sdo/cli`'s own `package.json` `name` at runtime so npm scope renames never require code edits.
- Provide a safe-by-default `sdo_init` MCP tool (`dryRun: true` default) as the 9th tool in `@sdo/mcp`.

**Non-Goals:**
- Initializing Git repositories (`git init`), creating commits, pushing branches, or mutating GitHub branch-protection rules via API.
- Installing `@fission-ai/openspec` or running the target repository's package manager install during `sdo init`.
- Interactive prompts or TUI wizards (all configuration is via explicit CLI flags / MCP tool arguments).

## Decisions

1. **Build-time asset bundling into `packages/cli/assets/` (single canonical source of truth in Git):**
   - *Decision:* Add `packages/cli/scripts/sync-assets.mjs` to cleanly mirror `openspec/schemas/sdo/` → `packages/cli/assets/schemas/sdo/` and `skills/sdo-{plan-portfolio,dispatch,execute,reconcile}/SKILL.md` → `packages/cli/assets/skills/sdo-*/SKILL.md` (clearing stale files in `packages/cli/assets/` on every run). Add `packages/cli/assets/` to root `.gitignore` (matching `dist/`), declare `"files": ["dist", "assets"]` in `packages/cli/package.json` (which overrides `.gitignore` during `npm pack`/`pnpm publish`), and run `node scripts/sync-assets.mjs` in both `packages/cli`'s `build` and `test` scripts. Add a dedicated Vitest parity test verifying `package.json` `"files"` and byte-for-byte equality between `packages/cli/assets/` and canonical repo files.
   - *Rationale:* Avoids duplicating 10 tracked files in Git diffs while guaranteeing every `pnpm verify`, `pnpm test`, `pnpm build`, and `npm pack` produces fresh, verified assets. Resolving assets via `new URL("../../assets/", import.meta.url)` from `src/commands/init.ts` (and compiled `dist/commands/init.js`) works identically in Vitest, monorepo `dist/`, global npm installs, and `npx` cache directories.

2. **Runtime `--cli-pkg` resolution from `@sdo/cli`'s own `package.json`:**
   - *Decision:* Read `@sdo/cli`'s own `package.json` via `new URL("../../package.json", import.meta.url)` at runtime to obtain its `name` field as the default for `--cli-pkg` (falling back to `"@sdo/cli"` only if unreadable). Validate explicit `--cli-pkg` values against standard npm package specifier characters (rejecting whitespace or shell metacharacters) before interpolating into `.github/workflows/sdo-check.yml`.
   - *Rationale:* Eliminates hardcoded package scope assumptions; if the package is published under an alternate npm scope, generated CI workflows immediately emit `npx --yes <actual-pkg-name> check ...`.

3. **Git repository root validation via `git rev-parse --show-toplevel`:**
   - *Decision:* Always run `ctx.runner("git", ["rev-parse", "--show-toplevel"], { cwd: ctx.cwd })` first (including in `--dry-run` mode). If it exits non-zero, perform zero writes, return exit code `1`, and emit `{ ok: false, dryRun, cwd: ctx.cwd, actions: [], warnings: [], nextSteps: [], error: "..." }` in `--json` mode (or stderr error in human mode). When it succeeds, target the resolved repository root (`repoRoot = stdout.trim()`) and report `cwd: repoRoot` in `InitPayload`.
   - *Rationale:* Running `sdo init` outside a Git repo cannot support SDO's Git/PR workflow; resolving the Git top-level prevents accidentally scaffolding `.github/workflows/` or `openspec/` inside a nested subdirectory.

4. **Deterministic `--verify-cmd` auto-detection:**
   - *Decision:* When `--verify-cmd` is omitted, inspect `<repoRoot>/package.json` (if present):
     - Detect package manager from `package.json` `packageManager` prefix (`pnpm@`, `yarn@`, `bun@`, `npm@`) then lockfiles (`pnpm-lock.yaml`, `yarn.lock`, `bun.lock`/`bun.lockb`, `package-lock.json`), defaulting to `pnpm`.
     - If `scripts.verify` is a non-empty string, choose `pnpm verify` / `yarn verify` / `npm run verify` / `bun run verify`.
     - Else if `scripts.test` is a non-empty string, choose `pnpm test` / `yarn test` / `npm test` / `bun test`.
     - Else (no `package.json` or neither script defined), fall back to `"pnpm verify"` and emit a warning advising the operator to pass `--verify-cmd` or customize `.github/workflows/sdo-check.yml`.
   - *Rationale:* Works out of the box for JS/TS repos using `verify` or `test` scripts while degrading explicitly and predictably for polyglot repos.

5. **Non-destructive file handling and idempotency rules:**
   - *Decision:*
     - **Copied/generated unmanaged files** (`openspec/schemas/sdo/**`, `<skills-dir>/sdo-*/SKILL.md`, `.github/workflows/sdo-check.yml`):
       - Missing → `"created"` (written unless `--dry-run`).
       - Exists with identical content → `"skipped"`, `reason: "already up to date"`.
       - Exists with different content and no `--force` → `"skipped"`, `reason: "already exists (use --force to overwrite)"`.
       - Exists with different content and `--force` → `"updated"`, `reason: "overwritten with --force"` (written unless `--dry-run`).
     - **`openspec/config.yaml` (surgical schema update):**
       - Missing → `"created"` with `schema: sdo` (and concise default SDO `rules:` guidance).
       - Exists and already declares top-level `schema: sdo` (unquoted or quoted) → `"skipped"`, `reason: "already configured with schema: sdo"`.
       - Exists with another top-level `schema:` line → replace only that `schema:` line with `schema: sdo`, preserving all comments, `context:`, and `rules:` sections verbatim → `"updated"`, `reason: "set schema: sdo (preserved existing config)"`.
       - Exists without a top-level `schema:` line → prepend `schema: sdo\n` preserving all existing content verbatim → `"updated"`, `reason: "set schema: sdo (preserved existing config)"`.
     - **`AGENTS.md` (managed marker block):**
       - Uses `<!-- sdo:agents:start -->` and `<!-- sdo:agents:end -->`.
       - Missing → `"created"` with `# AGENTS.md\n\n` + marker block.
       - Exists with valid start/end markers: if block is identical → `"skipped"` (`"already up to date"`); if block differs → replace only the marked block verbatim → `"updated"` (`"updated managed SDO section"`).
       - Exists with no markers → append `\n\n` + marker block preserving existing content → `"updated"` (`"appended managed SDO section"`).
       - Exists with malformed markers (missing pair or inverted order) → do not mutate, emit `"skipped"` (`"malformed SDO marker comments"`) and add a warning.
     - **`--skills-dir` path safety:** Reject empty values, absolute paths, or `..` segments escaping `<repoRoot>` (usage error exit `2` in CLI argument parsing).
   - *Rationale:* Guarantees `sdo init` is safe to run on mature repositories with existing `openspec/config.yaml` and `AGENTS.md`, and running `sdo init` twice in a row is a strict no-op on the second run.

6. **Generated `.github/workflows/sdo-check.yml` template for adopting repositories:**
   - *Decision:* Generate a self-contained workflow mirroring SDO's hardened CI gate:
     - Triggers on `pull_request` (`branches: [main]`, `types: [opened, synchronize, reopened, ready_for_review]`) and `push` (`branches: [main]`).
     - Sets `permissions: { contents: read, pull-requests: read }` and per-PR/ref concurrency cancellation.
     - Checks out with `fetch-depth: 0`, sets up Node 24 (plus `pnpm/action-setup@v4` and dependency install step when a JS package manager/lockfile is detected), installs `@fission-ai/openspec`, runs `<verify-cmd>`, validates `openspec schema validate sdo`, `openspec validate --all --strict`, `openspec validate --archived --strict`, and runs:
       - `npx --yes <cli-pkg> check "${SDO_CHANGE}" --ci` with `GH_TOKEN: ${{ github.token }}` on `pull_request` events whose `GITHUB_HEAD_REF` matches `^sdo/(spec|impl|chore)/([a-z0-9]+(-[a-z0-9]+)*)$`;
       - `npx --yes <cli-pkg> check --ci --offline` on `push` to `main` and non-SDO branches.
   - *Rationale:* Adopters immediately inherit fail-closed online PR gating, `ready_for_review` reconciliation enforcement, and zero cross-PR CI deadlocks on `main`.

7. **Safe-by-default `sdo_init` MCP tool (`dryRun: true` default):**
   - *Decision:* Add `sdo_init` as the 9th entry in `SDO_MCP_TOOLS` (`packages/mcp/src/tools.ts`), defaulting `dryRun` to `true` via Zod (`z.boolean().default(true)`) and JSON Schema (`default: true`), matching `sdo_claim` and `sdo_takeover`.
   - *Rationale:* Prevents autonomous MCP agents from writing repository files during discovery without explicit opt-in (`dryRun: false`).

## Interface Contracts

```ts
// Exported from "@sdo/cli" ("packages/cli/src/index.ts")

export type InitActionStatus = "created" | "updated" | "skipped";

export interface InitAction {
  /** POSIX-style relative path from the resolved repository root (e.g. "openspec/config.yaml"). */
  path: string;
  status: InitActionStatus;
  reason?: string;
}

export interface InitPayload {
  ok: boolean;
  dryRun: boolean;
  /** Resolved Git repository root directory (`git rev-parse --show-toplevel`). */
  cwd: string;
  actions: InitAction[];
  warnings: string[];
  nextSteps: string[];
  error?: string;
}
```

```ts
// Exported from "packages/cli/src/args.ts" (internal CLI parser contract)
// Adds "init" to COMMAND_NAMES (9 commands total) and ParsedCommand union.

export interface InitCommand {
  command: "init";
  json: boolean;
  dryRun: boolean;
  force: boolean;
  skillsDir: string;      // defaults to "skills"; relative path within repo root
  verifyCmd?: string;     // auto-detected from package.json if omitted
  cliPkg?: string;        // defaults at runtime to @sdo/cli package.json `name`
  noCi: boolean;
  noSkills: boolean;
  noAgents: boolean;
}

// Supported CLI invocation:
// sdo init [--skills-dir <dir>] [--verify-cmd <cmd>] [--cli-pkg <pkg>]
//          [--no-ci] [--no-skills] [--no-agents] [--force] [--dry-run] [--json]
```

```text
// Bundled asset layout inside "@sdo/cli" ("packages/cli/assets/")
// Shipped via packages/cli/package.json: "files": ["dist", "assets"]
//
// packages/cli/assets/
// ├── schemas/sdo/
// │   ├── schema.yaml
// │   └── templates/
// │       ├── coordination.yaml
// │       ├── design.md
// │       ├── proposal.md
// │       ├── spec.md
// │       └── tasks.md
// └── skills/
//     ├── sdo-dispatch/SKILL.md
//     ├── sdo-execute/SKILL.md
//     ├── sdo-plan-portfolio/SKILL.md
//     └── sdo-reconcile/SKILL.md
```

```ts
// Exported from "@sdo/mcp" ("packages/mcp/src/tools.ts" & "packages/mcp/src/index.ts")
// Adds "sdo_init" to SdoMcpToolName and SDO_MCP_TOOLS (9 tools total).
// Input schema:
// {
//   cwd?: string;
//   skillsDir?: string;   // maps to --skills-dir <dir>
//   verifyCmd?: string;   // maps to --verify-cmd <cmd>
//   cliPkg?: string;      // maps to --cli-pkg <pkg>
//   noCi?: boolean;       // maps to --no-ci
//   noSkills?: boolean;   // maps to --no-skills
//   noAgents?: boolean;   // maps to --no-agents
//   force?: boolean;      // maps to --force
//   dryRun?: boolean;     // default: true (safe-by-default guardrail; maps to --dry-run when true)
// }
```

## Risks / Trade-offs

- **Risk:** `pnpm test` runs before `pnpm build` in `pnpm verify`, so a fresh clone would lack `packages/cli/assets/` if asset syncing only ran in `build`. → **Mitigation:** Run `node scripts/sync-assets.mjs` in both `packages/cli`'s `build` and `test` scripts, and assert byte-for-byte parity in a Vitest test plus verify `npm pack --dry-run` includes `assets/**`.
- **Risk:** Modifying an existing `openspec/config.yaml` with a naive YAML serializer would strip user comments or reformat `context:`/`rules:` blocks. → **Mitigation:** Perform minimal line-level `schema:` replacement (or top-of-file insertion when absent) so existing comments, indentation, `context:`, and `rules:` remain byte-for-byte intact.
- **Risk:** Existing `AGENTS.md` files could contain partial/corrupted SDO marker comments. → **Mitigation:** Detect missing/inverted marker pairs explicitly, skip modifying `AGENTS.md`, and emit an actionable warning instead of corrupting the file.
- **Risk:** Shell injection or broken YAML in generated `.github/workflows/sdo-check.yml` from unusual `--cli-pkg` or `--verify-cmd` values. → **Mitigation:** Validate `--cli-pkg` against strict npm package specifier characters and serialize `--verify-cmd` safely in YAML.
