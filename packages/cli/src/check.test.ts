import { afterEach, describe, expect, it } from "vitest";
import type { CommandResult } from "@gremlin961/sdo-forge";
import {
  FIXED_NOW,
  MockForgeAdapter,
  addMainChange,
  createTestRunner,
  initCommittedRepo,
  makePr,
  prFilesAtHead,
  pushMain,
  runCaptured,
  sdoTrailerBody,
  writeChange,
  writeRepoFiles,
  type TempRepo,
} from "./__tests__/fixtures.js";
import type { CheckPayload } from "./index.js";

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

const OPENSPEC_OK: CommandResult = {
  stdout: JSON.stringify({
    items: [{ id: "alpha-ready", type: "change", valid: true, issues: [] }],
    summary: { totals: { items: 1, passed: 1, failed: 0 } },
  }),
  stderr: "",
  exitCode: 0,
};

const OPENSPEC_FAIL: CommandResult = {
  stdout: JSON.stringify({
    items: [
      {
        id: "alpha-ready",
        type: "change",
        valid: false,
        issues: ["Missing design.md section"],
      },
    ],
    summary: { totals: { items: 1, passed: 0, failed: 1 } },
  }),
  stderr: "",
  exitCode: 1,
};

function onlineAdapter(adapter: MockForgeAdapter) {
  return async () => ({ adapter });
}

describe("sdo check", () => {
  it("exits 0 with ok payload when all gates pass", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(0);
    const payload = json.json<CheckPayload>();
    expect(Object.keys(payload).sort()).toEqual(
      [
        "ok",
        "forgeAvailable",
        "dagValid",
        "openspecValid",
        "conflictErrors",
        "conflictWarnings",
        "reconcileGateBlocked",
        "diagnostics",
        "conflicts",
      ].sort(),
    );
    expect(payload.ok).toBe(true);
    expect(payload.forgeAvailable).toBe(true);
    expect(payload.dagValid).toBe(true);
    expect(payload.openspecValid).toBe(true);
    expect(payload.conflictErrors).toBe(0);
    expect(payload.conflictWarnings).toBe(0);
    expect(payload.reconcileGateBlocked).toEqual([]);
    expect(payload.diagnostics).toEqual([]);
    expect(payload.conflicts).toEqual({
      findings: [],
      hasErrors: false,
      reconcileReasonsByChange: {},
    });

    const human = await runCaptured(["check", "--ci"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("Check: PASS (ci)");
    expect(human.stdout).toContain("DAG: pass");
    expect(human.stdout).toContain("OpenSpec: pass");
    expect(human.stdout).toContain("Conflicts: 0 errors, 0 warnings");
    expect(human.stdout).toContain("Reconcile gate: pass");
  });

  it("exits 1 when openspec validate reports invalid items", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_FAIL });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.dagValid).toBe(true);
    expect(payload.openspecValid).toBe(false);
    expect(payload.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "OPENSPEC_VALIDATION_FAILED",
        severity: "error",
        message: expect.stringContaining("Missing design.md section"),
      }),
    );

    const human = await runCaptured(["check"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(1);
    expect(human.stdout).toContain("Check: FAIL");
    expect(human.stdout).toContain("OpenSpec: fail");
    expect(human.stdout).toContain("OPENSPEC_VALIDATION_FAILED");
  });

  it("reports OPENSPEC_CLI_MISSING diagnostic when openspec cannot be spawned", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({
      openspec: {
        stdout: "",
        stderr: "spawn openspec ENOENT",
        exitCode: 127,
      },
    });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.openspecValid).toBe(false);
    expect(payload.diagnostics).toHaveLength(1);
    expect(payload.diagnostics[0]).toMatchObject({
      code: "OPENSPEC_CLI_MISSING",
      severity: "error",
    });
    expect(payload.diagnostics[0]!.message).toContain("openspec");

    // Also treat a missing-binary message from a non-127 exit as missing CLI.
    const runner2 = createTestRunner({
      openspec: {
        stdout: "",
        stderr: "Error: spawn openspec ENOENT",
        exitCode: 1,
      },
    });
    const result2 = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner: runner2,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(result2.exitCode).toBe(1);
    expect(result2.json<CheckPayload>().diagnostics[0]!.code).toBe(
      "OPENSPEC_CLI_MISSING",
    );
  });

  it("fails on error-severity conflict findings", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "one-change",
      specs: {
        "cap-shared": "## ADDED Requirements\n\n### Requirement: Shared thing\n",
      },
    });
    addMainChange(repo.cwd, {
      change: "two-change",
      specs: {
        "cap-shared":
          "## MODIFIED Requirements\n\n### Requirement: Shared thing\n",
      },
    });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.dagValid).toBe(true);
    expect(payload.openspecValid).toBe(true);
    expect(payload.conflictErrors).toBe(1);
    expect(payload.conflictWarnings).toBe(1);
    expect(payload.conflicts.hasErrors).toBe(true);
    expect(payload.conflicts.findings.map((f) => f.kind).sort()).toEqual([
      "capability-co-edit",
      "delta-requirement-collision",
    ]);
  });

  it("fails on invalid DAG diagnostics", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "broken-change",
      dependsOn: [{ change: "ghost-change", mode: "hard" }],
    });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.dagValid).toBe(false);
    expect(payload.diagnostics).toContainEqual(
      expect.objectContaining({ code: "DANGLING_DEPENDENCY", severity: "error" }),
    );
  });

  it("blocks non-draft Impl PRs in needs_reconcile state (contract gate)", async () => {
    const repo = committedRepo();
    const archivedDesign =
      "## Context\n\nArchived upstream.\n\n## Interface Contracts\n\n```ts\nexport type Alpha = string;\n```\n";
    writeChange(repo.cwd, {
      change: "alpha-upstream",
      archivedDate: "2026-12-26",
      design: archivedDesign,
    });
    addMainChange(repo.cwd, {
      change: "beta-consumer",
      dependsOn: [
        { change: "alpha-upstream", mode: "contract", reason: "uses alpha" },
      ],
    });
    // Re-commit archived change (writeChange was done before addMainChange).
    pushMain(repo.cwd);

    const implPr = makePr({
      number: 30,
      headBranch: "sdo/impl/beta-consumer",
      isDraft: false,
      author: "bob",
      headSha: "impl-head-30",
      body: sdoTrailerBody({ change: "beta-consumer", phase: "impl" }),
    });
    const adapter = new MockForgeAdapter({
      pullRequests: [implPr],
      files: prFilesAtHead(repo.cwd, "beta-consumer", "impl-head-30"),
      readFile: (_ref, filePath) =>
        filePath.includes("/archive/") ? "archived content" : undefined,
    });
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.reconcileGateBlocked).toEqual(["beta-consumer"]);
    expect(payload.conflictErrors).toBe(1);
    expect(payload.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "RECONCILE_GATE_BLOCKED",
        severity: "error",
        change: "beta-consumer",
      }),
    );
    expect(
      payload.diagnostics.some(
        (diagnostic) => diagnostic.code === "RECONCILE_GATE_BLOCKED",
      ),
    ).toBe(true);

    // Targeting the blocked change reports it; targeting an unrelated change does not.
    const targeted = await runCaptured(
      ["check", "beta-consumer", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        runner,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(targeted.exitCode).toBe(1);
    expect(targeted.json<CheckPayload>().reconcileGateBlocked).toEqual([
      "beta-consumer",
    ]);

    const human = await runCaptured(["check"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(1);
    expect(human.stdout).toContain("Reconcile gate: blocked (beta-consumer)");
    expect(human.stdout).toContain("RECONCILE_GATE_BLOCKED [beta-consumer]");
  });

  it("does not gate a draft Impl PR in needs_reconcile state", async () => {
    const repo = committedRepo();
    writeChange(repo.cwd, {
      change: "alpha-upstream",
      archivedDate: "2026-12-26",
      design:
        "## Context\n\nArchived upstream.\n\n## Interface Contracts\n\n```ts\nexport type Alpha = string;\n```\n",
    });
    addMainChange(repo.cwd, {
      change: "beta-consumer",
      dependsOn: [
        { change: "alpha-upstream", mode: "contract", reason: "uses alpha" },
      ],
    });
    pushMain(repo.cwd);
    const adapter = new MockForgeAdapter({
      pullRequests: [
        makePr({
          number: 31,
          headBranch: "sdo/impl/beta-consumer",
          isDraft: true,
          author: "bob",
          headSha: "impl-head-31",
          body: sdoTrailerBody({ change: "beta-consumer", phase: "impl" }),
        }),
      ],
      files: prFilesAtHead(repo.cwd, "beta-consumer", "impl-head-31"),
      readFile: (_ref, filePath) =>
        filePath.includes("/archive/") ? "archived content" : undefined,
    });
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    // Draft PR: reconcile gate does not block, but drift error finding still fails check.
    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    const payload = json.json<CheckPayload>();
    expect(payload.reconcileGateBlocked).toEqual([]);
    expect(payload.ok).toBe(false);
    expect(payload.conflictErrors).toBe(1);
  });

  it("falls back offline cleanly and keeps stdout pure JSON", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--ci", "--offline", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(0);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(true);
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.offlineReason).toBeDefined();
    expect(json.stderr).toContain("Offline:");

    const human = await runCaptured(["check", "--ci", "--offline"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("Offline:");
    expect(human.stdout).toContain("Forge: offline");
    expect(human.stdout).toContain("Check: PASS (ci)");
  });

  it("fails closed in online --ci mode when forge degrades offline without explicit --offline", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const offlineAdapter = new MockForgeAdapter({ availability: "offline" });
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--ci", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: async () => ({
        adapter: offlineAdapter,
        offlineReason: "gh auth missing",
      }),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "FORGE_UNAVAILABLE_IN_CI",
        severity: "error",
      }),
    );

    // Explicit --offline in --ci mode remains allowed (e.g. push to main).
    const explicitOffline = await runCaptured(
      ["check", "--ci", "--offline", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        runner,
        adapterFactory: async () => ({
          adapter: offlineAdapter,
          offlineReason: "explicit offline",
        }),
      },
    );
    expect(explicitOffline.exitCode).toBe(0);
    expect(explicitOffline.json<CheckPayload>().ok).toBe(true);
  });

  it("treats an invalid JSON item even on exit 0 as a failure", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({
      openspec: {
        stdout: JSON.stringify({
          items: [{ id: "alpha-ready", type: "change", valid: false, issues: ["bad"] }],
        }),
        stderr: "",
        exitCode: 0,
      },
    });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.openspecValid).toBe(false);
    expect(payload.ok).toBe(false);
  });

  it("fails on malformed inline task metadata in an active change's tasks.md", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "broken-meta",
      tasks: [
        "## 1. Work",
        "",
        "- [ ] 1.1 Broken <!-- sdo: { owns: [ unclosed -->",
        "",
      ].join("\n"),
    });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "INVALID_TASK_METADATA",
        severity: "error",
        change: "broken-meta",
      }),
    );
  });

  it("fails on cyclic task dependencies", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "cyclic-tasks",
      tasks: [
        "## 1. Work",
        "",
        '- [ ] 1.1 First <!-- sdo: { owns: ["packages/a/**"], depends_on: ["1.2"] } -->',
        '- [ ] 1.2 Second <!-- sdo: { owns: ["packages/b/**"], depends_on: ["1.1"] } -->',
        "",
      ].join("\n"),
    });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "TASK_CYCLE",
        severity: "error",
        change: "cyclic-tasks",
      }),
    );
  });

  it("fails on dangling task dependencies", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "dangling-task",
      tasks: [
        "## 1. Work",
        "",
        '- [ ] 1.1 Orphan dependency <!-- sdo: { owns: ["packages/a.ts"], depends_on: ["9.9"] } -->',
        "",
      ].join("\n"),
    });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "DANGLING_TASK_DEPENDENCY",
        severity: "error",
        change: "dangling-task",
      }),
    );
  });

  it("fails on manager-exclusive owns paths in a task", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "manager-owned",
      tasks: [
        "## 1. Work",
        "",
        '- [ ] 1.1 Edit tasks.md <!-- sdo: { owns: ["openspec/changes/manager-owned/tasks.md"] } -->',
        "",
      ].join("\n"),
    });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "manager-owned", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "MANAGER_EXCLUSIVE_PATH",
        severity: "error",
        change: "manager-owned",
      }),
    );
  });

  it("catches invalid uncommitted local tasks.md edits", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "local-edit" });
    writeRepoFiles(repo.cwd, {
      "openspec/changes/local-edit/tasks.md": [
        "## 1. Work",
        "",
        '- [ ] 1.1 Bad <!-- sdo: { owns: ["packages/a.ts"], depends_on: ["9.9"] } -->',
        "",
      ].join("\n"),
    });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "local-edit", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "DANGLING_TASK_DEPENDENCY",
        severity: "error",
        change: "local-edit",
      }),
    );
  });

  it("warns on task owns overlapping another active change's shared_surfaces without blocking", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "task-owner",
      tasks: [
        "## 1. Work",
        "",
        '- [ ] 1.1 Touch core <!-- sdo: { owns: ["packages/core/src/**"] } -->',
        "",
      ].join("\n"),
    });
    addMainChange(repo.cwd, {
      change: "surface-peer",
      sharedSurfaces: ["packages/core/src/index.ts"],
    });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(0);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(true);
    const overlaps = payload.diagnostics.filter(
      (diagnostic) => diagnostic.code === "TASK_SHARED_SURFACE_OVERLAP",
    );
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0]).toMatchObject({
      code: "TASK_SHARED_SURFACE_OVERLAP",
      severity: "warning",
      change: "task-owner",
    });
    expect(overlaps[0]!.message).toContain("surface-peer");
    expect(overlaps[0]!.message).toContain("packages/core/src/index.ts");

    const human = await runCaptured(["check"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("Check: PASS");
    expect(human.stdout).toContain("TASK_SHARED_SURFACE_OVERLAP");
  });

  it("ignores unannotated tasks.md files and exits 0", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "plain-tasks",
      tasks: [
        "## 1. Work",
        "",
        "- [ ] 1.1 Do first thing",
        "- [x] 1.2 Do second thing",
        "",
      ].join("\n"),
    });
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(0);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(true);
    expect(payload.diagnostics).toEqual([]);
  });

  it("does not validate tasks.md in archived changes", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "active-ok" });
    writeChange(repo.cwd, {
      change: "old-archived",
      archivedDate: "2026-12-26",
      tasks: [
        "## 1. Work",
        "",
        "- [ ] 1.1 Broken <!-- sdo: { owns: [ unclosed -->",
        "",
      ].join("\n"),
    });
    pushMain(repo.cwd);
    const adapter = new MockForgeAdapter();
    const runner = createTestRunner({ openspec: OPENSPEC_OK });

    const json = await runCaptured(["check", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(0);
    const payload = json.json<CheckPayload>();
    expect(payload.ok).toBe(true);
    expect(payload.diagnostics).toEqual([]);
  });
});
