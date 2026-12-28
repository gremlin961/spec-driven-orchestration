import type { SdoPrMeta } from "@gremlin961/sdo-core";
import {
  deleteLeaseBranchWithExpectedSha,
  execCommandRunner,
  pushLeaseBranch,
  pushLeaseBranchWithExpectedSha,
  type ChecksState,
  type CommandRunner,
  type CreatePrInput,
  type ForgeAdapter,
  type GitHubForgeAdapterOptions,
  type LeaseDeleteResult,
  type LeasePushResult,
  type PullRequestSummary,
  type RemoteBranchRef,
} from "./adapter.js";
import { upsertSdoPrTrailer } from "./trailer.js";

const OPEN_PULL_REQUESTS_QUERY = `query($owner: String!, $name: String!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: 100, states: OPEN, after: $cursor, orderBy: {field: CREATED_AT, direction: ASC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        url
        title
        headRefName
        baseRefName
        isDraft
        author { login }
        labels(first: 100) { nodes { name } }
        headRefOid
        body
        commits(last: 1) { nodes { commit { committedDate } } }
        statusCheckRollup {
          contexts(first: 100) {
            nodes {
              __typename
              ... on CheckRun { status conclusion }
              ... on StatusContext { state }
            }
          }
        }
      }
    }
  }
}`;

const REMOTE_BRANCHES_QUERY = `query($owner: String!, $name: String!, $prefix: String!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    refs(refPrefix: $prefix, first: 100, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        target {
          ... on Commit { oid committedDate }
        }
      }
    }
  }
}`;

const EPOCH_ISO = new Date(0).toISOString();
const PASSING_CONCLUSIONS = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const FAILING_CONCLUSIONS = new Set([
  "FAILURE",
  "CANCELLED",
  "TIMED_OUT",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
  "STALE",
]);
const PENDING_STATUSES = new Set([
  "IN_PROGRESS",
  "QUEUED",
  "PENDING",
  "WAITING",
  "REQUESTED",
]);

interface GraphqlCheckNode {
  __typename?: string;
  status?: string | null;
  conclusion?: string | null;
  state?: string | null;
}

export function normalizeChecksState(
  nodes: readonly unknown[] | null | undefined,
): ChecksState {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return "none";
  }

  let sawPassing = false;
  let sawPending = false;
  let sawFailing = false;
  let sawUnknown = false;

  for (const raw of nodes) {
    if (raw === null || typeof raw !== "object") {
      sawUnknown = true;
      continue;
    }
    const node = raw as GraphqlCheckNode;
    const typename = typeof node.__typename === "string" ? node.__typename : undefined;
    const looksLikeStatusContext =
      typename === "StatusContext" ||
      (typename === undefined &&
        typeof node.state === "string" &&
        node.status === undefined &&
        node.conclusion === undefined);

    if (looksLikeStatusContext) {
      const state = (node.state ?? "").toUpperCase();
      if (state === "SUCCESS") {
        sawPassing = true;
      } else if (state === "PENDING" || state === "EXPECTED") {
        sawPending = true;
      } else if (state === "FAILURE" || state === "ERROR") {
        sawFailing = true;
      } else {
        sawUnknown = true;
      }
      continue;
    }

    if (typename === "CheckRun" || typename === undefined) {
      const status = (node.status ?? "").toUpperCase();
      const conclusion = (node.conclusion ?? "").toUpperCase();
      if (conclusion.length > 0) {
        if (PASSING_CONCLUSIONS.has(conclusion)) {
          sawPassing = true;
        } else if (FAILING_CONCLUSIONS.has(conclusion)) {
          sawFailing = true;
        } else {
          sawUnknown = true;
        }
      } else if (PENDING_STATUSES.has(status)) {
        sawPending = true;
      } else {
        sawUnknown = true;
      }
      continue;
    }

    sawUnknown = true;
  }

  if (sawFailing) {
    return "failing";
  }
  if (sawPending) {
    return "pending";
  }
  if (sawPassing && !sawUnknown) {
    return "passing";
  }
  return "unknown";
}

function normalizePosixPath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "");
}

function normalizeBranchPrefix(prefix: string | undefined): string {
  const raw = prefix ?? "sdo/impl/";
  return raw.startsWith("refs/heads/")
    ? raw.slice("refs/heads/".length)
    : raw;
}

function parseRepoSlug(slug: string): { owner: string; name: string; slug: string } {
  const parts = slug.trim().split("/");
  if (parts.length !== 2 || parts[0]?.length === 0 || parts[1]?.length === 0) {
    throw new Error(`Invalid GitHub repository reference '${slug}' (expected owner/name)`);
  }
  return { owner: parts[0]!, name: parts[1]!, slug: `${parts[0]!}/${parts[1]!}` };
}

function parsePrNumber(prId: string): number {
  const trimmed = prId.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  const urlMatch = /\/pull\/(\d+)(?:$|[/?#])/.exec(trimmed);
  if (urlMatch?.[1]) {
    return Number.parseInt(urlMatch[1], 10);
  }
  const prefixedMatch = /^PR_(\d+)$/i.exec(trimmed);
  if (prefixedMatch?.[1]) {
    return Number.parseInt(prefixedMatch[1], 10);
  }
  throw new Error(`Invalid pull request identifier '${prId}'`);
}

function requireSuccess(
  result: { stdout: string; stderr: string; exitCode: number },
  label: string,
): { stdout: string; stderr: string; exitCode: number } {
  if (result.exitCode !== 0) {
    throw new Error(
      `${label} failed: ${result.stderr.trim() || result.stdout.trim() || `exit code ${result.exitCode}`}`,
    );
  }
  return result;
}

function parseGraphqlResponse(stdout: string, label: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${label} returned invalid JSON: ${reason}`);
  }
  if (parsed === null || typeof parsed !== "object") {
    throw new Error(`${label} returned an unexpected payload`);
  }
  const record = parsed as Record<string, unknown>;
  if (Array.isArray(record.errors) && record.errors.length > 0) {
    const messages = record.errors
      .map((entry) =>
        entry && typeof entry === "object" && "message" in entry
          ? String((entry as { message: unknown }).message)
          : JSON.stringify(entry),
      )
      .join("; ");
    throw new Error(`${label} failed: ${messages}`);
  }
  return record;
}

interface RawPullRequestNode {
  number?: number | null;
  url?: string | null;
  title?: string | null;
  headRefName?: string | null;
  baseRefName?: string | null;
  isDraft?: boolean | null;
  author?: { login?: string | null } | null;
  labels?: { nodes?: Array<{ name?: string | null } | null> | null } | null;
  headRefOid?: string | null;
  body?: string | null;
  commits?: {
    nodes?: Array<{
      commit?: { committedDate?: string | null } | null;
    } | null> | null;
  } | null;
  statusCheckRollup?: {
    contexts?: { nodes?: Array<unknown> | null } | null;
  } | null;
}

function toPullRequestSummary(node: RawPullRequestNode): PullRequestSummary {
  const number = typeof node.number === "number" ? node.number : 0;
  const labels = (node.labels?.nodes ?? [])
    .map((entry) => entry?.name)
    .filter((name): name is string => typeof name === "string");
  const lastCommitAt =
    node.commits?.nodes?.[0]?.commit?.committedDate ?? EPOCH_ISO;
  const checkNodes = node.statusCheckRollup?.contexts?.nodes ?? [];
  return {
    id: String(number),
    number,
    url: node.url ?? "",
    title: node.title ?? "",
    headBranch: node.headRefName ?? "",
    baseBranch: node.baseRefName ?? "",
    isDraft: Boolean(node.isDraft),
    author: node.author?.login ?? "unknown",
    labels,
    headSha: node.headRefOid ?? "",
    lastCommitAt,
    body: node.body ?? "",
    checksState: normalizeChecksState(checkNodes),
  };
}

export class GitHubForgeAdapter implements ForgeAdapter {
  readonly availability = "online" as const;
  private readonly cwd: string;
  private readonly remote: string;
  private readonly repo: string | undefined;
  private readonly runner: CommandRunner;
  private repoPromise: Promise<{ owner: string; name: string; slug: string }> | undefined;

  constructor(options: GitHubForgeAdapterOptions) {
    this.cwd = options.cwd;
    this.remote = options.remote ?? "origin";
    this.repo = options.repo;
    this.runner = options.runner ?? execCommandRunner;
  }

  private async resolveRepo(): Promise<{ owner: string; name: string; slug: string }> {
    if (this.repo !== undefined) {
      return parseRepoSlug(this.repo);
    }
    if (this.repoPromise === undefined) {
      this.repoPromise = (async () => {
        const result = await this.runner(
          "gh",
          ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"],
          { cwd: this.cwd },
        );
        requireSuccess(result, "gh repo view");
        return parseRepoSlug(result.stdout.trim());
      })();
    }
    return this.repoPromise;
  }

  async listOpenPullRequests(): Promise<PullRequestSummary[]> {
    const repo = await this.resolveRepo();
    const summaries: PullRequestSummary[] = [];
    let cursor: string | null = null;
    let previousCursor: string | null = null;

    for (;;) {
      const args = [
        "api",
        "graphql",
        "-f",
        `query=${OPEN_PULL_REQUESTS_QUERY}`,
        "-F",
        `owner=${repo.owner}`,
        "-F",
        `name=${repo.name}`,
      ];
      if (cursor !== null) {
        args.push("-F", `cursor=${cursor}`);
      }
      const result = requireSuccess(
        await this.runner("gh", args, { cwd: this.cwd }),
        "gh api graphql (open pull requests)",
      );
      const response = parseGraphqlResponse(result.stdout, "gh api graphql (open pull requests)");
      const data = response.data as Record<string, unknown> | undefined;
      const repository = data?.repository as Record<string, unknown> | null | undefined;
      if (!repository) {
        throw new Error("gh api graphql (open pull requests) returned no repository data");
      }
      const pullRequests = repository.pullRequests as
        | {
            pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } | null;
            nodes?: Array<RawPullRequestNode | null> | null;
          }
        | null
        | undefined;
      for (const node of pullRequests?.nodes ?? []) {
        if (node) {
          summaries.push(toPullRequestSummary(node));
        }
      }
      const hasNextPage = Boolean(pullRequests?.pageInfo?.hasNextPage);
      const endCursor = pullRequests?.pageInfo?.endCursor ?? null;
      if (!hasNextPage || endCursor === null || endCursor === previousCursor) {
        break;
      }
      previousCursor = cursor;
      cursor = endCursor;
    }

    return summaries;
  }

  async getPullRequestChangedFiles(
    prId: string,
    pathPrefix?: string,
  ): Promise<string[]> {
    const repo = await this.resolveRepo();
    const number = parsePrNumber(prId);
    const result = requireSuccess(
      await this.runner(
        "gh",
        [
          "api",
          `repos/${repo.slug}/pulls/${number}/files`,
          "--paginate",
          "--jq",
          ".[].filename",
        ],
        { cwd: this.cwd },
      ),
      "gh api pull request files",
    );
    const normalizedPrefix =
      pathPrefix !== undefined ? normalizePosixPath(pathPrefix) : undefined;
    const seen = new Set<string>();
    const files: string[] = [];
    for (const line of result.stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length === 0) {
        continue;
      }
      const normalized = normalizePosixPath(trimmed);
      if (normalizedPrefix !== undefined && !normalized.startsWith(normalizedPrefix)) {
        continue;
      }
      if (!seen.has(normalized)) {
        seen.add(normalized);
        files.push(normalized);
      }
    }
    return files;
  }

  async readFileAtRef(ref: string, filePath: string): Promise<string | null> {
    const repo = await this.resolveRepo();
    const normalizedPath = normalizePosixPath(filePath).replace(/^\/+/, "");
    const encodedPath = normalizedPath
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    const result = await this.runner(
      "gh",
      [
        "api",
        "-H",
        "Accept: application/vnd.github.raw",
        `repos/${repo.slug}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`,
      ],
      { cwd: this.cwd },
    );
    if (result.exitCode !== 0) {
      const combined = `${result.stderr}\n${result.stdout}`.toLowerCase();
      if (
        /404|not found|could not find|no commit found|no such file|empty repository/.test(
          combined,
        )
      ) {
        return null;
      }
      throw new Error(
        `gh api read file failed: ${result.stderr.trim() || result.stdout.trim() || `exit code ${result.exitCode}`}`,
      );
    }
    return result.stdout;
  }

  async listRemoteLeaseBranches(prefix?: string): Promise<RemoteBranchRef[]> {
    const repo = await this.resolveRepo();
    const normalizedPrefix = normalizeBranchPrefix(prefix);
    const refPrefix = `refs/heads/${normalizedPrefix}`;
    const branches: RemoteBranchRef[] = [];
    let cursor: string | null = null;
    let previousCursor: string | null = null;

    for (;;) {
      const args = [
        "api",
        "graphql",
        "-f",
        `query=${REMOTE_BRANCHES_QUERY}`,
        "-F",
        `owner=${repo.owner}`,
        "-F",
        `name=${repo.name}`,
        "-F",
        `prefix=${refPrefix}`,
      ];
      if (cursor !== null) {
        args.push("-F", `cursor=${cursor}`);
      }
      const result = requireSuccess(
        await this.runner("gh", args, { cwd: this.cwd }),
        "gh api graphql (remote branches)",
      );
      const response = parseGraphqlResponse(result.stdout, "gh api graphql (remote branches)");
      const data = response.data as Record<string, unknown> | undefined;
      const repository = data?.repository as Record<string, unknown> | null | undefined;
      if (!repository) {
        throw new Error("gh api graphql (remote branches) returned no repository data");
      }
      const refs = repository.refs as
        | {
            pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } | null;
            nodes?: Array<{
              name?: string | null;
              target?: { oid?: string | null; committedDate?: string | null } | null;
            } | null> | null;
          }
        | null
        | undefined;
      for (const node of refs?.nodes ?? []) {
        if (!node) {
          continue;
        }
        const fullName = node.name ?? "";
        const name = fullName.startsWith("refs/heads/")
          ? fullName.slice("refs/heads/".length)
          : fullName;
        if (!name.startsWith(normalizedPrefix)) {
          continue;
        }
        const headSha = node.target?.oid;
        const lastCommitAt = node.target?.committedDate;
        if (!headSha || !lastCommitAt) {
          continue;
        }
        branches.push({ name, headSha, lastCommitAt });
      }
      const hasNextPage = Boolean(refs?.pageInfo?.hasNextPage);
      const endCursor = refs?.pageInfo?.endCursor ?? null;
      if (!hasNextPage || endCursor === null || endCursor === previousCursor) {
        break;
      }
      previousCursor = cursor;
      cursor = endCursor;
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
    const args = [
      "pr",
      "create",
      "--draft",
      "--base",
      input.baseBranch,
      "--head",
      input.headBranch,
      "--title",
      input.title,
      "--body",
      input.body,
    ];
    for (const label of input.labels ?? []) {
      args.push("--label", label);
    }
    const createResult = requireSuccess(
      await this.runner("gh", args, { cwd: this.cwd }),
      "gh pr create",
    );
    const urlMatch = /(https?:\/\/\S+\/pull\/(\d+))/.exec(createResult.stdout);
    if (!urlMatch?.[1] || !urlMatch[2]) {
      throw new Error(
        `gh pr create did not output a pull request URL: ${createResult.stdout.trim()}`,
      );
    }
    const url = urlMatch[1];
    const number = Number.parseInt(urlMatch[2], 10);

    const authorResult = await this.runner(
      "gh",
      ["api", "user", "--jq", ".login"],
      { cwd: this.cwd },
    );
    const author =
      authorResult.exitCode === 0 && authorResult.stdout.trim().length > 0
        ? authorResult.stdout.trim()
        : "unknown";

    const logResult = await this.runner(
      "git",
      ["log", "-1", "--format=%H%x00%cI", input.headBranch],
      { cwd: this.cwd },
    );
    let headSha = "";
    let lastCommitAt = EPOCH_ISO;
    if (logResult.exitCode === 0) {
      const [sha, date] = logResult.stdout.trim().split("\u0000");
      if (sha) {
        headSha = sha;
      }
      if (date) {
        lastCommitAt = date;
      }
    }

    return {
      id: String(number),
      number,
      url,
      title: input.title,
      headBranch: input.headBranch,
      baseBranch: input.baseBranch,
      isDraft: true,
      author,
      labels: [...(input.labels ?? [])],
      headSha,
      lastCommitAt,
      body: input.body,
      checksState: "none",
    };
  }

  async updatePullRequestTrailer(prId: string, meta: SdoPrMeta): Promise<void> {
    const viewResult = requireSuccess(
      await this.runner(
        "gh",
        ["pr", "view", String(prId), "--json", "body"],
        { cwd: this.cwd },
      ),
      "gh pr view",
    );
    let currentBody = "";
    try {
      const payload = JSON.parse(viewResult.stdout) as { body?: unknown };
      currentBody = typeof payload.body === "string" ? payload.body : "";
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`gh pr view returned invalid JSON: ${reason}`);
    }
    const updatedBody = upsertSdoPrTrailer(currentBody, meta);
    requireSuccess(
      await this.runner(
        "gh",
        ["pr", "edit", String(prId), "--body-file", "-"],
        { cwd: this.cwd, stdin: updatedBody },
      ),
      "gh pr edit",
    );
  }

  async commentOnPullRequest(prId: string, body: string): Promise<void> {
    const number = parsePrNumber(prId);
    requireSuccess(
      await this.runner(
        "gh",
        ["pr", "comment", String(number), "--body-file", "-"],
        { cwd: this.cwd, stdin: body },
      ),
      "gh pr comment",
    );
  }

  async closePullRequest(prId: string, comment?: string): Promise<void> {
    const number = parsePrNumber(prId);
    const args = ["pr", "close", String(number)];
    if (comment !== undefined && comment.length > 0) {
      args.push("--comment", comment);
    }
    const result = await this.runner("gh", args, { cwd: this.cwd });
    if (result.exitCode !== 0) {
      const combined = `${result.stderr}\n${result.stdout}`.toLowerCase();
      if (/already closed|is closed|cannot be closed/.test(combined)) {
        return;
      }
      requireSuccess(result, "gh pr close");
    }
  }
}
