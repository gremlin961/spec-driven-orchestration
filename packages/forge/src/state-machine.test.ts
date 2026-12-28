import { describe, expect, it } from "vitest";
import { resolveDependencyGraph } from "@gremlin961/sdo-core";
import type {
  CoordinationManifest,
  DependencyGraphResult,
  GraphInputNode,
} from "@gremlin961/sdo-core";
import type { PullRequestSummary, RemoteBranchRef } from "./adapter.js";
import { derivePortfolioState } from "./state-machine.js";

const NOW = new Date("2026-12-27T12:00:00.000Z");

function makeInputNode(
  change: string,
  overrides: {
    source?: "main" | "open-spec-pr" | "open-impl-pr";
    prNumber?: number;
    hasInterfaceContracts?: boolean;
    lane?: CoordinationManifest["lane"];
    depends_on?: CoordinationManifest["depends_on"];
  } = {},
): GraphInputNode {
  return {
    change,
    manifest: {
      version: 1,
      lane: overrides.lane ?? "feature",
      depends_on: overrides.depends_on ?? [],
      shared_surfaces: [],
      contract_files: [],
    },
    provenance: {
      source: overrides.source ?? "main",
      ...(overrides.prNumber !== undefined
        ? { prNumber: overrides.prNumber }
        : {}),
    },
    hasInterfaceContracts: overrides.hasInterfaceContracts ?? true,
  };
}

function makeGraph(
  nodes: GraphInputNode[],
  archivedChanges: string[] = [],
): DependencyGraphResult {
  return resolveDependencyGraph({
    activeNodes: nodes,
    archivedChanges,
  });
}

function makePr(
  overrides: Partial<PullRequestSummary> = {},
): PullRequestSummary {
  return {
    id: "10",
    number: 10,
    url: "https://github.com/o/r/pull/10",
    title: "PR",
    headBranch: "sdo/impl/my-change",
    baseBranch: "main",
    isDraft: true,
    author: "alice",
    labels: [],
    headSha: "sha10",
    lastCommitAt: "2026-12-27T11:00:00.000Z",
    body: "",
    checksState: "none",
    ...overrides,
  };
}

function implBody(change: string, extra = ""): string {
  return `PR description

<!-- sdo:v1
version: v1
change: ${change}
phase: impl
harness: codex
agent_id: thread-1
${extra}-->`;
}

describe("derivePortfolioState lifecycle states", () => {
  it("derives drafting_spec and spec_in_review from open Spec PRs", () => {
    const graph = makeGraph([
      makeInputNode("spec-draft", { source: "open-spec-pr", prNumber: 1 }),
      makeInputNode("spec-ready", { source: "open-spec-pr", prNumber: 2 }),
    ]);
    const draftPr = makePr({
      id: "1",
      number: 1,
      url: "https://github.com/o/r/pull/1",
      headBranch: "sdo/spec/spec-draft",
      isDraft: true,
      author: "dana",
      headSha: "sha1",
      checksState: "pending",
    });
    const readyPr = makePr({
      id: "2",
      number: 2,
      url: "https://github.com/o/r/pull/2",
      headBranch: "sdo/spec/spec-ready",
      isDraft: false,
      author: "eli",
      headSha: "sha2",
      checksState: "passing",
    });

    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [draftPr, readyPr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
    });

    const draftStatus = state.changes.find((c) => c.change === "spec-draft");
    expect(draftStatus?.state).toBe("drafting_spec");
    expect(draftStatus?.provenance).toMatchObject({
      source: "open-spec-pr",
      prNumber: 1,
      prUrl: "https://github.com/o/r/pull/1",
      author: "dana",
      headSha: "sha1",
    });
    expect(draftStatus?.specPr).toEqual(draftPr);
    expect(draftStatus?.checksState).toBe("pending");

    const readyStatus = state.changes.find((c) => c.change === "spec-ready");
    expect(readyStatus?.state).toBe("spec_in_review");
    expect(readyStatus?.checksState).toBe("passing");
    expect(state.readyToClaim).toEqual([]);
  });

  it("derives spec_merged_blocked when dependencies are unsatisfied", () => {
    const graph = makeGraph([
      makeInputNode("upstream"),
      makeInputNode("downstream", {
        depends_on: [
          { change: "upstream", mode: "hard", reason: "Needs runtime code" },
        ],
      }),
    ]);
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
    });
    const downstream = state.changes.find((c) => c.change === "downstream");
    expect(downstream?.state).toBe("spec_merged_blocked");
    expect(downstream?.blockedReasons).toContain(
      "hard-dependency:upstream:upstream-not-archived",
    );
    expect(state.readyToClaim).toEqual(["upstream"]);
  });

  it("derives ready_to_claim when deps are satisfied and no lease exists", () => {
    const graph = makeGraph([makeInputNode("auth-v2")]);
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
    });
    expect(state.changes).toHaveLength(1);
    expect(state.changes[0]).toMatchObject({
      change: "auth-v2",
      state: "ready_to_claim",
      provenance: { source: "main" },
      checksState: "none",
      forgeAvailable: true,
      blockedReasons: [],
      reconcileReasons: [],
    });
    expect(state.readyToClaim).toEqual(["auth-v2"]);
  });

  it("derives implementing from an active Draft Impl PR with lease ownership", () => {
    const graph = makeGraph([makeInputNode("auth-v2")]);
    const pr = makePr({
      number: 5,
      url: "https://github.com/o/r/pull/5",
      headBranch: "sdo/impl/auth-v2",
      author: "alice",
      lastCommitAt: "2026-12-27T11:00:00.000Z",
      body: implBody("auth-v2"),
      checksState: "pending",
    });
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [pr],
      remoteLeaseBranches: [
        {
          name: "sdo/impl/auth-v2",
          headSha: "sha5",
          lastCommitAt: "2026-12-27T11:00:00.000Z",
        },
      ],
      forgeAvailable: true,
      now: NOW,
    });
    const status = state.changes[0]!;
    expect(status.state).toBe("implementing");
    expect(status.implPr).toEqual(pr);
    expect(status.checksState).toBe("pending");
    expect(status.lease).toEqual({
      change: "auth-v2",
      health: "active",
      owner: "alice",
      harness: "codex",
      agentId: "thread-1",
      prNumber: 5,
      prUrl: "https://github.com/o/r/pull/5",
      branch: "sdo/impl/auth-v2",
      lastCommitAt: "2026-12-27T11:00:00.000Z",
      ageMs: 60 * 60 * 1000,
    });
    expect(state.readyToClaim).toEqual([]);
    expect(state.staleLeases).toEqual([]);
    expect(state.orphanedLeases).toEqual([]);
  });

  it("connects legacy-branch PRs via trailer and sdo/chore branches", () => {
    const graph = makeGraph([
      makeInputNode("legacy-change"),
      makeInputNode("chore-change", { lane: "chore" }),
    ]);
    const legacyPr = makePr({
      id: "20",
      number: 20,
      url: "https://github.com/o/r/pull/20",
      headBranch: "feat/legacy-change",
      body: implBody("legacy-change"),
    });
    const chorePr = makePr({
      id: "21",
      number: 21,
      url: "https://github.com/o/r/pull/21",
      headBranch: "sdo/chore/chore-change",
      body: "",
      isDraft: true,
    });
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [legacyPr, chorePr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
    });
    expect(
      state.changes.find((c) => c.change === "legacy-change")?.state,
    ).toBe("implementing");
    expect(
      state.changes.find((c) => c.change === "chore-change")?.state,
    ).toBe("implementing");
  });

  it("derives needs_reconcile from labels and explicit reconcile reasons", () => {
    const graph = makeGraph([
      makeInputNode("label-reconcile"),
      makeInputNode("explicit-reconcile"),
    ]);
    const labeledPr = makePr({
      number: 30,
      url: "https://github.com/o/r/pull/30",
      headBranch: "sdo/impl/label-reconcile",
      labels: ["sdo:needs-reconcile"],
    });
    const explicitPr = makePr({
      number: 31,
      url: "https://github.com/o/r/pull/31",
      headBranch: "sdo/impl/explicit-reconcile",
    });
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [labeledPr, explicitPr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      reconcileReasonsByChange: {
        "explicit-reconcile": ["contract-hash-drifted:upstream"],
      },
      now: NOW,
    });
    const labeled = state.changes.find((c) => c.change === "label-reconcile");
    expect(labeled?.state).toBe("needs_reconcile");
    expect(labeled?.reconcileReasons).toEqual([
      "pr-label:sdo:needs-reconcile",
    ]);
    const explicit = state.changes.find(
      (c) => c.change === "explicit-reconcile",
    );
    expect(explicit?.state).toBe("needs_reconcile");
    expect(explicit?.reconcileReasons).toEqual([
      "contract-hash-drifted:upstream",
    ]);
  });

  it("derives blocked_exception on the sdo:blocked label with precedence", () => {
    const graph = makeGraph([makeInputNode("blocked-change")]);
    const pr = makePr({
      headBranch: "sdo/impl/blocked-change",
      labels: ["sdo:blocked", "sdo:needs-reconcile"],
    });
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [pr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
    });
    expect(state.changes[0]?.state).toBe("blocked_exception");
    expect(state.changes[0]?.blockedReasons).toContain("pr-label:sdo:blocked");
  });

  it("derives ready_for_review from a non-draft Impl PR", () => {
    const graph = makeGraph([makeInputNode("ready-change")]);
    const pr = makePr({
      number: 40,
      headBranch: "sdo/impl/ready-change",
      isDraft: false,
      checksState: "passing",
    });
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [pr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
    });
    expect(state.changes[0]?.state).toBe("ready_for_review");
    expect(state.changes[0]?.checksState).toBe("passing");
    expect(state.changes[0]?.reconcileReasons).toEqual([]);
  });

  it("derives archived status for archived changes", () => {
    const graph = makeGraph([makeInputNode("active-change")], [
      "old-change",
    ]);
    const state = derivePortfolioState({
      graph,
      archivedChanges: ["old-change"],
      openPullRequests: [],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
    });
    const archived = state.changes.find((c) => c.change === "old-change");
    expect(archived).toMatchObject({
      state: "archived",
      provenance: { source: "main" },
      checksState: "none",
      blockedReasons: [],
      reconcileReasons: [],
    });
    expect(state.readyToClaim).toEqual(["active-change"]);
    expect(state.changes).toHaveLength(2);
  });
});

describe("derivePortfolioState offline conservative gating", () => {
  it("never fabricates ready_to_claim when forge is offline", () => {
    const graph = makeGraph([
      makeInputNode("auth-v2"),
      makeInputNode("blocked-by-dep", {
        depends_on: [
          { change: "auth-v2", mode: "hard", reason: "Needs auth" },
        ],
      }),
    ]);
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [],
      remoteLeaseBranches: [],
      forgeAvailable: false,
      now: NOW,
    });
    expect(state.forgeAvailable).toBe(false);
    expect(state.readyToClaim).toEqual([]);
    const auth = state.changes.find((c) => c.change === "auth-v2");
    expect(auth?.state).toBe("spec_merged_blocked");
    expect(auth?.blockedReasons).toContain("forge-offline");
    expect(auth?.forgeAvailable).toBe(false);
    const dep = state.changes.find((c) => c.change === "blocked-by-dep");
    expect(dep?.state).toBe("spec_merged_blocked");
    expect(dep?.blockedReasons).toContain("forge-offline");
    expect(dep?.blockedReasons).toContain(
      "hard-dependency:auth-v2:upstream-not-archived",
    );
  });
});

describe("derivePortfolioState contract reconciliation gate", () => {
  const contractNodes = () => [
    makeInputNode("upstream", { hasInterfaceContracts: true }),
    makeInputNode("downstream", {
      depends_on: [
        {
          change: "upstream",
          mode: "contract",
          reason: "Consumes upstream interface contracts",
        },
      ],
    }),
  ];

  it("allows parallel Draft implementation while upstream is unarchived", () => {
    const graph = makeGraph(contractNodes());
    const pr = makePr({
      headBranch: "sdo/impl/downstream",
      isDraft: true,
    });
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [pr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
    });
    const status = state.changes.find((c) => c.change === "downstream");
    expect(status?.state).toBe("implementing");
    expect(status?.reconcileReasons).toEqual([]);
  });

  it("blocks ready_for_review until contract dependency is archived on main", () => {
    const graph = makeGraph(contractNodes());
    const pr = makePr({
      headBranch: "sdo/impl/downstream",
      isDraft: false,
    });
    const blocked = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [pr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
    });
    const blockedStatus = blocked.changes.find((c) => c.change === "downstream");
    expect(blockedStatus?.state).toBe("needs_reconcile");
    expect(blockedStatus?.reconcileReasons).toContain(
      "contract-upstream-not-archived:upstream",
    );

    const unblocked = derivePortfolioState({
      graph: makeGraph(contractNodes(), ["upstream"]),
      archivedChanges: ["upstream"],
      openPullRequests: [pr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
    });
    const unblockedStatus = unblocked.changes.find(
      (c) => c.change === "downstream",
    );
    expect(unblockedStatus?.state).toBe("ready_for_review");
    expect(unblockedStatus?.reconcileReasons).toEqual([]);
  });

  it("still requires explicit reconciliation after upstream archives", () => {
    const graph = makeGraph(contractNodes(), ["upstream"]);
    const pr = makePr({
      headBranch: "sdo/impl/downstream",
      isDraft: false,
    });
    const state = derivePortfolioState({
      graph,
      archivedChanges: ["upstream"],
      openPullRequests: [pr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      reconcileReasonsByChange: {
        downstream: ["contract-hash-drifted:upstream"],
      },
      now: NOW,
    });
    const status = state.changes.find((c) => c.change === "downstream");
    expect(status?.state).toBe("needs_reconcile");
    expect(status?.reconcileReasons).toEqual([
      "contract-hash-drifted:upstream",
    ]);
  });
});

describe("derivePortfolioState lease staleness and orphan detection", () => {
  it("marks stale draft PR leases from lastCommitAt older than staleAfterMs", () => {
    const graph = makeGraph([makeInputNode("stale-change")]);
    const oldCommit = new Date(
      NOW.getTime() - 25 * 60 * 60 * 1000,
    ).toISOString();
    const pr = makePr({
      headBranch: "sdo/impl/stale-change",
      lastCommitAt: oldCommit,
      isDraft: true,
    });
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [pr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
    });
    const status = state.changes[0]!;
    expect(status.state).toBe("implementing");
    expect(status.lease?.health).toBe("stale");
    expect(status.lease?.ageMs).toBe(25 * 60 * 60 * 1000);
    expect(state.staleLeases).toHaveLength(1);
    expect(state.staleLeases[0]?.change).toBe("stale-change");
    // PR remains untouched and still exists in output
    expect(status.implPr).toEqual(pr);
  });

  it("honors custom staleAfterMs and keeps fresh leases active", () => {
    const graph = makeGraph([makeInputNode("fresh")]);
    const tenMinutesAgo = new Date(NOW.getTime() - 10 * 60 * 1000).toISOString();
    const pr = makePr({
      headBranch: "sdo/impl/fresh",
      lastCommitAt: tenMinutesAgo,
      isDraft: true,
    });
    const active = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [pr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
      staleAfterMs: 60 * 60 * 1000,
    });
    expect(active.changes[0]?.lease?.health).toBe("active");
    expect(active.staleLeases).toEqual([]);

    const stale = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [pr],
      remoteLeaseBranches: [],
      forgeAvailable: true,
      now: NOW,
      staleAfterMs: 5 * 60 * 1000,
    });
    expect(stale.changes[0]?.lease?.health).toBe("stale");
    expect(stale.staleLeases).toHaveLength(1);
  });

  it("detects orphaned remote lease branches past orphanGraceMs", () => {
    const graph = makeGraph([makeInputNode("orphan-change")]);
    const branch: RemoteBranchRef = {
      name: "sdo/impl/orphan-change",
      headSha: "a".repeat(40),
      lastCommitAt: new Date(NOW.getTime() - 11 * 60 * 1000).toISOString(),
    };
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [],
      remoteLeaseBranches: [branch],
      forgeAvailable: true,
      now: NOW,
    });
    const status = state.changes[0]!;
    expect(status.state).toBe("spec_merged_blocked");
    expect(status.blockedReasons).toContain("orphaned-lease");
    expect(status.lease).toEqual({
      change: "orphan-change",
      health: "orphaned",
      owner: "unknown",
      branch: "sdo/impl/orphan-change",
      lastCommitAt: branch.lastCommitAt,
      ageMs: 11 * 60 * 1000,
    });
    expect(state.readyToClaim).toEqual([]);
    expect(state.orphanedLeases).toHaveLength(1);
    expect(state.orphanedLeases[0]?.health).toBe("orphaned");
  });

  it("respects orphan grace window and custom orphanGraceMs", () => {
    const graph = makeGraph([makeInputNode("grace-change")]);
    const branch: RemoteBranchRef = {
      name: "sdo/impl/grace-change",
      headSha: "b".repeat(40),
      lastCommitAt: new Date(NOW.getTime() - 5 * 60 * 1000).toISOString(),
    };
    const withinGrace = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [],
      remoteLeaseBranches: [branch],
      forgeAvailable: true,
      now: NOW,
    });
    expect(withinGrace.changes[0]?.state).toBe("spec_merged_blocked");
    expect(withinGrace.changes[0]?.blockedReasons).toContain(
      "lease-branch-pending-pr",
    );
    expect(withinGrace.changes[0]?.lease?.health).toBe("active");
    expect(withinGrace.orphanedLeases).toEqual([]);
    expect(withinGrace.readyToClaim).toEqual([]);

    const pastCustomGrace = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [],
      remoteLeaseBranches: [branch],
      forgeAvailable: true,
      now: NOW,
      orphanGraceMs: 60 * 1000,
    });
    expect(pastCustomGrace.changes[0]?.lease?.health).toBe("orphaned");
    expect(pastCustomGrace.orphanedLeases).toHaveLength(1);
  });

  it("does not treat a remote branch as orphaned when a matching Impl PR exists", () => {
    const graph = makeGraph([makeInputNode("owned-change")]);
    const pr = makePr({
      headBranch: "sdo/impl/owned-change",
      body: implBody("owned-change"),
      isDraft: true,
    });
    const state = derivePortfolioState({
      graph,
      archivedChanges: [],
      openPullRequests: [pr],
      remoteLeaseBranches: [
        {
          name: "sdo/impl/owned-change",
          headSha: "c".repeat(40),
          lastCommitAt: new Date(NOW.getTime() - 60 * 60 * 1000).toISOString(),
        },
      ],
      forgeAvailable: true,
      now: NOW,
    });
    expect(state.changes[0]?.state).toBe("implementing");
    expect(state.orphanedLeases).toEqual([]);
  });
});
