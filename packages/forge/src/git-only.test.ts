import { describe, expect, it } from "vitest";
import type { CommandResult, CommandRunner } from "./adapter.js";
import { GitOnlyAdapter } from "./git-only.js";

interface Call {
  cmd: string;
  args: readonly string[];
  options?: { cwd?: string; stdin?: string };
}

function makeRunner(
  handler: (call: Call) => CommandResult | Promise<CommandResult>,
): { runner: CommandRunner; calls: Call[] } {
  const calls: Call[] = [];
  const runner: CommandRunner = async (cmd, args, options) => {
    const call = { cmd, args, ...(options ? { options } : {}) };
    calls.push(call);
    return handler(call);
  };
  return { runner, calls };
}

describe("GitOnlyAdapter", () => {
  it("reports offline availability and returns no forge PRs", async () => {
    const { runner } = makeRunner(() => ({ stdout: "", stderr: "", exitCode: 0 }));
    const adapter = new GitOnlyAdapter({ cwd: "/repo", runner });
    expect(adapter.availability).toBe("offline");
    await expect(adapter.listOpenPullRequests()).resolves.toEqual([]);
  });

  it("fails explicitly with offline errors on forge-only operations", async () => {
    const { runner, calls } = makeRunner(() => ({
      stdout: "",
      stderr: "",
      exitCode: 0,
    }));
    const adapter = new GitOnlyAdapter({ cwd: "/repo", runner });
    await expect(adapter.getPullRequestChangedFiles("12", "openspec/")).rejects.toThrow(
      /offline/i,
    );
    await expect(
      adapter.createDraftPullRequest({
        title: "t",
        body: "b",
        headBranch: "sdo/impl/x",
        baseBranch: "main",
      }),
    ).rejects.toThrow(/offline/i);
    await expect(
      adapter.updatePullRequestTrailer("12", {
        version: "v1",
        change: "x",
        phase: "impl",
      }),
    ).rejects.toThrow(/offline/i);
    await expect(
      adapter.commentOnPullRequest("12", "note"),
    ).rejects.toThrow(/offline/i);
    await expect(adapter.closePullRequest("12")).rejects.toThrow(/offline/i);
    expect(calls).toHaveLength(0);
  });

  it("reads files from git refs and returns null for absent paths", async () => {
    const { runner } = makeRunner(({ args }) => {
      if (args[0] === "show" && args[1] === "origin/main:openspec/changes/a/tasks.md") {
        return { stdout: "# Tasks\n", stderr: "", exitCode: 0 };
      }
      return {
        stdout: "",
        stderr: "fatal: path 'missing.md' does not exist in 'origin/main'",
        exitCode: 128,
      };
    });
    const adapter = new GitOnlyAdapter({ cwd: "/repo", runner });
    await expect(
      adapter.readFileAtRef("origin/main", "openspec/changes/a/tasks.md"),
    ).resolves.toBe("# Tasks\n");
    await expect(
      adapter.readFileAtRef("origin/main", "openspec/changes/a/missing.md"),
    ).resolves.toBeNull();
  });

  it("lists local origin lease refs filtered by prefix with commit timestamps", async () => {
    const nul = "\u0000";
    const output = [
      `refs/remotes/origin/sdo/impl/auth-v2${nul}${"1".repeat(40)}${nul}2026-12-26T10:00:00+00:00`,
      `refs/remotes/origin/sdo/impl/other${nul}${"2".repeat(40)}${nul}2026-12-26T11:00:00+00:00`,
      `refs/remotes/origin/sdo/spec/foo${nul}${"3".repeat(40)}${nul}2026-12-26T12:00:00+00:00`,
      `refs/remotes/origin/main${nul}${"4".repeat(40)}${nul}2026-12-26T13:00:00+00:00`,
    ].join("\n");
    const { runner, calls } = makeRunner(() => ({
      stdout: output,
      stderr: "",
      exitCode: 0,
    }));
    const adapter = new GitOnlyAdapter({ cwd: "/repo", runner });
    const branches = await adapter.listRemoteLeaseBranches("sdo/impl/");
    expect(branches).toEqual([
      {
        name: "sdo/impl/auth-v2",
        headSha: "1".repeat(40),
        lastCommitAt: "2026-12-26T10:00:00+00:00",
      },
      {
        name: "sdo/impl/other",
        headSha: "2".repeat(40),
        lastCommitAt: "2026-12-26T11:00:00+00:00",
      },
    ]);
    expect(calls[0]?.cmd).toBe("git");
    expect(calls[0]?.args[0]).toBe("for-each-ref");
  });

  it("defaults the lease prefix to sdo/impl/", async () => {
    const nul = "\u0000";
    const { runner } = makeRunner(() => ({
      stdout: `refs/remotes/origin/sdo/impl/a${nul}${"a".repeat(40)}${nul}2026-12-26T10:00:00+00:00\n`,
      stderr: "",
      exitCode: 0,
    }));
    const adapter = new GitOnlyAdapter({ cwd: "/repo", runner });
    const branches = await adapter.listRemoteLeaseBranches();
    expect(branches.map((b) => b.name)).toEqual(["sdo/impl/a"]);
  });

  it("still supports the atomic CAS lease push via git", async () => {
    const { runner, calls } = makeRunner(({ args }) => {
      if (args[0] === "push") {
        return { stdout: "", stderr: "stale info", exitCode: 1 };
      }
      return { stdout: "", stderr: "", exitCode: 0 };
    });
    const adapter = new GitOnlyAdapter({ cwd: "/repo", runner });
    const result = await adapter.pushLeaseBranchAtomically("sdo/impl/x", "HEAD");
    expect(result).toMatchObject({ ok: false, reason: "already-claimed" });
    expect(calls[0]?.args).toContain(
      "--force-with-lease=refs/heads/sdo/impl/x:",
    );
  });
});
