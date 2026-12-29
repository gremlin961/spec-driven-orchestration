# Runbook: OpenSpec & SDO Custom Schema

## Verified OpenSpec Baseline
- Local CLI verified: `openspec 1.11.0`
- Project schemas live in `openspec/schemas/<name>/` with `schema.yaml` and `templates/`.
- Validate custom schemas with `openspec schema validate sdo`.
- Validate all changes and specs with `openspec validate --all --strict --json`.
- Validate archived changes have all tasks completed with `openspec validate --archived --strict`.

## Key Conventions & Gotchas
- **Do not extend `.openspec.yaml` with custom SDO fields:** Keep stock `.openspec.yaml` clean (`schema`, `created`, optional `skip_specs: true`) and place all orchestration metadata in `coordination.yaml`.
- **Schema switching is backward-compatible:** Switching `openspec/config.yaml` to `schema: sdo` affects newly created changes only; existing changes remain pinned to the `schema:` recorded in their own `.openspec.yaml`.
- **Spec-less chores:** Changes with `lane: chore` MUST set `skip_specs: true` in `.openspec.yaml`, otherwise `openspec validate` rejects changes with zero delta specs.
- **Interface Contracts section & canonical import paths:** Any change referenced by a `contract` dependency must include an explicit `## Interface Contracts` heading in `design.md` so `@gremlin961/sdo-core`'s `extractInterfaceContracts` and `computeContractHash` can extract the seam cleanly (CommonMark `` ``` `` and `~~~` code fences containing `## ` lines are ignored). Explicitly state canonical module or barrel import paths (e.g., `// Exported from "./index.js"`) so parallel `contract`-mode consumers do not guess internal file paths.
- **Optional `tasks.md` task-wave annotations:** Numbered tasks (`- [ ] X.Y ...`) may include inline or indented `<!-- sdo: { owns: [...], depends_on: [...], reads: [...] } -->` YAML blocks parsed by `@gremlin961/sdo-core`. Fenced code blocks and inline backtick code spans are ignored so documentation examples are never misparsed. Unannotated tasks act as exclusive serial barriers, and `tasks.md` stays manager-exclusive (never declare `tasks.md` in a task's `owns`).
- **Bundled asset parity:** `packages/cli/scripts/sync-assets.mjs` mirrors `openspec/schemas/sdo/` and `skills/sdo-*` into gitignored `packages/cli/assets/` for `sdo init`, and `packages/cli/src/assets.test.ts` asserts byte-for-byte parity. Whenever you edit files under `openspec/schemas/sdo/` or `skills/`, run `pnpm verify` (and remember `AGENTS.md`'s release reminder for unreleased package assets).
- **pnpm 12 build scripts:** `pnpm 12.14.0+` rejects unapproved postinstall scripts (`ERR_PNPM_IGNORED_BUILDS`); allow required build tools (such as `esbuild` for Vitest) via `allowBuilds` in `pnpm-workspace.yaml` (e.g., `pnpm approve-builds esbuild -y`).
