import { describe, expect, it } from "vitest";
import type { CommandResult, CommandRunner } from "./adapter.js";
import { GitHubForgeAdapter } from "./github.js";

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

function queryOf(call: Call): string {
  return call.args.find((arg) => arg.startsWith("query=")) ?? "";
}


function jsonResponse(payload: unknown): CommandResult {
  return { stdout: JSON.stringify(payload), stderr: "", exitCode: 0 };
}

function prNode(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    number: 12,
    url: "https://github.com/o/r/pull/12",
    title: "Impl change",
    headRefName: "sdo/impl/my-change",
    baseRefName: "main",
    isDraft: true,
    author: { login: "alice" },
    labels: { nodes: [{ name: "sdo:impl" }] },
    headRefOid: "abc123",
    body: "PR body",
    commits: {
      nodes: [{ commit: { committedDate: "2026-12-26T00:00:00Z" } }],
    },
    statusCheckRollup: {
      contexts: {
        nodes: [
          { __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" },
          { __typename: "StatusContext", state: "SUCCESS" },
        ],
      },
    },
    ...overrides,
  };
}

describe("GitHubForgeAdapter listOpenPullRequests", () => {
  it("fetches open PRs in paginated GraphQL calls and normalizes metadata", async () => {
    const page1 = {
      data: {
        repository: {
          pullRequests: {
            pageInfo: { hasNextPage: true, endCursor: "cursor-1" },
            nodes: [prNode({ number: 12 })],
          },
        },
      },
    };
    const page2 = {
      data: {
        repository: {
          pullRequests: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              prNode({
                number: 13,
                url: "https://github.com/o/r/pull/13",
                headRefName: "feat/legacy",
                title: "Spec change",
                isDraft: false,
                author: { login: "bob" },
                labels: { nodes: [{ name: "sdo:spec" }, { name: null }] },
                headRefOid: "def456",
                body: "Spec body",
                commits: {
                  nodes: [{ commit: { committedDate: "2026-12-25T12:00:00Z" } }],
                },
                statusCheckRollup: null,
              }),
            ],
          },
        },
      },
    };
    const { runner, calls } = makeRunner((call) => {
      if (queryOf(call).includes("pullRequests")) {
        const cursorArg = call.args.find((a) => a.startsWith("cursor="));
        if (!cursorArg) {
          expect(call.args.some((a) => a.startsWith("cursor="))).toBe(false);
          return jsonResponse(page1);
        }
        expect(cursorArg).toBe("cursor=cursor-1");
        return jsonResponse(page2);
      }
      throw new Error(`unexpected call ${call.cmd} ${call.args.join(" ")}`);
    });

    const adapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner,
    });
    const prs = await adapter.listOpenPullRequests();
    expect(prs).toHaveLength(2);
    expect(prs[0]).toEqual({
      id: "12",
      number: 12,
      url: "https://github.com/o/r/pull/12",
      title: "Impl change",
      headBranch: "sdo/impl/my-change",
      baseBranch: "main",
      isDraft: true,
      author: "alice",
      labels: ["sdo:impl"],
      headSha: "abc123",
      lastCommitAt: "2026-12-26T00:00:00Z",
      body: "PR body",
      checksState: "passing",
    });
    expect(prs[1]).toMatchObject({
      id: "13",
      number: 13,
      headBranch: "feat/legacy",
      isDraft: false,
      author: "bob",
      labels: ["sdo:spec"],
      checksState: "none",
    });
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.cmd).toBe("gh");
      expect(call.args.slice(0, 2)).toEqual(["api", "graphql"]);
      expect(call.args).toContain("-F");
      expect(call.args).toContain("owner=o");
      expect(call.args).toContain("name=r");
    }
  });

  it("normalizes mixed CheckRun and StatusContext rollups", async () => {
    const nodes = [
      prNode({
        number: 1,
        statusCheckRollup: {
          contexts: {
            nodes: [
              { __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" },
              { __typename: "StatusContext", state: "PENDING" },
            ],
          },
        },
      }),
      prNode({
        number: 2,
        statusCheckRollup: {
          contexts: {
            nodes: [
              { __typename: "CheckRun", status: "IN_PROGRESS", conclusion: null },
              { __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" },
            ],
          },
        },
      }),
      prNode({
        number: 3,
        statusCheckRollup: {
          contexts: {
            nodes: [
              { __typename: "CheckRun", status: "QUEUED", conclusion: null },
              { __typename: "StatusContext", state: "FAILURE" },
            ],
          },
        },
      }),
      prNode({
        number: 4,
        statusCheckRollup: null,
      }),
      prNode({
        number: 5,
        statusCheckRollup: {
          contexts: {
            nodes: [
              { __typename: "MysteryCheck", status: "COMPLETED", conclusion: "SUCCESS" },
            ],
          },
        },
      }),
      prNode({
        number: 6,
        statusCheckRollup: {
          contexts: {
            nodes: [
              { __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" },
              { __typename: "StatusContext", state: "SUCCESS" },
              { __typename: "CheckRun", status: "COMPLETED", conclusion: "NEUTRAL" },
            ],
          },
        },
      }),
    ];
    const { runner } = makeRunner((call) => {
      if (queryOf(call).includes("pullRequests")) {
        return jsonResponse({
          data: {
            repository: {
              pullRequests: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes,
              },
            },
          },
        });
      }
      throw new Error("unexpected call");
    });
    const adapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner,
    });
    const prs = await adapter.listOpenPullRequests();
    expect(prs.map((pr) => [pr.number, pr.checksState])).toEqual([
      [1, "pending"],
      [2, "failing"],
      [3, "failing"],
      [4, "none"],
      [5, "unknown"],
      [6, "passing"],
    ]);
  });

  it("auto-detects the repository via gh repo view when repo is omitted", async () => {
    const { runner, calls } = makeRunner((call) => {
      if (call.args[0] === "repo" && call.args[1] === "view") {
        return { stdout: "owner/name\n", stderr: "", exitCode: 0 };
      }
      if (queryOf(call).includes("pullRequests")) {
        return jsonResponse({
          data: {
            repository: {
              pullRequests: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [],
              },
            },
          },
        });
      }
      throw new Error("unexpected call");
    });
    const adapter = new GitHubForgeAdapter({ cwd: "/repo", runner });
    await expect(adapter.listOpenPullRequests()).resolves.toEqual([]);
    expect(calls[0]?.cmd).toBe("gh");
    expect(calls[0]?.args).toEqual([
      "repo",
      "view",
      "--json",
      "nameWithOwner",
      "--jq",
      ".nameWithOwner",
    ]);
    expect(calls[1]?.args).toContain("owner=owner");
    expect(calls[1]?.args).toContain("name=name");
  });

  it("throws when GraphQL returns errors", async () => {
    const { runner } = makeRunner(() =>
      jsonResponse({ errors: [{ message: "API rate limit exceeded" }] }),
    );
    const adapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner,
    });
    await expect(adapter.listOpenPullRequests()).rejects.toThrow(
      /API rate limit exceeded/,
    );
  });
});

describe("GitHubForgeAdapter file inspection", () => {
  it("filters changed files to the requested path prefix and normalizes POSIX paths", async () => {
    const { runner, calls } = makeRunner((call) => {
      if (call.args[0] === "api" && call.args[1] === "repos/o/r/pulls/12/files") {
        return {
          stdout:
            "src/app.ts\nopenspec\\changes\\a\\specs\\x\\spec.md\nsrc/other.ts\nopenspec/changes/a/design.md\n./openspec/changes/a/design.md\n",
          stderr: "",
          exitCode: 0,
        };
      }
      throw new Error("unexpected call");
    });
    const adapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner,
    });
    const files = await adapter.getPullRequestChangedFiles("12", "openspec/");
    expect(files).toEqual([
      "openspec/changes/a/specs/x/spec.md",
      "openspec/changes/a/design.md",
    ]);
    expect(calls[0]?.args).toContain("--paginate");
  });

  it("returns all files when no path prefix is supplied and accepts PR URLs", async () => {
    const { runner } = makeRunner((call) => {
      if (call.args[0] === "api" && call.args[1] === "repos/o/r/pulls/9/files") {
        return { stdout: "a.ts\nb.ts\n", stderr: "", exitCode: 0 };
      }
      throw new Error("unexpected call");
    });
    const adapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner,
    });
    await expect(
      adapter.getPullRequestChangedFiles("https://github.com/o/r/pull/9"),
    ).resolves.toEqual(["a.ts", "b.ts"]);
  });

  it("reads raw file contents at a ref and returns null for missing files", async () => {
    const { runner } = makeRunner((call) => {
      const target = call.args.find((arg) => arg.startsWith("repos/o/r/contents/"));
      if (target === "repos/o/r/contents/openspec/changes/a/tasks.md?ref=deadbeef") {
        return { stdout: "# Tasks\n", stderr: "", exitCode: 0 };
      }
      if (target === "repos/o/r/contents/openspec/missing.md?ref=deadbeef") {
        return {
          stdout: "",
          stderr: "gh: Not Found (HTTP 404)",
          exitCode: 1,
        };
      }
      return { stdout: "", stderr: "gh: Internal Server Error (HTTP 500)", exitCode: 1 };
    });
    const adapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner,
    });
    await expect(
      adapter.readFileAtRef("deadbeef", "openspec/changes/a/tasks.md"),
    ).resolves.toBe("# Tasks\n");
    await expect(
      adapter.readFileAtRef("deadbeef", "openspec/missing.md"),
    ).resolves.toBeNull();
    await expect(
      adapter.readFileAtRef("deadbeef", "openspec/broken.md"),
    ).rejects.toThrow(/HTTP 500/);
  });
});

describe("GitHubForgeAdapter lease branches and mutations", () => {
  it("lists remote lease branches via GraphQL refs with pagination", async () => {
    const { runner, calls } = makeRunner((call) => {
      const query = queryOf(call);
      if (query.includes("refs(refPrefix")) {
        const cursorArg = call.args.find((a) => a.startsWith("cursor="));
        if (!cursorArg) {
          return jsonResponse({
            data: {
              repository: {
                refs: {
                  pageInfo: { hasNextPage: true, endCursor: "ref-cursor" },
                  nodes: [
                    {
                      name: "refs/heads/sdo/impl/auth-v2",
                      target: {
                        oid: "1".repeat(40),
                        committedDate: "2026-12-26T10:00:00Z",
                      },
                    },
                    {
                      name: "refs/heads/sdo/spec/other",
                      target: {
                        oid: "3".repeat(40),
                        committedDate: "2026-12-26T12:00:00Z",
                      },
                    },
                  ],
                },
              },
            },
          });
        }
        return jsonResponse({
          data: {
            repository: {
              refs: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  {
                    name: "refs/heads/sdo/impl/zeta",
                    target: {
                      oid: "2".repeat(40),
                      committedDate: "2026-12-26T11:00:00Z",
                    },
                  },
                ],
              },
            },
          },
        });
      }
      throw new Error("unexpected call");
    });
    const adapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner,
    });
    const branches = await adapter.listRemoteLeaseBranches("sdo/impl/");
    expect(branches).toEqual([
      {
        name: "sdo/impl/auth-v2",
        headSha: "1".repeat(40),
        lastCommitAt: "2026-12-26T10:00:00Z",
      },
      {
        name: "sdo/impl/zeta",
        headSha: "2".repeat(40),
        lastCommitAt: "2026-12-26T11:00:00Z",
      },
    ]);
    expect(calls[0]?.args).toContain("prefix=refs/heads/sdo/impl/");
    expect(calls).toHaveLength(2);
  });

  it("pushes lease branches atomically and reports headSha", async () => {
    const { runner, calls } = makeRunner((call) => {
      if (call.args[0] === "push") {
        return { stdout: "", stderr: "", exitCode: 0 };
      }
      if (call.args[0] === "rev-parse") {
        return { stdout: "cafebabe\n", stderr: "", exitCode: 0 };
      }
      throw new Error("unexpected call");
    });
    const adapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner,
    });
    const result = await adapter.pushLeaseBranchAtomically(
      "sdo/impl/auth-v2",
      "HEAD",
    );
    expect(result).toEqual({
      ok: true,
      branch: "sdo/impl/auth-v2",
      headSha: "cafebabe",
    });
    expect(calls[0]).toMatchObject({
      cmd: "git",
      args: [
        "push",
        "--force-with-lease=refs/heads/sdo/impl/auth-v2:",
        "origin",
        "HEAD:refs/heads/sdo/impl/auth-v2",
      ],
      options: { cwd: "/repo" },
    });
  });

  it("classifies race rejections as already-claimed and other failures as git-error", async () => {
    const rejected = makeRunner(() => ({
      stdout: "",
      stderr:
        " ! [rejected] HEAD -> sdo/impl/auth-v2 (stale info)\nerror: failed to push some refs",
      exitCode: 1,
    }));
    const adapter1 = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner: rejected.runner,
    });
    await expect(
      adapter1.pushLeaseBranchAtomically("sdo/impl/auth-v2", "HEAD"),
    ).resolves.toMatchObject({ ok: false, reason: "already-claimed" });

    const network = makeRunner(() => ({
      stdout: "",
      stderr: "fatal: unable to access remote: Could not resolve host",
      exitCode: 128,
    }));
    const adapter2 = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner: network.runner,
    });
    await expect(
      adapter2.pushLeaseBranchAtomically("sdo/impl/auth-v2", "HEAD"),
    ).resolves.toMatchObject({ ok: false, reason: "git-error" });
  });

  it("creates Draft PRs and returns a summary", async () => {
    const { runner, calls } = makeRunner((call) => {
      if (call.cmd === "gh" && call.args[0] === "pr" && call.args[1] === "create") {
        return {
          stdout: "https://github.com/o/r/pull/42\n",
          stderr: "",
          exitCode: 0,
        };
      }
      if (call.cmd === "gh" && call.args[0] === "api" && call.args[1] === "user") {
        return { stdout: "alice\n", stderr: "", exitCode: 0 };
      }
      if (call.cmd === "git" && call.args[0] === "log") {
        return {
          stdout: `${"f".repeat(40)}\u00002026-12-26T09:30:00+00:00\n`,
          stderr: "",
          exitCode: 0,
        };
      }
      throw new Error("unexpected call");
    });
    const adapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner,
    });
    const summary = await adapter.createDraftPullRequest({
      title: "Impl change",
      body: "Body\n\n<!-- sdo:v1\n...-->",
      headBranch: "sdo/impl/auth-v2",
      baseBranch: "main",
      labels: ["sdo:impl"],
    });
    expect(summary).toEqual({
      id: "42",
      number: 42,
      url: "https://github.com/o/r/pull/42",
      title: "Impl change",
      headBranch: "sdo/impl/auth-v2",
      baseBranch: "main",
      isDraft: true,
      author: "alice",
      labels: ["sdo:impl"],
      headSha: "f".repeat(40),
      lastCommitAt: "2026-12-26T09:30:00+00:00",
      body: "Body\n\n<!-- sdo:v1\n...-->",
      checksState: "none",
    });
    expect(calls[0]?.args).toEqual([
      "pr",
      "create",
      "--draft",
      "--base",
      "main",
      "--head",
      "sdo/impl/auth-v2",
      "--title",
      "Impl change",
      "--body",
      "Body\n\n<!-- sdo:v1\n...-->",
      "--label",
      "sdo:impl",
    ]);
  });

  it("updates a PR trailer while preserving existing body prose", async () => {
    const existingBody = "Human prose\n\n<!-- sdo:v1\nchange: old\nphase: impl\n-->\nMore";
    const { runner, calls } = makeRunner((call) => {
      if (call.cmd === "gh" && call.args[0] === "pr" && call.args[1] === "view") {
        return jsonResponse({ body: existingBody });
      }
      if (call.cmd === "gh" && call.args[0] === "pr" && call.args[1] === "edit") {
        return { stdout: "", stderr: "", exitCode: 0 };
      }
      throw new Error("unexpected call");
    });
    const adapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner,
    });
    await adapter.updatePullRequestTrailer("12", {
      version: "v1",
      change: "auth-v2",
      phase: "impl",
      harness: "codex",
    });
    expect(calls[1]?.args).toEqual([
      "pr",
      "edit",
      "12",
      "--body-file",
      "-",
    ]);
    const stdin = calls[1]?.options?.stdin ?? "";
    expect(stdin.startsWith("Human prose\n\n")).toBe(true);
    expect(stdin.endsWith("\nMore")).toBe(true);
    expect(stdin).toContain("change: auth-v2");
    expect(stdin).toContain("harness: codex");
  });

  it("pushes a lease branch with expected SHA via CAS and aborts on mismatch", async () => {
    const staleSha = "a".repeat(40);
    const newSha = "b".repeat(40);
    const { runner: okRunner, calls: okCalls } = makeRunner((call) => {
      if (call.cmd === "git" && call.args[0] === "push") {
        return { stdout: "", stderr: "", exitCode: 0 };
      }
      if (call.cmd === "git" && call.args[0] === "rev-parse") {
        return { stdout: `${newSha}\n`, stderr: "", exitCode: 0 };
      }
      throw new Error("unexpected call");
    });
    const okAdapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner: okRunner,
    });
    const okResult = await okAdapter.pushBranchWithExpectedSha(
      "sdo/impl/auth-v2",
      "refs/heads/sdo/impl/auth-v2",
      staleSha,
    );
    expect(okResult).toEqual({
      ok: true,
      branch: "sdo/impl/auth-v2",
      headSha: newSha,
    });
    expect(okCalls[0]?.args).toEqual([
      "push",
      `--force-with-lease=refs/heads/sdo/impl/auth-v2:${staleSha}`,
      "origin",
      "refs/heads/sdo/impl/auth-v2:refs/heads/sdo/impl/auth-v2",
    ]);

    const { runner: failRunner } = makeRunner(() => ({
      stdout: "",
      stderr: "! [rejected] sdo/impl/auth-v2 -> sdo/impl/auth-v2 (stale info)",
      exitCode: 1,
    }));
    const failAdapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner: failRunner,
    });
    const failResult = await failAdapter.pushBranchWithExpectedSha(
      "sdo/impl/auth-v2",
      "HEAD",
      staleSha,
    );
    expect(failResult).toMatchObject({ ok: false, reason: "cas-mismatch" });
  });

  it("deletes a remote lease branch with expected SHA via CAS and detects mismatch", async () => {
    const staleSha = "c".repeat(40);
    const { runner: okRunner, calls: okCalls } = makeRunner(() => ({
      stdout: "",
      stderr: "",
      exitCode: 0,
    }));
    const okAdapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner: okRunner,
    });
    const okResult = await okAdapter.deleteRemoteBranchWithExpectedSha(
      "sdo/impl/auth-v2",
      staleSha,
    );
    expect(okResult).toEqual({ ok: true, branch: "sdo/impl/auth-v2" });
    expect(okCalls[0]?.args).toEqual([
      "push",
      `--force-with-lease=refs/heads/sdo/impl/auth-v2:${staleSha}`,
      "origin",
      ":refs/heads/sdo/impl/auth-v2",
    ]);

    const { runner: mismatchRunner } = makeRunner(() => ({
      stdout: "",
      stderr: "error: failed to push some refs (stale info)",
      exitCode: 1,
    }));
    const mismatchAdapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner: mismatchRunner,
    });
    const mismatch = await mismatchAdapter.deleteRemoteBranchWithExpectedSha(
      "sdo/impl/auth-v2",
      staleSha,
    );
    expect(mismatch).toMatchObject({ ok: false, reason: "cas-mismatch" });
  });

  it("posts handoff comments and closes PRs without --delete-branch while tolerating already-closed PRs", async () => {
    const { runner, calls } = makeRunner((call) => {
      if (call.cmd === "gh" && call.args[0] === "pr" && call.args[1] === "comment") {
        return { stdout: "", stderr: "", exitCode: 0 };
      }
      if (call.cmd === "gh" && call.args[0] === "pr" && call.args[1] === "close") {
        if (call.args[2] === "99") {
          return {
            stdout: "",
            stderr: "Pull request #99 is already closed",
            exitCode: 1,
          };
        }
        return { stdout: "", stderr: "", exitCode: 0 };
      }
      throw new Error("unexpected call");
    });
    const adapter = new GitHubForgeAdapter({
      cwd: "/repo",
      repo: "o/r",
      runner,
    });

    await adapter.commentOnPullRequest("12", "Handoff note");
    await adapter.closePullRequest("12", "Closing stale PR");
    await expect(adapter.closePullRequest("99")).resolves.toBeUndefined();

    expect(calls[0]?.args).toEqual(["pr", "comment", "12", "--body-file", "-"]);
    expect(calls[0]?.options?.stdin).toBe("Handoff note");
    expect(calls[1]?.args).toEqual([
      "pr",
      "close",
      "12",
      "--comment",
      "Closing stale PR",
    ]);
    expect(calls[1]?.args).not.toContain("--delete-branch");
  });
});
