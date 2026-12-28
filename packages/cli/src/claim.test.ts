import { afterEach, describe, expect, it } from "vitest";
import { parseSdoPrTrailer, type ForgeAdapter } from "@gremlin961/sdo-forge";
import {
  FIXED_NOW,
  MockForgeAdapter,
  addMainChange,
  createTestRunner,
  git,
  gitTrim,
  initCommittedRepo,
  pushMain,
  runCaptured,
  writeChange,
  writeRepoFiles,
  type TempRepo,
} from "./__tests__/fixtures.js";
import type { ClaimPayload } from "./index.js";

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

function onlineAdapter(adapter: ForgeAdapter) {
  return async () => ({ adapter });
}

function currentBranch(cwd: string): string {
  return gitTrim(cwd, ["branch", "--show-current"]);
}

function remoteRefSha(repo: TempRepo, branch: string): string {
  try {
    return gitTrim(repo.remoteDir, ["rev-parse", `refs/heads/${branch}`]);
  } catch {
    return "";
  }
}

const ARCHIVED_DESIGN =
  "## Context\n\nArchived upstream.\n\n## Interface Contracts\n\n```ts\nexport type Alpha = string;\n```\n";

describe("sdo claim --dry-run", () => {
  it("validates eligibility and computes expected branch and upstream contracts without mutations", async () => {
    const repo = committedRepo();
    writeChange(repo.cwd, {
      change: "alpha-upstream",
      archivedDate: "2026-12-26",
      design: ARCHIVED_DESIGN,
    });
    addMainChange(repo.cwd, {
      change: "beta-consumer",
      dependsOn: [
        { change: "alpha-upstream", mode: "contract", reason: "uses alpha" },
      ],
    });
    pushMain(repo.cwd);
    const adapter = new MockForgeAdapter({ cwd: repo.cwd });

    const result = await runCaptured(
      ["claim", "beta-consumer", "--dry-run", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(result.exitCode).toBe(0);
    const payload = result.json<ClaimPayload>();
    expect(payload.ok).toBe(true);
    expect(payload.dryRun).toBe(true);
    expect(payload.change).toBe("beta-consumer");
    expect(payload.branch).toBe("sdo/impl/beta-consumer");
    expect(payload.prNumber).toBeUndefined();
    expect(payload.prUrl).toBeUndefined();
    expect(payload.headSha).toBeUndefined();
    expect(payload.error).toBeUndefined();
    expect(Object.keys(payload.upstreamContracts)).toEqual(["alpha-upstream"]);
    expect(payload.upstreamContracts["alpha-upstream"]).toMatch(
      /^sha256:[0-9a-f]{64}$/,
    );

    // Zero mutations: no pushes, no PRs, branch and remote unchanged (even with dirty tree).
    writeRepoFiles(repo.cwd, { "README.md": "# dirty\n" });
    const dirtyDryRun = await runCaptured(
      ["claim", "beta-consumer", "--dry-run"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(dirtyDryRun.exitCode).toBe(0);
    expect(dirtyDryRun.stdout).toContain(
      "Dry run: 'beta-consumer' is eligible to claim.",
    );
    expect(dirtyDryRun.stdout).toContain("Branch: sdo/impl/beta-consumer");
    expect(dirtyDryRun.stdout).toContain("Upstream contracts:");
    expect(dirtyDryRun.stdout).toContain("alpha-upstream: sha256:");
    expect(adapter.pushes).toEqual([]);
    expect(adapter.createdPrs).toEqual([]);
    expect(currentBranch(repo.cwd)).toBe("main");
    expect(remoteRefSha(repo, "sdo/impl/beta-consumer")).toBe("");
  });

  it("prints a human dry-run receipt with no upstream contracts when none are declared", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter({ cwd: repo.cwd });
    const result = await runCaptured(["claim", "alpha-ready", "--dry-run"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Dry run: 'alpha-ready' is eligible to claim.");
    expect(result.stdout).toContain("Branch: sdo/impl/alpha-ready");
    expect(result.stdout).toContain("Upstream contracts: (none)");
  });

  it("fails with exit 1 for unknown changes", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter({ cwd: repo.cwd });
    const result = await runCaptured(
      ["claim", "no-such-change", "--dry-run", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(result.exitCode).toBe(1);
    const payload = result.json<ClaimPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("not found");
  });

  it("fails with exit 1 when the change is not ready_to_claim", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-core" });
    addMainChange(repo.cwd, {
      change: "blocked-change",
      dependsOn: [{ change: "alpha-core", mode: "hard" }],
    });
    const adapter = new MockForgeAdapter({ cwd: repo.cwd });
    const result = await runCaptured(
      ["claim", "blocked-change", "--dry-run", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(result.exitCode).toBe(1);
    const payload = result.json<ClaimPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("not ready to claim");
    expect(payload.error).toContain("spec_merged_blocked");
  });

  it("fails with exit 1 when blocking conflict errors exist", async () => {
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
    const adapter = new MockForgeAdapter({ cwd: repo.cwd });
    const result = await runCaptured(
      ["claim", "one-change", "--dry-run", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(result.exitCode).toBe(1);
    const payload = result.json<ClaimPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("Blocking conflict errors");
  });
});

describe("sdo claim live", () => {
  it("creates the lease branch off origin/main, pushes atomically, and opens a Draft PR with trailer", async () => {
    const repo = committedRepo();
    writeChange(repo.cwd, {
      change: "alpha-upstream",
      archivedDate: "2026-12-26",
      design: ARCHIVED_DESIGN,
    });
    addMainChange(repo.cwd, {
      change: "beta-consumer",
      dependsOn: [
        { change: "alpha-upstream", mode: "contract", reason: "uses alpha" },
      ],
    });
    pushMain(repo.cwd);
    const adapter = new MockForgeAdapter({ cwd: repo.cwd });

    const result = await runCaptured(
      [
        "claim",
        "beta-consumer",
        "--harness",
        "codex",
        "--agent",
        "thread-1",
        "--json",
      ],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(result.exitCode).toBe(0);
    const payload = result.json<ClaimPayload>();
    expect(payload.ok).toBe(true);
    expect(payload.dryRun).toBe(false);
    expect(payload.change).toBe("beta-consumer");
    expect(payload.branch).toBe("sdo/impl/beta-consumer");
    expect(payload.prNumber).toBe(42);
    expect(payload.prUrl).toBe("https://github.com/example/repo/pull/42");
    const branchHead = gitTrim(repo.cwd, [
      "rev-parse",
      "refs/heads/sdo/impl/beta-consumer",
    ]);
    expect(payload.headSha).toBe(branchHead);
    expect(payload.upstreamContracts).toEqual({
      "alpha-upstream": expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
    });
    expect(payload.error).toBeUndefined();

    // Git state: branch exists locally off origin/main with the empty lease commit,
    // is checked out, and exists on the bare remote.
    expect(currentBranch(repo.cwd)).toBe("sdo/impl/beta-consumer");
    expect(gitTrim(repo.cwd, ["log", "-1", "--format=%s"])).toBe(
      "chore(sdo): claim beta-consumer",
    );
    expect(remoteRefSha(repo, "sdo/impl/beta-consumer")).toBe(branchHead);
    expect(adapter.pushes).toEqual([
      {
        branch: "sdo/impl/beta-consumer",
        localRef: "refs/heads/sdo/impl/beta-consumer",
      },
    ]);

    // Draft PR with sdo:v1 trailer including upstream_contracts.
    expect(adapter.createdPrs).toHaveLength(1);
    const created = adapter.createdPrs[0]!;
    expect(created.headBranch).toBe("sdo/impl/beta-consumer");
    expect(created.baseBranch).toBe("main");
    expect(created.title).toContain("beta-consumer");
    const trailer = parseSdoPrTrailer(created.body);
    expect(trailer.ok).toBe(true);
    if (trailer.ok) {
      expect(trailer.value).toEqual({
        version: "v1",
        change: "beta-consumer",
        phase: "impl",
        harness: "codex",
        agent_id: "thread-1",
        upstream_contracts: payload.upstreamContracts,
      });
    }
  });

  it("prints a human live claim receipt", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const adapter = new MockForgeAdapter({ cwd: repo.cwd });
    const result = await runCaptured(
      ["claim", "alpha-ready", "--harness", "claude-code"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: onlineAdapter(adapter),
      },
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(
      "Claimed 'alpha-ready' on branch 'sdo/impl/alpha-ready'.",
    );
    expect(result.stdout).toContain(
      "Draft PR: https://github.com/example/repo/pull/42",
    );
    expect(result.stdout).toContain("Head: ");
    const trailer = parseSdoPrTrailer(adapter.createdPrs[0]!.body);
    expect(trailer.ok && trailer.value?.harness).toBe("claude-code");
  });

  it("aborts cleanly when the working tree is dirty, without creating branches or PRs", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "dirty-change" });
    writeRepoFiles(repo.cwd, { "README.md": "# uncommitted change\n" });
    const adapter = new MockForgeAdapter({ cwd: repo.cwd });

    const result = await runCaptured(["claim", "dirty-change", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(result.exitCode).toBe(1);
    const payload = result.json<ClaimPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("uncommitted changes");
    expect(adapter.pushes).toEqual([]);
    expect(adapter.createdPrs).toEqual([]);
    expect(currentBranch(repo.cwd)).toBe("main");
    expect(
      gitTrim(repo.cwd, ["branch", "--list", "sdo/impl/dirty-change"]),
    ).toBe("");
    expect(remoteRefSha(repo, "sdo/impl/dirty-change")).toBe("");
  });

  it("fails safely on a race: already-claimed remote branch is never overwritten and original branch is restored", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "raced-change" });
    // Someone else pushed the lease branch after our eligibility check.
    git(repo.cwd, [
      "push",
      "origin",
      "main:refs/heads/sdo/impl/raced-change",
    ]);
    const existingSha = remoteRefSha(repo, "sdo/impl/raced-change");
    expect(existingSha).not.toBe("");
    const adapter = new MockForgeAdapter({ cwd: repo.cwd });

    const result = await runCaptured(["claim", "raced-change", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(result.exitCode).toBe(1);
    const payload = result.json<ClaimPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("already claimed");
    expect(currentBranch(repo.cwd)).toBe("main");
    expect(remoteRefSha(repo, "sdo/impl/raced-change")).toBe(existingSha);
    expect(adapter.createdPrs).toEqual([]);
    expect(adapter.pushes).toHaveLength(1);
  });

  it("fails safely with exit 1 when the adapter reports a push race", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "fake-race" });
    const adapter = new MockForgeAdapter({
      cwd: repo.cwd,
      pushLease: () => ({
        ok: false,
        reason: "already-claimed",
        message: "stale info",
      }),
    });

    const result = await runCaptured(["claim", "fake-race"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Claim failed:");
    expect(result.stderr).toContain("already claimed");
    expect(currentBranch(repo.cwd)).toBe("main");
    expect(adapter.createdPrs).toEqual([]);
    expect(remoteRefSha(repo, "sdo/impl/fake-race")).toBe("");
  });

  it("refuses to claim when offline", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });

    const offlineAdapter = new MockForgeAdapter({
      cwd: repo.cwd,
      availability: "offline",
    });
    const result = await runCaptured(
      ["claim", "alpha-ready", "--dry-run", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({
          adapter: offlineAdapter,
          offlineReason: "gh unavailable: not logged in",
        }),
      },
    );
    expect(result.exitCode).toBe(1);
    const payload = result.json<ClaimPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("offline");
    expect(payload.error).toContain("gh unavailable: not logged in");
    expect(offlineAdapter.pushes).toEqual([]);
    expect(offlineAdapter.createdPrs).toEqual([]);
    expect(currentBranch(repo.cwd)).toBe("main");
    expect(remoteRefSha(repo, "sdo/impl/alpha-ready")).toBe("");
  });

  it("refuses to claim offline via the default gh auth probe", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const runner = createTestRunner({
      gh: { stdout: "", stderr: "gh auth status: not logged in", exitCode: 1 },
    });
    const result = await runCaptured(
      ["claim", "alpha-ready", "--dry-run", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        runner,
      },
    );
    expect(result.exitCode).toBe(1);
    const payload = result.json<ClaimPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("offline");
    expect(payload.error).toContain("gh unavailable");
    expect(currentBranch(repo.cwd)).toBe("main");
  });

  it("never force-pushes when the local branch already exists", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "existing-local" });
    // Create a conflicting local branch ahead of main.
    git(repo.cwd, ["checkout", "-b", "sdo/impl/existing-local"]);
    writeRepoFiles(repo.cwd, { "other.txt": "local only\n" });
    git(repo.cwd, ["add", "-A"]);
    git(repo.cwd, ["commit", "-m", "local work"]);
    const localSha = gitTrim(repo.cwd, ["rev-parse", "HEAD"]);
    git(repo.cwd, ["checkout", "main"]);
    const adapter = new MockForgeAdapter({ cwd: repo.cwd });

    const result = await runCaptured(["claim", "existing-local", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: onlineAdapter(adapter),
    });
    expect(result.exitCode).toBe(1);
    expect(result.json<ClaimPayload>().ok).toBe(false);
    expect(gitTrim(repo.cwd, ["rev-parse", "sdo/impl/existing-local"])).toBe(
      localSha,
    );
    expect(remoteRefSha(repo, "sdo/impl/existing-local")).toBe("");
    expect(adapter.createdPrs).toEqual([]);
  });
});
