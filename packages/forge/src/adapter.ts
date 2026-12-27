import { execFile } from "node:child_process";
import type { SdoPrMeta } from "@sdo/core";

export type ForgeAvailability = "online" | "offline";

export type ChecksState = "passing" | "failing" | "pending" | "none" | "unknown";

export interface PullRequestSummary {
  id: string;
  number: number;
  url: string;
  title: string;
  headBranch: string;
  baseBranch: string;
  isDraft: boolean;
  author: string;
  labels: string[];
  headSha: string;
  lastCommitAt: string;
  body: string;
  checksState: ChecksState;
}

export interface RemoteBranchRef {
  name: string;
  headSha: string;
  lastCommitAt: string;
}

export type LeasePushResult =
  | { ok: true; branch: string; headSha: string }
  | { ok: false; reason: "already-claimed" | "git-error"; message: string };

export interface CreatePrInput {
  title: string;
  body: string;
  headBranch: string;
  baseBranch: string;
  labels?: string[];
}

export interface ForgeAdapter {
  readonly availability: ForgeAvailability;
  listOpenPullRequests(): Promise<PullRequestSummary[]>;
  getPullRequestChangedFiles(prId: string, pathPrefix?: string): Promise<string[]>;
  readFileAtRef(ref: string, filePath: string): Promise<string | null>;
  listRemoteLeaseBranches(prefix?: string): Promise<RemoteBranchRef[]>;
  pushLeaseBranchAtomically(branch: string, localRef: string): Promise<LeasePushResult>;
  createDraftPullRequest(input: CreatePrInput): Promise<PullRequestSummary>;
  updatePullRequestTrailer(prId: string, meta: SdoPrMeta): Promise<void>;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type CommandRunner = (
  cmd: string,
  args: readonly string[],
  options?: { cwd?: string; stdin?: string },
) => Promise<CommandResult>;

export interface GitHubForgeAdapterOptions {
  cwd: string;
  remote?: string;
  repo?: string;
  runner?: CommandRunner;
}

export interface GitOnlyAdapterOptions {
  cwd: string;
  remote?: string;
  runner?: CommandRunner;
}

export const execCommandRunner: CommandRunner = (cmd, args, options = {}) =>
  new Promise<CommandResult>((resolve) => {
    const child = execFile(
      cmd,
      [...args],
      {
        cwd: options.cwd,
        encoding: "utf8",
        maxBuffer: 50 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ stdout, stderr, exitCode: 0 });
          return;
        }
        const rawCode = (error as { code?: unknown }).code;
        const exitCode =
          typeof rawCode === "number"
            ? rawCode
            : typeof rawCode === "string"
              ? 127
              : 1;
        resolve({
          stdout: stdout ?? "",
          stderr: stderr && stderr.length > 0 ? stderr : error.message,
          exitCode,
        });
      },
    );
    child.stdin?.on("error", () => {
      // Ignore EPIPE when the child exits before consuming stdin.
    });
    if (options.stdin !== undefined) {
      child.stdin?.end(options.stdin);
    } else {
      child.stdin?.end();
    }
  });

export async function pushLeaseBranch(
  runner: CommandRunner,
  cwd: string,
  remote: string,
  branch: string,
  localRef: string,
): Promise<LeasePushResult> {
  const normalizedBranch = branch.startsWith("refs/heads/")
    ? branch.slice("refs/heads/".length)
    : branch;
  if (normalizedBranch.length === 0) {
    return { ok: false, reason: "git-error", message: "branch name must be non-empty" };
  }
  const fullRef = `refs/heads/${normalizedBranch}`;
  const pushResult = await runner(
    "git",
    [
      "push",
      `--force-with-lease=${fullRef}:`,
      remote,
      `${localRef}:${fullRef}`,
    ],
    { cwd },
  );

  if (pushResult.exitCode !== 0) {
    const combined = `${pushResult.stderr}\n${pushResult.stdout}`.toLowerCase();
    const alreadyClaimed = /stale info|already exists|non-fast-forward|fetch first|rejected/.test(
      combined,
    );
    const message =
      pushResult.stderr.trim() ||
      pushResult.stdout.trim() ||
      `git push failed with exit code ${pushResult.exitCode}`;
    return {
      ok: false,
      reason: alreadyClaimed ? "already-claimed" : "git-error",
      message,
    };
  }

  const revResult = await runner("git", ["rev-parse", "--verify", localRef], { cwd });
  if (revResult.exitCode !== 0) {
    return {
      ok: false,
      reason: "git-error",
      message:
        revResult.stderr.trim() ||
        `unable to resolve local ref '${localRef}' after push`,
    };
  }
  const headSha = revResult.stdout.trim().split(/\s+/)[0] ?? "";
  return { ok: true, branch: normalizedBranch, headSha };
}
