## ADDED Requirements

### Requirement: Optional inline task-wave annotations in `tasks.md` template and schema instructions
The `sdo` OpenSpec schema (`openspec/schemas/sdo/schema.yaml` and `templates/tasks.md`) SHALL document optional YAML-in-HTML-comment `<!-- sdo: ... -->` annotations (`owns`, `depends_on`, `reads`) on numbered `tasks.md` items and describe the hybrid Phase 1 (optional coarse globs) / Phase 2 (Manager Agent refinement before subagent fan-out) workflow.

#### Scenario: Schema instructions explain opt-in task annotations and manager-exclusive bookkeeping
- **WHEN** an agent reads `openspec instructions tasks --change <name> --schema sdo` or `openspec instructions apply --change <name> --schema sdo` or inspects `openspec/schemas/sdo/templates/tasks.md`
- **THEN** it documents optional `<!-- sdo: { owns: [...], depends_on: [...], reads: [...] } -->` comments, states that unannotated tasks act as serial barriers, notes that coarse globs in Phase 1 may be refined by the Manager Agent at the start of Phase 2 before fanning out subagents via `sdo tasks`, and keeps `tasks.md` updates manager-exclusive
