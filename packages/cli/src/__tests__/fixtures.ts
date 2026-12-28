import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { SdoPrMeta } from "@gremlin961/sdo-core";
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
import { runCli, type CliDependencies } from "../index.js";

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

export function createTempRepo(): TempRepo {
  const root = mkdtempSync(join(tmpdir(), "sdo-cli-test-"));
  const cwd = join(root, "repo");
  const remoteDir = join(root, "origin.git");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(remoteDir, { recursive: true });
  git(cwd, ["init", "-b", "main"]);
  git(cwd, ["config", "user.name", "SDO Test User"]);
  git(cwd, ["config", "user.email", "sdo-test@example.com"]);
  git(cwd, ["config", "commit.gpgsign", "false"]);
  git(cwd, ["config", "tag.gpgsign", "false"]);
  git(remoteDir, ["init", "--bare", "-b", "main"]);
  git(cwd, ["remote", "add", "origin", remoteDir]);
  return {
    root,
    cwd,
    remoteDir,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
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
  const repo = createTempRepo();
  writeRepoFiles(repo.cwd, { "README.md": "# temp repo\n" });
  commitAll(repo.cwd, "chore: initial commit");
  pushMain(repo.cwd);
  return repo;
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
  contractFiles?: string[];
  why?: string;
  design?: string;
  specs?: Record<string, string>;
  proposal?: string;
  tasks?: string;
  skipSpecs?: boolean;
  archivedDate?: string;
}

export function buildCoordinationYaml(options: ChangeFixtureOptions): string {
  const lines: string[] = ["version: 1"];
  if (options.portfolio !== undefined) {
    lines.push(`portfolio: ${JSON.stringify(options.portfolio)}`);
  }
  lines.push(`lane: ${options.lane ?? "feature"}`);
  const dependsOn = options.dependsOn ?? [];
  if (dependsOn.length === 0) {
    lines.push("depends_on: []");
  } else {
    lines.push("depends_on:");
    for (const dep of dependsOn) {
      lines.push(`  - change: ${JSON.stringify(dep.change)}`);
      lines.push(`    mode: ${dep.mode ?? "hard"}`);
      lines.push(`    reason: ${JSON.stringify(dep.reason ?? `depends on ${dep.change}`)}`);
    }
  }
  const sharedSurfaces = options.sharedSurfaces ?? [];
  if (sharedSurfaces.length === 0) {
    lines.push("shared_surfaces: []");
  } else {
    lines.push("shared_surfaces:");
    for (const surface of sharedSurfaces) {
      lines.push(`  - ${JSON.stringify(surface)}`);
    }
  }
  const contractFiles = options.contractFiles ?? [];
  if (contractFiles.length === 0) {
    lines.push("contract_files: []");
  } else {
    lines.push("contract_files:");
    for (const file of contractFiles) {
      lines.push(`  - ${JSON.stringify(file)}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function writeChange(
  cwd: string,
  options: ChangeFixtureOptions,
): void {
  const baseDir =
    options.archivedDate !== undefined
      ? `openspec/changes/archive/${options.archivedDate}-${options.change}`
      : `openspec/changes/${options.change}`;

  const files: Record<string, string> = {};
  files[`${baseDir}/coordination.yaml`] = buildCoordinationYaml(options);
  files[`${baseDir}/proposal.md`] =
    options.proposal ??
    `## Why\n\n${options.why ?? `Deliver the ${options.change} capability.`}\n\n## What Changes\n\n- Adds ${options.change}\n\n## Non-Goals\n\n- None.\n`;
  files[`${baseDir}/design.md`] =
    options.design ?? `## Context\n\nDesign notes for ${options.change}.\n`;
  files[`${baseDir}/tasks.md`] =
    options.tasks ?? `## 1. Work\n\n- [x] 1.1 Complete ${options.change}\n`;

  const openSpecLines = ["schema: sdo", "created: 2026-12-27"];
  if (options.skipSpecs === true) {
    openSpecLines.push("skip_specs: true");
  }
  files[`${baseDir}/.openspec.yaml`] = `${openSpecLines.join("\n")}\n`;

  const specs =
    options.specs ??
    (options.skipSpecs === true
      ? {}
      : {
          [`${options.change}`]: `## ADDED Requirements\n\n### Requirement: ${options.change} behavior\n\nThe system SHALL provide ${options.change}.\n\n#### Scenario: Works\n- **WHEN** invoked\n- **THEN** it works\n`,
        });
  for (const [capability, markdown] of Object.entries(specs)) {
    files[`${baseDir}/specs/${capability}/spec.md`] = markdown;
  }

  writeRepoFiles(cwd, files);
}

export function addMainChange(
  cwd: string,
  options: ChangeFixtureOptions,
  commitMessage?: string,
): string {
  writeChange(cwd, options);
  const sha = commitAll(cwd, commitMessage ?? `spec: add ${options.change}`);
  pushMain(cwd);
  return sha;
}

export function readLocalChangeFiles(
  cwd: string,
  change: string,
): Record<string, string> {
  const rootRel = `openspec/changes/${change}`;
  const rootAbs = join(cwd, rootRel);
  const result: Record<string, string> = {};
  if (!existsSync(rootAbs)) {
    return result;
  }
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix.length > 0 ? `${prefix}/${entry.name}` : entry.name;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile()) {
        result[`${rootRel}/${rel}`] = readFileSync(full, "utf8");
      }
    }
  };
  walk(rootAbs, "");
  return result;
}

export function prFilesAtHead(
  cwd: string,
  change: string,
  headSha: string,
): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [repoPath, content] of Object.entries(
    readLocalChangeFiles(cwd, change),
  )) {
    files[`${headSha}:${repoPath}`] = content;
  }
  return files;
}

export function makePr(
  overrides: Partial<PullRequestSummary> = {},
): PullRequestSummary {
  const number = overrides.number ?? 12;
  return {
    id: String(number),
    number,
    url: `https://github.com/example/repo/pull/${number}`,
    title: `PR #${number}`,
    headBranch: "sdo/spec/my-change",
    baseBranch: "main",
    isDraft: true,
    author: "alice",
    labels: [],
    headSha: `head-${number}`,
    lastCommitAt: "2026-12-27T11:00:00.000Z",
    body: "",
    checksState: "none",
    ...overrides,
  };
}

export function sdoTrailerBody(meta: {
  change: string;
  phase?: "spec" | "impl" | "chore";
  harness?: string;
  agentId?: string;
  upstreamContracts?: Record<string, string>;
}): string {
  const lines = [
    "PR description",
    "",
    "<!-- sdo:v1",
    "version: v1",
    `change: ${meta.change}`,
    `phase: ${meta.phase ?? "impl"}`,
  ];
  if (meta.harness !== undefined) {
    lines.push(`harness: ${meta.harness}`);
  }
  if (meta.agentId !== undefined) {
    lines.push(`agent_id: ${meta.agentId}`);
  }
  if (
    meta.upstreamContracts !== undefined &&
    Object.keys(meta.upstreamContracts).length > 0
  ) {
    lines.push("upstream_contracts:");
    for (const [key, value] of Object.entries(meta.upstreamContracts).sort()) {
      lines.push(`  ${key}: ${value}`);
    }
  }
  lines.push("-->");
  return lines.join("\n");
}

function realPushLease(
  cwd: string,
  branch: string,
  localRef: string,
): LeasePushResult {
  try {
    execFileSync(
      "git",
      [
        "push",
        `--force-with-lease=refs/heads/${branch}:`,
        "origin",
        `${localRef}:refs/heads/${branch}`,
      ],
      {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const headSha = gitTrim(cwd, ["rev-parse", "--verify", localRef]);
    return { ok: true, branch, headSha };
  } catch (error) {
    const failure = error as {
      stderr?: string | Buffer;
      stdout?: string | Buffer;
      message?: string;
    };
    const stderr =
      typeof failure.stderr === "string"
        ? failure.stderr
        : (failure.stderr?.toString() ?? "");
    const stdout =
      typeof failure.stdout === "string"
        ? failure.stdout
        : (failure.stdout?.toString() ?? "");
    const combined = `${stderr}\n${stdout}`.toLowerCase();
    const alreadyClaimed =
      /stale info|already exists|non-fast-forward|fetch first|rejected/.test(
        combined,
      );
    return {
      ok: false,
      reason: alreadyClaimed ? "already-claimed" : "git-error",
      message:
        stderr.trim() || stdout.trim() || failure.message || "git push failed",
    };
  }
}

export interface MockForgeAdapterOptions {
  availability?: "online" | "offline";
  cwd?: string;
  pullRequests?: PullRequestSummary[];
  remoteLeaseBranches?: RemoteBranchRef[];
  changedFiles?: Record<string, string[]>;
  files?: Record<string, string | null>;
  readFile?: (
    ref: string,
    filePath: string,
  ) => string | null | undefined | Promise<string | null | undefined>;
  pushLease?: (branch: string, localRef: string) => Promise<LeasePushResult> | LeasePushResult;
  pushResult?: LeasePushResult;
  pushExpectedResult?:
    | LeasePushResult
    | ((branch: string, localRef: string, expectedRemoteSha: string) => Promise<LeasePushResult> | LeasePushResult);
  deleteExpectedResult?:
    | { ok: true; branch: string }
    | { ok: false; reason: "cas-mismatch" | "git-error"; message: string }
    | ((branch: string, expectedRemoteSha: string) => Promise<{ ok: true; branch: string } | { ok: false; reason: "cas-mismatch" | "git-error"; message: string }> | { ok: true; branch: string } | { ok: false; reason: "cas-mismatch" | "git-error"; message: string });
  createPrResult?:
    | PullRequestSummary
    | ((input: CreatePrInput) => PullRequestSummary);
}

export class MockForgeAdapter implements ForgeAdapter {
  readonly availability: "online" | "offline";
  readonly pullRequests: PullRequestSummary[];
  readonly remoteLeaseBranches: RemoteBranchRef[];
  readonly changedFiles: Record<string, string[]>;
  readonly files: Record<string, string | null>;
  private readonly readFileHandler: MockForgeAdapterOptions["readFile"];
  private readonly pushLeaseHandler: MockForgeAdapterOptions["pushLease"];
  private readonly pushResult: LeasePushResult | undefined;
  private readonly pushExpectedHandler: MockForgeAdapterOptions["pushExpectedResult"];
  private readonly deleteExpectedHandler: MockForgeAdapterOptions["deleteExpectedResult"];
  private readonly createPrResult: MockForgeAdapterOptions["createPrResult"];
  private readonly cwd: string | undefined;

  readonly createdPrs: CreatePrInput[] = [];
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
  readonly trailerUpdates: Array<{ prId: string; meta: SdoPrMeta }> = [];
  readonly prComments: Array<{ prId: string; body: string }> = [];
  readonly closedPrs: Array<{ prId: string; comment?: string }> = [];
  readonly changedFileCalls: Array<{ prId: string; pathPrefix?: string }> = [];
  readonly readCalls: Array<{ ref: string; filePath: string }> = [];

  constructor(options: MockForgeAdapterOptions = {}) {
    this.availability = options.availability ?? "online";
    this.cwd = options.cwd;
    this.pullRequests = options.pullRequests ?? [];
    this.remoteLeaseBranches = options.remoteLeaseBranches ?? [];
    this.changedFiles = options.changedFiles ?? {};
    this.files = options.files ?? {};
    this.readFileHandler = options.readFile;
    this.pushLeaseHandler = options.pushLease;
    this.pushResult = options.pushResult;
    this.pushExpectedHandler = options.pushExpectedResult;
    this.deleteExpectedHandler = options.deleteExpectedResult;
    this.createPrResult = options.createPrResult;
  }

  async listOpenPullRequests(): Promise<PullRequestSummary[]> {
    return [...this.pullRequests];
  }

  async getPullRequestChangedFiles(
    prId: string,
    pathPrefix?: string,
  ): Promise<string[]> {
    this.changedFileCalls.push({
      prId,
      ...(pathPrefix !== undefined ? { pathPrefix } : {}),
    });
    if (this.availability === "offline") {
      throw new Error("offline adapter cannot list PR files");
    }
    const files = this.changedFiles[prId] ?? [];
    if (pathPrefix === undefined) {
      return [...files];
    }
    return files.filter((file) => file.startsWith(pathPrefix));
  }

  async readFileAtRef(ref: string, filePath: string): Promise<string | null> {
    this.readCalls.push({ ref, filePath });
    if (this.readFileHandler !== undefined) {
      const result = await this.readFileHandler(ref, filePath);
      if (result !== undefined) {
        return result;
      }
    }
    const key = `${ref}:${filePath}`;
    if (key in this.files) {
      return this.files[key] ?? null;
    }
    return null;
  }

  async listRemoteLeaseBranches(prefix?: string): Promise<RemoteBranchRef[]> {
    const normalized = prefix ?? "sdo/impl/";
    return this.remoteLeaseBranches.filter((branch) =>
      branch.name.startsWith(normalized),
    );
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
    if (this.cwd !== undefined) {
      return realPushLease(this.cwd, branch, localRef);
    }
    return { ok: true, branch, headSha: "test-head-sha" };
  }

  async pushBranchWithExpectedSha(
    branch: string,
    localRef: string,
    expectedRemoteSha: string,
  ): Promise<LeasePushResult> {
    this.expectedPushes.push({ branch, localRef, expectedRemoteSha });
    if (typeof this.pushExpectedHandler === "function") {
      return this.pushExpectedHandler(branch, localRef, expectedRemoteSha);
    }
    if (this.pushExpectedHandler !== undefined) {
      return this.pushExpectedHandler;
    }
    return { ok: true, branch, headSha: "takeover-head-sha" };
  }

  async deleteRemoteBranchWithExpectedSha(
    branch: string,
    expectedRemoteSha: string,
  ) {
    this.expectedDeletes.push({ branch, expectedRemoteSha });
    if (typeof this.deleteExpectedHandler === "function") {
      return this.deleteExpectedHandler(branch, expectedRemoteSha);
    }
    if (this.deleteExpectedHandler !== undefined) {
      return this.deleteExpectedHandler;
    }
    return { ok: true as const, branch };
  }

  async createDraftPullRequest(
    input: CreatePrInput,
  ): Promise<PullRequestSummary> {
    this.createdPrs.push(input);
    if (typeof this.createPrResult === "function") {
      return this.createPrResult(input);
    }
    if (this.createPrResult !== undefined) {
      return this.createPrResult;
    }
    const number = 42;
    return makePr({
      number,
      id: String(number),
      title: input.title,
      headBranch: input.headBranch,
      baseBranch: input.baseBranch,
      isDraft: true,
      body: input.body,
    });
  }

  async updatePullRequestTrailer(prId: string, meta: SdoPrMeta): Promise<void> {
    this.trailerUpdates.push({ prId, meta });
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

export function createTestRunner(overrides: RunnerOverrides = {}): CommandRunner {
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

export interface CapturedCli {
  exitCode: number;
  stdout: string;
  stderr: string;
  json<T = unknown>(): T;
}

export async function runCaptured(
  argv: readonly string[],
  deps: CliDependencies,
): Promise<CapturedCli> {
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli(argv, {
    ...deps,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return {
    exitCode,
    stdout,
    stderr,
    json: <T = unknown>(): T => JSON.parse(stdout) as T,
  };
}

export const FIXED_NOW = new Date("2026-12-27T12:00:00.000Z");
