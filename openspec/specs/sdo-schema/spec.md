# sdo-schema Specification

## Purpose
Defines the project-local `sdo` custom OpenSpec workflow schema, the per-change `coordination.yaml` artifact format, and interface-contract authoring conventions so multi-workstream SDO metadata stays strictly additive on top of stock OpenSpec (`1.11.0+`).

## Requirements

### Requirement: Custom SDO OpenSpec schema structure
The repository SHALL provide a project-local OpenSpec schema at `openspec/schemas/sdo/` that passes `openspec schema validate sdo` without modifying upstream `openspec` or `.openspec.yaml`.

#### Scenario: Schema validates cleanly with stock OpenSpec
- **WHEN** a user or CI runs `openspec schema validate sdo`
- **THEN** stock OpenSpec exits with status `0` and reports the `sdo` schema and all declared templates as valid

#### Scenario: Artifact dependency order inside the SDO schema
- **WHEN** `openspec status --change <name> --schema sdo --json` inspects a new change
- **THEN** the schema defines artifacts in dependency order: `proposal` (`proposal.md`, no prerequisites), `coordination` (`coordination.yaml`, requires `proposal`), `specs` (`specs/**/*.md`, requires `proposal`), `design` (`design.md`, requires `proposal` and `coordination`), and `tasks` (`tasks.md`, requires `specs`, `design`, and `coordination`)
- **AND** the `apply` stage requires `tasks` and tracks `tasks.md`

### Requirement: Per-change declarative coordination manifest
Each SDO change SHALL declare its orchestration metadata in its own `openspec/changes/<name>/coordination.yaml` file rather than a central shared portfolio registry or extra keys in `.openspec.yaml`.

#### Scenario: Feature change with mixed dependencies
- **WHEN** a feature change defines `coordination.yaml` with `version: 1`, `lane: feature`, optional `portfolio`, `depends_on` entries specifying `mode: hard` or `mode: contract`, `shared_surfaces`, and optional `contract_files`
- **THEN** `openspec validate <name> --type change --strict` passes without unknown-key errors in `.openspec.yaml`
- **AND** archiving the change moves `coordination.yaml` together with the change folder into `openspec/changes/archive/`

#### Scenario: Chore lane opt-out of delta specs
- **WHEN** a change sets `lane: chore` in `coordination.yaml` and `skip_specs: true` in `.openspec.yaml`
- **THEN** `openspec validate <name> --type change --strict` passes with zero delta spec files and ships as a single `sdo/chore/<name>` PR

### Requirement: Thin seam contracts section in design template
The `sdo` schema's `design.md` template and instructions SHALL include a standardized `## Interface Contracts` section for changes that expose cross-workstream seams or are depended on in `contract` mode, guiding authors to specify canonical module or barrel import paths for exported symbols.

#### Scenario: Design template and instructions specify canonical module import paths
- **WHEN** an agent reads `openspec instructions design --change <name> --schema sdo` or inspects `openspec/schemas/sdo/templates/design.md`
- **THEN** both instruct authors to document canonical module or barrel import paths (such as `// Exported from "./index.js"` or per-module headings) inside `## Interface Contracts` so parallel `contract`-mode consumers import symbols deterministically

#### Scenario: Apply and tasks templates enforce SDO Phase 2 discipline
- **WHEN** an agent reads `openspec instructions tasks --change <name> --schema sdo` or `openspec instructions apply --change <name> --schema sdo`
- **THEN** the instructions direct the agent to include a reconciliation and archive section whenever `coordination.yaml` contains any `contract` dependency, acquire/verify the `sdo/impl/<name>` Draft PR lease before coding, merge `origin/main` (never rebase pushed Draft PRs), and stop after opening a verified Ready-for-Review PR
