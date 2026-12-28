## Why

SDO currently coordinates parallelism across separate OpenSpec changes (`1 change = 1 sdo/impl/<change> PR`), but provides no structured way for a Manager Agent holding a single Impl PR lease to safely parallelize tasks inside `tasks.md` without subagents colliding on shared files (such as `test_file.txt`, barrel exports, or `tasks.md` itself). Adding opt-in, deterministic intra-PR task waves lets a Manager Agent schedule disjoint subagent work safely—supporting coarse globs in Phase 1 and codebase-informed refinement at the start of Phase 2—without breaking SDO's change-level PR mutex or stateless architecture.

## What Changes

- **Shared glob matching & intra-PR task wave engine (`@gremlin961/sdo-core`, `@gremlin961/sdo-conflicts`):**
  - Move the zero-dependency glob matcher (`globsPotentiallyOverlap`) into `@gremlin961/sdo-core` alongside a new `globMatchesPath` helper, re-exporting `globsPotentiallyOverlap` from `@gremlin961/sdo-conflicts` for full backward compatibility.
  - Add `parseTasksMarkdown` supporting optional inline YAML-in-HTML-comment annotations (`<!-- sdo: ... -->`) attached to `tasks.md` checkboxes (`owns`, `depends_on`, `reads`) while ignoring fenced code blocks and failing loudly on malformed metadata.
  - Add `resolveTaskWaves` computing deterministic intra-PR execution waves: honoring explicit `depends_on`, auto-serializing overlapping `owns` globs and read-after-write (`reads` vs. `owns`) hazards in `tasks.md` order, treating unannotated tasks as exclusive serial barriers, and forbidding subagent `owns` over manager-exclusive bookkeeping files (`tasks.md`, `coordination.yaml`).
  - Add `checkTaskScope` verifying changed file paths against a task's declared `owns` globs and manager-exclusive restrictions.
- **CLI & brief/check integration (`@gremlin961/sdo-cli`):**
  - Add `sdo tasks <change> [--check-scope <task-id>] [--base <ref>] [--json] [--offline]` to emit deterministic intra-PR execution waves (preferring local working-tree `tasks.md` during Phase 2 refinement) and mechanically verify subagent git diffs against declared `owns` globs.
  - Extend `sdo brief <change>` (`BriefPayload`) with resolved `taskWaves` metadata when `tasks.md` is available.
  - Extend `sdo check [change]` to validate inline `<!-- sdo: ... -->` task annotations (failing on malformed YAML, cycles, dangling task IDs, duplicate IDs, or manager-exclusive `owns`) and warn when a task's `owns` globs overlap another active change's `shared_surfaces`.
- **MCP server (`@gremlin961/sdo-mcp`):**
  - Expose `sdo_tasks` as the 10th stateless MCP tool mirroring `sdo tasks` (including `--check-scope` and `--base`).
- **Custom OpenSpec schema & agent skills (`openspec/schemas/sdo/`, `skills/`):**
  - Update `openspec/schemas/sdo/schema.yaml` and `templates/tasks.md` to document optional `<!-- sdo: ... -->` annotations and the hybrid Phase 1 / Phase 2 refinement workflow.
  - Update `skills/sdo-execute/SKILL.md` (keeping within the 70–130 line contract) with the Manager Agent wave loop, isolated sub-worktree guidance, `sdo tasks --check-scope` verification, and manager-exclusive `tasks.md` bookkeeping; update `packages/cli/src/skills.test.ts` and bundled CLI assets.

### Non-Goals

- **No task-slice PRs or forge-level task leases:** Concurrency across GitHub PRs and developers remains strictly change-level (`1 change = 1 sdo/impl/<change> branch = 1 Impl PR`); subagent waves never appear in `<!-- sdo:v1 ... -->` PR trailers or GitHub labels.
- **No daemon, lockfile, or OS-level filesystem sandbox:** Scope enforcement is stateless and Git-diff based (`sdo tasks --check-scope`), suitable for post-wave manager verification or optional harness pre-write hooks.
- **No breaking changes to `coordination.yaml` or stock OpenSpec:** `coordination.yaml` remains strictly portfolio-level (`version: 1`) and unannotated `tasks.md` files remain 100% valid with zero migration.

## Capabilities

### New Capabilities

- `task-waves`: Optional inline `<!-- sdo: ... -->` metadata in `tasks.md`, deterministic intra-PR wave resolution (with overlap serialization, read-after-write ordering, and serial barriers), and stateless task-scope verification.

### Modified Capabilities

- `sdo-core`: Add shared glob matching (`globsPotentiallyOverlap`, `globMatchesPath`) and export task-wave parsing, resolution, and scope-checking APIs.
- `sdo-cli`: Add `sdo tasks` command (wave planning + `--check-scope`), include `taskWaves` in `sdo brief`, and validate `tasks.md` annotations in `sdo check`.
- `sdo-mcp`: Add `sdo_tasks` MCP tool (bringing the tool catalog from 9 to 10 tools).
- `sdo-schema`: Document optional `<!-- sdo: ... -->` task annotations and hybrid Phase 1 / Phase 2 Manager Agent wave workflow in `schema.yaml` and `templates/tasks.md`.
- `sdo-skills-and-ci`: Update `skills/sdo-execute/SKILL.md` with the Manager Agent intra-PR wave execution and scope-check loop.
- `sdo-orchestration-skills`: Add `tasks` to `VALID_SUBCOMMANDS` in `packages/cli/src/skills.test.ts`.

## Impact

- **Files & Packages:** `packages/core/`, `packages/conflicts/`, `packages/cli/`, `packages/mcp/`, `openspec/schemas/sdo/`, `skills/sdo-execute/SKILL.md`, `README.md`, `STATE.md`, `JOURNAL.md`.
- **Dependencies:** None (all prior v0 changes are archived on `main`).
- **Shared Surfaces:** `packages/core/src/index.ts`, `packages/cli/src/args.ts`, `packages/cli/src/index.ts`, `packages/mcp/src/tools.ts`, `openspec/schemas/sdo/schema.yaml`, `skills/sdo-execute/SKILL.md`.
