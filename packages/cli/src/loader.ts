import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  computeContractHash,
  extractInterfaceContracts,
  isValidChangeId,
  parseCoordinationManifest,
  resolveDependencyGraph,
  SDO_BRANCH_PREFIXES,
  type ChangeId,
  type ChangeProvenance,
  type ContractFileEntry,
  type ContractHash,
  type SdoPrMeta,
} from "@gremlin961/sdo-core";
import {
  GitOnlyAdapter,
  GitHubForgeAdapter,
  derivePortfolioState,
  execCommandRunner,
  parseSdoPrTrailer,
  type CommandResult,
  type CommandRunner,
  type ForgeAdapter,
  type PullRequestSummary,
  type RemoteBranchRef,
} from "@gremlin961/sdo-forge";
import {
  buildPortfolioSnapshot,
  detectPortfolioConflicts,
  type OpenImplContractState,
  type PortfolioSnapshot,
  type RawChangeSnapshotInput,
  type RawImplAmendmentInput,
} from "@gremlin961/sdo-conflicts";
import type { LoadedRepoPortfolio, LoadRepoPortfolioOptions } from "./index.js";
import type { ResolvedForgeAdapter } from "./context.js";

const DEFAULT_STALE_AFTER_MS = 24 * 60 * 60 * 1000;
const DEFAULT_ORPHAN_GRACE_MS = 10 * 60 * 1000;
const ARCHIVE_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}-/;
const DEFAULT_OFFLINE_REASON = "forge unavailable (using git-only adapter)";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizePosixPath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "");
}

function isSpecFile(relPath: string): boolean {
  return relPath.startsWith("specs/") && relPath.endsWith(".md");
}

function isRelevantChangeFile(relPath: string): boolean {
  return (
    relPath === "coordination.yaml" ||
    relPath === "design.md" ||
    isSpecFile(relPath)
  );
}

// ---------------------------------------------------------------------------
// Git helpers
// ---------------------------------------------------------------------------

export async function resolveBaseRef(
  runner: CommandRunner,
  cwd: string,
): Promise<string> {
  for (const candidate of ["origin/main", "main", "HEAD"]) {
    const result = await runner(
      "git",
      ["rev-parse", "--verify", "--quiet", `${candidate}^{commit}`],
      { cwd },
    );
    if (result.exitCode === 0 && result.stdout.trim().length > 0) {
      return candidate;
    }
  }
  throw new Error(
    "Unable to resolve a git base ref (tried origin/main, main, HEAD)",
  );
}

async function listTreeFiles(
  runner: CommandRunner,
  cwd: string,
  ref: string,
  pathPrefix: string,
): Promise<string[]> {
  const result = await runner(
    "git",
    ["ls-tree", "-r", "--name-only", ref, "--", pathPrefix],
    { cwd },
  );
  if (result.exitCode !== 0) {
    return [];
  }
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(normalizePosixPath)
    .sort();
}

async function readGitFile(
  runner: CommandRunner,
  cwd: string,
  ref: string,
  repoPath: string,
): Promise<string | null> {
  const result = await runner("git", ["show", `${ref}:${repoPath}`], { cwd });
  if (result.exitCode !== 0) {
    return null;
  }
  return result.stdout;
}

// ---------------------------------------------------------------------------
// Change input builders
// ---------------------------------------------------------------------------

function contractHashForRaw(raw: RawChangeSnapshotInput): ContractHash {
  const interfaceContractsMarkdown =
    raw.designMarkdown !== null
      ? extractInterfaceContracts(raw.designMarkdown)
      : null;
  return computeContractHash({
    specs: raw.specs,
    interfaceContractsMarkdown,
    ...(raw.contractFiles !== undefined ? { contractFiles: raw.contractFiles } : {}),
  });
}

interface BuildRawChangeOptions {
  change: ChangeId;
  provenance: ChangeProvenance;
  relativeFiles: ReadonlyMap<string, string>;
  readRepoFile: (repoPath: string) => Promise<string | null>;
}

async function buildRawChangeInput(
  options: BuildRawChangeOptions,
): Promise<RawChangeSnapshotInput> {
  const { change, provenance, relativeFiles, readRepoFile } = options;
  const coordinationYaml = relativeFiles.get("coordination.yaml") ?? "";
  const designMarkdown = relativeFiles.get("design.md") ?? null;

  const specs: ContractFileEntry[] = [];
  for (const relPath of [...relativeFiles.keys()].sort()) {
    if (!isSpecFile(relPath)) {
      continue;
    }
    specs.push({ path: relPath, content: relativeFiles.get(relPath)! });
  }

  const contractFiles: ContractFileEntry[] = [];
  const parsed = parseCoordinationManifest(coordinationYaml, change);
  if (parsed.ok) {
    for (const contractPath of [...parsed.value.contract_files].sort()) {
      const normalized = normalizePosixPath(contractPath);
      const content = await readRepoFile(normalized);
      if (content !== null) {
        contractFiles.push({ path: normalized, content });
      }
    }
  }

  return {
    change,
    coordinationYaml,
    provenance,
    specs,
    designMarkdown,
    ...(contractFiles.length > 0 ? { contractFiles } : {}),
  };
}

// ---------------------------------------------------------------------------
// Archived changes
// ---------------------------------------------------------------------------

export interface ArchivedContractInfo {
  archivedChanges: ChangeId[];
  contractHashes: Record<ChangeId, ContractHash>;
  portfolios: Record<ChangeId, string>;
  archiveDirs: Record<ChangeId, string>;
  sampleFiles: Record<ChangeId, string>;
}

interface ParsedArchivedEntry {
  change: ChangeId;
  archiveDirName: string;
  files: Map<string, string>; // relPath -> repoPath
}

async function parseArchivedTree(
  runner: CommandRunner,
  cwd: string,
  baseRef: string,
): Promise<Map<ChangeId, ParsedArchivedEntry>> {
  const files = await listTreeFiles(
    runner,
    cwd,
    baseRef,
    "openspec/changes/archive",
  );
  const byChange = new Map<ChangeId, ParsedArchivedEntry>();
  for (const file of files) {
    const rest = file.slice("openspec/changes/archive/".length);
    if (rest.length === 0) {
      continue;
    }
    const segments = rest.split("/");
    const archiveDirName = segments[0];
    if (!archiveDirName) {
      continue;
    }
    const relPath = segments.slice(1).join("/");
    if (relPath.length === 0) {
      continue;
    }
    const change = archiveDirName.replace(ARCHIVE_DATE_PREFIX, "");
    if (!isValidChangeId(change)) {
      continue;
    }
    let entry = byChange.get(change);
    if (entry === undefined) {
      entry = { change, archiveDirName, files: new Map<string, string>() };
      byChange.set(change, entry);
    }
    entry.files.set(relPath, file);
  }
  return byChange;
}

export async function loadArchivedContractInfo(
  runner: CommandRunner,
  cwd: string,
  baseRef: string,
): Promise<ArchivedContractInfo> {
  const parsed = await parseArchivedTree(runner, cwd, baseRef);
  const archivedChanges: ChangeId[] = [];
  const contractHashes: Record<ChangeId, ContractHash> = {};
  const portfolios: Record<ChangeId, string> = {};
  const archiveDirs: Record<ChangeId, string> = {};
  const sampleFiles: Record<ChangeId, string> = {};

  for (const change of [...parsed.keys()].sort()) {
    const entry = parsed.get(change)!;
    archivedChanges.push(change);
    archiveDirs[change] = entry.archiveDirName;

    const relativeFiles = new Map<string, string>();
    const sortedRel = [...entry.files.keys()].sort();
    for (const relPath of sortedRel) {
      sampleFiles[change] ??= entry.files.get(relPath)!;
      if (!isRelevantChangeFile(relPath)) {
        continue;
      }
      const content = await readGitFile(
        runner,
        cwd,
        baseRef,
        entry.files.get(relPath)!,
      );
      if (content !== null) {
        relativeFiles.set(relPath, content);
      }
    }

    const coordinationYaml = relativeFiles.get("coordination.yaml");
    if (coordinationYaml !== undefined) {
      const manifestResult = parseCoordinationManifest(coordinationYaml, change);
      if (manifestResult.ok && manifestResult.value.portfolio !== undefined) {
        portfolios[change] = manifestResult.value.portfolio;
      }
    }

    const raw = await buildRawChangeInput({
      change,
      provenance: { source: "main" },
      relativeFiles,
      readRepoFile: (repoPath) => readGitFile(runner, cwd, baseRef, repoPath),
    });
    contractHashes[change] = contractHashForRaw(raw);
  }

  return { archivedChanges, contractHashes, portfolios, archiveDirs, sampleFiles };
}

// ---------------------------------------------------------------------------
// Local working-tree candidate (pre-PR `sdo check <change>`)
// ---------------------------------------------------------------------------

async function readDirectoryFilesRecursive(
  rootDir: string,
): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const walk = async (dir: string, prefix: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const fullPath = join(dir, entry.name);
      const relPath = prefix.length > 0 ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(fullPath, relPath);
      } else if (entry.isFile()) {
        try {
          files.set(relPath, await readFile(fullPath, "utf8"));
        } catch {
          // Ignore unreadable files.
        }
      }
    }
  };
  await walk(rootDir, "");
  return files;
}

async function buildLocalWorkingTreeCandidate(
  cwd: string,
  change: ChangeId,
): Promise<RawChangeSnapshotInput | null> {
  const changeDir = join(cwd, "openspec", "changes", change);
  const files = await readDirectoryFilesRecursive(changeDir);
  if (files.size === 0) {
    return null;
  }
  const hasRelevant = [...files.keys()].some((relPath) =>
    isRelevantChangeFile(relPath),
  );
  if (!hasRelevant) {
    return null;
  }
  return buildRawChangeInput({
    change,
    provenance: { source: "open-spec-pr" },
    relativeFiles: files,
    readRepoFile: async (repoPath) => {
      try {
        return await readFile(join(cwd, repoPath), "utf8");
      } catch {
        return null;
      }
    },
  });
}

// ---------------------------------------------------------------------------
// Forge adapter resolution
// ---------------------------------------------------------------------------

export async function defaultAdapterFactory(options: {
  cwd: string;
  offline: boolean;
  runner: CommandRunner;
}): Promise<ResolvedForgeAdapter> {
  const { cwd, offline, runner } = options;
  if (offline) {
    return {
      adapter: new GitOnlyAdapter({ cwd, runner }),
      offlineReason: "offline mode requested (--offline)",
    };
  }
  let authResult: CommandResult;
  try {
    authResult = await runner("gh", ["auth", "status"], { cwd });
  } catch (error) {
    return {
      adapter: new GitOnlyAdapter({ cwd, runner }),
      offlineReason: `gh unavailable: ${errorMessage(error)}`,
    };
  }
  if (authResult.exitCode !== 0) {
    const detail =
      authResult.stderr.trim() ||
      authResult.stdout.trim() ||
      `exit code ${authResult.exitCode}`;
    return {
      adapter: new GitOnlyAdapter({ cwd, runner }),
      offlineReason: `gh unavailable: ${detail}`,
    };
  }
  return { adapter: new GitHubForgeAdapter({ cwd, runner }) };
}

// ---------------------------------------------------------------------------
// Open PR classification & loading
// ---------------------------------------------------------------------------

interface PrIdentity {
  change: ChangeId;
  phase: "spec" | "impl";
}

function classifyPullRequest(pr: PullRequestSummary): PrIdentity | null {
  const trailer = parseSdoPrTrailer(pr.body);
  if (trailer.ok && trailer.value !== null) {
    return {
      change: trailer.value.change,
      phase: trailer.value.phase === "spec" ? "spec" : "impl",
    };
  }
  const branch = pr.headBranch;
  const candidates: ReadonlyArray<readonly [string, "spec" | "impl"]> = [
    [SDO_BRANCH_PREFIXES.spec, "spec"],
    [SDO_BRANCH_PREFIXES.impl, "impl"],
    [SDO_BRANCH_PREFIXES.chore, "impl"],
  ];
  for (const [prefix, phase] of candidates) {
    if (branch.startsWith(prefix)) {
      const change = branch.slice(prefix.length);
      if (isValidChangeId(change)) {
        return { change, phase };
      }
    }
  }
  return null;
}

function changeDirsFromChangedFiles(files: readonly string[]): ChangeId[] {
  const dirs = new Set<ChangeId>();
  for (const file of files) {
    const normalized = normalizePosixPath(file);
    const match = /^openspec\/changes\/([^/]+)\//.exec(normalized);
    if (!match) {
      continue;
    }
    const dir = match[1]!;
    if (dir === "archive" || !isValidChangeId(dir)) {
      continue;
    }
    dirs.add(dir);
  }
  return [...dirs].sort();
}

async function safeReadFileAtRef(
  adapter: ForgeAdapter,
  ref: string,
  filePath: string,
): Promise<string | null> {
  try {
    return await adapter.readFileAtRef(ref, filePath);
  } catch {
    return null;
  }
}

interface OpenPrLoadResult {
  openSpecPrChanges: RawChangeSnapshotInput[];
  openImplAmendments: RawImplAmendmentInput[];
  openImplPrBases: Array<{
    change: ChangeId;
    prNumber: number;
    author: string;
    headSha: string;
    meta: SdoPrMeta;
  }>;
}

async function loadOpenPrContents(
  adapter: ForgeAdapter,
  openPullRequests: readonly PullRequestSummary[],
  mainActiveRelPaths: ReadonlyMap<ChangeId, ReadonlyMap<string, string>>,
): Promise<OpenPrLoadResult> {
  const openSpecPrChanges: RawChangeSnapshotInput[] = [];
  const openImplAmendments: RawImplAmendmentInput[] = [];
  const openImplPrBases: OpenPrLoadResult["openImplPrBases"] = [];
  const seenSpecChanges = new Set<ChangeId>();

  for (const pr of openPullRequests) {
    const identity = classifyPullRequest(pr);
    if (identity === null) {
      continue;
    }

    let changedFiles: string[] = [];
    try {
      changedFiles = await adapter.getPullRequestChangedFiles(pr.id, "openspec/");
    } catch {
      changedFiles = [];
    }
    const dirs = changeDirsFromChangedFiles(changedFiles);

    if (identity.phase === "spec") {
      const targetDirs =
        dirs.length > 0
          ? dirs.includes(identity.change)
            ? [identity.change]
            : dirs
          : [identity.change];
      for (const change of targetDirs) {
        const prefix = `openspec/changes/${change}/`;
        const relativeFiles = new Map<string, string>();
        for (const file of [...changedFiles].sort()) {
          const normalized = normalizePosixPath(file);
          if (!normalized.startsWith(prefix)) {
            continue;
          }
          const relPath = normalized.slice(prefix.length);
          if (!isRelevantChangeFile(relPath)) {
            continue;
          }
          const content = await safeReadFileAtRef(adapter, pr.headSha, normalized);
          if (content !== null) {
            relativeFiles.set(relPath, content);
          }
        }
        if (!relativeFiles.has("coordination.yaml")) {
          const content = await safeReadFileAtRef(
            adapter,
            pr.headSha,
            `${prefix}coordination.yaml`,
          );
          if (content !== null) {
            relativeFiles.set("coordination.yaml", content);
          }
        }
        if (!relativeFiles.has("design.md")) {
          const content = await safeReadFileAtRef(
            adapter,
            pr.headSha,
            `${prefix}design.md`,
          );
          if (content !== null) {
            relativeFiles.set("design.md", content);
          }
        }
        if (relativeFiles.size === 0) {
          continue;
        }
        if (seenSpecChanges.has(change)) {
          // Preserve duplicate Spec PR diagnostics from buildPortfolioSnapshot.
          openSpecPrChanges.push({
            change,
            coordinationYaml: relativeFiles.get("coordination.yaml") ?? "",
            provenance: {
              source: "open-spec-pr",
              prNumber: pr.number,
              prUrl: pr.url,
              author: pr.author,
              headSha: pr.headSha,
            },
            specs: [],
            designMarkdown: relativeFiles.get("design.md") ?? null,
          });
          continue;
        }
        seenSpecChanges.add(change);
        const raw = await buildRawChangeInput({
          change,
          provenance: {
            source: "open-spec-pr",
            prNumber: pr.number,
            prUrl: pr.url,
            author: pr.author,
            headSha: pr.headSha,
          },
          relativeFiles,
          readRepoFile: (repoPath) =>
            safeReadFileAtRef(adapter, pr.headSha, repoPath),
        });
        openSpecPrChanges.push(raw);
      }
      continue;
    }

    // Impl PR: attach a mid-flight amendment for the change artifacts at headSha.
    const change = identity.change;
    const prefix = `openspec/changes/${change}/`;
    const relPaths = new Set<string>();
    const baseFiles = mainActiveRelPaths.get(change);
    if (baseFiles !== undefined) {
      for (const relPath of baseFiles.keys()) {
        relPaths.add(relPath);
      }
    }
    let archivePrefix: string | null = null;
    for (const file of changedFiles) {
      const normalized = normalizePosixPath(file);
      if (normalized.startsWith(prefix)) {
        relPaths.add(normalized.slice(prefix.length));
      } else if (archivePrefix === null) {
        const archiveMatch = /^openspec\/changes\/archive\/(\d{4}-\d{2}-\d{2}-([^/]+))\//.exec(
          normalized,
        );
        if (archiveMatch !== null && archiveMatch[2] === change) {
          archivePrefix = `openspec/changes/archive/${archiveMatch[1]!}/`;
        }
      }
    }
    const relativeFiles = new Map<string, string>();
    for (const relPath of [...relPaths].sort()) {
      if (!isRelevantChangeFile(relPath)) {
        continue;
      }
      const content = await safeReadFileAtRef(
        adapter,
        pr.headSha,
        `${prefix}${relPath}`,
      );
      if (content !== null) {
        relativeFiles.set(relPath, content);
      }
    }
    if (!relativeFiles.has("coordination.yaml")) {
      const content = await safeReadFileAtRef(
        adapter,
        pr.headSha,
        `${prefix}coordination.yaml`,
      );
      if (content !== null) {
        relativeFiles.set("coordination.yaml", content);
      }
    }
    if (!relativeFiles.has("design.md")) {
      const content = await safeReadFileAtRef(
        adapter,
        pr.headSha,
        `${prefix}design.md`,
      );
      if (content !== null) {
        relativeFiles.set("design.md", content);
      }
    }
    // If the Impl PR already ran `openspec archive`, the active folder was moved
    // under `openspec/changes/archive/YYYY-MM-DD-<change>/`; read from there so
    // unchanged contracts do not trigger false-positive pending-contract-drift.
    if (relativeFiles.size === 0 && archivePrefix !== null) {
      const archiveRelPaths = new Set<string>(relPaths);
      for (const file of changedFiles) {
        const normalized = normalizePosixPath(file);
        if (normalized.startsWith(archivePrefix)) {
          archiveRelPaths.add(normalized.slice(archivePrefix.length));
        }
      }
      archiveRelPaths.add("coordination.yaml");
      archiveRelPaths.add("design.md");
      for (const relPath of [...archiveRelPaths].sort()) {
        if (!isRelevantChangeFile(relPath)) {
          continue;
        }
        const content = await safeReadFileAtRef(
          adapter,
          pr.headSha,
          `${archivePrefix}${relPath}`,
        );
        if (content !== null) {
          relativeFiles.set(relPath, content);
        }
      }
    }
    const raw = await buildRawChangeInput({
      change,
      provenance: {
        source: "open-impl-pr",
        prNumber: pr.number,
        prUrl: pr.url,
        author: pr.author,
        headSha: pr.headSha,
      },
      relativeFiles,
      readRepoFile: (repoPath) =>
        safeReadFileAtRef(adapter, pr.headSha, repoPath),
    });
    openImplAmendments.push({
      change,
      prNumber: pr.number,
      prUrl: pr.url,
      author: pr.author,
      headSha: pr.headSha,
      specs: raw.specs,
      designMarkdown: raw.designMarkdown,
      ...(raw.contractFiles !== undefined
        ? { contractFiles: raw.contractFiles }
        : {}),
    });

    const trailer = parseSdoPrTrailer(pr.body);
    const meta: SdoPrMeta =
      trailer.ok && trailer.value !== null
        ? trailer.value
        : { version: "v1", change, phase: "impl" };
    openImplPrBases.push({
      change,
      prNumber: pr.number,
      author: pr.author,
      headSha: pr.headSha,
      meta,
    });
  }

  return { openSpecPrChanges, openImplAmendments, openImplPrBases };
}

// ---------------------------------------------------------------------------
// Main loader
// ---------------------------------------------------------------------------

export async function loadRepoPortfolioWithAdapter(
  options: LoadRepoPortfolioOptions,
  preResolved?: ResolvedForgeAdapter,
): Promise<LoadedRepoPortfolio> {
  const cwd = options.cwd;
  const runner = options.runner ?? execCommandRunner;
  const now = options.now ?? new Date();
  const staleAfterMs = options.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
  const orphanGraceMs = options.orphanGraceMs ?? DEFAULT_ORPHAN_GRACE_MS;
  const forceOffline = options.offline === true;
  const targetChange = options.targetChange;

  const baseRef = await resolveBaseRef(runner, cwd);

  let resolved: ResolvedForgeAdapter;
  if (forceOffline) {
    resolved = {
      adapter: new GitOnlyAdapter({ cwd, runner }),
      offlineReason:
        preResolved?.offlineReason ?? "offline mode requested (--offline)",
    };
  } else if (preResolved !== undefined) {
    resolved = preResolved;
  } else if (options.adapter !== undefined) {
    resolved = { adapter: options.adapter };
  } else {
    resolved = await defaultAdapterFactory({ cwd, offline: false, runner });
  }

  let adapter = resolved.adapter;
  let offlineReason = resolved.offlineReason;
  let forgeAvailable = !forceOffline && adapter.availability === "online";

  let openPullRequests: PullRequestSummary[] = [];
  let remoteLeaseBranches: RemoteBranchRef[] = [];

  if (forgeAvailable) {
    try {
      openPullRequests = await adapter.listOpenPullRequests();
      remoteLeaseBranches = await adapter.listRemoteLeaseBranches(
        SDO_BRANCH_PREFIXES.impl,
      );
    } catch (error) {
      adapter = new GitOnlyAdapter({ cwd, runner });
      forgeAvailable = false;
      offlineReason = `forge unavailable: ${errorMessage(error)}`;
      openPullRequests = [];
      remoteLeaseBranches = [];
    }
  }

  if (!forgeAvailable) {
    openPullRequests = [];
    try {
      remoteLeaseBranches = await adapter.listRemoteLeaseBranches(
        SDO_BRANCH_PREFIXES.impl,
      );
    } catch {
      remoteLeaseBranches = [];
    }
    offlineReason ??= DEFAULT_OFFLINE_REASON;
  }

  // Source 1: committed main changes + archived changes.
  const activeFiles = await parseActiveTree(runner, cwd, baseRef);
  const mainActiveRelPaths = new Map<ChangeId, Map<string, string>>();
  for (const [change, files] of activeFiles) {
    mainActiveRelPaths.set(
      change,
      new Map([...files.keys()].map((rel) => [rel, rel] as const)),
    );
  }

  const mainChanges: RawChangeSnapshotInput[] = [];
  for (const change of [...activeFiles.keys()].sort()) {
    const files = activeFiles.get(change)!;
    const relativeFiles = new Map<string, string>();
    for (const relPath of [...files.keys()].sort()) {
      if (!isRelevantChangeFile(relPath)) {
        continue;
      }
      const content = await readGitFile(
        runner,
        cwd,
        baseRef,
        files.get(relPath)!,
      );
      if (content !== null) {
        relativeFiles.set(relPath, content);
      }
    }
    const raw = await buildRawChangeInput({
      change,
      provenance: { source: "main" },
      relativeFiles,
      readRepoFile: (repoPath) => readGitFile(runner, cwd, baseRef, repoPath),
    });
    mainChanges.push(raw);
  }

  const archivedInfo = await loadArchivedContractInfo(runner, cwd, baseRef);

  // Source 2 & 3: open Spec PRs and open Impl PR amendments.
  const prResult = await loadOpenPrContents(
    adapter,
    openPullRequests,
    mainActiveRelPaths,
  );

  // Local working-tree candidate for pre-PR `sdo check <change>`.
  if (targetChange !== undefined) {
    const alreadyRepresented =
      archivedInfo.archivedChanges.includes(targetChange) ||
      activeFiles.has(targetChange) ||
      prResult.openSpecPrChanges.some(
        (raw) => raw.change === targetChange,
      );
    if (!alreadyRepresented) {
      const localCandidate = await buildLocalWorkingTreeCandidate(
        cwd,
        targetChange,
      );
      if (localCandidate !== null) {
        prResult.openSpecPrChanges.push(localCandidate);
      }
    }
  }

  const snapshot: PortfolioSnapshot = buildPortfolioSnapshot({
    mainChanges,
    archivedChanges: archivedInfo.archivedChanges,
    openSpecPrChanges: prResult.openSpecPrChanges,
    openImplAmendments: prResult.openImplAmendments,
  });

  // Determine which archived contract upstreams are merged into each open Impl PR.
  const openImplPrs: OpenImplContractState[] = [];
  for (const base of prResult.openImplPrBases) {
    const entry = snapshot.changes.find((item) => item.change === base.change);
    const contractDeps = (entry?.manifest.depends_on ?? [])
      .filter((dependency) => dependency.mode === "contract")
      .map((dependency) => dependency.change);
    const mergedArchivedUpstreams: ChangeId[] = [];
    for (const dep of contractDeps) {
      if (!snapshot.archivedChanges.includes(dep)) {
        continue;
      }
      const sampleFile = archivedInfo.sampleFiles[dep];
      if (sampleFile === undefined) {
        continue;
      }
      const content = await safeReadFileAtRef(adapter, base.headSha, sampleFile);
      if (content !== null) {
        mergedArchivedUpstreams.push(dep);
      }
    }
    openImplPrs.push({
      change: base.change,
      prNumber: base.prNumber,
      author: base.author,
      meta: base.meta,
      ...(mergedArchivedUpstreams.length > 0
        ? { mergedArchivedUpstreams }
        : {}),
    });
  }

  const conflicts = detectPortfolioConflicts({
    snapshot,
    openImplPrs,
    archivedContractHashes: archivedInfo.contractHashes,
    ...(targetChange !== undefined ? { targetChange } : {}),
  });

  const graph = resolveDependencyGraph({
    activeNodes: snapshot.changes.map((entry) => ({
      change: entry.change,
      manifest: entry.manifest,
      provenance: entry.provenance,
      hasInterfaceContracts: entry.hasInterfaceContracts,
    })),
    archivedChanges: snapshot.archivedChanges,
  });

  const state = derivePortfolioState({
    graph,
    archivedChanges: snapshot.archivedChanges,
    openPullRequests,
    remoteLeaseBranches,
    forgeAvailable,
    reconcileReasonsByChange: conflicts.reconcileReasonsByChange,
    now,
    staleAfterMs,
    orphanGraceMs,
  });

  return {
    baseRef,
    forgeAvailable,
    ...(offlineReason !== undefined ? { offlineReason } : {}),
    snapshot,
    graph,
    conflicts,
    state,
    archivedPortfolios: archivedInfo.portfolios,
  };
}

async function parseActiveTree(
  runner: CommandRunner,
  cwd: string,
  baseRef: string,
): Promise<Map<ChangeId, Map<string, string>>> {
  const files = await listTreeFiles(runner, cwd, baseRef, "openspec/changes");
  const active = new Map<ChangeId, Map<string, string>>();
  for (const file of files) {
    const rest = file.slice("openspec/changes/".length);
    if (rest.length === 0) {
      continue;
    }
    const segments = rest.split("/");
    const change = segments[0]!;
    if (change === "archive" || !isValidChangeId(change)) {
      continue;
    }
    const relPath = segments.slice(1).join("/");
    if (relPath.length === 0) {
      continue;
    }
    let map = active.get(change);
    if (map === undefined) {
      map = new Map<string, string>();
      active.set(change, map);
    }
    map.set(relPath, file);
  }
  return active;
}

export function loadRepoPortfolio(
  options: LoadRepoPortfolioOptions,
): Promise<LoadedRepoPortfolio> {
  return loadRepoPortfolioWithAdapter(options);
}
