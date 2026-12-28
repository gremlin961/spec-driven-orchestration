import { afterEach, describe, expect, it } from "vitest";
import {
  computeContractHash,
  extractInterfaceContracts,
  type ContractHash,
} from "@gremlin961/sdo-core";
import { loadRepoPortfolio } from "./loader.js";
import {
  FIXED_NOW,
  MockForgeAdapter,
  addMainChange,
  commitAll,
  createTempRepo,
  createTestRunner,
  gitTrim,
  initCommittedRepo,
  makePr,
  pushMain,
  sdoTrailerBody,
  writeChange,
  writeRepoFiles,
  type TempRepo,
} from "./__tests__/fixtures.js";

const repos: TempRepo[] = [];
afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.cleanup();
  }
});

function freshRepo(): TempRepo {
  const repo = createTempRepo();
  repos.push(repo);
  return repo;
}

function committedRepo(): TempRepo {
  const repo = initCommittedRepo();
  repos.push(repo);
  return repo;
}

describe("loadRepoPortfolio: committed main baseline and archived normalization", () => {
  it("reads active changes from origin/main and ignores dirty working tree edits", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-change", portfolio: "v0-wedge" });

    // Uncommitted new change in the working tree must not masquerade as main.
    writeChange(repo.cwd, { change: "dirty-change" });

    const portfolio = await loadRepoPortfolio({
      cwd: repo.cwd,
      offline: true,
      now: FIXED_NOW,
    });

    expect(portfolio.baseRef).toBe("origin/main");
    expect(portfolio.snapshot.changes.map((entry) => entry.change)).toEqual([
      "alpha-change",
    ]);
    expect(portfolio.snapshot.changes[0]!.provenance).toEqual({ source: "main" });
    expect(portfolio.snapshot.changes[0]!.manifest.portfolio).toBe("v0-wedge");
    expect(portfolio.snapshot.archivedChanges).toEqual([]);
  });

  it("normalizes YYYY-MM-DD-<change> archive folders to logical change IDs", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "beta-change" });
    writeChange(repo.cwd, {
      change: "delta-conflict-checker",
      archivedDate: "2026-12-27",
      skipSpecs: true,
    });
    writeChange(repo.cwd, {
      change: "sdo-schema-and-core",
      archivedDate: "2026-12-26",
      specs: { "sdo-core": "## ADDED Requirements\n\n### Requirement: Core\n" },
    });
    commitAll(repo.cwd, "archive legacy changes");
    pushMain(repo.cwd);

    const portfolio = await loadRepoPortfolio({
      cwd: repo.cwd,
      offline: true,
      now: FIXED_NOW,
    });
    expect(portfolio.snapshot.archivedChanges).toEqual([
      "delta-conflict-checker",
      "sdo-schema-and-core",
    ]);
    expect(portfolio.graph.nodes.map((node) => node.change)).toEqual([
      "beta-change",
    ]);
    expect(
      portfolio.state.changes.find((c) => c.change === "delta-conflict-checker")?.state,
    ).toBe("archived");
  });

  it("computes archived contract hashes for reconciliation checks", async () => {
    const repo = committedRepo();
    const archivedDesign =
      "## Context\n\nArchived upstream.\n\n## Interface Contracts\n\n```ts\nexport type Alpha = string;\n```\n";
    const archivedSpec =
      "## ADDED Requirements\n\n### Requirement: Alpha behavior\n\nThe system SHALL provide alpha.\n";
    writeChange(repo.cwd, {
      change: "alpha-upstream",
      archivedDate: "2026-12-26",
      design: archivedDesign,
      specs: { "alpha-cap": archivedSpec },
    });
    addMainChange(repo.cwd, {
      change: "beta-consumer",
      dependsOn: [
        { change: "alpha-upstream", mode: "contract", reason: "uses alpha" },
      ],
    });

    const finalHash = computeContractHash({
      specs: [{ path: "specs/alpha-cap/spec.md", content: archivedSpec }],
      interfaceContractsMarkdown: extractInterfaceContracts(archivedDesign),
    });

    const implPr = makePr({
      number: 30,
      headBranch: "sdo/impl/beta-consumer",
      isDraft: false,
      author: "bob",
      headSha: "head-30",
      body: sdoTrailerBody({ change: "beta-consumer" }),
    });
    const adapter = new MockForgeAdapter({
      pullRequests: [implPr],
      readFile: (_ref, filePath) =>
        filePath.includes("/archive/") ? "archived content" : undefined,
    });

    const clean = await loadRepoPortfolio({
      cwd: repo.cwd,
      adapter,
      now: FIXED_NOW,
    });
    expect(clean.snapshot.archivedChanges).toEqual(["alpha-upstream"]);

    // Without recorded upstream_contracts, the archived upstream is unreconciled.
    const unreconciled = clean.conflicts.findings.filter(
      (finding) => finding.kind === "upstream-contract-archived",
    );
    expect(unreconciled).toHaveLength(1);
    expect(unreconciled[0]!.actualHash).toBe(finalHash);
    expect(clean.state.changes.find((c) => c.change === "beta-consumer")?.state).toBe(
      "needs_reconcile",
    );

    const reconciledAdapter = new MockForgeAdapter({
      pullRequests: [
        makePr({
          ...implPr,
          body: sdoTrailerBody({
            change: "beta-consumer",
            upstreamContracts: { "alpha-upstream": finalHash },
          }),
        }),
      ],
      readFile: (_ref, filePath) =>
        filePath.includes("/archive/") ? "archived content" : undefined,
    });
    const reconciled = await loadRepoPortfolio({
      cwd: repo.cwd,
      adapter: reconciledAdapter,
      now: FIXED_NOW,
    });
    expect(
      reconciled.conflicts.findings.filter(
        (finding) => finding.kind === "upstream-contract-archived",
      ),
    ).toEqual([]);
    expect(
      reconciled.state.changes.find((c) => c.change === "beta-consumer")?.state,
    ).toBe("ready_for_review");
  });

  it("falls back to local main, then HEAD, when origin/main is unavailable", async () => {
    const repo = freshRepo();
    writeRepoFiles(repo.cwd, { "README.md": "# local only\n" });
    writeChange(repo.cwd, { change: "local-main-change" });
    commitAll(repo.cwd, "initial main");

    const mainPortfolio = await loadRepoPortfolio({
      cwd: repo.cwd,
      offline: true,
      now: FIXED_NOW,
    });
    expect(mainPortfolio.baseRef).toBe("main");
    expect(mainPortfolio.snapshot.changes.map((e) => e.change)).toEqual([
      "local-main-change",
    ]);

    gitTrim(repo.cwd, ["checkout", "-b", "work-branch"]);
    gitTrim(repo.cwd, ["branch", "-D", "main"]);
    const headPortfolio = await loadRepoPortfolio({
      cwd: repo.cwd,
      offline: true,
      now: FIXED_NOW,
    });
    expect(headPortfolio.baseRef).toBe("HEAD");
    expect(headPortfolio.snapshot.changes.map((e) => e.change)).toEqual([
      "local-main-change",
    ]);
  });
});

describe("loadRepoPortfolio: offline degradation", () => {
  it("uses GitOnlyAdapter and never fabricates ready_to_claim when offline", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "ready-online-change" });

    const portfolio = await loadRepoPortfolio({
      cwd: repo.cwd,
      offline: true,
      now: FIXED_NOW,
    });

    expect(portfolio.forgeAvailable).toBe(false);
    expect(portfolio.offlineReason).toContain("offline");
    expect(portfolio.state.forgeAvailable).toBe(false);
    expect(portfolio.state.readyToClaim).toEqual([]);
    const status = portfolio.state.changes.find(
      (c) => c.change === "ready-online-change",
    )!;
    expect(status.state).toBe("spec_merged_blocked");
    expect(status.blockedReasons).toContain("forge-offline");
  });

  it("automatically falls back to GitOnlyAdapter when gh is unavailable", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "ready-online-change" });
    const runner = createTestRunner({
      gh: { stdout: "", stderr: "gh: not authenticated", exitCode: 1 },
    });

    const portfolio = await loadRepoPortfolio({
      cwd: repo.cwd,
      runner,
      now: FIXED_NOW,
    });

    expect(portfolio.forgeAvailable).toBe(false);
    expect(portfolio.offlineReason).toContain("gh unavailable");
    expect(portfolio.state.readyToClaim).toEqual([]);
  });

  it("falls back to GitOnlyAdapter if an online adapter's forge fetch fails", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "ready-online-change" });
    const failingAdapter = new MockForgeAdapter();
    failingAdapter.listOpenPullRequests = async () => {
      throw new Error("network is unreachable");
    };

    const portfolio = await loadRepoPortfolio({
      cwd: repo.cwd,
      adapter: failingAdapter,
      now: FIXED_NOW,
    });

    expect(portfolio.forgeAvailable).toBe(false);
    expect(portfolio.offlineReason).toContain("network is unreachable");
    expect(portfolio.state.readyToClaim).toEqual([]);
  });
});

describe("loadRepoPortfolio: online 3-source snapshot with mocked ForgeAdapter", () => {
  it("merges open Spec PRs and open Impl PR amendments with provenance", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-change", design: "## Context\n\nAlpha.\n" });

    const specPr = makePr({
      number: 12,
      headBranch: "sdo/spec/beta-change",
      isDraft: false,
      author: "carol",
      headSha: "spec-head-12",
      checksState: "passing",
    });
    const betaCoordination = [
      "version: 1",
      "lane: feature",
      "depends_on: []",
      "shared_surfaces: []",
      "contract_files: []",
      "",
    ].join("\n");
    const adapter = new MockForgeAdapter({
      pullRequests: [specPr],
      changedFiles: {
        "12": [
          "openspec/changes/beta-change/coordination.yaml",
          "openspec/changes/beta-change/design.md",
          "openspec/changes/beta-change/specs/beta-cap/spec.md",
          "README.md",
        ],
      },
      files: {
        "spec-head-12:openspec/changes/beta-change/coordination.yaml": betaCoordination,
        "spec-head-12:openspec/changes/beta-change/design.md": "## Context\n\nBeta.\n",
        "spec-head-12:openspec/changes/beta-change/specs/beta-cap/spec.md":
          "## ADDED Requirements\n\n### Requirement: Beta\n",
      },
    });

    const portfolio = await loadRepoPortfolio({
      cwd: repo.cwd,
      adapter,
      now: FIXED_NOW,
    });

    expect(portfolio.forgeAvailable).toBe(true);
    expect(portfolio.offlineReason).toBeUndefined();
    const beta = portfolio.snapshot.changes.find((e) => e.change === "beta-change")!;
    expect(beta.provenance).toEqual({
      source: "open-spec-pr",
      prNumber: 12,
      prUrl: "https://github.com/example/repo/pull/12",
      author: "carol",
      headSha: "spec-head-12",
    });
    expect(beta.manifest.shared_surfaces).toEqual([]);
    const betaStatus = portfolio.state.changes.find((c) => c.change === "beta-change")!;
    expect(betaStatus.state).toBe("spec_in_review");
    expect(betaStatus.checksState).toBe("passing");
    expect(adapter.changedFileCalls).toContainEqual({
      prId: "12",
      pathPrefix: "openspec/",
    });
  });

  it("surfaces leases, checks, staleness, orphans, and ready changes", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-impl" });
    addMainChange(repo.cwd, { change: "gamma-orphan" });
    addMainChange(repo.cwd, { change: "delta-ready" });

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
    const adapter = new MockForgeAdapter({
      pullRequests: [implPr],
      remoteLeaseBranches: [
        {
          name: "sdo/impl/gamma-orphan",
          headSha: "orphan-sha",
          lastCommitAt: "2026-12-27T11:00:00.000Z", // 1h old > 10m orphan grace
        },
      ],
      readFile: () => undefined,
    });

    const portfolio = await loadRepoPortfolio({
      cwd: repo.cwd,
      adapter,
      now: FIXED_NOW,
    });

    const alpha = portfolio.state.changes.find((c) => c.change === "alpha-impl")!;
    expect(alpha.state).toBe("implementing");
    expect(alpha.checksState).toBe("failing");
    expect(alpha.lease).toMatchObject({
      owner: "bob",
      harness: "codex",
      agentId: "thread-1",
      health: "stale",
      branch: "sdo/impl/alpha-impl",
      prNumber: 21,
    });
    expect(portfolio.state.staleLeases.map((l) => l.change)).toEqual(["alpha-impl"]);

    const gamma = portfolio.state.changes.find((c) => c.change === "gamma-orphan")!;
    expect(gamma.state).toBe("spec_merged_blocked");
    expect(gamma.blockedReasons).toContain("orphaned-lease");
    expect(gamma.lease?.health).toBe("orphaned");
    expect(portfolio.state.orphanedLeases.map((l) => l.change)).toEqual([
      "gamma-orphan",
    ]);

    const delta = portfolio.state.changes.find((c) => c.change === "delta-ready")!;
    expect(delta.state).toBe("ready_to_claim");
    expect(portfolio.state.readyToClaim).toEqual(["delta-ready"]);
  });

  it("detects local working-tree changes for targetChange before a Spec PR exists", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "existing-change",
      specs: {
        "shared-cap": "## ADDED Requirements\n\n### Requirement: Shared Behavior\n\nText.\n",
      },
    });
    writeChange(repo.cwd, {
      change: "local-spec-change",
      specs: {
        "shared-cap": "## MODIFIED Requirements\n\n### Requirement: Shared Behavior\n\nUpdated.\n",
      },
    });
    const adapter = new MockForgeAdapter();

    const withoutTarget = await loadRepoPortfolio({
      cwd: repo.cwd,
      adapter,
      now: FIXED_NOW,
    });
    expect(withoutTarget.snapshot.changes.map((e) => e.change)).toEqual([
      "existing-change",
    ]);

    const withTarget = await loadRepoPortfolio({
      cwd: repo.cwd,
      adapter,
      targetChange: "local-spec-change",
      now: FIXED_NOW,
    });
    const localEntry = withTarget.snapshot.changes.find(
      (e) => e.change === "local-spec-change",
    );
    expect(localEntry).toBeDefined();
    expect(localEntry!.provenance).toEqual({ source: "open-spec-pr" });
    expect(
      withTarget.conflicts.findings.some(
        (finding) =>
          finding.kind === "delta-requirement-collision" &&
          finding.changes.includes("local-spec-change"),
      ),
    ).toBe(true);
  });

  it("passes targetChange filtering to conflict detection", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "one-change",
      sharedSurfaces: ["pnpm-lock.yaml"],
      specs: { "cap-one": "## ADDED Requirements\n\n### Requirement: One\n" },
    });
    addMainChange(repo.cwd, {
      change: "two-change",
      sharedSurfaces: ["pnpm-lock.yaml"],
      specs: {
        "cap-one": "## MODIFIED Requirements\n\n### Requirement: One\n",
      },
    });
    const adapter = new MockForgeAdapter();

    const full = await loadRepoPortfolio({ cwd: repo.cwd, adapter, now: FIXED_NOW });
    expect(full.conflicts.hasErrors).toBe(true);
    expect(full.conflicts.findings.length).toBeGreaterThanOrEqual(2);

    const filtered = await loadRepoPortfolio({
      cwd: repo.cwd,
      adapter,
      targetChange: "one-change",
      now: FIXED_NOW,
    });
    expect(filtered.conflicts.findings.length).toBeGreaterThan(0);
    expect(
      filtered.conflicts.findings.every(
        (finding) =>
          finding.changes.includes("one-change") ||
          finding.upstreamChange === "one-change" ||
          finding.provenance.some((ref) => ref.change === "one-change"),
      ),
    ).toBe(true);
  });

  it("reads archived change artifacts from an open Impl PR without false-positive pending-contract-drift", async () => {
    const repo = committedRepo();
    const upstreamDesign = "## Context\n\nCore.\n\n## Interface Contracts\n\n```ts\nexport interface Core { id: string }\n```\n";
    const upstreamSpec = "## ADDED Requirements\n\n### Requirement: Core\n\nSHALL exist.\n";
    addMainChange(repo.cwd, {
      change: "upstream-core",
      design: upstreamDesign,
      specs: { "upstream-core": upstreamSpec },
    });
    addMainChange(repo.cwd, {
      change: "downstream-api",
      dependsOn: [{ change: "upstream-core", mode: "contract", reason: "uses Core" }],
    });

    // Compute baseline hash by loading cleanly first.
    const baseline = await loadRepoPortfolio({
      cwd: repo.cwd,
      adapter: new MockForgeAdapter(),
      now: FIXED_NOW,
    });
    const coreHash = baseline.snapshot.changes.find(
      (c) => c.change === "upstream-core",
    )!.contractHash;

    const upstreamPr = makePr({
      number: 41,
      headBranch: "sdo/impl/upstream-core",
      isDraft: false,
      author: "alice",
      headSha: "core-archived-sha",
      body: sdoTrailerBody({ change: "upstream-core", phase: "impl" }),
    });
    const downstreamPr = makePr({
      number: 42,
      headBranch: "sdo/impl/downstream-api",
      isDraft: true,
      author: "bob",
      headSha: "downstream-sha",
      body: sdoTrailerBody({
        change: "downstream-api",
        phase: "impl",
        upstreamContracts: { "upstream-core": coreHash },
      }),
    });

    const upstreamCoordination = [
      "version: 1",
      "lane: feature",
      "depends_on: []",
      "shared_surfaces: []",
      "contract_files: []",
      "",
    ].join("\n");

    const archiveDir = "openspec/changes/archive/2026-12-27-upstream-core";
    // Case 1: Unchanged contract archived on PR #41 -> zero pending-contract-drift.
    const unchangedAdapter = new MockForgeAdapter({
      pullRequests: [upstreamPr, downstreamPr],
      changedFiles: {
        "41": [
          "openspec/changes/upstream-core/design.md",
          "openspec/changes/upstream-core/coordination.yaml",
          "openspec/changes/upstream-core/specs/upstream-core/spec.md",
          `${archiveDir}/design.md`,
          `${archiveDir}/coordination.yaml`,
          `${archiveDir}/specs/upstream-core/spec.md`,
        ],
      },
      files: {
        [`core-archived-sha:${archiveDir}/coordination.yaml`]: upstreamCoordination,
        [`core-archived-sha:${archiveDir}/design.md`]: upstreamDesign,
        [`core-archived-sha:${archiveDir}/specs/upstream-core/spec.md`]: upstreamSpec,
      },
    });

    const unchanged = await loadRepoPortfolio({
      cwd: repo.cwd,
      adapter: unchangedAdapter,
      now: FIXED_NOW,
    });
    expect(
      unchanged.conflicts.findings.some(
        (finding) => finding.kind === "pending-contract-drift",
      ),
    ).toBe(false);

    // Case 2: Contract actually modified before archiving on PR #41 -> pending-contract-drift fires.
    const amendedAdapter = new MockForgeAdapter({
      pullRequests: [upstreamPr, downstreamPr],
      changedFiles: {
        "41": [
          `${archiveDir}/design.md`,
          `${archiveDir}/coordination.yaml`,
          `${archiveDir}/specs/upstream-core/spec.md`,
        ],
      },
      files: {
        [`core-archived-sha:${archiveDir}/coordination.yaml`]: upstreamCoordination,
        [`core-archived-sha:${archiveDir}/design.md`]:
          "## Context\n\nCore.\n\n## Interface Contracts\n\n```ts\nexport interface Core { id: number }\n```\n",
        [`core-archived-sha:${archiveDir}/specs/upstream-core/spec.md`]: upstreamSpec,
      },
    });

    const amended = await loadRepoPortfolio({
      cwd: repo.cwd,
      adapter: amendedAdapter,
      now: FIXED_NOW,
    });
    expect(
      amended.conflicts.findings.some(
        (finding) => finding.kind === "pending-contract-drift",
      ),
    ).toBe(true);
  });
});
