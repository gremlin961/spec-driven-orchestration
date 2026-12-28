import { describe, expect, it } from "vitest";
import {
  checkTaskScope,
  parseTasksMarkdown,
  resolveTaskWaves,
} from "./index.js";
import type { ParsedTaskItem } from "./types.js";

function task(overrides: Partial<ParsedTaskItem> & Pick<ParsedTaskItem, "id" | "index">): ParsedTaskItem {
  return {
    id: overrides.id,
    index: overrides.index,
    line: overrides.line ?? overrides.index + 1,
    completed: overrides.completed ?? false,
    title: overrides.title ?? `Task ${overrides.id ?? overrides.index + 1}`,
    ...(overrides.section !== undefined ? { section: overrides.section } : {}),
    hasMetadata: overrides.hasMetadata ?? true,
    owns: overrides.owns ?? [],
    dependsOn: overrides.dependsOn ?? [],
    reads: overrides.reads ?? [],
  };
}

describe("parseTasksMarkdown", () => {
  it("parses flow YAML and multiline block YAML annotations attached to numbered tasks", () => {
    const markdown = [
      "## 1. Core",
      "",
      '- [ ] 1.1 Parser <!-- sdo: { owns: ["src/a.ts"] } -->',
      "- [x] 1.2 Writer",
      "  <!-- sdo:",
      '  depends_on: ["1.1"]',
      '  owns: ["src/b.ts", "src/c.ts"]',
      '  reads: ["src/types.ts"]',
      "  -->",
    ].join("\n");

    const result = parseTasksMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.tasks).toHaveLength(2);

    expect(result.tasks[0]).toEqual({
      id: "1.1",
      index: 0,
      line: 3,
      completed: false,
      title: "Parser",
      section: "1. Core",
      hasMetadata: true,
      owns: ["src/a.ts"],
      dependsOn: [],
      reads: [],
    });

    expect(result.tasks[1]).toEqual({
      id: "1.2",
      index: 1,
      line: 4,
      completed: true,
      title: "Writer",
      section: "1. Core",
      hasMetadata: true,
      owns: ["src/b.ts", "src/c.ts"],
      dependsOn: ["1.1"],
      reads: ["src/types.ts"],
    });
  });

  it("keeps unannotated tasks valid, strips regular comments, and ignores fenced code blocks", () => {
    const markdown = [
      "## 1. Setup",
      "",
      "- [ ] 1.1 Do alpha <!-- regular note -->",
      "- [x] 1.2a Do beta",
      "- [ ] Unnumbered task",
      "",
      "```markdown",
      "- [ ] 9.9 Fake <!-- sdo: { owns: [\"src/nope.ts\"] } -->",
      "```",
      "",
      "~~~",
      "- [ ] 8.8 Tilde fake",
      "<!-- sdo: { owns: [\"src/nope2.ts\"] } -->",
      "~~~",
      "",
      "- [ ] 2.1 Do gamma",
    ].join("\n");

    const result = parseTasksMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.tasks.map((item) => item.id)).toEqual(["1.1", "1.2a", null, "2.1"]);

    expect(result.tasks[0]).toMatchObject({
      title: "Do alpha",
      completed: false,
      hasMetadata: false,
      owns: [],
    });
    expect(result.tasks[1]).toMatchObject({ title: "Do beta", completed: true });
    expect(result.tasks[2]).toMatchObject({
      title: "Unnumbered task",
      id: null,
      hasMetadata: false,
    });
    expect(result.tasks[3]).toMatchObject({ title: "Do gamma", section: "1. Setup" });
    expect(result.tasks.every((item) => item.owns.length === 0)).toBe(true);
  });

  it("reports malformed YAML, unknown keys, non-object YAML, unsafe paths, and invalid task IDs", () => {
    const markdown = [
      "- [ ] 1.1 Bad yaml",
      "  <!-- sdo: { owns: [unclosed -->",
      "- [ ] 1.2 Unknown key",
      '  <!-- sdo: { nope: true, owns: ["src/a.ts"] } -->',
      "- [ ] 1.3 Non object",
      "  <!-- sdo: [1, 2, 3] -->",
      "- [ ] 1.4 Absolute path",
      '  <!-- sdo: { owns: ["/etc/passwd"] } -->',
      "- [ ] 1.5 Traversal",
      '  <!-- sdo: { reads: ["../secret.txt"] } -->',
      "- [ ] 1.6 Backslash",
      '  <!-- sdo: { owns: ["src\\\\a.ts"] } -->',
      "- [ ] 1.7 Bad dep",
      '  <!-- sdo: { depends_on: ["task one"] } -->',
    ].join("\n");

    const result = parseTasksMarkdown(markdown, "demo");
    expect(result.ok).toBe(false);
    expect(result.diagnostics.length).toBeGreaterThanOrEqual(7);
    expect(result.diagnostics.every((diagnostic) => diagnostic.severity === "error")).toBe(true);
    expect(result.diagnostics.every((diagnostic) => diagnostic.code === "INVALID_TASK_METADATA")).toBe(
      true,
    );
    expect(result.diagnostics.every((diagnostic) => diagnostic.change === "demo")).toBe(true);
    expect(result.diagnostics.map((diagnostic) => diagnostic.path)).toContain("tasks.md:2");
    expect(result.diagnostics.every((diagnostic) => /line \d+/.test(diagnostic.message))).toBe(true);
    // Metadata-bearing tasks still report hasMetadata true rather than silently falling back.
    expect(result.tasks.every((item) => item.hasMetadata)).toBe(true);
  });

  it("reports duplicate task IDs, orphan comments, duplicate annotations, and unnumbered metadata", () => {
    const markdown = [
      "<!-- sdo: { owns: [\"src/orphan.ts\"] } -->",
      "## 1. Section",
      "<!-- sdo: { owns: [\"src/orphan2.ts\"] } -->",
      "- [ ] 1.1 First",
      "- [ ] 1.1 Duplicate",
      "- [ ] 1.2 Double",
      '  <!-- sdo: { owns: ["src/a.ts"] } -->',
      '  <!-- sdo: { owns: ["src/b.ts"] } -->',
      "- [ ] Unnumbered",
      '  <!-- sdo: { owns: ["src/c.ts"] } -->',
    ].join("\n");

    const result = parseTasksMarkdown(markdown);
    expect(result.ok).toBe(false);

    const codes = result.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes.filter((code) => code === "ORPHAN_TASK_METADATA")).toHaveLength(2);
    expect(codes.filter((code) => code === "DUPLICATE_TASK_ID")).toHaveLength(1);
    expect(codes.filter((code) => code === "DUPLICATE_TASK_METADATA")).toHaveLength(1);
    expect(codes.filter((code) => code === "UNNUMBERED_TASK_METADATA")).toHaveLength(1);
    expect(result.diagnostics.every((diagnostic) => diagnostic.severity === "error")).toBe(true);

    const duplicateId = result.diagnostics.find((diagnostic) => diagnostic.code === "DUPLICATE_TASK_ID");
    expect(duplicateId?.path).toBe("tasks.md:5");

    const orphan = result.diagnostics.find((diagnostic) => diagnostic.code === "ORPHAN_TASK_METADATA");
    expect(orphan?.path).toBe("tasks.md:1");
  });
});

describe("resolveTaskWaves", () => {
  it("places disjoint annotated tasks in the same parallel wave", () => {
    const tasks = [
      task({
        id: "1.1",
        index: 0,
        owns: ["src/parser.ts", "src/parser.test.ts"],
      }),
      task({
        id: "1.2",
        index: 1,
        owns: ["src/formatter.ts", "src/formatter.test.ts"],
      }),
    ];

    const result = resolveTaskWaves(tasks);
    expect(result.valid).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.waves).toHaveLength(1);
    expect(result.waves[0]).toMatchObject({
      wave: 1,
      mode: "parallel",
      barrier: false,
    });
    expect(result.waves[0]?.tasks.map((item) => item.id)).toEqual(["1.1", "1.2"]);
    expect(result.waves[0]?.tasks.map((item) => item.serializedBy)).toEqual([[], []]);
  });

  it("auto-serializes overlapping owns globs in declaration order with a cited reason", () => {
    const tasks = [
      task({
        id: "1.1",
        index: 0,
        owns: ["src/a.ts", "test_file.txt"],
      }),
      task({
        id: "1.2",
        index: 1,
        owns: ["src/b.ts", "test_file.txt"],
      }),
    ];

    const result = resolveTaskWaves(tasks);
    expect(result.valid).toBe(true);
    expect(result.waves).toHaveLength(2);
    expect(result.waves[0]?.tasks.map((item) => item.id)).toEqual(["1.1"]);
    expect(result.waves[1]?.tasks.map((item) => item.id)).toEqual(["1.2"]);

    const overlapEdge = result.edges.find((edge) => edge.reason === "owns-overlap");
    expect(overlapEdge).toEqual({
      from: "1.1",
      to: "1.2",
      reason: "owns-overlap",
      detail: "test_file.txt <-> test_file.txt",
    });
    expect(result.waves[1]?.tasks[0]?.serializedBy).toEqual([
      {
        task: "1.1",
        reason: "owns-overlap",
        detail: "test_file.txt <-> test_file.txt",
      },
    ]);
  });

  it("serializes read-after-write hazards in declaration order", () => {
    const tasks = [
      task({ id: "1.1", index: 0, owns: ["src/types.ts"] }),
      task({ id: "1.2", index: 1, owns: ["src/consumer.ts"], reads: ["src/types.ts"] }),
    ];

    const result = resolveTaskWaves(tasks);
    expect(result.valid).toBe(true);
    expect(result.waves.map((wave) => wave.tasks.map((item) => item.id))).toEqual([["1.1"], ["1.2"]]);
    expect(result.edges).toContainEqual({
      from: "1.1",
      to: "1.2",
      reason: "read-after-write",
      detail: "src/types.ts -> src/types.ts",
    });
  });

  it("does not inject contradictory implicit edges when explicit depends_on already orders tasks", () => {
    const tasks = [
      task({ id: "1.1", index: 0, owns: ["src/types.ts"], dependsOn: ["1.2"] }),
      task({ id: "1.2", index: 1, owns: ["src/consumer.ts"], reads: ["src/types.ts"] }),
    ];

    const result = resolveTaskWaves(tasks);
    expect(result.valid).toBe(true);
    expect(result.cycles).toEqual([]);
    expect(result.edges.filter((edge) => edge.reason === "read-after-write")).toEqual([]);
    expect(result.waves.map((wave) => wave.tasks.map((item) => item.id))).toEqual([["1.2"], ["1.1"]]);
  });

  it("treats unannotated tasks as exclusive serial barriers preserving declaration order", () => {
    const tasks = [
      task({ id: "1.1", index: 0, owns: ["src/a.ts"] }),
      task({ id: "1.2", index: 1, owns: ["src/b.ts"] }),
      task({ id: "1.3", index: 2, owns: [], hasMetadata: false }),
      task({ id: "2.1", index: 3, owns: ["src/c.ts"] }),
      task({ id: "2.2", index: 4, owns: ["src/d.ts"] }),
    ];

    const result = resolveTaskWaves(tasks);
    expect(result.valid).toBe(true);
    expect(result.waves).toHaveLength(3);
    expect(result.waves[0]).toMatchObject({ wave: 1, mode: "parallel", barrier: false });
    expect(result.waves[0]?.tasks.map((item) => item.id)).toEqual(["1.1", "1.2"]);
    expect(result.waves[1]).toMatchObject({ wave: 2, mode: "serial", barrier: true });
    expect(result.waves[1]?.tasks.map((item) => item.id)).toEqual(["1.3"]);
    expect(result.waves[2]).toMatchObject({ wave: 3, mode: "parallel", barrier: false });
    expect(result.waves[2]?.tasks.map((item) => item.id)).toEqual(["2.1", "2.2"]);
    expect(result.edges.some((edge) => edge.reason === "serial-barrier")).toBe(true);
  });

  it("uses synthetic labels for unnumbered barrier tasks", () => {
    const tasks = [
      task({ id: null, index: 0, owns: [], hasMetadata: false, title: "Setup" }),
      task({ id: "1.1", index: 1, owns: ["src/a.ts"] }),
    ];

    const result = resolveTaskWaves(tasks);
    expect(result.valid).toBe(true);
    expect(result.waves.map((wave) => wave.tasks.map((item) => item.id))).toEqual([[null], ["1.1"]]);
    expect(result.waves[0]).toMatchObject({ barrier: true, mode: "serial" });
    expect(result.edges).toContainEqual({
      from: "task#1",
      to: "1.1",
      reason: "serial-barrier",
    });
    expect(result.waves[1]?.tasks[0]?.serializedBy).toContainEqual({
      task: "task#1",
      reason: "serial-barrier",
    });
  });

  it("marks a single annotated task as serial but not a barrier", () => {
    const result = resolveTaskWaves([task({ id: "1.1", index: 0, owns: ["src/a.ts"] })]);
    expect(result.waves[0]).toMatchObject({ wave: 1, mode: "serial", barrier: false });
  });

  it("rejects dependency cycles and returns empty waves", () => {
    const tasks = [
      task({ id: "1.1", index: 0, owns: ["src/a.ts"], dependsOn: ["1.2"] }),
      task({ id: "1.2", index: 1, owns: ["src/b.ts"], dependsOn: ["1.1"] }),
    ];

    const result = resolveTaskWaves(tasks);
    expect(result.valid).toBe(false);
    expect(result.waves).toEqual([]);
    expect(result.cycles).toEqual([["1.1", "1.2", "1.1"]]);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "TASK_CYCLE",
        severity: "error",
      }),
    );
  });

  it("rejects cycles created between explicit depends_on and serial barriers", () => {
    const tasks = [
      task({ id: "1.1", index: 0, owns: ["src/a.ts"], dependsOn: ["2.1"] }),
      task({ id: "1.2", index: 1, owns: [], hasMetadata: false }),
      task({ id: "2.1", index: 2, owns: ["src/b.ts"] }),
    ];

    const result = resolveTaskWaves(tasks);
    expect(result.valid).toBe(false);
    expect(result.waves).toEqual([]);
    expect(result.cycles.length).toBeGreaterThan(0);
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === "TASK_CYCLE")).toBe(true);
  });

  it("rejects self-dependencies, dangling task IDs, and duplicate task IDs", () => {
    const tasks = [
      task({ id: "1.1", index: 0, owns: ["src/a.ts"], dependsOn: ["1.1", "9.9"] }),
      task({ id: "1.1", index: 1, owns: ["src/b.ts"] }),
    ];

    const result = resolveTaskWaves(tasks, { changeId: "demo" });
    expect(result.valid).toBe(false);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "TASK_SELF_DEPENDENCY", severity: "error", change: "demo" }),
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "DANGLING_TASK_DEPENDENCY", severity: "error" }),
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "DUPLICATE_TASK_ID", severity: "error" }),
    );
  });

  it("rejects manager-exclusive owns globs and warns on lockfile ownership", () => {
    const tasks = [
      task({
        id: "1.1",
        index: 0,
        owns: [
          "openspec/changes/demo/tasks.md",
          "openspec/changes/demo/coordination.yaml",
          "pnpm-lock.yaml",
          "src/a.ts",
        ],
      }),
    ];

    const result = resolveTaskWaves(tasks, { changeId: "demo" });
    expect(result.valid).toBe(false);
    expect(
      result.diagnostics.filter((diagnostic) => diagnostic.code === "MANAGER_EXCLUSIVE_PATH"),
    ).toHaveLength(2);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "LOCKFILE_OWNERSHIP_WARNING",
        severity: "warning",
      }),
    );
  });

  it("ignores <!-- sdo: ... --> syntax inside inline backtick code spans", () => {
    const markdown = [
      "## 1. Docs",
      "- [ ] 1.1 Document `<!-- sdo: { owns: [...] } -->` syntax <!-- sdo: { owns: [\"README.md\"] } -->",
      "- [ ] 1.2 Mention `<!-- sdo: invalid: [ -->` in prose without annotation",
    ].join("\n");

    const parsed = parseTasksMarkdown(markdown);
    expect(parsed.ok).toBe(true);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.tasks[0]?.owns).toEqual(["README.md"]);
    expect(parsed.tasks[0]?.title).toContain("`<!-- sdo: { owns: [...] } -->`");
    expect(parsed.tasks[1]?.hasMetadata).toBe(false);
  });
});

describe("checkTaskScope", () => {
  it("allows all changed files matching declared owns globs", () => {
    const result = checkTaskScope(
      task({ id: "1.1", index: 0, owns: ["packages/core/src/parser*.ts"] }),
      ["packages/core/src/parser.ts", "packages/core/src/parser.test.ts"],
    );
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.diagnostics).toEqual([]);
    expect(result.allowedFiles).toEqual([
      "packages/core/src/parser.test.ts",
      "packages/core/src/parser.ts",
    ]);
  });

  it("reports out-of-scope and manager-exclusive file changes", () => {
    const result = checkTaskScope(
      task({ id: "1.1", index: 0, owns: ["src/parser.ts"] }),
      ["src/parser.ts", "test_file.txt", "openspec/changes/demo/tasks.md"],
      { changeId: "demo" },
    );
    expect(result.ok).toBe(false);
    expect(result.allowedFiles).toEqual(["src/parser.ts"]);
    expect(result.violations).toEqual([
      { file: "openspec/changes/demo/tasks.md", reason: "manager-exclusive" },
      { file: "test_file.txt", reason: "out-of-scope" },
    ]);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "MANAGER_EXCLUSIVE_PATH",
        severity: "error",
        path: "openspec/changes/demo/tasks.md",
      }),
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "TASK_SCOPE_VIOLATION",
        severity: "error",
        path: "test_file.txt",
      }),
    );
  });

  it("normalizes, deduplicates, and sorts changed file paths", () => {
    const result = checkTaskScope(
      task({ id: "1.1", index: 0, owns: ["src/**/*.ts"] }),
      ["./src\\a.ts", " src/a.ts ", "./src/b.ts"],
    );
    expect(result.ok).toBe(true);
    expect(result.changedFiles).toEqual(["src/a.ts", "src/b.ts"]);
    expect(result.allowedFiles).toEqual(["src/a.ts", "src/b.ts"]);
  });

  it("fails explicitly for tasks without owns globs", () => {
    const result = checkTaskScope(
      task({ id: "1.1", index: 0, owns: [] }),
      ["src/a.ts"],
    );
    expect(result.ok).toBe(false);
    expect(result.taskId).toBe("1.1");
    expect(result.violations).toEqual([]);
    expect(result.allowedFiles).toEqual([]);
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({
      code: "MISSING_TASK_OWNS",
      severity: "error",
    });
    expect(result.diagnostics[0]?.message).toContain("owns");
  });
});
