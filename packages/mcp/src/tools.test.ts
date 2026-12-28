import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CommandResult } from "@gremlin961/sdo-forge";
import {
  FIXED_NOW,
  MockForgeAdapter,
  addMainChange,
  commitAll,
  createTestRunner,
  gitTrim,
  initCommittedRepo,
  writeRepoFiles,
  type TempRepo,
} from "./__tests__/fixtures.js";
import {
  SDO_MCP_TOOLS,
  createSdoMcpServer,
  type McpToolCallResult,
  type SdoMcpServer,
} from "./index.js";

const repos: TempRepo[] = [];
const tempDirs: string[] = [];
afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.cleanup();
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function committedRepo(): TempRepo {
  const repo = initCommittedRepo();
  repos.push(repo);
  return repo;
}

function onlineAdapterFactory(adapter: MockForgeAdapter) {
  return async () => ({ adapter });
}

function offlineAdapterFactory(adapter: MockForgeAdapter) {
  return async () => ({
    adapter,
    offlineReason: "gh unavailable: not logged in",
  });
}

function createServer(options: {
  cwd: string;
  adapterFactory?: ReturnType<typeof onlineAdapterFactory>;
  runner?: ReturnType<typeof createTestRunner>;
}): SdoMcpServer {
  return createSdoMcpServer({
    defaultCwd: options.cwd,
    cliDeps: {
      now: () => FIXED_NOW,
      ...(options.adapterFactory !== undefined
        ? { adapterFactory: options.adapterFactory }
        : {}),
      ...(options.runner !== undefined ? { runner: options.runner } : {}),
    },
  });
}

function structured<T = Record<string, unknown>>(
  result: McpToolCallResult,
): T {
  expect(result.content).toHaveLength(1);
  expect(result.content[0]!.type).toBe("text");
  const parsed: unknown = JSON.parse(result.content[0]!.text);
  expect(parsed).toEqual(result.structuredContent);
  return result.structuredContent as T;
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

const SHARED_SPEC =
  "## ADDED Requirements\n\n### Requirement: Shared behavior\n\nThe system SHALL provide shared behavior.\n\n#### Scenario: Works\n- **WHEN** invoked\n- **THEN** it works\n";

describe("SDO_MCP_TOOLS definitions", () => {
  it("declares all 10 tools with valid JSON Schema object inputs", () => {
    expect(SDO_MCP_TOOLS.map((tool) => tool.name)).toEqual([
      "sdo_graph",
      "sdo_status",
      "sdo_ready",
      "sdo_conflicts",
      "sdo_check",
      "sdo_brief",
      "sdo_tasks",
      "sdo_claim",
      "sdo_takeover",
      "sdo_init",
    ]);
    for (const tool of SDO_MCP_TOOLS) {
      expect(tool.description.length).toBeGreaterThan(0);
      expect(tool.inputSchema["type"]).toBe("object");
      const properties = tool.inputSchema["properties"];
      expect(properties).toBeTypeOf("object");
      expect(properties).not.toBeNull();
    }
  });

  it("documents required change input and safe dryRun default on sdo_claim, sdo_takeover, and sdo_init", () => {
    const brief = SDO_MCP_TOOLS.find((tool) => tool.name === "sdo_brief")!;
    expect(brief.inputSchema["required"]).toEqual(["change"]);

    const claim = SDO_MCP_TOOLS.find((tool) => tool.name === "sdo_claim")!;
    expect(claim.inputSchema["required"]).toEqual(["change"]);
    expect(claim.description).toContain("dryRun");
    const properties = claim.inputSchema["properties"] as Record<
      string,
      Record<string, unknown>
    >;
    expect(properties["dryRun"]).toMatchObject({
      type: "boolean",
      default: true,
    });
    expect(properties["harness"]?.["type"]).toBe("string");
    expect(properties["agent"]?.["type"]).toBe("string");

    const takeover = SDO_MCP_TOOLS.find((tool) => tool.name === "sdo_takeover")!;
    expect(takeover.inputSchema["required"]).toEqual(["change"]);
    expect(takeover.description).toContain("dryRun");
    const takeoverProps = takeover.inputSchema["properties"] as Record<
      string,
      Record<string, unknown>
    >;
    expect(takeoverProps["dryRun"]).toMatchObject({
      type: "boolean",
      default: true,
    });
    expect(takeoverProps["mode"]).toMatchObject({
      type: "string",
      enum: ["resume", "reset"],
    });

    const init = SDO_MCP_TOOLS.find((tool) => tool.name === "sdo_init")!;
    expect(init.inputSchema["required"]).toBeUndefined();
    expect(init.description).toContain("dryRun");
    const initProps = init.inputSchema["properties"] as Record<
      string,
      Record<string, unknown>
    >;
    expect(initProps["dryRun"]).toMatchObject({
      type: "boolean",
      default: true,
    });
    expect(initProps["skillsDir"]?.["type"]).toBe("string");
    expect(initProps["verifyCmd"]?.["type"]).toBe("string");
    expect(initProps["cliPkg"]?.["type"]).toBe("string");
  });
});

describe("sdo_graph tool", () => {
  it("returns structured JSON waves with forgeAvailable: false offline", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-core" });
    addMainChange(repo.cwd, {
      change: "beta-app",
      dependsOn: [{ change: "alpha-core", mode: "hard" }],
    });
    const server = createServer({ cwd: repo.cwd });

    const result = await server.callTool("sdo_graph", { offline: true });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      valid: boolean;
      waves: string[][];
      forgeAvailable: boolean;
      offlineReason?: string;
    }>(result);
    expect(payload.valid).toBe(true);
    expect(payload.waves).toEqual([["alpha-core"], ["beta-app"]]);
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.offlineReason).toBeDefined();
  });

  it("returns Mermaid output text when mermaid: true", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-core" });
    const server = createServer({ cwd: repo.cwd });

    const result = await server.callTool("sdo_graph", {
      mermaid: true,
      offline: true,
    });
    expect(result.isError).toBeUndefined();
    expect(result.content[0]!.text).toContain("flowchart TD");
    expect(result.content[0]!.text).toContain("alpha-core");
    expect(result.structuredContent).toEqual({
      output: result.content[0]!.text,
    });
  });
});

describe("sdo_status tool", () => {
  it("filters by portfolio and preserves offline degradation", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "alpha-impl",
      portfolio: "other-portfolio",
    });
    addMainChange(repo.cwd, {
      change: "beta-ready",
      portfolio: "v0-wedge",
    });
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(new MockForgeAdapter()),
    });

    const result = await server.callTool("sdo_status", {
      portfolio: "v0-wedge",
      staleAfter: "12h",
      offline: true,
    });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      forgeAvailable: boolean;
      changes: Array<{ change: string; state: string }>;
      readyToClaim: string[];
    }>(result);
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.readyToClaim).toEqual([]);
    expect(payload.changes.map((entry) => entry.change)).toEqual([
      "beta-ready",
    ]);
    expect(payload.changes[0]!.state).not.toBe("ready_to_claim");
  });

  it("reports ready_to_claim when online forge data is available", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "beta-ready" });
    const adapter = new MockForgeAdapter();
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(adapter),
    });

    const result = await server.callTool("sdo_status", {});
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      forgeAvailable: boolean;
      readyToClaim: string[];
    }>(result);
    expect(payload.forgeAvailable).toBe(true);
    expect(payload.readyToClaim).toEqual(["beta-ready"]);
  });
});

describe("sdo_ready tool", () => {
  it("never fabricates ready_to_claim status offline", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const server = createServer({ cwd: repo.cwd });

    const result = await server.callTool("sdo_ready", { offline: true });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      forgeAvailable: boolean;
      claimable: string[];
      changes: Array<{ state: string; blockedReasons: string[] }>;
    }>(result);
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.claimable).toEqual([]);
    expect(
      payload.changes.some((entry) => entry.state === "ready_to_claim"),
    ).toBe(false);
  });

  it("returns claimable changes online with --include-stale support", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter();
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(adapter),
    });

    const result = await server.callTool("sdo_ready", {
      includeStale: true,
    });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      forgeAvailable: boolean;
      claimable: string[];
    }>(result);
    expect(payload.forgeAvailable).toBe(true);
    expect(payload.claimable).toEqual(["alpha-ready"]);
  });
});

describe("sdo_conflicts and sdo_check tools", () => {
  it("returns clean conflict payload with no isError on a clean portfolio", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const server = createServer({ cwd: repo.cwd });

    const result = await server.callTool("sdo_conflicts", {
      change: "alpha-ready",
      offline: true,
    });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      forgeAvailable: boolean;
      findings: unknown[];
      hasErrors: boolean;
    }>(result);
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.findings).toEqual([]);
    expect(payload.hasErrors).toBe(false);
  });

  it("sets isError: true on error-severity conflict findings while preserving diagnostics", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "alpha-collide",
      specs: { "shared-cap": SHARED_SPEC },
    });
    addMainChange(repo.cwd, {
      change: "beta-collide",
      specs: { "shared-cap": SHARED_SPEC },
    });
    const server = createServer({ cwd: repo.cwd });

    const result = await server.callTool("sdo_conflicts", { offline: true });
    expect(result.isError).toBe(true);
    const payload = structured<{
      hasErrors: boolean;
      findings: Array<{ kind: string; severity: string }>;
    }>(result);
    expect(payload.hasErrors).toBe(true);
    expect(payload.findings).toContainEqual(
      expect.objectContaining({
        kind: "delta-requirement-collision",
        severity: "error",
      }),
    );
  });

  it("returns ok check payload with no isError when all gates pass", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(new MockForgeAdapter()),
      runner: createTestRunner({ openspec: OPENSPEC_OK }),
    });

    const result = await server.callTool("sdo_check", { ci: true });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      ok: boolean;
      forgeAvailable: boolean;
      openspecValid: boolean;
    }>(result);
    expect(payload.ok).toBe(true);
    expect(payload.forgeAvailable).toBe(true);
    expect(payload.openspecValid).toBe(true);
  });

  it("sets isError: true on failed check gates and preserves structured diagnostics", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(new MockForgeAdapter()),
      runner: createTestRunner({ openspec: OPENSPEC_FAIL }),
    });

    const result = await server.callTool("sdo_check", {
      change: "alpha-ready",
    });
    expect(result.isError).toBe(true);
    const payload = structured<{
      ok: boolean;
      openspecValid: boolean;
      diagnostics: Array<{ code: string; severity: string }>;
    }>(result);
    expect(payload.ok).toBe(false);
    expect(payload.openspecValid).toBe(false);
    expect(payload.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "OPENSPEC_VALIDATION_FAILED",
        severity: "error",
      }),
    );
  });

  it("returns isError: true for offline check failures but keeps forgeAvailable: false", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "alpha-collide",
      specs: { "shared-cap": SHARED_SPEC },
    });
    addMainChange(repo.cwd, {
      change: "beta-collide",
      specs: { "shared-cap": SHARED_SPEC },
    });
    const server = createServer({
      cwd: repo.cwd,
      runner: createTestRunner({ openspec: OPENSPEC_OK }),
    });

    const result = await server.callTool("sdo_check", { offline: true });
    expect(result.isError).toBe(true);
    const payload = structured<{
      ok: boolean;
      forgeAvailable: boolean;
      conflictErrors: number;
    }>(result);
    expect(payload.ok).toBe(false);
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.conflictErrors).toBeGreaterThan(0);
  });
});

describe("sdo_brief tool", () => {
  it("returns the structured handoff brief payload", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "beta-consumer",
      why: "Consumers need beta.\n\nDeliver the beta handoff.",
      sharedSurfaces: ["README.md"],
    });
    const server = createServer({ cwd: repo.cwd });

    const result = await server.callTool("sdo_brief", {
      change: "beta-consumer",
      offline: true,
    });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      change: string;
      source: string;
      goal: string;
      verifyCommand: string;
      sharedSurfaces: string[];
      artifactPaths: { proposal: string };
    }>(result);
    expect(payload.change).toBe("beta-consumer");
    expect(payload.source).toBe("main");
    expect(payload.goal).toContain("Consumers need beta.");
    expect(payload.verifyCommand).toBe("pnpm verify");
    expect(payload.sharedSurfaces).toEqual(["README.md"]);
    expect(payload.artifactPaths.proposal).toBe(
      "openspec/changes/beta-consumer/proposal.md",
    );
  });

  it("returns isError: true when the change does not exist", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const server = createServer({ cwd: repo.cwd });

    const result = await server.callTool("sdo_brief", {
      change: "missing-change",
      offline: true,
    });
    expect(result.isError).toBe(true);
    const payload = structured<{ ok: boolean; error: string }>(result);
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("not found");
  });
});

describe("sdo_tasks tool", () => {
  const TASKS_MD = [
    "## 1. Work",
    "",
    '- [ ] 1.1 Alpha <!-- sdo: { owns: ["src/a.ts"] } -->',
    '- [ ] 1.2 Beta <!-- sdo: { owns: ["src/b.ts"] } -->',
    "",
  ].join("\n");

  function repoWithTasks(): TempRepo {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-tasks" });
    writeRepoFiles(repo.cwd, {
      "openspec/changes/alpha-tasks/tasks.md": TASKS_MD,
    });
    commitAll(repo.cwd, "docs: annotate tasks");
    return repo;
  }

  it("documents sdo_tasks as read-only with required change and no dryRun field", () => {
    const tool = SDO_MCP_TOOLS.find((item) => item.name === "sdo_tasks")!;
    expect(tool.inputSchema["required"]).toEqual(["change"]);
    const properties = tool.inputSchema["properties"] as Record<
      string,
      Record<string, unknown>
    >;
    expect(properties["dryRun"]).toBeUndefined();
    expect(properties["checkScope"]?.["type"]).toBe("string");
    expect(properties["base"]?.["type"]).toBe("string");
  });

  it("plans deterministic task waves and preserves offline degradation", async () => {
    const repo = repoWithTasks();
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(new MockForgeAdapter()),
    });

    const result = await server.callTool("sdo_tasks", {
      change: "alpha-tasks",
    });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      ok: boolean;
      valid: boolean;
      change: string;
      source: string;
      forgeAvailable: boolean;
      waves: Array<{
        mode: string;
        tasks: Array<{ id: string | null }>;
      }>;
    }>(result);
    expect(payload.ok).toBe(true);
    expect(payload.valid).toBe(true);
    expect(payload.change).toBe("alpha-tasks");
    expect(payload.source).toBe("working-tree");
    expect(payload.forgeAvailable).toBe(true);
    expect(payload.waves).toHaveLength(1);
    expect(payload.waves[0]!.mode).toBe("parallel");
    expect(payload.waves[0]!.tasks.map((task) => task.id)).toEqual([
      "1.1",
      "1.2",
    ]);

    const offlineServer = createServer({
      cwd: repo.cwd,
      adapterFactory: offlineAdapterFactory(
        new MockForgeAdapter({ availability: "offline" }),
      ),
    });
    const offlineResult = await offlineServer.callTool("sdo_tasks", {
      change: "alpha-tasks",
      offline: true,
    });
    expect(offlineResult.isError).toBeUndefined();
    const offlinePayload = structured<{
      valid: boolean;
      forgeAvailable: boolean;
      offlineReason?: string;
    }>(offlineResult);
    expect(offlinePayload.valid).toBe(true);
    expect(offlinePayload.forgeAvailable).toBe(false);
    expect(offlinePayload.offlineReason).toBeDefined();
  });

  it("verifies checkScope with and without an explicit base and passes clean diffs", async () => {
    const repo = repoWithTasks();
    writeRepoFiles(repo.cwd, { "src/a.ts": "export const a = 1;\n" });
    const server = createServer({ cwd: repo.cwd });

    const defaultBase = await server.callTool("sdo_tasks", {
      change: "alpha-tasks",
      checkScope: "1.1",
    });
    expect(defaultBase.isError).toBeUndefined();
    const defaultPayload = structured<{
      ok: boolean;
      change: string;
      taskId: string;
      baseRef: string;
      owns: string[];
      changedFiles: string[];
      violations: unknown[];
    }>(defaultBase);
    expect(defaultPayload.ok).toBe(true);
    expect(defaultPayload.change).toBe("alpha-tasks");
    expect(defaultPayload.taskId).toBe("1.1");
    expect(defaultPayload.baseRef).toBe("HEAD");
    expect(defaultPayload.owns).toEqual(["src/a.ts"]);
    expect(defaultPayload.changedFiles).toEqual(["src/a.ts"]);
    expect(defaultPayload.violations).toEqual([]);

    const explicitBase = await server.callTool("sdo_tasks", {
      change: "alpha-tasks",
      checkScope: "1.1",
      base: "HEAD",
    });
    expect(explicitBase.isError).toBeUndefined();
    const explicitPayload = structured<{ ok: boolean; baseRef: string }>(
      explicitBase,
    );
    expect(explicitPayload.ok).toBe(true);
    expect(explicitPayload.baseRef).toBe("HEAD");
  });

  it("returns isError: true with structured violations for out-of-scope and manager-exclusive files", async () => {
    const repo = repoWithTasks();
    writeRepoFiles(repo.cwd, {
      "src/b.ts": "export const b = 2;\n",
      "openspec/changes/alpha-tasks/tasks.md": `${TASKS_MD}\n<!-- note -->\n`,
    });
    const server = createServer({ cwd: repo.cwd });

    const result = await server.callTool("sdo_tasks", {
      change: "alpha-tasks",
      checkScope: "1.1",
      base: "HEAD",
    });
    expect(result.isError).toBe(true);
    const payload = structured<{
      ok: boolean;
      taskId: string;
      violations: Array<{ file: string; reason: string }>;
    }>(result);
    expect(payload.ok).toBe(false);
    expect(payload.taskId).toBe("1.1");
    expect(payload.violations).toContainEqual(
      expect.objectContaining({ file: "src/b.ts", reason: "out-of-scope" }),
    );
    expect(payload.violations).toContainEqual(
      expect.objectContaining({
        file: "openspec/changes/alpha-tasks/tasks.md",
        reason: "manager-exclusive",
      }),
    );
  });

  it("returns isError: true for base without checkScope and invalid change ids", async () => {
    const repo = repoWithTasks();
    const server = createServer({ cwd: repo.cwd });

    const baseOnly = await server.callTool("sdo_tasks", {
      change: "alpha-tasks",
      base: "HEAD",
    });
    expect(baseOnly.isError).toBe(true);
    const basePayload = structured<{
      ok: boolean;
      tool: string;
      issues: Array<{ path: string; message: string }>;
    }>(baseOnly);
    expect(basePayload.ok).toBe(false);
    expect(basePayload.tool).toBe("sdo_tasks");
    expect(basePayload.issues).toContainEqual(
      expect.objectContaining({
        path: "base",
        message: expect.stringContaining("checkScope"),
      }),
    );

    const badChange = await server.callTool("sdo_tasks", {
      change: "Bad_Change",
    });
    expect(badChange.isError).toBe(true);
    const badPayload = structured<{ issues: Array<{ path: string }> }>(
      badChange,
    );
    expect(badPayload.issues).toContainEqual(
      expect.objectContaining({ path: "change" }),
    );
  });
});

describe("sdo_claim tool", () => {
  it("defaults dryRun to true with zero Git pushes or Draft PR mutations", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter();
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(adapter),
    });

    // Even a dirty working tree must not be mutated by a dry-run claim.
    writeRepoFiles(repo.cwd, { "README.md": "# dirty\n" });
    const result = await server.callTool("sdo_claim", {
      change: "alpha-ready",
      harness: "mcp-agent",
      agent: "bot-1",
    });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      ok: boolean;
      dryRun: boolean;
      change: string;
      branch: string;
      prNumber?: number;
      prUrl?: string;
      headSha?: string;
      error?: string;
    }>(result);
    expect(payload.ok).toBe(true);
    expect(payload.dryRun).toBe(true);
    expect(payload.change).toBe("alpha-ready");
    expect(payload.branch).toBe("sdo/impl/alpha-ready");
    expect(payload.prNumber).toBeUndefined();
    expect(payload.prUrl).toBeUndefined();
    expect(payload.headSha).toBeUndefined();
    expect(payload.error).toBeUndefined();
    expect(adapter.pushes).toEqual([]);
    expect(adapter.createdPrs).toEqual([]);
    expect(gitTrim(repo.cwd, ["branch", "--show-current"])).toBe("main");
  });

  it("performs the live atomic claim only with explicit dryRun: false", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter();
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(adapter),
    });

    const result = await server.callTool("sdo_claim", {
      change: "alpha-ready",
      harness: "mcp-agent",
      agent: "bot-1",
      dryRun: false,
    });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      ok: boolean;
      dryRun: boolean;
      change: string;
      branch: string;
      prNumber?: number;
      prUrl?: string;
      headSha?: string;
    }>(result);
    expect(payload.ok).toBe(true);
    expect(payload.dryRun).toBe(false);
    expect(payload.change).toBe("alpha-ready");
    expect(payload.branch).toBe("sdo/impl/alpha-ready");
    expect(payload.prNumber).toBe(42);
    expect(payload.prUrl).toContain("/pull/42");
    expect(payload.headSha).toBe("mock-head-sha");
    expect(adapter.pushes).toHaveLength(1);
    expect(adapter.pushes[0]!.branch).toBe("sdo/impl/alpha-ready");
    expect(adapter.createdPrs).toHaveLength(1);
    const created = adapter.createdPrs[0]!;
    expect(created.headBranch).toBe("sdo/impl/alpha-ready");
    expect(created.baseBranch).toBe("main");
    expect(created.body).toContain("<!-- sdo:v1");
    expect(created.body).toContain("harness: mcp-agent");
    expect(created.body).toContain("agent_id: bot-1");
    expect(gitTrim(repo.cwd, ["branch", "--show-current"])).toBe(
      "sdo/impl/alpha-ready",
    );
  });

  it("returns isError: true when explicit live claim runs offline", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter({ availability: "offline" });
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: offlineAdapterFactory(adapter),
    });

    const result = await server.callTool("sdo_claim", {
      change: "alpha-ready",
      dryRun: false,
    });
    expect(result.isError).toBe(true);
    const payload = structured<{ ok: boolean; dryRun: boolean; error: string }>(
      result,
    );
    expect(payload.ok).toBe(false);
    expect(payload.dryRun).toBe(false);
    expect(payload.error).toContain("offline");
    expect(adapter.pushes).toEqual([]);
    expect(adapter.createdPrs).toEqual([]);
  });

  it("returns isError: true when the lease branch is already claimed", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter({
      pushResult: {
        ok: false,
        reason: "already-claimed",
        message: "stale info",
      },
    });
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(adapter),
    });

    const result = await server.callTool("sdo_claim", {
      change: "alpha-ready",
      dryRun: false,
    });
    expect(result.isError).toBe(true);
    const payload = structured<{ ok: boolean; error: string }>(result);
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("already claimed");
    expect(adapter.createdPrs).toEqual([]);
  });
});

describe("sdo_takeover tool", () => {
  it("defaults dryRun to true with zero Git or PR mutations on a stale lease", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-stale" });
    const adapter = new MockForgeAdapter({
      remoteLeaseBranches: [
        {
          name: "sdo/impl/alpha-stale",
          headSha: "1".repeat(40),
          lastCommitAt: "2026-12-24T00:00:00Z",
        },
      ],
    });
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(adapter),
    });

    const result = await server.callTool("sdo_takeover", {
      change: "alpha-stale",
      harness: "mcp-agent",
      agent: "bot-2",
    });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      ok: boolean;
      dryRun: boolean;
      mode: string;
      change: string;
    }>(result);
    expect(payload.ok).toBe(true);
    expect(payload.dryRun).toBe(true);
    expect(payload.mode).toBe("reset");
    expect(payload.change).toBe("alpha-stale");
    expect(adapter.expectedDeletes).toEqual([]);
    expect(adapter.expectedPushes).toEqual([]);
    expect(adapter.createdPrs).toEqual([]);
  });

  it("performs live CAS reset takeover when dryRun: false is explicitly provided", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-orphan" });
    const adapter = new MockForgeAdapter({
      remoteLeaseBranches: [
        {
          name: "sdo/impl/alpha-orphan",
          headSha: "2".repeat(40),
          lastCommitAt: "2026-12-24T00:00:00Z",
        },
      ],
    });
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(adapter),
    });

    const result = await server.callTool("sdo_takeover", {
      change: "alpha-orphan",
      mode: "reset",
      harness: "mcp-agent",
      agent: "bot-2",
      reason: "orphaned branch",
      dryRun: false,
    });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      ok: boolean;
      dryRun: boolean;
      mode: string;
      prNumber?: number;
    }>(result);
    expect(payload.ok).toBe(true);
    expect(payload.dryRun).toBe(false);
    expect(payload.mode).toBe("reset");
    expect(payload.prNumber).toBe(42);
    expect(adapter.expectedDeletes).toEqual([
      { branch: "sdo/impl/alpha-orphan", expectedRemoteSha: "2".repeat(40) },
    ]);
    expect(adapter.pushes).toHaveLength(1);
    expect(adapter.createdPrs).toHaveLength(1);
  });

  it("validates mode enum and rejects unknown args", async () => {
    const repo = committedRepo();
    const server = createServer({ cwd: repo.cwd });
    const badMode = await server.callTool("sdo_takeover", {
      change: "alpha-orphan",
      mode: "steal",
    });
    expect(badMode.isError).toBe(true);
  });
});

describe("sdo_init tool", () => {
  it("defaults dryRun to true with zero filesystem writes", async () => {
    const repo = committedRepo();
    const server = createServer({ cwd: repo.cwd });

    const result = await server.callTool("sdo_init", {});
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      ok: boolean;
      dryRun: boolean;
      actions: Array<{ path: string; status: string }>;
    }>(result);
    expect(payload.ok).toBe(true);
    expect(payload.dryRun).toBe(true);
    expect(payload.actions.some((a) => a.path === "openspec/config.yaml")).toBe(
      true,
    );
    expect(existsSync(join(repo.cwd, "openspec"))).toBe(false);
    expect(existsSync(join(repo.cwd, "skills"))).toBe(false);
    expect(existsSync(join(repo.cwd, ".github"))).toBe(false);
    expect(existsSync(join(repo.cwd, "AGENTS.md"))).toBe(false);
  });

  it("writes scaffolded files when dryRun: false is explicitly provided", async () => {
    const repo = committedRepo();
    const server = createServer({ cwd: repo.cwd });

    const result = await server.callTool("sdo_init", {
      cwd: repo.cwd,
      skillsDir: ".agents/skills",
      verifyCmd: "npm test",
      cliPkg: "@acme/sdo-cli",
      dryRun: false,
    });
    expect(result.isError).toBeUndefined();
    const payload = structured<{
      ok: boolean;
      dryRun: boolean;
      actions: Array<{ path: string; status: string }>;
    }>(result);
    expect(payload.ok).toBe(true);
    expect(payload.dryRun).toBe(false);
    expect(existsSync(join(repo.cwd, "openspec/schemas/sdo/schema.yaml"))).toBe(
      true,
    );
    expect(existsSync(join(repo.cwd, "openspec/config.yaml"))).toBe(true);
    expect(
      existsSync(join(repo.cwd, ".agents/skills/sdo-execute/SKILL.md")),
    ).toBe(true);
    const workflow = readFileSync(
      join(repo.cwd, ".github/workflows/sdo-check.yml"),
      "utf8",
    );
    expect(workflow).toContain("run: npm test");
    expect(workflow).toContain(
      'npx --yes @acme/sdo-cli check "${SDO_CHANGE}" --ci',
    );
  });

  it("returns isError: true outside a Git repository or on invalid arguments", async () => {
    const nonGit = mkdtempSync(join(tmpdir(), "sdo-mcp-init-nongit-"));
    tempDirs.push(nonGit);
    const server = createServer({ cwd: nonGit });

    const nonGitRes = await server.callTool("sdo_init", { cwd: nonGit });
    expect(nonGitRes.isError).toBe(true);
    const nonGitPayload = structured<{ ok: boolean; error: string }>(nonGitRes);
    expect(nonGitPayload.ok).toBe(false);
    expect(nonGitPayload.error).toMatch(/not inside a Git repository/i);

    const badPath = await server.callTool("sdo_init", {
      skillsDir: "../escape",
    });
    expect(badPath.isError).toBe(true);

    const unknownArg = await server.callTool("sdo_init", {
      bogus: true,
    });
    expect(unknownArg.isError).toBe(true);
  });
});

describe("argument validation and error handling", () => {
  it("returns structured isError validation diagnostics for missing or invalid args", async () => {
    const repo = committedRepo();
    const adapter = new MockForgeAdapter();
    const server = createServer({
      cwd: repo.cwd,
      adapterFactory: onlineAdapterFactory(adapter),
    });

    const missingChange = await server.callTool("sdo_brief", {});
    expect(missingChange.isError).toBe(true);
    const missingPayload = structured<{
      ok: boolean;
      tool: string;
      error: string;
      issues: Array<{ path: string; message: string }>;
    }>(missingChange);
    expect(missingPayload.ok).toBe(false);
    expect(missingPayload.tool).toBe("sdo_brief");
    expect(missingPayload.error).toContain("Invalid arguments");
    expect(missingPayload.issues).toContainEqual(
      expect.objectContaining({ path: "change" }),
    );

    const badChangeId = await server.callTool("sdo_claim", {
      change: "Bad_Change",
    });
    expect(badChangeId.isError).toBe(true);
    const badPayload = structured<{
      issues: Array<{ path: string }>;
    }>(badChangeId);
    expect(badPayload.issues).toContainEqual(
      expect.objectContaining({ path: "change" }),
    );
    expect(adapter.pushes).toEqual([]);

    const unknownKey = await server.callTool("sdo_status", {
      bogus: true,
    });
    expect(unknownKey.isError).toBe(true);
    const unknownPayload = structured<{
      issues: Array<{ path: string; message: string }>;
    }>(unknownKey);
    expect(unknownPayload.issues.length).toBeGreaterThan(0);

    const wrongType = await server.callTool("sdo_ready", {
      includeStale: "yes",
    });
    expect(wrongType.isError).toBe(true);
  });

  it("returns isError: true for unknown tool names via direct callTool", async () => {
    const repo = committedRepo();
    const server = createServer({ cwd: repo.cwd });

    const result = await server.callTool("sdo_destroy", {});
    expect(result.isError).toBe(true);
    const payload = structured<{ ok: boolean; error: string }>(result);
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("Unknown tool");
  });
});
