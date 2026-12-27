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
- **Interface Contracts section:** Any change referenced by a `contract` dependency must include an explicit `## Interface Contracts` heading in `design.md` so `@sdo/core`'s `extractInterfaceContracts` and `computeContractHash` can extract the seam cleanly (CommonMark `` ``` `` and `~~~` code fences containing `## ` lines are ignored).
- **pnpm 12 build scripts:** `pnpm 12.14.0+` rejects unapproved postinstall scripts (`ERR_PNPM_IGNORED_BUILDS`); allow required build tools (such as `esbuild` for Vitest) via `allowBuilds` in `pnpm-workspace.yaml` (e.g., `pnpm approve-builds esbuild -y`).
