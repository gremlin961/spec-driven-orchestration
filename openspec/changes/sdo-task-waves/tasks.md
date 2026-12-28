## 1. Shared Glob Matcher & Core Task-Wave Engine

- [x] 1.1 Move `globsPotentiallyOverlap` into `packages/core/src/glob.ts`, add `globMatchesPath`, export both from `@gremlin961/sdo-core`, re-export `globsPotentiallyOverlap` from `@gremlin961/sdo-conflicts`, and verify `pnpm --filter @gremlin961/sdo-core test && pnpm --filter @gremlin961/sdo-conflicts test` pass <!-- sdo: { owns: ["packages/core/src/glob.ts", "packages/core/src/glob.test.ts", "packages/core/src/index.ts", "packages/conflicts/src/glob-overlap.ts", "packages/conflicts/src/index.ts"] } -->
- [x] 1.2 Implement `parseTasksMarkdown`, `resolveTaskWaves`, and `checkTaskScope` in `packages/core/src/tasks.ts` with comprehensive Vitest unit tests (`packages/core/src/tasks.test.ts`) covering flow/block YAML comments, fenced code blocks, malformed/orphan comments, cycles, dangling/self deps, overlapping `owns` auto-serialization, read-after-write ordering, unannotated serial barriers, manager-exclusive paths, and scope checks; verify `pnpm --filter @gremlin961/sdo-core test && pnpm --filter @gremlin961/sdo-core build` pass
  <!-- sdo:
  depends_on: ["1.1"]
  owns: ["packages/core/src/tasks.ts", "packages/core/src/tasks.test.ts", "packages/core/src/types.ts", "packages/core/src/index.ts"]
  -->

## 2. CLI Integration (`sdo tasks`, `sdo brief`, `sdo check`)

- [x] 2.1 Add `tasks` command parsing (`sdo tasks <change> [--check-scope <task-id>] [--base <ref>] [--json] [--offline]`) in `packages/cli/src/args.ts`, implement `packages/cli/src/commands/tasks.ts` (`TaskWavesPayload` & `TaskScopePayload`), export payload types and wire `runCli` in `packages/cli/src/index.ts`, and verify with unit/integration tests (`packages/cli/src/tasks.test.ts`, `packages/cli/src/args.test.ts`)
  <!-- sdo:
  depends_on: ["1.2"]
  owns: ["packages/cli/src/args.ts", "packages/cli/src/args.test.ts", "packages/cli/src/commands/tasks.ts", "packages/cli/src/tasks.test.ts", "packages/cli/src/index.ts"]
  -->
- [x] 2.2 Extend `sdo brief` (`packages/cli/src/commands/brief.ts`) with resolved `taskWaves` and extend `sdo check` (`packages/cli/src/commands/check.ts`) to validate active `tasks.md` annotations and emit `TASK_SHARED_SURFACE_OVERLAP` warnings; verify `pnpm --filter @gremlin961/sdo-cli test` passes
  <!-- sdo:
  depends_on: ["2.1"]
  owns: ["packages/cli/src/commands/brief.ts", "packages/cli/src/brief.test.ts", "packages/cli/src/commands/check.ts", "packages/cli/src/check.test.ts"]
  -->

## 3. MCP Tool, Schema, Skills & Docs

- [x] 3.1 Add the read-only `sdo_tasks` MCP tool (`packages/mcp/src/tools.ts`, 10 tools total) and update `packages/mcp/src/tools.test.ts` and `packages/mcp/src/protocol.test.ts`; verify `pnpm --filter @gremlin961/sdo-mcp test` passes
  <!-- sdo:
  depends_on: ["2.1"]
  owns: ["packages/mcp/src/tools.ts", "packages/mcp/src/tools.test.ts", "packages/mcp/src/protocol.test.ts"]
  -->
- [x] 3.2 Update `openspec/schemas/sdo/schema.yaml`, `openspec/schemas/sdo/templates/tasks.md`, `skills/sdo-execute/SKILL.md` (keeping 70–130 lines), and `packages/cli/src/skills.test.ts` (`VALID_SUBCOMMANDS` + `sdo tasks` assertion); verify `openspec schema validate sdo`, `pnpm --filter @gremlin961/sdo-cli build`, and `pnpm --filter @gremlin961/sdo-cli test` pass (including bundled asset parity)
  <!-- sdo:
  depends_on: ["2.2"]
  owns: ["openspec/schemas/sdo/schema.yaml", "openspec/schemas/sdo/templates/tasks.md", "skills/sdo-execute/SKILL.md", "packages/cli/src/skills.test.ts"]
  -->
- [ ] 3.3 Update `README.md`, `STATE.md`, and `JOURNAL.md` documenting `sdo tasks`, `sdo_tasks`, and inline `tasks.md` task-wave annotations; verify docs match CLI/MCP help output
  <!-- sdo:
  depends_on: ["3.1", "3.2"]
  owns: ["README.md", "STATE.md", "JOURNAL.md"]
  -->

## 4. Verification & Archive

- [ ] 4.1 Merge `origin/main` (never rebase pushed Draft PR), run `pnpm verify`, `sdo check sdo-task-waves --json`, `openspec schema validate sdo`, `openspec validate --all --strict`, archive via `openspec archive sdo-task-waves`, re-run verification, and confirm all CI checks pass before marking ready for human review
