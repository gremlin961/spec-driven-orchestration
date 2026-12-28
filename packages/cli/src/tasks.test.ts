import { rmSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { execCommandRunner, type CommandRunner } from "@gremlin961/sdo-forge";
import {
  FIXED_NOW,
  MockForgeAdapter,
  addMainChange,
  commitAll,
  initCommittedRepo,
  makePr,
  runCaptured,
  writeChange,
  writeRepoFiles,
  type TempRepo,
} from "./__tests__/fixtures.js";
import type { TaskScopePayload, TaskWavesPayload } from "./index.js";

const repos: TempRepo[] = [];
afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.cleanup();
  }
});

function committedRepo(): TempRepo {
  const repo = initCommittedRepo();
  repos.push(repo);
  return repo;
}

const WAVE_TASKS = `## 1. Implement

- [ ] 1.1 Build parser
  <!-- sdo: { owns: ["packages/core/src/**"] } -->
- [ ] 1.2 Build cli
  <!-- sdo: { owns: ["packages/cli/src/**"] } -->
- [ ] 1.3 Update core glob
  <!-- sdo: { owns: ["packages/core/src/glob.ts"], depends_on: ["1.2"] } -->
- [ ] 1.4 Verify
`;

describe("sdo tasks wave planning", () => {
  it("emits deterministic waves from the local working tree in JSON mode", async () => {
    const repo = committedRepo();
    writeChange(repo.cwd, {
      change: "local-change",
      tasks: WAVE_TASKS,
    });
    const adapter = new MockForgeAdapter();
    const result = await runCaptured(["tasks", "local-change", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(result.exitCode).toBe(0);
    const payload = result.json<TaskWavesPayload>();
    expect(Object.keys(payload).sort()).toEqual(
      [
        "ok",
        "change",
        "source",
        "forgeAvailable",
        "valid",
        "tasks",
        "waves",
        "diagnostics",
      ].sort(),
    );
    expect(payload.ok).toBe(true);
    expect(payload.valid).toBe(true);
    expect(payload.change).toBe("local-change");
    expect(payload.source).toBe("working-tree");
    expect(payload.forgeAvailable).toBe(true);
    expect(payload.tasks.map((task) => task.id)).toEqual([
      "1.1",
      "1.2",
      "1.3",
      "1.4",
    ]);
    expect(payload.waves.map((wave) => wave.wave)).toEqual([1, 2, 3]);

    const wave1 = payload.waves[0]!;
    expect(wave1.mode).toBe("parallel");
    expect(wave1.barrier).toBe(false);
    expect(wave1.tasks.map((task) => task.id)).toEqual(["1.1", "1.2"]);

    const wave2 = payload.waves[1]!;
    expect(wave2.mode).toBe("serial");
    expect(wave2.tasks.map((task) => task.id)).toEqual(["1.3"]);
    expect(wave2.tasks[0]!.serializedBy).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ task: "1.1", reason: "owns-overlap" }),
        expect.objectContaining({ task: "1.2", reason: "depends_on" }),
      ]),
    );

    const wave3 = payload.waves[2]!;
    expect(wave3.mode).toBe("serial");
    expect(wave3.barrier).toBe(true);
    expect(wave3.tasks.map((task) => task.id)).toEqual(["1.4"]);
  });

  it("renders a concise human summary with waves, owns, and serializedBy", async () => {
    const repo = committedRepo();
    writeChange(repo.cwd, {
      change: "local-change",
      tasks: WAVE_TASKS,
    });
    const adapter = new MockForgeAdapter();
    const result = await runCaptured(["tasks", "local-change"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("Task waves: local-change (valid)");
    expect(result.stdout).toContain("Source: working-tree");
    expect(result.stdout).toContain("Wave 1 (parallel):");
    expect(result.stdout).toContain(
      "1.1 [ ] Build parser owns=packages/core/src/**",
    );
    expect(result.stdout).toContain(
      "1.3 [ ] Update core glob owns=packages/core/src/glob.ts serializedBy=",
    );
    expect(result.stdout).toContain("1.1:owns-overlap");
    expect(result.stdout).toContain("1.2:depends_on");
    expect(result.stdout).toContain("Wave 3 (serial barrier):");
  });

  it("exits 1 with diagnostics for malformed task annotations", async () => {
    const repo = committedRepo();
    writeChange(repo.cwd, {
      change: "bad-change",
      tasks: `## 1. Work\n\n- [ ] 1.1 Bad metadata\n  <!-- sdo: { owns: "not-an-array" } -->\n`,
    });
    const adapter = new MockForgeAdapter();
    const result = await runCaptured(
      ["tasks", "bad-change", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(result.exitCode).toBe(1);
    const payload = result.json<TaskWavesPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.valid).toBe(false);
    expect(payload.waves).toEqual([]);
    expect(payload.diagnostics.some((d) => d.code === "INVALID_TASK_METADATA")).toBe(
      true,
    );
  });

  it("resolves tasks.md from main when no local working-tree file exists", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "main-change",
      tasks: WAVE_TASKS,
    });
    rmSync(join(repo.cwd, "openspec/changes/main-change"), {
      recursive: true,
      force: true,
    });
    const adapter = new MockForgeAdapter();
    const result = await runCaptured(["tasks", "main-change", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(result.exitCode).toBe(0);
    const payload = result.json<TaskWavesPayload>();
    expect(payload.source).toBe("main");
    expect(payload.ok).toBe(true);
    expect(payload.waves.length).toBe(3);
  });

  it("resolves tasks.md from an open Spec PR head via readFileAtRef", async () => {
    const repo = committedRepo();
    const prTasks = `## 1. Work\n\n- [ ] 1.1 PR task\n  <!-- sdo: { owns: ["packages/core/**"] } -->\n`;
    const adapter = new MockForgeAdapter({
      pullRequests: [
        makePr({
          number: 12,
          headBranch: "sdo/spec/pr-change",
          isDraft: false,
          author: "carol",
          headSha: "spec-head-12",
        }),
      ],
      changedFiles: {
        "12": [
          "openspec/changes/pr-change/coordination.yaml",
          "openspec/changes/pr-change/tasks.md",
        ],
      },
      files: {
        "spec-head-12:openspec/changes/pr-change/coordination.yaml":
          "version: 1\nlane: feature\ndepends_on: []\nshared_surfaces: []\ncontract_files: []\n",
        "spec-head-12:openspec/changes/pr-change/tasks.md": prTasks,
      },
    });
    const result = await runCaptured(["tasks", "pr-change", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(result.exitCode).toBe(0);
    const payload = result.json<TaskWavesPayload>();
    expect(payload.source).toBe("open-spec-pr#12");
    expect(payload.ok).toBe(true);
    expect(payload.tasks[0]!.title).toBe("PR task");
    expect(adapter.readCalls).toContainEqual({
      ref: "spec-head-12",
      filePath: "openspec/changes/pr-change/tasks.md",
    });
  });

  it("exits 1 with structured JSON for a missing change or tasks.md", async () => {
    const repo = committedRepo();
    const adapter = new MockForgeAdapter();
    const unknown = await runCaptured(["tasks", "no-such-change", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(unknown.exitCode).toBe(1);
    const unknownPayload = unknown.json<TaskWavesPayload>();
    expect(unknownPayload.ok).toBe(false);
    expect(unknownPayload.valid).toBe(false);
    expect(unknownPayload.waves).toEqual([]);
    expect(unknownPayload.diagnostics.some((d) => d.code === "CHANGE_NOT_FOUND")).toBe(
      true,
    );

    // A change on main whose tasks.md cannot be read produces TASKS_MD_NOT_FOUND.
    const repo3 = committedRepo();
    addMainChange(repo3.cwd, { change: "missing-tasks" });
    rmSync(join(repo3.cwd, "openspec/changes/missing-tasks"), {
      recursive: true,
      force: true,
    });
    const runner: CommandRunner = async (cmd, args, options) => {
      if (cmd === "git" && args[0] === "show" && args[1]?.endsWith("/tasks.md")) {
        return { exitCode: 1, stdout: "", stderr: "missing" };
      }
      return execCommandRunner(cmd, args, options);
    };
    const missing = await runCaptured(["tasks", "missing-tasks", "--json"], {
      cwd: repo3.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
      runner,
    });
    expect(missing.exitCode).toBe(1);
    const missingPayload = missing.json<TaskWavesPayload>();
    expect(missingPayload.ok).toBe(false);
    expect(
      missingPayload.diagnostics.some((d) => d.code === "TASKS_MD_NOT_FOUND"),
    ).toBe(true);

    const human = await runCaptured(["tasks", "no-such-change"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(human.exitCode).toBe(1);
    expect(human.stderr).toContain("no-such-change");
  });

  it("reports offline fallback in JSON stderr and human stdout", async () => {
    const repo = committedRepo();
    writeChange(repo.cwd, { change: "offline-change", tasks: WAVE_TASKS });
    const adapter = new MockForgeAdapter({ availability: "offline" });
    const json = await runCaptured(
      ["tasks", "offline-change", "--json", "--offline"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({
          adapter,
          offlineReason: "offline mode requested (--offline)",
        }),
      },
    );
    expect(json.exitCode).toBe(0);
    expect(json.stderr).toContain("Offline:");
    const payload = json.json<TaskWavesPayload>();
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.offlineReason).toBe("offline mode requested (--offline)");

    const human = await runCaptured(
      ["tasks", "offline-change", "--offline"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({
          adapter,
          offlineReason: "offline mode requested (--offline)",
        }),
      },
    );
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("Offline:");
  });
});

const SCOPE_TASKS = `## 1. Implement

- [ ] 1.1 Touch package A
  <!-- sdo: { owns: ["packages/a/**"] } -->
- [ ] 1.2 Unannotated task
`;

describe("sdo tasks --check-scope", () => {
  function setupScopeRepo() {
    const repo = committedRepo();
    writeRepoFiles(repo.cwd, {
      "openspec/changes/scope-change/tasks.md": SCOPE_TASKS,
      "openspec/changes/scope-change/coordination.yaml":
        "version: 1\nlane: feature\ndepends_on: []\nshared_surfaces: []\ncontract_files: []\n",
      "packages/a/src/index.ts": "export const a = 1;\n",
    });
    commitAll(repo.cwd, "add scope fixture");
    return repo;
  }

  it("passes when changed and untracked files are within owns", async () => {
    const repo = setupScopeRepo();
    writeRepoFiles(repo.cwd, {
      "packages/a/src/index.ts": "export const a = 2;\n",
      "packages/a/src/new-file.ts": "export const b = 1;\n",
    });
    const result = await runCaptured(
      ["tasks", "scope-change", "--check-scope", "1.1", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter: new MockForgeAdapter() }),
      },
    );
    expect(result.exitCode).toBe(0);
    const payload = result.json<TaskScopePayload>();
    expect(Object.keys(payload).sort()).toEqual(
      [
        "ok",
        "change",
        "taskId",
        "baseRef",
        "owns",
        "changedFiles",
        "allowedFiles",
        "violations",
        "diagnostics",
      ].sort(),
    );
    expect(payload).toMatchObject({
      ok: true,
      change: "scope-change",
      taskId: "1.1",
      baseRef: "HEAD",
      owns: ["packages/a/**"],
      allowedFiles: [
        "packages/a/src/index.ts",
        "packages/a/src/new-file.ts",
      ],
      violations: [],
    });
    expect(payload.changedFiles).toEqual([
      "packages/a/src/index.ts",
      "packages/a/src/new-file.ts",
    ]);
  });

  it("exits 1 on out-of-scope and manager-exclusive files, and renders human output", async () => {
    const repo = setupScopeRepo();
    writeRepoFiles(repo.cwd, {
      "packages/b/src/other.ts": "export const other = 1;\n",
    });
    const outOfScope = await runCaptured(
      ["tasks", "scope-change", "--check-scope", "1.1", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter: new MockForgeAdapter() }),
      },
    );
    expect(outOfScope.exitCode).toBe(1);
    const violationPayload = outOfScope.json<TaskScopePayload>();
    expect(violationPayload.ok).toBe(false);
    expect(violationPayload.violations).toEqual([
      { file: "packages/b/src/other.ts", reason: "out-of-scope" },
    ]);
    expect(
      violationPayload.diagnostics.some((d) => d.code === "TASK_SCOPE_VIOLATION"),
    ).toBe(true);

    unlinkSync(join(repo.cwd, "packages/b/src/other.ts"));
    writeRepoFiles(repo.cwd, {
      "openspec/changes/scope-change/tasks.md": `${SCOPE_TASKS}\n- [ ] 1.3 Extra\n`,
    });
    const managerExclusive = await runCaptured(
      ["tasks", "scope-change", "--check-scope", "1.1"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter: new MockForgeAdapter() }),
      },
    );
    expect(managerExclusive.exitCode).toBe(1);
    expect(managerExclusive.stdout).toContain("Scope check: FAIL");
    expect(managerExclusive.stdout).toContain(
      "openspec/changes/scope-change/tasks.md (manager-exclusive)",
    );
    expect(managerExclusive.stdout).toContain("MANAGER_EXCLUSIVE_PATH");
  });

  it("supports --base to check committed diffs and fails on invalid base refs", async () => {
    const repo = setupScopeRepo();
    const baseSha = commitAll(repo.cwd, "base commit").trim();
    writeRepoFiles(repo.cwd, {
      "packages/a/src/index.ts": "export const a = 3;\n",
    });
    commitAll(repo.cwd, "modify package a");

    const committed = await runCaptured(
      [
        "tasks",
        "scope-change",
        "--check-scope",
        "1.1",
        "--base",
        baseSha,
        "--json",
      ],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter: new MockForgeAdapter() }),
      },
    );
    expect(committed.exitCode).toBe(0);
    const payload = committed.json<TaskScopePayload>();
    expect(payload.baseRef).toBe(baseSha);
    expect(payload.changedFiles).toEqual(["packages/a/src/index.ts"]);
    expect(payload.ok).toBe(true);

    const defaultHead = await runCaptured(
      ["tasks", "scope-change", "--check-scope", "1.1", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter: new MockForgeAdapter() }),
      },
    );
    expect(defaultHead.exitCode).toBe(0);
    expect(defaultHead.json<TaskScopePayload>().changedFiles).toEqual([]);

    const invalidBase = await runCaptured(
      [
        "tasks",
        "scope-change",
        "--check-scope",
        "1.1",
        "--base",
        "no-such-ref",
        "--json",
      ],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter: new MockForgeAdapter() }),
      },
    );
    expect(invalidBase.exitCode).toBe(1);
    expect(
      invalidBase
        .json<TaskScopePayload>()
        .diagnostics.some((d) => d.code === "INVALID_BASE_REF"),
    ).toBe(true);
  });

  it("exits 1 for unknown tasks, missing owns, and invalid metadata", async () => {
    const repo = setupScopeRepo();
    const missingTask = await runCaptured(
      ["tasks", "scope-change", "--check-scope", "9.9", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter: new MockForgeAdapter() }),
      },
    );
    expect(missingTask.exitCode).toBe(1);
    const missingPayload = missingTask.json<TaskScopePayload>();
    expect(missingPayload.ok).toBe(false);
    expect(missingPayload.taskId).toBe("9.9");
    expect(
      missingPayload.diagnostics.some((d) => d.code === "TASK_NOT_FOUND"),
    ).toBe(true);

    const noOwns = await runCaptured(
      ["tasks", "scope-change", "--check-scope", "1.2", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter: new MockForgeAdapter() }),
      },
    );
    expect(noOwns.exitCode).toBe(1);
    expect(noOwns.json<TaskScopePayload>().ok).toBe(false);
    expect(
      noOwns
        .json<TaskScopePayload>()
        .diagnostics.some((d) => d.code === "MISSING_TASK_OWNS"),
    ).toBe(true);

    writeRepoFiles(repo.cwd, {
      "openspec/changes/scope-change/tasks.md":
        '## 1. Work\n\n- [ ] 1.1 Bad\n  <!-- sdo: { owns: [1] } -->\n',
    });
    const invalid = await runCaptured(
      ["tasks", "scope-change", "--check-scope", "1.1", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter: new MockForgeAdapter() }),
      },
    );
    expect(invalid.exitCode).toBe(1);
    expect(invalid.json<TaskScopePayload>().ok).toBe(false);
    expect(
      invalid
        .json<TaskScopePayload>()
        .diagnostics.some((d) => d.code === "INVALID_TASK_METADATA"),
    ).toBe(true);
  });
});
