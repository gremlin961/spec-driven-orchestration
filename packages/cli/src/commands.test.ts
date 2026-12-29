import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { GitOnlyAdapter, upsertSdoPrTrailer } from "@gremlin961/sdo-forge";
import { resolveCliVersion } from "./index.js";
import {
  FIXED_NOW,
  MockForgeAdapter,
  addMainChange,
  createTestRunner,
  initCommittedRepo,
  makePr,
  prFilesAtHead,
  runCaptured,
  sdoTrailerBody,
  writeChange,
  type TempRepo,
} from "./__tests__/fixtures.js";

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

function onlineAdapter(adapter: MockForgeAdapter) {
  return async () => ({ adapter });
}

describe("sdo graph", () => {
  it("renders topological waves in human output", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-core" });
    addMainChange(repo.cwd, {
      change: "beta-app",
      dependsOn: [{ change: "alpha-core", mode: "hard" }],
    });
    const adapter = new MockForgeAdapter();

    const human = await runCaptured(["graph"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("Wave 0: alpha-core");
    expect(human.stdout).toContain("Wave 1: beta-app");
    expect(human.stdout).toContain("forge: online");

    const json = await runCaptured(["graph", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(0);
    const payload = json.json<{
      valid: boolean;
      waves: string[][];
      forgeAvailable: boolean;
      offlineReason?: string;
      nodes: Array<{ change: string }>;
    }>();
    expect(payload.valid).toBe(true);
    expect(payload.waves).toEqual([["alpha-core"], ["beta-app"]]);
    expect(payload.forgeAvailable).toBe(true);
    expect(payload.offlineReason).toBeUndefined();
    expect(payload.nodes.map((n) => n.change)).toEqual([
      "alpha-core",
      "beta-app",
    ]);
  });

  it("renders Mermaid output", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-core" });
    addMainChange(repo.cwd, {
      change: "beta-app",
      dependsOn: [{ change: "alpha-core", mode: "hard" }],
    });
    const adapter = new MockForgeAdapter();

    const result = await runCaptured(["graph", "--mermaid", "--offline"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("flowchart TD");
    expect(result.stdout).toContain("alpha-core");
    expect(result.stdout).toContain("beta-app");
    expect(result.stdout).toContain("Offline:");
  });

  it("exits 1 when the graph has error diagnostics", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "broken-change",
      dependsOn: [{ change: "ghost-change", mode: "hard" }],
    });
    const adapter = new MockForgeAdapter();

    const json = await runCaptured(["graph", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<{
      valid: boolean;
      diagnostics: Array<{ code: string; severity: string }>;
    }>();
    expect(payload.valid).toBe(false);
    expect(payload.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "DANGLING_DEPENDENCY",
        severity: "error",
      }),
    );

    const human = await runCaptured(["graph"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(1);
    expect(human.stdout).toContain("DANGLING_DEPENDENCY");
  });

  it("reports offline fallback explicitly and keeps JSON stdout pure", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-core" });
    const adapter = new MockForgeAdapter();

    const json = await runCaptured(["graph", "--json", "--offline"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(0);
    const payload = json.json<{
      forgeAvailable: boolean;
      offlineReason?: string;
    }>();
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.offlineReason).toBeDefined();
    expect(json.stderr).toContain("Offline:");

    const human = await runCaptured(["graph", "--offline"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({
        adapter: new GitOnlyAdapter({ cwd: repo.cwd }),
        offlineReason: "gh unavailable: not logged in",
      }),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("Offline: gh unavailable: not logged in");
    expect(human.stdout).toContain("forge: offline");
  });
});

describe("sdo status", () => {
  function setupStatusRepo() {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-impl", portfolio: "other-portfolio" });
    addMainChange(repo.cwd, { change: "beta-ready", portfolio: "v0-wedge" });
    addMainChange(repo.cwd, {
      change: "delta-orphan",
      portfolio: "other-portfolio",
    });
    // gamma-wip lives only in an open Spec PR (not committed on main).
    writeChange(repo.cwd, { change: "gamma-wip", portfolio: "other-portfolio" });

    const implPr = makePr({
      number: 21,
      headBranch: "sdo/impl/alpha-impl",
      isDraft: true,
      author: "bob",
      headSha: "impl-head-21",
      lastCommitAt: "2026-12-26T09:00:00.000Z", // 27h before FIXED_NOW
      checksState: "failing",
      body: sdoTrailerBody({
        change: "alpha-impl",
        phase: "impl",
        harness: "codex",
        agentId: "thread-1",
      }),
    });
    const specPr = makePr({
      number: 31,
      headBranch: "sdo/spec/gamma-wip",
      isDraft: false,
      author: "carol",
      headSha: "spec-head-31",
      lastCommitAt: "2026-12-27T10:00:00.000Z",
      checksState: "passing",
      body: sdoTrailerBody({ change: "gamma-wip", phase: "spec" }),
    });
    const adapter = new MockForgeAdapter({
      pullRequests: [implPr, specPr],
      remoteLeaseBranches: [
        {
          name: "sdo/impl/delta-orphan",
          headSha: "orphan-sha",
          lastCommitAt: "2026-12-27T11:00:00.000Z", // 1h old > 10m orphan grace
        },
      ],
      changedFiles: {
        "31": [
          "openspec/changes/gamma-wip/coordination.yaml",
          "openspec/changes/gamma-wip/design.md",
          "openspec/changes/gamma-wip/specs/gamma-wip/spec.md",
        ],
      },
      files: {
        ...prFilesAtHead(repo.cwd, "alpha-impl", "impl-head-21"),
        ...prFilesAtHead(repo.cwd, "gamma-wip", "spec-head-31"),
      },
    });
    return { repo, adapter };
  }

  it("reports FSM state, lease owner details, health, checks, and blockers", async () => {
    const { repo, adapter } = setupStatusRepo();

    const json = await runCaptured(["status", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(0);
    const payload = json.json<{
      forgeAvailable: boolean;
      changes: Array<{
        change: string;
        state: string;
        checksState: string;
        lease?: {
          owner: string;
          harness?: string;
          agentId?: string;
          health: string;
          branch: string;
        };
        blockedReasons: string[];
        provenance: { source: string; prNumber?: number; author?: string };
      }>;
      readyToClaim: string[];
      staleLeases: Array<{ change: string }>;
      orphanedLeases: Array<{ change: string }>;
    }>();
    expect(payload.forgeAvailable).toBe(true);

    const alpha = payload.changes.find((c) => c.change === "alpha-impl")!;
    expect(alpha.state).toBe("implementing");
    expect(alpha.checksState).toBe("failing");
    expect(alpha.lease).toMatchObject({
      owner: "bob",
      harness: "codex",
      agentId: "thread-1",
      health: "stale",
      branch: "sdo/impl/alpha-impl",
    });

    const beta = payload.changes.find((c) => c.change === "beta-ready")!;
    expect(beta.state).toBe("ready_to_claim");
    expect(beta.checksState).toBe("none");

    const gamma = payload.changes.find((c) => c.change === "gamma-wip")!;
    expect(gamma.state).toBe("spec_in_review");
    expect(gamma.checksState).toBe("passing");
    expect(gamma.provenance).toMatchObject({
      source: "open-spec-pr",
      prNumber: 31,
      author: "carol",
    });

    const delta = payload.changes.find((c) => c.change === "delta-orphan")!;
    expect(delta.state).toBe("spec_merged_blocked");
    expect(delta.blockedReasons).toContain("orphaned-lease");
    expect(delta.lease?.health).toBe("orphaned");

    expect(payload.readyToClaim).toEqual(["beta-ready"]);
    expect(payload.staleLeases.map((l) => l.change)).toEqual(["alpha-impl"]);
    expect(payload.orphanedLeases.map((l) => l.change)).toEqual([
      "delta-orphan",
    ]);
  });

  it("renders human output with owner, harness, agent, health, checks, blockers", async () => {
    const { repo, adapter } = setupStatusRepo();
    const result = await runCaptured(["status"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("- alpha-impl [implementing]");
    expect(result.stdout).toContain("source=main checks=failing");
    expect(result.stdout).toContain(
      "lease=@bob (harness=codex, agent=thread-1) health=stale branch=sdo/impl/alpha-impl",
    );
    expect(result.stdout).toContain("- gamma-wip [spec_in_review]");
    expect(result.stdout).toContain("source=open-spec-pr #31 @carol checks=passing");
    expect(result.stdout).toContain("blocked: orphaned-lease");
  });

  it("filters by --portfolio and honors --stale-after", async () => {
    const { repo, adapter } = setupStatusRepo();
    const filtered = await runCaptured(
      ["status", "--portfolio", "v0-wedge", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(filtered.exitCode).toBe(0);
    const payload = filtered.json<{
      changes: Array<{ change: string }>;
      readyToClaim: string[];
      staleLeases: unknown[];
    }>();
    expect(payload.changes.map((c) => c.change)).toEqual(["beta-ready"]);
    expect(payload.readyToClaim).toEqual(["beta-ready"]);
    expect(payload.staleLeases).toEqual([]);

    const longStale = await runCaptured(
      ["status", "--stale-after", "48h", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(longStale.exitCode).toBe(0);
    const longPayload = longStale.json<{
      staleLeases: unknown[];
      changes: Array<{ change: string; lease?: { health: string } }>;
    }>();
    expect(longPayload.staleLeases).toEqual([]);
    expect(
      longPayload.changes.find((c) => c.change === "alpha-impl")?.lease?.health,
    ).toBe("active");
  });

  it("includes archived changes matching --portfolio in sdo status", async () => {
    const { repo, adapter } = setupStatusRepo();
    addMainChange(repo.cwd, {
      change: "archived-wedge",
      archivedDate: "2026-12-27",
      portfolio: "v0-wedge",
    });
    addMainChange(repo.cwd, {
      change: "archived-other",
      archivedDate: "2026-12-27",
      portfolio: "other-portfolio",
    });

    const filtered = await runCaptured(
      ["status", "--portfolio", "v0-wedge", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(filtered.exitCode).toBe(0);
    const payload = filtered.json<{
      changes: Array<{ change: string; state: string }>;
    }>();
    expect(payload.changes.map((c) => [c.change, c.state])).toEqual([
      ["beta-ready", "ready_to_claim"],
      ["archived-wedge", "archived"],
    ]);
  });

  it("degrades offline without fabricating ready_to_claim", async () => {
    const { repo, adapter } = setupStatusRepo();
    const json = await runCaptured(["status", "--offline", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(0);
    const payload = json.json<{
      forgeAvailable: boolean;
      offlineReason?: string;
      readyToClaim: string[];
      changes: Array<{ change: string; state: string; blockedReasons: string[] }>;
    }>();
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.offlineReason).toBeDefined();
    expect(payload.readyToClaim).toEqual([]);
    const beta = payload.changes.find((c) => c.change === "beta-ready")!;
    expect(beta.state).toBe("spec_merged_blocked");
    expect(beta.blockedReasons).toContain("forge-offline");
    expect(json.stderr).toContain("Offline:");

    const human = await runCaptured(["status", "--offline"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("Offline:");
    expect(human.stdout).toContain("forge: offline");
  });
});

describe("sdo ready", () => {
  it("lists only ready_to_claim changes with conflict warnings", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "alpha-impl",
      portfolio: "v0-wedge",
      specs: { "cap-alpha": "## ADDED Requirements\n\n### Requirement: Alpha\n" },
    });
    addMainChange(repo.cwd, {
      change: "beta-ready",
      portfolio: "v0-wedge",
      specs: { "cap-ready": "## ADDED Requirements\n\n### Requirement: Ready thing\n" },
    });

    const implPr = makePr({
      number: 21,
      headBranch: "sdo/impl/alpha-impl",
      isDraft: true,
      author: "bob",
      headSha: "impl-head-21",
      lastCommitAt: "2026-12-26T09:00:00.000Z", // stale
      body: sdoTrailerBody({ change: "alpha-impl", phase: "impl" }),
    });
    const collidingSpecPr = makePr({
      number: 12,
      headBranch: "sdo/spec/epsilon-spec",
      isDraft: false,
      author: "carol",
      headSha: "spec-head-12",
      body: "",
    });
    const epsilonCoordination = [
      "version: 1",
      "lane: feature",
      "depends_on: []",
      "shared_surfaces: []",
      "contract_files: []",
      "",
    ].join("\n");
    const adapter = new MockForgeAdapter({
      pullRequests: [implPr, collidingSpecPr],
      changedFiles: {
        "12": [
          "openspec/changes/epsilon-spec/coordination.yaml",
          "openspec/changes/epsilon-spec/design.md",
          "openspec/changes/epsilon-spec/specs/cap-ready/spec.md",
        ],
      },
      files: {
        ...prFilesAtHead(repo.cwd, "alpha-impl", "impl-head-21"),
        "spec-head-12:openspec/changes/epsilon-spec/coordination.yaml":
          epsilonCoordination,
        "spec-head-12:openspec/changes/epsilon-spec/design.md": "## Context\n\nEpsilon.\n",
        "spec-head-12:openspec/changes/epsilon-spec/specs/cap-ready/spec.md":
          "## MODIFIED Requirements\n\n### Requirement: Ready thing\n\nChanges it.\n",
      },
    });

    const defaultJson = await runCaptured(["ready", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(defaultJson.exitCode).toBe(0);
    const payload = defaultJson.json<{
      forgeAvailable: boolean;
      claimable: string[];
      changes: Array<{
        change: string;
        state: string;
        lease?: { health: string };
        stale?: boolean;
        warnings: string[];
      }>;
    }>();
    expect(payload.forgeAvailable).toBe(true);
    expect(payload.claimable).toEqual(["beta-ready"]);
    expect(payload.changes.map((c) => c.change)).toEqual(["beta-ready"]);
    expect(payload.changes[0]!.warnings.join(" ")).toContain(
      "both modify requirement 'Ready thing'",
    );

    const withStale = await runCaptured(
      ["ready", "--include-stale", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(withStale.exitCode).toBe(0);
    const stalePayload = withStale.json<{
      claimable: string[];
      changes: Array<{
        change: string;
        state: string;
        lease?: { health: string };
        stale?: boolean;
      }>;
    }>();
    expect(stalePayload.claimable).toEqual(["beta-ready"]);
    const alpha = stalePayload.changes.find((c) => c.change === "alpha-impl")!;
    expect(alpha.state).toBe("implementing");
    expect(alpha.lease?.health).toBe("stale");
    expect(alpha.stale).toBe(true);

    const human = await runCaptured(["ready"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("- beta-ready [ready_to_claim]");
    expect(human.stdout).toContain("warning:");
  });

  it("returns an empty claimable list when offline", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "beta-ready" });
    const adapter = new MockForgeAdapter();

    const json = await runCaptured(["ready", "--json", "--offline"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(0);
    const payload = json.json<{
      forgeAvailable: boolean;
      offlineReason?: string;
      claimable: string[];
      changes: unknown[];
    }>();
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.offlineReason).toBeDefined();
    expect(payload.claimable).toEqual([]);
    expect(payload.changes).toEqual([]);
    expect(json.stderr).toContain("Offline:");

    const human = await runCaptured(["ready", "--offline"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("Offline:");
    expect(human.stdout).toContain("No claimable changes.");
  });

  it("lists stale-leased changes with --include-stale but keeps them out of claimable", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-impl" });
    const implPr = makePr({
      number: 21,
      headBranch: "sdo/impl/alpha-impl",
      isDraft: true,
      author: "bob",
      headSha: "impl-head-21",
      lastCommitAt: "2026-12-26T09:00:00.000Z",
      body: sdoTrailerBody({ change: "alpha-impl", phase: "impl" }),
    });
    const adapter = new MockForgeAdapter({
      pullRequests: [implPr],
      files: prFilesAtHead(repo.cwd, "alpha-impl", "impl-head-21"),
    });

    const result = await runCaptured(["ready", "--include-stale", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(result.exitCode).toBe(0);
    const payload = result.json<{
      claimable: string[];
      changes: Array<{ change: string; stale?: boolean }>;
    }>();
    expect(payload.claimable).toEqual([]);
    expect(payload.changes).toHaveLength(1);
    expect(payload.changes[0]).toMatchObject({ change: "alpha-impl", stale: true });
  });
});

describe("sdo conflicts", () => {
  it("exits 1 with finding provenance on error-severity collisions", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "one-change",
      specs: { "cap-shared": "## ADDED Requirements\n\n### Requirement: Shared thing\n" },
    });
    addMainChange(repo.cwd, {
      change: "two-change",
      specs: {
        "cap-shared": "## MODIFIED Requirements\n\n### Requirement: Shared thing\n\nUpdated.\n",
      },
    });
    const adapter = new MockForgeAdapter();

    const json = await runCaptured(["conflicts", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(1);
    const payload = json.json<{
      forgeAvailable: boolean;
      hasErrors: boolean;
      findings: Array<{
        kind: string;
        severity: string;
        changes: string[];
        provenance: Array<{ change: string; source: string }>;
        message: string;
      }>;
      reconcileReasonsByChange: Record<string, string[]>;
    }>();
    expect(payload.forgeAvailable).toBe(true);
    expect(payload.hasErrors).toBe(true);
    expect(payload.reconcileReasonsByChange).toEqual({});
    const collision = payload.findings.find(
      (f) => f.kind === "delta-requirement-collision",
    )!;
    expect(collision.severity).toBe("error");
    expect(collision.changes).toEqual(["one-change", "two-change"]);
    expect(collision.provenance).toEqual([
      { change: "one-change", source: "main" },
      { change: "two-change", source: "main" },
    ]);

    const human = await runCaptured(["conflicts"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(1);
    expect(human.stdout).toContain("[error] delta-requirement-collision:");
    expect(human.stdout).toContain("provenance: one-change (main), two-change (main)");
  });

  it("exits 0 when only warnings exist", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "one-change",
      sharedSurfaces: ["packages/core/src/index.ts"],
      specs: { "cap-one": "## ADDED Requirements\n\n### Requirement: One\n" },
    });
    addMainChange(repo.cwd, {
      change: "two-change",
      sharedSurfaces: ["packages/core/src/**"],
      specs: { "cap-two": "## ADDED Requirements\n\n### Requirement: Two\n" },
    });
    const adapter = new MockForgeAdapter();

    const json = await runCaptured(["conflicts", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(json.exitCode).toBe(0);
    const payload = json.json<{
      hasErrors: boolean;
      findings: Array<{ kind: string; severity: string }>;
    }>();
    expect(payload.hasErrors).toBe(false);
    expect(payload.findings.length).toBeGreaterThan(0);
    expect(
      payload.findings.every((f) => f.severity === "warning"),
    ).toBe(true);

    const human = await runCaptured(["conflicts"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("[warning] shared-surface-overlap:");
  });

  it("filters findings to the target change and reports no conflicts clearly", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "one-change",
      specs: { "cap-shared": "## ADDED Requirements\n\n### Requirement: Shared thing\n" },
    });
    addMainChange(repo.cwd, {
      change: "two-change",
      specs: {
        "cap-shared": "## MODIFIED Requirements\n\n### Requirement: Shared thing\n",
      },
    });
    addMainChange(repo.cwd, {
      change: "unrelated-change",
      specs: { "cap-other": "## ADDED Requirements\n\n### Requirement: Other\n" },
    });
    const adapter = new MockForgeAdapter();

    const unrelated = await runCaptured(
      ["conflicts", "unrelated-change", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(unrelated.exitCode).toBe(0);
    const payload = unrelated.json<{ hasErrors: boolean; findings: unknown[] }>();
    expect(payload.hasErrors).toBe(false);
    expect(payload.findings).toEqual([]);

    const human = await runCaptured(["conflicts", "unrelated-change"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("No conflicts detected.");
  });

  it("reports contract drift against open Impl PR trailers", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "alpha-lib",
      design:
        "## Context\n\nAlpha.\n\n## Interface Contracts\n\n```ts\nexport type Alpha = string;\n```\n",
    });
    addMainChange(repo.cwd, {
      change: "beta-app",
      dependsOn: [{ change: "alpha-lib", mode: "contract", reason: "uses alpha" }],
    });
    const implPr = makePr({
      number: 40,
      headBranch: "sdo/impl/beta-app",
      isDraft: true,
      author: "bob",
      headSha: "impl-head-40",
      body: upsertSdoPrTrailer("Beta implementation", {
        version: "v1",
        change: "beta-app",
        phase: "impl",
        upstream_contracts: { "alpha-lib": `sha256:${"0".repeat(64)}` },
      }),
    });
    const adapter = new MockForgeAdapter({
      pullRequests: [implPr],
      files: prFilesAtHead(repo.cwd, "beta-app", "impl-head-40"),
    });

    const result = await runCaptured(["conflicts", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(result.exitCode).toBe(1);
    const payload = result.json<{
      hasErrors: boolean;
      findings: Array<{
        kind: string;
        provenance: Array<{ change: string; source: string; prNumber?: number; author?: string }>;
      }>;
    }>();
    const drift = payload.findings.find((f) => f.kind === "contract-drift")!;
    expect(drift).toBeDefined();
    expect(drift.provenance[0]).toEqual({
      change: "beta-app",
      source: "open-impl-pr",
      prNumber: 40,
      author: "bob",
    });

    const human = await runCaptured(["conflicts"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(human.exitCode).toBe(1);
    expect(human.stdout).toContain("beta-app (open-impl-pr #40 @bob)");
    expect(human.stdout).toContain("hashes:");
  });

  it("uses a test runner to detect gh absence as offline", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-change" });
    const runner = createTestRunner({
      gh: { stdout: "", stderr: "not logged in", exitCode: 1 },
    });
    const result = await runCaptured(["conflicts", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      runner,
    });
    expect(result.exitCode).toBe(0);
    const payload = result.json<{
      forgeAvailable: boolean;
      offlineReason?: string;
      findings: unknown[];
    }>();
    expect(payload.forgeAvailable).toBe(false);
    expect(payload.offlineReason).toContain("gh unavailable");
    expect(payload.findings).toEqual([]);
  });
});

describe("sdo --version / -v", () => {
  const expectedPkgVersion = (
    JSON.parse(
      readFileSync(
        fileURLToPath(new URL("../package.json", import.meta.url)),
        "utf8",
      ),
    ) as { version: string }
  ).version;

  it("resolveCliVersion reads packages/cli/package.json at runtime", () => {
    expect(resolveCliVersion()).toBe(expectedPkgVersion);
  });

  it("resolveCliVersion trims valid versions and falls back to 0.0.0 on errors or invalid values", () => {
    const dir = mkdtempSync(join(tmpdir(), "sdo-version-test-"));
    try {
      const trimmedPath = join(dir, "trimmed.json");
      writeFileSync(trimmedPath, JSON.stringify({ version: "  1.2.3-beta.1  " }), "utf8");
      expect(resolveCliVersion(trimmedPath)).toBe("1.2.3-beta.1");

      const missingPath = join(dir, "does-not-exist.json");
      expect(resolveCliVersion(missingPath)).toBe("0.0.0");

      const invalidJsonPath = join(dir, "invalid.json");
      writeFileSync(invalidJsonPath, "{not valid json", "utf8");
      expect(resolveCliVersion(invalidJsonPath)).toBe("0.0.0");

      const emptyVersionPath = join(dir, "empty.json");
      writeFileSync(emptyVersionPath, JSON.stringify({ version: "   " }), "utf8");
      expect(resolveCliVersion(emptyVersionPath)).toBe("0.0.0");

      const missingFieldPath = join(dir, "no-version.json");
      writeFileSync(missingFieldPath, JSON.stringify({ name: "@gremlin961/sdo-cli" }), "utf8");
      expect(resolveCliVersion(missingFieldPath)).toBe("0.0.0");

      const nonStringPath = join(dir, "non-string.json");
      writeFileSync(nonStringPath, JSON.stringify({ version: 123 }), "utf8");
      expect(resolveCliVersion(nonStringPath)).toBe("0.0.0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runCli prints <version>\\n with exit 0, empty stderr, and zero git/forge calls outside a Git repo", async () => {
    const nonGitDir = mkdtempSync(join(tmpdir(), "sdo-version-nogit-"));
    let runnerCalls = 0;
    let adapterCalls = 0;
    try {
      const deps = {
        cwd: nonGitDir,
        runner: async () => {
          runnerCalls += 1;
          throw new Error("runner must not be called for --version");
        },
        adapterFactory: async () => {
          adapterCalls += 1;
          throw new Error("adapterFactory must not be called for --version");
        },
      };

      const longFlag = await runCaptured(["--version"], deps);
      expect(longFlag.exitCode).toBe(0);
      expect(longFlag.stdout).toBe(`${expectedPkgVersion}\n`);
      expect(longFlag.stderr).toBe("");

      const shortFlag = await runCaptured(["-v"], deps);
      expect(shortFlag.exitCode).toBe(0);
      expect(shortFlag.stdout).toBe(`${expectedPkgVersion}\n`);
      expect(shortFlag.stderr).toBe("");

      expect(runnerCalls).toBe(0);
      expect(adapterCalls).toBe(0);
    } finally {
      rmSync(nonGitDir, { recursive: true, force: true });
    }
  });
});
