import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  execCommandRunner,
  type CommandResult,
  type CommandRunner,
  type CreatePrInput,
  type ForgeAdapter,
  type LeasePushResult,
  type PullRequestSummary,
  type RemoteBranchRef,
} from "@gremlin961/sdo-forge";

export const FIXED_NOW = new Date("2026-12-27T12:00:00.000Z");

export function git(cwd: string, args: readonly string[]): string {
  return execFileSync("git", [...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function gitTrim(cwd: string, args: readonly string[]): string {
  return git(cwd, args).trim();
}

export interface TempRepo {
  root: string;
  cwd: string;
  remoteDir: string;
  cleanup(): void;
}

export function writeRepoFiles(
  cwd: string,
  files: Readonly<Record<string, string>>,
): void {
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = join(cwd, relPath);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content, "utf8");
  }
}

export function commitAll(cwd: string, message: string): string {
  git(cwd, ["add", "-A"]);
  git(cwd, ["commit", "--allow-empty", "-m", message]);
  return gitTrim(cwd, ["rev-parse", "HEAD"]);
}

export function pushMain(cwd: string): void {
  git(cwd, ["push", "-u", "origin", "main"]);
}

export function initCommittedRepo(): TempRepo {
  const root = mkdtempSync(join(tmpdir(), "sdo-mcp-test-"));
  const cwd = join(root, "repo");
  const remoteDir = join(root, "origin.git");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(remoteDir, { recursive: true });
  git(cwd, ["init", "-b", "main"]);
  git(cwd, ["config", "user.name", "SDO MCP Test"]);
  git(cwd, ["config", "user.email", "sdo-mcp-test@example.com"]);
  git(cwd, ["config", "commit.gpgsign", "false"]);
  git(cwd, ["config", "tag.gpgsign", "false"]);
  git(remoteDir, ["init", "--bare", "-b", "main"]);
  git(cwd, ["remote", "add", "origin", remoteDir]);
  writeRepoFiles(cwd, { "README.md": "# temp repo\n" });
  commitAll(cwd, "chore: initial commit");
  pushMain(cwd);
  return {
    root,
    cwd,
    remoteDir,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

export interface ChangeFixtureOptions {
  change: string;
  portfolio?: string;
  lane?: "feature" | "chore";
  dependsOn?: Array<{
    change: string;
    mode?: "hard" | "contract";
    reason?: string;
  }>;
  sharedSurfaces?: string[];
  why?: string;
  design?: string;
  specs?: Record<string, string>;
  archivedDate?: string;
}

export function writeChange(
  cwd: string,
  options: ChangeFixtureOptions,
): void {
  const baseDir =
    options.archivedDate !== undefined
      ? `openspec/changes/archive/${options.archivedDate}-${options.change}`
      : `openspec/changes/${options.change}`;

  const lines: string[] = ["version: 1"];
  if (options.portfolio !== undefined) {
    lines.push(`portfolio: ${JSON.stringify(options.portfolio)}`);
  }
  lines.push(`lane: ${options.lane ?? "feature"}`);
  const deps = options.dependsOn ?? [];
  if (deps.length === 0) {
    lines.push("depends_on: []");
  } else {
    lines.push("depends_on:");
    for (const dep of deps) {
      lines.push(`  - change: ${JSON.stringify(dep.change)}`);
      lines.push(`    mode: ${dep.mode ?? "hard"}`);
      lines.push(
        `    reason: ${JSON.stringify(dep.reason ?? `depends on ${dep.change}`)}`,
      );
    }
  }
  const surfaces = options.sharedSurfaces ?? [];
  if (surfaces.length === 0) {
    lines.push("shared_surfaces: []");
  } else {
    lines.push("shared_surfaces:");
    for (const surface of surfaces) {
      lines.push(`  - ${JSON.stringify(surface)}`);
    }
  }
  lines.push("contract_files: []");

  const files: Record<string, string> = {
    [`${baseDir}/coordination.yaml`]: `${lines.join("\n")}\n`,
    [`${baseDir}/proposal.md`]: `## Why\n\n${options.why ?? `Deliver ${options.change}.`}\n\n## What Changes\n\n- Adds ${options.change}\n\n## Non-Goals\n\n- None.\n`,
    [`${baseDir}/design.md`]:
      options.design ?? `## Context\n\nDesign notes for ${options.change}.\n`,
    [`${baseDir}/tasks.md`]: `## 1. Work\n\n- [ ] 1.1 Complete ${options.change}\n`,
    [`${baseDir}/.openspec.yaml`]: "schema: sdo\ncreated: 2026-12-27\n",
  };

  const specs = options.specs ?? {
    [`${options.change}-cap`]: `## ADDED Requirements\n\n### Requirement: ${options.change} behavior\n\nThe system SHALL provide ${options.change}.\n\n#### Scenario: Works\n- **WHEN** invoked\n- **THEN** it works\n`,
  };
  for (const [capability, markdown] of Object.entries(specs)) {
    files[`${baseDir}/specs/${capability}/spec.md`] = markdown;
  }
  writeRepoFiles(cwd, files);
}

export function addMainChange(
  cwd: string,
  options: ChangeFixtureOptions,
): string {
  writeChange(cwd, options);
  const sha = commitAll(cwd, `spec: add ${options.change}`);
  pushMain(cwd);
  return sha;
}

export interface MockForgeAdapterOptions {
  availability?: "online" | "offline";
  pullRequests?: PullRequestSummary[];
  remoteLeaseBranches?: RemoteBranchRef[];
  pushResult?: LeasePushResult;
  pushLease?: (
    branch: string,
    localRef: string,
  ) => Promise<LeasePushResult> | LeasePushResult;
}

export class MockForgeAdapter implements ForgeAdapter {
  readonly availability: "online" | "offline";
  readonly pullRequests: PullRequestSummary[];
  readonly remoteLeaseBranches: RemoteBranchRef[];
  readonly pushes: Array<{ branch: string; localRef: string }> = [];
  readonly expectedPushes: Array<{
    branch: string;
    localRef: string;
    expectedRemoteSha: string;
  }> = [];
  readonly expectedDeletes: Array<{
    branch: string;
    expectedRemoteSha: string;
  }> = [];
  readonly createdPrs: CreatePrInput[] = [];
  readonly prComments: Array<{ prId: string; body: string }> = [];
  readonly closedPrs: Array<{ prId: string; comment?: string }> = [];
  private readonly pushResult: LeasePushResult | undefined;
  private readonly pushLeaseHandler: MockForgeAdapterOptions["pushLease"];

  constructor(options: MockForgeAdapterOptions = {}) {
    this.availability = options.availability ?? "online";
    this.pullRequests = options.pullRequests ?? [];
    this.remoteLeaseBranches = options.remoteLeaseBranches ?? [];
    this.pushResult = options.pushResult;
    this.pushLeaseHandler = options.pushLease;
  }

  async listOpenPullRequests(): Promise<PullRequestSummary[]> {
    return [...this.pullRequests];
  }

  async getPullRequestChangedFiles(): Promise<string[]> {
    return [];
  }

  async readFileAtRef(): Promise<string | null> {
    return null;
  }

  async listRemoteLeaseBranches(prefix?: string): Promise<RemoteBranchRef[]> {
    const normalized = prefix ?? "sdo/impl/";
    return this.remoteLeaseBranches.filter((b) => b.name.startsWith(normalized));
  }

  async pushLeaseBranchAtomically(
    branch: string,
    localRef: string,
  ): Promise<LeasePushResult> {
    this.pushes.push({ branch, localRef });
    if (this.pushLeaseHandler !== undefined) {
      return this.pushLeaseHandler(branch, localRef);
    }
    if (this.pushResult !== undefined) {
      return this.pushResult;
    }
    return { ok: true, branch, headSha: "mock-head-sha" };
  }

  async pushBranchWithExpectedSha(
    branch: string,
    localRef: string,
    expectedRemoteSha: string,
  ): Promise<LeasePushResult> {
    this.expectedPushes.push({ branch, localRef, expectedRemoteSha });
    return { ok: true, branch, headSha: "mock-takeover-sha" };
  }

  async deleteRemoteBranchWithExpectedSha(
    branch: string,
    expectedRemoteSha: string,
  ) {
    this.expectedDeletes.push({ branch, expectedRemoteSha });
    return { ok: true as const, branch };
  }

  async createDraftPullRequest(
    input: CreatePrInput,
  ): Promise<PullRequestSummary> {
    this.createdPrs.push(input);
    return {
      id: "42",
      number: 42,
      url: "https://github.com/example/repo/pull/42",
      title: input.title,
      headBranch: input.headBranch,
      baseBranch: input.baseBranch,
      isDraft: true,
      author: "bot-1",
      labels: [],
      headSha: "mock-head-sha",
      lastCommitAt: FIXED_NOW.toISOString(),
      body: input.body,
      checksState: "none",
    };
  }

  async updatePullRequestTrailer(): Promise<void> {
    // Recorded when needed.
  }

  async commentOnPullRequest(prId: string, body: string): Promise<void> {
    this.prComments.push({ prId, body });
  }

  async closePullRequest(prId: string, comment?: string): Promise<void> {
    this.closedPrs.push({
      prId,
      ...(comment !== undefined ? { comment } : {}),
    });
  }
}

export interface RunnerOverrides {
  openspec?: CommandResult | ((args: readonly string[]) => CommandResult);
  gh?: CommandResult | ((args: readonly string[]) => CommandResult);
}

export function createTestRunner(
  overrides: RunnerOverrides = {},
): CommandRunner {
  return async (cmd, args, options) => {
    if (cmd === "openspec" && overrides.openspec !== undefined) {
      return typeof overrides.openspec === "function"
        ? overrides.openspec(args)
        : overrides.openspec;
    }
    if (cmd === "gh" && overrides.gh !== undefined) {
      return typeof overrides.gh === "function"
        ? overrides.gh(args)
        : overrides.gh;
    }
    return execCommandRunner(cmd, args, options);
  };
}
