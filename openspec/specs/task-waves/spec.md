# task-waves Specification

## Purpose
Provides opt-in, deterministic intra-PR task-wave planning and scope verification for a Manager Agent executing a single claimed OpenSpec change (`sdo/impl/<change>`), using inline YAML-in-HTML-comment annotations in `tasks.md`.

## Requirements

### Requirement: Inline `<!-- sdo: ... -->` task metadata parsing in `tasks.md`
The system SHALL parse `- [ ]` and `- [x]` checkbox items from `tasks.md` together with optional YAML-formatted `<!-- sdo: ... -->` HTML comments attached to a task line (same line or immediately following indented lines) while ignoring fenced code blocks and preserving 100% compatibility with unannotated `tasks.md` files.

#### Scenario: Parse flow and block YAML annotations attached to numbered tasks
- **WHEN** `parseTasksMarkdown` parses a `tasks.md` containing a numbered task with a single-line flow comment (`- [ ] 1.1 Parser <!-- sdo: { owns: ["src/a.ts"] } -->`) and a numbered task with an indented multi-line block comment (`depends_on`, `owns`, `reads`)
- **THEN** it returns `ok: true` with structured `ParsedTaskItem` entries capturing each task's `id`, `completed` state, `title`, `line`, and validated `owns`, `depends_on`, and `reads` arrays

#### Scenario: Unannotated tasks remain valid with zero migration
- **WHEN** `parseTasksMarkdown` parses a standard `tasks.md` containing no `<!-- sdo: ... -->` comments (including comments inside `` ``` `` or `~~~` fenced code blocks)
- **THEN** it returns `ok: true`, ignores fenced code blocks, and marks every unannotated task with `hasMetadata: false`

#### Scenario: Malformed metadata, unknown keys, duplicate task IDs, or unsafe globs fail loudly
- **WHEN** `parseTasksMarkdown` encounters malformed YAML inside `<!-- sdo: ... -->`, unknown keys, duplicate task IDs, absolute or `..` traversal paths in `owns`/`reads`, or an orphan `<!-- sdo: ... -->` comment not attached to any checkbox task
- **THEN** it returns `ok: false` with `error`-severity diagnostics identifying the diagnostic code, message, and source line rather than silently treating the task as unannotated

### Requirement: Deterministic intra-PR task-wave resolution
The system SHALL resolve parsed `tasks.md` items into deterministic execution waves that guarantee no two concurrently dispatched tasks can overlap on declared write globs, violate explicit or read-after-write dependencies, or run concurrently with an unannotated barrier task.

#### Scenario: Disjoint tasks run in the same parallel wave
- **WHEN** `resolveTaskWaves` resolves tasks `1.1` (`owns: ["src/parser.ts", "src/parser.test.ts"]`) and `1.2` (`owns: ["src/formatter.ts", "src/formatter.test.ts"]`) with no dependencies between them
- **THEN** both tasks are placed in Wave 1 with `mode: "parallel"`

#### Scenario: Overlapping `owns` globs are automatically serialized in declaration order
- **WHEN** `resolveTaskWaves` resolves task `1.1` (`owns: ["src/a.ts", "test_file.txt"]`) followed by task `1.2` (`owns: ["src/b.ts", "test_file.txt"]`) with no explicit `depends_on`
- **THEN** it detects the glob overlap via `globsPotentiallyOverlap`, places `1.1` and `1.2` in strictly separate waves (`1.1` before `1.2`), and records an explicit serialization reason citing the overlapping globs

#### Scenario: Read-after-write hazards respect declaration order without introducing cycles
- **WHEN** task `1.1` declares `owns: ["src/types.ts"]` and later task `1.2` declares `reads: ["src/types.ts"]` and `owns: ["src/consumer.ts"]`
- **THEN** `resolveTaskWaves` schedules `1.2` in a wave strictly after `1.1` with a read-after-write serialization reason
- **AND** if an explicit `depends_on` edge already orders `1.1` after `1.2`, no contradictory implicit edge is injected

#### Scenario: Unannotated tasks act as exclusive serial barriers preserving declaration order
- **WHEN** `tasks.md` contains annotated tasks `1.1` and `1.2` (disjoint `owns`), followed by unannotated task `1.3`, followed by annotated tasks `2.1` and `2.2` (disjoint `owns`)
- **THEN** `resolveTaskWaves` places `[1.1, 1.2]` in Wave 1 (`mode: "parallel"`), `[1.3]` alone in Wave 2 (`mode: "serial"`, `barrier: true`), and `[2.1, 2.2]` in Wave 3 (`mode: "parallel"`)

#### Scenario: Cycles, self-dependencies, dangling task IDs, and manager-exclusive `owns` are rejected
- **WHEN** tasks form a `depends_on` cycle, reference an unknown task ID, reference themselves, or declare `owns` matching manager-exclusive bookkeeping paths (`openspec/changes/<change>/tasks.md` or `openspec/changes/<change>/coordination.yaml`)
- **THEN** `resolveTaskWaves` marks `valid: false`, emits `error`-severity diagnostics (`TASK_CYCLE`, `DANGLING_TASK_DEPENDENCY`, `TASK_SELF_DEPENDENCY`, or `MANAGER_EXCLUSIVE_PATH`), and returns `waves: []` when cyclic

### Requirement: Stateless task-scope verification
The system SHALL verify a list of changed repository-relative POSIX file paths against a specific task's declared `owns` globs and manager-exclusive restrictions without requiring a daemon or lockfile.

#### Scenario: All changed files match declared `owns` globs
- **WHEN** `checkTaskScope` evaluates task `1.1` (`owns: ["packages/core/src/parser*.ts"]`) against changed files `["packages/core/src/parser.ts", "packages/core/src/parser.test.ts"]`
- **THEN** it returns `ok: true` with zero violations and lists all changed files under `allowedFiles`

#### Scenario: Out-of-scope file edits or manager-exclusive edits fail verification
- **WHEN** `checkTaskScope` evaluates task `1.1` (`owns: ["src/parser.ts"]`) against changed files `["src/parser.ts", "test_file.txt", "openspec/changes/demo/tasks.md"]`
- **THEN** it returns `ok: false` reporting `test_file.txt` as `out-of-scope` and `openspec/changes/demo/tasks.md` as `manager-exclusive`

#### Scenario: Unannotated task without `owns` globs fails scope verification explicitly
- **WHEN** `checkTaskScope` is invoked for a task with no declared `owns` globs
- **THEN** it returns `ok: false` with an actionable diagnostic explaining that scope verification requires explicit `owns` globs on that task
