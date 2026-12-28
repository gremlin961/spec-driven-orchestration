## Context

See `proposal.md` for motivation and scope. SDO's macro coordination plane (`coordination.yaml`, `sdo graph`, `sdo conflicts`, `sdo claim`) is change-level (`1 change = 1 sdo/impl/<change> = 1 Impl PR`). Today, `tasks.md` is excluded from the cross-PR portfolio snapshot (`isRelevantChangeFile` in `packages/cli/src/loader.ts`) and contains only untyped Markdown checkboxes, leaving a Phase 2 Manager Agent to guess task ordering and file ownership when fanning out local subagents.

This change adds an opt-in, strictly local, stateless intra-PR task-wave layer using YAML-in-HTML-comment metadata (`<!-- sdo: ... -->`) inside `tasks.md`, reusing SDO's existing `yaml` + `zod` stack and pure glob-matching engine.

## Goals / Non-Goals

**Goals:**
- Keep `tasks.md` as the single source of truth for intra-PR task lists, dependencies, and write/read globs—supporting optional coarse globs in Phase 1 and Manager Agent refinement at the start of Phase 2.
- Guarantee zero concurrent write-glob overlap in any parallel wave via deterministic static analysis (`globsPotentiallyOverlap`), with unannotated tasks defaulting safely to exclusive serial barriers.
- Provide stateless Git-diff scope enforcement (`sdo tasks <change> --check-scope <task-id> [--base <ref>]`) usable by any harness or orchestrator.
- Keep `coordination.yaml` (`version: 1`), `<!-- sdo:v1 ... -->` PR trailers, and stock `openspec validate` completely unchanged.

**Non-Goals:**
- No task-slice PR metadata or cross-developer task leasing on GitHub.
- No daemon, file-lock registry, or OS filesystem sandbox.
- No requirement for existing or future `tasks.md` files to include `<!-- sdo: ... -->` annotations.

## Decisions

1. **Inline YAML-in-HTML-comment metadata in `tasks.md` (over `coordination.yaml#tasks`):**
   - *Decision:* Attach optional `<!-- sdo: ... -->` YAML comments directly to `- [ ]` / `- [x]` checkbox items in `tasks.md` (either trailing on the checkbox line in flow YAML or on indented lines immediately below the checkbox in block/flow YAML).
   - *Rationale:* In the hybrid Phase 1 / Phase 2 workflow, the Manager Agent refines globs and may split tasks after inspecting the codebase in Phase 2. Storing task metadata in `tasks.md` avoids cross-file drift, keeps `coordination.yaml` strictly portfolio-level (no schema churn or extra GitHub API fetches), stays invisible in rendered GitHub PR previews, and passes stock `openspec validate` untouched.
   - *Validation rule:* Any `<!-- sdo: ... -->` comment (outside fenced `` ``` `` / `~~~` code blocks) is parsed with `yaml` + strict `zod` validation. Malformed YAML, unknown keys, unsafe paths (leading `/`, `\`, or `..` segments), duplicate task IDs, or orphan `<!-- sdo: ... -->` comments not attached to a checkbox produce `error`-severity diagnostics rather than silently falling back.

2. **Conservative serial-barrier semantics for unannotated tasks:**
   - *Decision:* Any task without declared `owns` globs (or without a valid task ID prefix like `1.1` / `1.2a`) is treated as an exclusive serial barrier (`barrier: true`, `mode: "serial"`). All tasks declared before a barrier complete before the barrier runs, and all tasks declared after a barrier start only after the barrier completes.
   - *Rationale:* Prevents unannotated setup, refactor, or verification/archive tasks from racing with parallel subagents while keeping unannotated `tasks.md` files 100% safe with zero migration.

3. **Deterministic wave construction with automatic overlap & read-after-write serialization:**
   - *Decision:* Build a directed acyclic graph over tasks with three edge sources:
     1. Explicit `depends_on` edges (`reason: "depends_on"`). Cycles, self-dependencies, and unknown task IDs fail validation (`valid: false`, `waves: []` on cycles).
     2. Serial-barrier phase boundaries preserving `tasks.md` declaration order.
     3. Between any two non-barrier tasks `A` (earlier in `tasks.md`) and `B` (later in `tasks.md`) that are not already ordered by explicit/barrier paths:
        - If any `A.owns` glob overlaps any `B.owns` glob (`globsPotentiallyOverlap`), add an implicit edge `A -> B` (`reason: "owns-overlap"`, citing both globs).
        - If any `A.owns` glob overlaps any `B.reads` glob (`globsPotentiallyOverlap`), add an implicit edge `A -> B` (`reason: "read-after-write"`, citing both globs).
        - Note: Because implicit edges only point forward in `tasks.md` order (and are skipped when `B` already reaches `A` via explicit `depends_on`), implicit edges can never create a cycle.
     - Assign each task to the earliest wave strictly after all its predecessors; within a wave, tasks are ordered in `tasks.md` declaration order. A wave has `mode: "parallel"` when it contains `> 1` non-barrier tasks (or a single annotated task is `mode: "serial"` with `barrier: false`, and a barrier task is `mode: "serial"` with `barrier: true`).
   - *Rationale:* Reuses the same deterministic topological wave model SDO already uses for portfolio graphs, eliminates LLM scheduling guesswork, and guarantees no two tasks in a parallel wave can stomp on `test_file.txt`.

4. **Manager-exclusive bookkeeping files:**
   - *Decision:* Paths matching `openspec/changes/<change>/tasks.md` or `openspec/changes/<change>/coordination.yaml` (or generic `openspec/changes/*/tasks.md` / `coordination.yaml`) are strictly manager-exclusive: declaring `owns` matching them emits an `error`-severity `MANAGER_EXCLUSIVE_PATH` diagnostic, and `checkTaskScope` rejects any subagent diff touching them as `reason: "manager-exclusive"`. Lockfiles (`pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `bun.lock`, `bun.lockb`) emit a `warning` if listed in `owns` to remind managers to keep lockfile updates coordinated.
   - *Rationale:* Eliminates subagent merge conflicts on `tasks.md` checkboxes and `coordination.yaml`.

5. **Single pure glob implementation in `@gremlin961/sdo-core`:**
   - *Decision:* Move `globsPotentiallyOverlap` from `packages/conflicts/src/glob-overlap.ts` into `packages/core/src/glob.ts`, add `globMatchesPath(pattern, filePath)` in the same module, export both from `@gremlin961/sdo-core`, and re-export `globsPotentiallyOverlap` from `@gremlin961/sdo-conflicts`.
   - *Rationale:* `@gremlin961/sdo-conflicts` already depends on `@gremlin961/sdo-core`; moving the pure matcher up avoids code duplication while preserving 100% API compatibility for `@gremlin961/sdo-conflicts` consumers.

6. **Single cohesive `sdo tasks` CLI command + `sdo_tasks` MCP tool:**
   - *Decision:* Add `sdo tasks <change> [--check-scope <task-id>] [--base <ref>] [--json] [--offline]` (and matching `sdo_tasks` MCP tool) rather than two separate commands. Also surface `taskWaves` inside `sdo brief <change>` and validate active `tasks.md` annotations inside `sdo check [change]` (including a warning when task `owns` globs overlap another active change's `shared_surfaces`).
   - *Rationale:* Keeps the CLI/MCP surface compact (10 commands, 10 tools). In Phase 2, `sdo tasks` prefers the local working-tree `openspec/changes/<change>/tasks.md` (falling back to `baseRef` / open Spec PR) so a Manager Agent can refine `owns` globs locally and immediately re-run `sdo tasks <change> --json` before committing or spawning subagents. For `--check-scope`, diffing tracked changes (`git diff --name-only <base>`) unioned with untracked non-ignored files (`git ls-files --others --exclude-standard`) handles both committed sub-worktree branches (`--base <manager-head-sha>`) and uncommitted local edits (`--base HEAD`, the default).

## Interface Contracts

### `@gremlin961/sdo-core` (Exported from `packages/core/src/index.ts`)

```ts
// Exported from "@gremlin961/sdo-core" ("./index.js")

export function globsPotentiallyOverlap(patternA: string, patternB: string): boolean;
export function globMatchesPath(pattern: string, filePath: string): boolean;

export type TaskId = string; // e.g., "1.1", "1.2a", "2.1"

export interface TaskAnnotation {
  owns: string[];
  depends_on: TaskId[];
  reads: string[];
}

export interface ParsedTaskItem {
  id: TaskId | null;
  index: number; // 0-based order in tasks.md
  line: number; // 1-based line number in tasks.md
  completed: boolean;
  title: string;
  section?: string;
  hasMetadata: boolean;
  owns: string[];
  dependsOn: TaskId[];
  reads: string[];
}

export interface ParseTasksResult {
  ok: boolean;
  tasks: ParsedTaskItem[];
  diagnostics: SdoDiagnostic[];
}

export type TaskEdgeReason =
  | "depends_on"
  | "owns-overlap"
  | "read-after-write"
  | "serial-barrier";

export interface ResolvedTaskDependency {
  from: TaskId;
  to: TaskId;
  reason: TaskEdgeReason;
  detail?: string;
}

export interface TaskWave {
  wave: number; // 1-based wave number
  mode: "parallel" | "serial";
  barrier: boolean;
  tasks: Array<{
    id: TaskId | null;
    index: number;
    completed: boolean;
    title: string;
    owns: string[];
    reads: string[];
    dependsOn: TaskId[];
    serializedBy: Array<{
      task: TaskId;
      reason: TaskEdgeReason;
      detail?: string;
    }>;
  }>;
}

export interface TaskWavesResult {
  valid: boolean;
  tasks: ParsedTaskItem[];
  waves: TaskWave[];
  edges: ResolvedTaskDependency[];
  cycles: TaskId[][];
  diagnostics: SdoDiagnostic[];
}

export interface ResolveTaskWavesOptions {
  changeId?: ChangeId;
}

export interface TaskScopeViolation {
  file: string;
  reason: "out-of-scope" | "manager-exclusive";
}

export interface TaskScopeResult {
  ok: boolean;
  taskId: TaskId;
  owns: string[];
  changedFiles: string[];
  allowedFiles: string[];
  violations: TaskScopeViolation[];
  diagnostics: SdoDiagnostic[];
}

export interface CheckTaskScopeOptions {
  changeId?: ChangeId;
}

export function parseTasksMarkdown(
  markdown: string,
  changeId?: ChangeId,
): ParseTasksResult;

export function resolveTaskWaves(
  tasks: readonly ParsedTaskItem[],
  options?: ResolveTaskWavesOptions,
): TaskWavesResult;

export function checkTaskScope(
  task: ParsedTaskItem,
  changedFiles: readonly string[],
  options?: CheckTaskScopeOptions,
): TaskScopeResult;
```

### `@gremlin961/sdo-conflicts` (Exported from `packages/conflicts/src/index.ts`)

```ts
// Re-exported unchanged for backward compatibility
export { globsPotentiallyOverlap } from "@gremlin961/sdo-core";
```

### `@gremlin961/sdo-cli` (Exported from `packages/cli/src/index.ts`)

```ts
// Exported from "@gremlin961/sdo-cli" ("./index.js")

export interface TaskWavesPayload {
  ok: boolean;
  change: ChangeId;
  source: "working-tree" | "main" | string;
  forgeAvailable: boolean;
  offlineReason?: string;
  valid: boolean;
  tasks: ParsedTaskItem[];
  waves: TaskWave[];
  diagnostics: SdoDiagnostic[];
}

export interface TaskScopePayload {
  ok: boolean;
  change: ChangeId;
  taskId: TaskId;
  baseRef: string;
  owns: string[];
  changedFiles: string[];
  allowedFiles: string[];
  violations: TaskScopeViolation[];
  diagnostics: SdoDiagnostic[];
}

// BriefPayload extended with optional resolved taskWaves:
export interface BriefPayload {
  // ...existing fields unchanged...
  taskWaves?: {
    valid: boolean;
    source: string;
    waves: TaskWave[];
    diagnostics: SdoDiagnostic[];
  };
}
```

**CLI Invocation Contract:**
- `sdo tasks <change> [--json] [--offline]` — exits `0` when valid, `1` on missing change/tasks or error diagnostics, `2` on usage error.
- `sdo tasks <change> --check-scope <task-id> [--base <ref>] [--json] [--offline]` — exits `0` when every changed file is within `owns` and non-manager-exclusive, `1` on violations / unknown task / missing `owns` / invalid `tasks.md`, `2` on usage error (`--base` without `--check-scope` is a usage error, exit `2`).

### `@gremlin961/sdo-mcp` (Exported from `packages/mcp/src/index.ts`)

```ts
// Added to SdoMcpToolName and SDO_MCP_TOOLS (10 tools total):
// Tool name: "sdo_tasks" (read-only; no dryRun needed)
// Input schema:
// {
//   cwd?: string,
//   change: ChangeId,       // required
//   checkScope?: string,    // maps to --check-scope <task-id>
//   base?: string,          // maps to --base <ref> (valid only with checkScope)
//   offline?: boolean,
// }
```

## Risks / Trade-offs

- **Risk:** Inline `<!-- sdo: ... -->` comments could look cluttered if overused on trivial tasks → **Mitigation:** Keep annotations 100% optional, support concise single-line flow YAML (`<!-- sdo: { owns: [...] } -->`), and treat unannotated tasks as safe serial barriers.
- **Risk:** `skills/sdo-execute/SKILL.md` is currently 115 lines and `packages/cli/src/skills.test.ts` enforces a 70–130 line budget → **Mitigation:** Keep the Manager Agent wave loop concise (~10–12 lines) and tighten wording elsewhere in `sdo-execute/SKILL.md` so it stays comfortably under 130 lines.
- **Risk:** Shared-worktree subagents can still race on disk at write time even with post-wave `--check-scope` → **Mitigation:** `sdo-execute` explicitly recommends isolated sub-worktrees per parallel-wave subagent when the harness supports it, and falls back to `--check-scope` verification + harness pre-write hooks otherwise.
- **Risk:** `sdo check` validating `tasks.md` on archived changes could break historical archives if not scoped to active changes → **Mitigation:** Only validate `tasks.md` annotations for active changes (working tree / open Spec PRs / open Impl PRs / active `main` changes), never historical archives.
