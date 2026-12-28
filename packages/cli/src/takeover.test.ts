import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseSdoPrTrailer } from "@gremlin961/sdo-forge";
import {
  FIXED_NOW,
  MockForgeAdapter,
  addMainChange,
  git,
  gitTrim,
  initCommittedRepo,
  makePr,
  prFilesAtHead,
  runCaptured,
  sdoTrailerBody,
  type TempRepo,
} from "./__tests__/fixtures.js";
import type { TakeoverPayload } from "./index.js";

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

const STALE_COMMIT_AT = "2026-12-25T00:00:00Z"; // 60h before FIXED_NOW (2026-12-27T12:00:00Z)
const ACTIVE_COMMIT_AT = "2026-12-27T11:30:00Z"; // 30m before FIXED_NOW
const ORPHAN_COMMIT_AT = "2026-12-27T10:00:00Z"; // 2h before FIXED_NOW (> 10m grace)

function createRemoteLeaseBranch(repo: TempRepo, change: string): string {
  const branch = `sdo/impl/${change}`;
  git(repo.cwd, ["checkout", "-b", branch, "origin/main"]);
  git(repo.cwd, ["commit", "--allow-empty", "-m", `chore(sdo): claim ${change}`]);
  const headSha = gitTrim(repo.cwd, ["rev-parse", "HEAD"]);
  git(repo.cwd, ["push", "origin", `${branch}:refs/heads/${branch}`]);
  git(repo.cwd, ["checkout", "main"]);
  git(repo.cwd, ["branch", "-D", branch]);
  return headSha;
}

describe("sdo takeover", () => {
  it("refuses active leases unless --force is explicitly passed", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-change" });
    const headSha = createRemoteLeaseBranch(repo, "alpha-change");

    const adapter = new MockForgeAdapter({
      pullRequests: [
        makePr({
          number: 50,
          headBranch: "sdo/impl/alpha-change",
          isDraft: true,
          author: "alice",
          headSha,
          lastCommitAt: ACTIVE_COMMIT_AT,
          body: sdoTrailerBody({
            change: "alpha-change",
            phase: "impl",
            harness: "codex",
            agentId: "bot-1",
          }),
        }),
      ],
      files: prFilesAtHead(repo.cwd, "alpha-change", headSha),
    });

    const refused = await runCaptured(
      ["takeover", "alpha-change", "--dry-run", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(refused.exitCode).toBe(1);
    const refusedPayload = refused.json<TakeoverPayload>();
    expect(refusedPayload.ok).toBe(false);
    expect(refusedPayload.error).toMatch(/still active/i);
    expect(refusedPayload.previousLease?.health).toBe("active");

    const forced = await runCaptured(
      ["takeover", "alpha-change", "--force", "--dry-run", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(forced.exitCode).toBe(0);
    const forcedPayload = forced.json<TakeoverPayload>();
    expect(forcedPayload.ok).toBe(true);
    expect(forcedPayload.dryRun).toBe(true);
    expect(forcedPayload.mode).toBe("resume");
    expect(adapter.expectedPushes).toHaveLength(0);
    expect(adapter.expectedDeletes).toHaveLength(0);
  });

  it("supports dry-run for stale PR (defaults to resume) and orphaned branch (defaults to reset) with zero mutations", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "stale-change" });
    addMainChange(repo.cwd, { change: "orphan-change" });
    const staleSha = createRemoteLeaseBranch(repo, "stale-change");
    const orphanSha = createRemoteLeaseBranch(repo, "orphan-change");

    const adapter = new MockForgeAdapter({
      pullRequests: [
        makePr({
          number: 51,
          headBranch: "sdo/impl/stale-change",
          isDraft: true,
          author: "alice",
          headSha: staleSha,
          lastCommitAt: STALE_COMMIT_AT,
          body: sdoTrailerBody({
            change: "stale-change",
            phase: "impl",
            harness: "claude",
            agentId: "w-1",
          }),
        }),
      ],
      remoteLeaseBranches: [
        {
          name: "sdo/impl/orphan-change",
          headSha: orphanSha,
          lastCommitAt: ORPHAN_COMMIT_AT,
        },
      ],
      files: prFilesAtHead(repo.cwd, "stale-change", staleSha),
    });

    const staleDry = await runCaptured(
      ["takeover", "stale-change", "--dry-run", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(staleDry.exitCode).toBe(0);
    const stalePayload = staleDry.json<TakeoverPayload>();
    expect(stalePayload.mode).toBe("resume");
    expect(stalePayload.previousLease).toMatchObject({
      health: "stale",
      owner: "alice",
      harness: "claude",
      agentId: "w-1",
      prNumber: 51,
      expectedHeadSha: staleSha,
    });

    const orphanDry = await runCaptured(
      ["takeover", "orphan-change", "--dry-run", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(orphanDry.exitCode).toBe(0);
    const orphanPayload = orphanDry.json<TakeoverPayload>();
    expect(orphanPayload.mode).toBe("reset");
    expect(orphanPayload.previousLease).toMatchObject({
      health: "orphaned",
      expectedHeadSha: orphanSha,
    });

    // Resume on orphaned lease must fail cleanly and instruct --mode reset.
    const orphanResume = await runCaptured(
      ["takeover", "orphan-change", "--mode", "resume", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(orphanResume.exitCode).toBe(1);
    expect(orphanResume.json<TakeoverPayload>().error).toMatch(/--mode reset/);
    expect(adapter.expectedPushes).toHaveLength(0);
    expect(adapter.expectedDeletes).toHaveLength(0);
    expect(adapter.closedPrs).toHaveLength(0);
  });

  it("resumes a stale Draft PR in place via CAS push, preserves upstream_contracts, and posts a handoff comment", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "upstream-a",
      design: "## Interface Contracts\n\n```ts\nexport type A = 1;\n```\n",
    });
    addMainChange(repo.cwd, {
      change: "downstream-b",
      dependsOn: [{ change: "upstream-a", mode: "contract", reason: "uses A" }],
    });
    const staleSha = createRemoteLeaseBranch(repo, "downstream-b");
    const recordedHash = `sha256:${"a".repeat(64)}` as const;

    const adapter = new MockForgeAdapter({
      pullRequests: [
        makePr({
          number: 52,
          url: "https://github.com/o/r/pull/52",
          headBranch: "sdo/impl/downstream-b",
          isDraft: true,
          author: "alice",
          headSha: staleSha,
          lastCommitAt: STALE_COMMIT_AT,
          body: sdoTrailerBody({
            change: "downstream-b",
            phase: "impl",
            harness: "codex",
            agentId: "dead-agent",
            upstreamContracts: { "upstream-a": recordedHash },
          }),
        }),
      ],
      files: prFilesAtHead(repo.cwd, "downstream-b", staleSha),
    });

    const result = await runCaptured(
      [
        "takeover",
        "downstream-b",
        "--mode",
        "resume",
        "--harness",
        "t3-code",
        "--agent",
        "new-worker",
        "--reason",
        "previous worker died",
        "--json",
      ],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(result.exitCode).toBe(0);
    const payload = result.json<TakeoverPayload>();
    expect(payload.ok).toBe(true);
    expect(payload.mode).toBe("resume");
    expect(payload.prNumber).toBe(52);
    expect(payload.upstreamContracts).toEqual({ "upstream-a": recordedHash });

    expect(adapter.expectedPushes).toEqual([
      {
        branch: "sdo/impl/downstream-b",
        localRef: "refs/heads/sdo/impl/downstream-b",
        expectedRemoteSha: staleSha,
      },
    ]);
    expect(adapter.trailerUpdates).toEqual([
      {
        prId: "52",
        meta: {
          version: "v1",
          change: "downstream-b",
          phase: "impl",
          harness: "t3-code",
          agent_id: "new-worker",
          upstream_contracts: { "upstream-a": recordedHash },
        },
      },
    ]);
    expect(adapter.prComments).toHaveLength(1);
    expect(adapter.prComments[0]?.body).toContain("previous worker died");
    expect(adapter.prComments[0]?.body).toContain(staleSha);
    expect(gitTrim(repo.cwd, ["branch", "--show-current"])).toBe(
      "sdo/impl/downstream-b",
    );
  });

  it("aborts resume with zero PR edits and restores branch on CAS mismatch", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "raced-resume" });
    const staleSha = createRemoteLeaseBranch(repo, "raced-resume");

    const adapter = new MockForgeAdapter({
      pullRequests: [
        makePr({
          number: 53,
          headBranch: "sdo/impl/raced-resume",
          isDraft: true,
          author: "alice",
          headSha: staleSha,
          lastCommitAt: STALE_COMMIT_AT,
          body: sdoTrailerBody({ change: "raced-resume", phase: "impl" }),
        }),
      ],
      files: prFilesAtHead(repo.cwd, "raced-resume", staleSha),
      pushExpectedResult: {
        ok: false,
        reason: "cas-mismatch",
        message: "stale info",
      },
    });

    const result = await runCaptured(
      ["takeover", "raced-resume", "--mode", "resume", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(result.exitCode).toBe(1);
    expect(result.json<TakeoverPayload>().error).toMatch(/CAS mismatch/i);
    expect(adapter.trailerUpdates).toHaveLength(0);
    expect(adapter.prComments).toHaveLength(0);
    expect(gitTrim(repo.cwd, ["branch", "--show-current"])).toBe("main");
  });

  it("resets a stale PR CAS-first: deletes remote ref, comments & closes stale PR, pushes fresh branch, opens replacement Draft PR", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "upstream-core",
      design: "## Interface Contracts\n\n```ts\nexport type Core = 1;\n```\n",
    });
    addMainChange(repo.cwd, {
      change: "reset-target",
      dependsOn: [{ change: "upstream-core", mode: "contract", reason: "uses Core" }],
    });
    const staleSha = createRemoteLeaseBranch(repo, "reset-target");

    const callOrder: string[] = [];
    const adapter = new MockForgeAdapter({
      pullRequests: [
        makePr({
          number: 54,
          url: "https://github.com/o/r/pull/54",
          headBranch: "sdo/impl/reset-target",
          isDraft: true,
          author: "alice",
          headSha: staleSha,
          lastCommitAt: STALE_COMMIT_AT,
          body: sdoTrailerBody({ change: "reset-target", phase: "impl" }),
        }),
      ],
      files: prFilesAtHead(repo.cwd, "reset-target", staleSha),
      deleteExpectedResult: (branch, expectedSha) => {
        callOrder.push(`delete:${branch}:${expectedSha}`);
        return { ok: true, branch };
      },
      pushLease: (branch) => {
        callOrder.push(`push-claim:${branch}`);
        return { ok: true, branch, headSha: "fresh-head-sha" };
      },
      createPrResult: (input) => {
        callOrder.push(`create-pr:${input.headBranch}`);
        return makePr({
          number: 60,
          url: "https://github.com/o/r/pull/60",
          title: input.title,
          headBranch: input.headBranch,
          baseBranch: input.baseBranch,
          isDraft: true,
          body: input.body,
        });
      },
    });
    const origComment = adapter.commentOnPullRequest.bind(adapter);
    adapter.commentOnPullRequest = async (prId, body) => {
      callOrder.push(`comment:${prId}`);
      return origComment(prId, body);
    };
    const origClose = adapter.closePullRequest.bind(adapter);
    adapter.closePullRequest = async (prId, comment) => {
      callOrder.push(`close:${prId}`);
      return origClose(prId, comment);
    };

    const result = await runCaptured(
      [
        "takeover",
        "reset-target",
        "--mode",
        "reset",
        "--harness",
        "t3-code",
        "--agent",
        "reset-bot",
        "--json",
      ],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(result.exitCode).toBe(0);
    const payload = result.json<TakeoverPayload>();
    expect(payload.ok).toBe(true);
    expect(payload.mode).toBe("reset");
    expect(payload.closedPrNumber).toBe(54);
    expect(payload.prNumber).toBe(60);
    expect(payload.headSha).toBe("fresh-head-sha");
    expect(payload.upstreamContracts["upstream-core"]).toMatch(
      /^sha256:[0-9a-f]{64}$/,
    );
    expect(callOrder).toEqual([
      `delete:sdo/impl/reset-target:${staleSha}`,
      "comment:54",
      "close:54",
      "push-claim:sdo/impl/reset-target",
      "create-pr:sdo/impl/reset-target",
    ]);

    const parsedTrailer = parseSdoPrTrailer(adapter.createdPrs[0]!.body);
    expect(parsedTrailer.ok).toBe(true);
    if (parsedTrailer.ok && parsedTrailer.value) {
      expect(parsedTrailer.value.harness).toBe("t3-code");
      expect(parsedTrailer.value.agent_id).toBe("reset-bot");
      expect(parsedTrailer.value.upstream_contracts?.["upstream-core"]).toBe(
        payload.upstreamContracts["upstream-core"],
      );
    }
  });

  it("aborts reset without closing the PR when CAS delete fails", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "raced-reset" });
    const staleSha = createRemoteLeaseBranch(repo, "raced-reset");

    const adapter = new MockForgeAdapter({
      pullRequests: [
        makePr({
          number: 55,
          headBranch: "sdo/impl/raced-reset",
          isDraft: true,
          author: "alice",
          headSha: staleSha,
          lastCommitAt: STALE_COMMIT_AT,
          body: sdoTrailerBody({ change: "raced-reset", phase: "impl" }),
        }),
      ],
      files: prFilesAtHead(repo.cwd, "raced-reset", staleSha),
      deleteExpectedResult: {
        ok: false,
        reason: "cas-mismatch",
        message: "stale info",
      },
    });

    const result = await runCaptured(
      ["takeover", "raced-reset", "--mode", "reset", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(result.exitCode).toBe(1);
    expect(result.json<TakeoverPayload>().error).toMatch(/CAS mismatch/i);
    expect(adapter.prComments).toHaveLength(0);
    expect(adapter.closedPrs).toHaveLength(0);
    expect(adapter.pushes).toHaveLength(0);
    expect(adapter.createdPrs).toHaveLength(0);
  });

  it("rejects offline mode and dirty working trees", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "dirty-target" });
    const staleSha = createRemoteLeaseBranch(repo, "dirty-target");

    const offlineAdapter = new MockForgeAdapter({ availability: "offline" });
    const offlineRes = await runCaptured(
      ["takeover", "dirty-target", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({
          adapter: offlineAdapter,
          offlineReason: "gh unavailable",
        }),
      },
    );
    expect(offlineRes.exitCode).toBe(1);
    expect(offlineRes.json<TakeoverPayload>().error).toMatch(/offline/i);

    writeFileSync(join(repo.cwd, "dirty.txt"), "uncommitted\n", "utf8");
    const onlineAdapter = new MockForgeAdapter({
      pullRequests: [
        makePr({
          number: 56,
          headBranch: "sdo/impl/dirty-target",
          isDraft: true,
          author: "alice",
          headSha: staleSha,
          lastCommitAt: STALE_COMMIT_AT,
          body: sdoTrailerBody({ change: "dirty-target", phase: "impl" }),
        }),
      ],
      files: prFilesAtHead(repo.cwd, "dirty-target", staleSha),
    });
    const dirtyRes = await runCaptured(["takeover", "dirty-target", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter: onlineAdapter }),
    });
    expect(dirtyRes.exitCode).toBe(1);
    expect(dirtyRes.json<TakeoverPayload>().error).toMatch(/uncommitted/i);
  });
});
