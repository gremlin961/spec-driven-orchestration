import type { SdoPrMeta } from "@gremlin961/sdo-core";
import {
  deleteLeaseBranchWithExpectedSha,
  execCommandRunner,
  pushLeaseBranch,
  pushLeaseBranchWithExpectedSha,
  type CommandRunner,
  type CreatePrInput,
  type ForgeAdapter,
  type GitOnlyAdapterOptions,
  type LeaseDeleteResult,
  type LeasePushResult,
  type PullRequestSummary,
  type RemoteBranchRef,
} from "./adapter.js";

function offlineError(operation: string): Error {
  return new Error(
    `GitOnlyAdapter is offline: ${operation} is unavailable without GitHub forge access`,
  );
}

function normalizeBranchPrefix(prefix: string | undefined): string {
  const raw = prefix ?? "sdo/impl/";
  return raw.startsWith("refs/heads/")
    ? raw.slice("refs/heads/".length)
    : raw;
}

function normalizePosixPath(filePath: string): string {
  return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

export class GitOnlyAdapter implements ForgeAdapter {
  readonly availability = "offline" as const;
  private readonly cwd: string;
  private readonly remote: string;
  private readonly runner: CommandRunner;

  constructor(options: GitOnlyAdapterOptions) {
    this.cwd = options.cwd;
    this.remote = options.remote ?? "origin";
    this.runner = options.runner ?? execCommandRunner;
  }

  async listOpenPullRequests(): Promise<PullRequestSummary[]> {
    return [];
  }

  async getPullRequestChangedFiles(
    prId: string,
    pathPrefix?: string,
  ): Promise<string[]> {
    void prId;
    void pathPrefix;
    throw offlineError("getPullRequestChangedFiles");
  }

  async readFileAtRef(ref: string, filePath: string): Promise<string | null> {
    const normalizedPath = normalizePosixPath(filePath);
    const result = await this.runner(
      "git",
      ["show", `${ref}:${normalizedPath}`],
      { cwd: this.cwd },
    );
    if (result.exitCode !== 0) {
      return null;
    }
    return result.stdout;
  }

  async listRemoteLeaseBranches(prefix?: string): Promise<RemoteBranchRef[]> {
    const normalizedPrefix = normalizeBranchPrefix(prefix);
    const refRoot = `refs/remotes/${this.remote}/`;
    const result = await this.runner(
      "git",
      [
        "for-each-ref",
        "--format=%(refname)%00%(objectname)%00%(committerdate:iso-strict)",
        refRoot,
      ],
      { cwd: this.cwd },
    );
    if (result.exitCode !== 0) {
      throw new Error(
        `git for-each-ref failed: ${result.stderr.trim() || `exit code ${result.exitCode}`}`,
      );
    }

    const branches: RemoteBranchRef[] = [];
    for (const line of result.stdout.split(/\r?\n/)) {
      if (line.length === 0) {
        continue;
      }
      const [refname, headSha, lastCommitAt] = line.split("\u0000");
      if (!refname || !headSha || !lastCommitAt) {
        continue;
      }
      if (!refname.startsWith(refRoot)) {
        continue;
      }
      const name = refname.slice(refRoot.length);
      if (!name.startsWith(normalizedPrefix)) {
        continue;
      }
      branches.push({ name, headSha, lastCommitAt });
    }
    branches.sort((a, b) => a.name.localeCompare(b.name));
    return branches;
  }

  async pushLeaseBranchAtomically(
    branch: string,
    localRef: string,
  ): Promise<LeasePushResult> {
    return pushLeaseBranch(
      this.runner,
      this.cwd,
      this.remote,
      branch,
      localRef,
    );
  }

  async pushBranchWithExpectedSha(
    branch: string,
    localRef: string,
    expectedRemoteSha: string,
  ): Promise<LeasePushResult> {
    return pushLeaseBranchWithExpectedSha(
      this.runner,
      this.cwd,
      this.remote,
      branch,
      localRef,
      expectedRemoteSha,
    );
  }

  async deleteRemoteBranchWithExpectedSha(
    branch: string,
    expectedRemoteSha: string,
  ): Promise<LeaseDeleteResult> {
    return deleteLeaseBranchWithExpectedSha(
      this.runner,
      this.cwd,
      this.remote,
      branch,
      expectedRemoteSha,
    );
  }

  async createDraftPullRequest(input: CreatePrInput): Promise<PullRequestSummary> {
    void input;
    throw offlineError("createDraftPullRequest");
  }

  async updatePullRequestTrailer(prId: string, meta: SdoPrMeta): Promise<void> {
    void prId;
    void meta;
    throw offlineError("updatePullRequestTrailer");
  }

  async commentOnPullRequest(prId: string, body: string): Promise<void> {
    void prId;
    void body;
    throw offlineError("commentOnPullRequest");
  }

  async closePullRequest(prId: string, comment?: string): Promise<void> {
    void prId;
    void comment;
    throw offlineError("closePullRequest");
  }
}
