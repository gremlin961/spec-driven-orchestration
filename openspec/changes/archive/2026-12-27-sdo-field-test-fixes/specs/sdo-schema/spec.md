## MODIFIED Requirements

### Requirement: Thin seam contracts section in design template
The `sdo` schema's `design.md` template and instructions SHALL include a standardized `## Interface Contracts` section for changes that expose cross-workstream seams or are depended on in `contract` mode, guiding authors to specify canonical module or barrel import paths for exported symbols.

#### Scenario: Design template and instructions specify canonical module import paths
- **WHEN** an agent reads `openspec instructions design --change <name> --schema sdo` or inspects `openspec/schemas/sdo/templates/design.md`
- **THEN** both instruct authors to document canonical module or barrel import paths (such as `// Exported from "./index.js"` or per-module headings) inside `## Interface Contracts` so parallel `contract`-mode consumers import symbols deterministically

#### Scenario: Apply and tasks templates enforce SDO Phase 2 discipline
- **WHEN** an agent reads `openspec instructions tasks --change <name> --schema sdo` or `openspec instructions apply --change <name> --schema sdo`
- **THEN** the instructions direct the agent to include a reconciliation and archive section whenever `coordination.yaml` contains any `contract` dependency, acquire/verify the `sdo/impl/<name>` Draft PR lease before coding, merge `origin/main` (never rebase pushed Draft PRs), and stop after opening a verified Ready-for-Review PR
