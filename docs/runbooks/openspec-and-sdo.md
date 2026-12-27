# Runbook: OpenSpec & SDO Custom Schema

## Verified OpenSpec Baseline
- Local CLI verified: `openspec 1.11.0`
- Project schemas live in `openspec/schemas/<name>/` with `schema.yaml` and `templates/`.
- Validate custom schemas with `openspec schema validate sdo`.
- Validate all changes and specs with `openspec validate --all --strict --json`.

## Key Conventions & Gotchas
- **Do not extend `.openspec.yaml` with custom SDO fields:** Keep stock `.openspec.yaml` clean (`schema`, `created`, optional `skip_specs: true`) and place all orchestration metadata in `coordination.yaml`.
- **Spec-less chores:** Changes with `lane: chore` MUST set `skip_specs: true` in `.openspec.yaml`, otherwise `openspec validate` rejects changes with zero delta specs.
- **Interface Contracts section:** Any change referenced by a `contract` dependency must include an explicit `## Interface Contracts` heading in `design.md` so the deterministic contract hasher can extract the seam cleanly.

*(Expand with concrete lessons as `sdo-schema-and-core` is implemented and dogfooded.)*
