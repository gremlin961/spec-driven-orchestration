import { SDO_BRANCH_PREFIXES } from "@gremlin961/sdo-core";
import type {
  ChangeId,
  ChangeProvenance,
  DependencyGraphResult,
  ResolvedEdge,
  ResolvedGraphNode,
  SdoPrMeta,
} from "@gremlin961/sdo-core";
import type {
  ChecksState,
  PullRequestSummary,
  RemoteBranchRef,
} from "./adapter.js";
import { parseSdoPrTrailer } from "./trailer.js";

export type ChangeLifecycleState =
  | "drafting_spec"
  | "spec_in_review"
  | "spec_merged_blocked"
  | "ready_to_claim"
  | "implementing"
  | "needs_reconcile"
  | "blocked_exception"
  | "ready_for_review"
  | "archived";

export type LeaseHealth = "active" | "stale" | "orphaned";

export interface DerivedLease {
  change: ChangeId;
  health: LeaseHealth;
  owner: string;
  harness?: string;
  agentId?: string;
  prNumber?: number;
  prUrl?: string;
  branch: string;
  lastCommitAt: string;
  ageMs: number;
}

export interface DerivedChangeStatus {
  change: ChangeId;
  state: ChangeLifecycleState;
  provenance: ChangeProvenance;
  lease?: DerivedLease;
  specPr?: PullRequestSummary;
  implPr?: PullRequestSummary;
  checksState: ChecksState;
  forgeAvailable: boolean;
  blockedReasons: string[];
  reconcileReasons: string[];
}

export interface DerivePortfolioStateInput {
  graph: DependencyGraphResult;
  archivedChanges: readonly ChangeId[];
  openPullRequests: readonly PullRequestSummary[];
  remoteLeaseBranches: readonly RemoteBranchRef[];
  forgeAvailable: boolean;
  reconcileReasonsByChange?: Readonly<Record<ChangeId, readonly string[]>>;
  now?: Date;
  staleAfterMs?: number;
  orphanGraceMs?: number;
}

export interface DerivedPortfolioState {
  forgeAvailable: boolean;
  changes: DerivedChangeStatus[];
  readyToClaim: ChangeId[];
  staleLeases: DerivedLease[];
  orphanedLeases: DerivedLease[];
}

const DEFAULT_STALE_AFTER_MS = 24 * 60 * 60 * 1000;
const DEFAULT_ORPHAN_GRACE_MS = 10 * 60 * 1000;
const BLOCKED_LABEL = "sdo:blocked";
const NEEDS_RECONCILE_LABEL = "sdo:needs-reconcile";

type PrPhase = "spec" | "impl";

interface ParsedPullRequest {
  pr: PullRequestSummary;
  meta: SdoPrMeta | null;
  phase: PrPhase | null;
}

function phaseFromTrailer(meta: SdoPrMeta): PrPhase {
  return meta.phase === "spec" ? "spec" : "impl";
}

function phaseFromBranch(
  headBranch: string,
  change: ChangeId,
): PrPhase | null {
  if (headBranch === `${SDO_BRANCH_PREFIXES.spec}${change}`) {
    return "spec";
  }
  if (
    headBranch === `${SDO_BRANCH_PREFIXES.impl}${change}` ||
    headBranch === `${SDO_BRANCH_PREFIXES.chore}${change}`
  ) {
    return "impl";
  }
  return null;
}

function parseOpenPullRequests(
  change: ChangeId,
  prs: readonly PullRequestSummary[],
): ParsedPullRequest[] {
  const parsed: ParsedPullRequest[] = [];
  for (const pr of prs) {
    const result = parseSdoPrTrailer(pr.body);
    const meta = result.ok ? result.value : null;
    if (meta !== null) {
      if (meta.change !== change) {
        parsed.push({ pr, meta, phase: null });
        continue;
      }
      parsed.push({ pr, meta, phase: phaseFromTrailer(meta) });
      continue;
    }
    parsed.push({ pr, meta: null, phase: phaseFromBranch(pr.headBranch, change) });
  }
  return parsed;
}

function selectBestPr(
  candidates: readonly ParsedPullRequest[],
  expectedBranches: readonly string[],
): ParsedPullRequest | undefined {
  const sorted = [...candidates].sort((a, b) => {
    const aPriority = expectedBranches.indexOf(a.pr.headBranch);
    const bPriority = expectedBranches.indexOf(b.pr.headBranch);
    const aRank = aPriority === -1 ? Number.MAX_SAFE_INTEGER : aPriority;
    const bRank = bPriority === -1 ? Number.MAX_SAFE_INTEGER : bPriority;
    if (aRank !== bRank) {
      return aRank - bRank;
    }
    if (a.pr.number !== b.pr.number) {
      return a.pr.number - b.pr.number;
    }
    return a.pr.url.localeCompare(b.pr.url);
  });
  return sorted[0];
}

function ageMsSince(isoTimestamp: string, now: Date): number {
  const parsed = Date.parse(isoTimestamp);
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Math.max(0, now.getTime() - parsed);
}

function dedupe(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

function buildProvenance(
  node: ResolvedGraphNode,
  specPr: PullRequestSummary | undefined,
  implPr: PullRequestSummary | undefined,
): ChangeProvenance {
  const base = node.provenance;
  if (base.source === "open-spec-pr" && specPr) {
    return {
      source: "open-spec-pr",
      prNumber: base.prNumber ?? specPr.number,
      prUrl: base.prUrl ?? specPr.url,
      author: base.author ?? specPr.author,
      headSha: base.headSha ?? specPr.headSha,
    };
  }
  if (base.source === "open-impl-pr" && implPr) {
    return {
      source: "open-impl-pr",
      prNumber: base.prNumber ?? implPr.number,
      prUrl: base.prUrl ?? implPr.url,
      author: base.author ?? implPr.author,
      headSha: base.headSha ?? implPr.headSha,
    };
  }
  const provenance: ChangeProvenance = { source: base.source };
  if (base.prNumber !== undefined) {
    provenance.prNumber = base.prNumber;
  }
  if (base.prUrl !== undefined) {
    provenance.prUrl = base.prUrl;
  }
  if (base.author !== undefined) {
    provenance.author = base.author;
  }
  if (base.headSha !== undefined) {
    provenance.headSha = base.headSha;
  }
  return provenance;
}

function contractGateReasons(
  dependencies: readonly ResolvedEdge[],
  archivedSet: ReadonlySet<ChangeId>,
): string[] {
  const reasons: string[] = [];
  for (const edge of dependencies) {
    if (edge.mode !== "contract") {
      continue;
    }
    const archivedOnMain =
      archivedSet.has(edge.to) || edge.satisfactionReason === "archived-on-main";
    if (!archivedOnMain) {
      reasons.push(`contract-upstream-not-archived:${edge.to}`);
    }
  }
  return reasons;
}

function archivedStatus(
  change: ChangeId,
  forgeAvailable: boolean,
): DerivedChangeStatus {
  return {
    change,
    state: "archived",
    provenance: { source: "main" },
    checksState: "none",
    forgeAvailable,
    blockedReasons: [],
    reconcileReasons: [],
  };
}

export function derivePortfolioState(
  input: DerivePortfolioStateInput,
): DerivedPortfolioState {
  const now = input.now ?? new Date();
  const staleAfterMs = input.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
  const orphanGraceMs = input.orphanGraceMs ?? DEFAULT_ORPHAN_GRACE_MS;
  const archivedSet = new Set<ChangeId>(input.archivedChanges);
  const reconcileReasonsByChange = input.reconcileReasonsByChange ?? {};
  const forgeAvailable = input.forgeAvailable;

  const statuses: DerivedChangeStatus[] = [];
  const seenChanges = new Set<ChangeId>();

  for (const node of input.graph.nodes) {
    const change = node.change;
    if (seenChanges.has(change)) {
      continue;
    }
    seenChanges.add(change);

    if (archivedSet.has(change)) {
      statuses.push(archivedStatus(change, forgeAvailable));
      continue;
    }

    const parsedPrs = parseOpenPullRequests(change, input.openPullRequests);
    const specCandidate = selectBestPr(
      parsedPrs.filter((entry) => entry.phase === "spec"),
      [`${SDO_BRANCH_PREFIXES.spec}${change}`],
    );
    const implCandidate = selectBestPr(
      parsedPrs.filter((entry) => entry.phase === "impl"),
      [
        `${SDO_BRANCH_PREFIXES.impl}${change}`,
        `${SDO_BRANCH_PREFIXES.chore}${change}`,
      ],
    );
    const specPr = specCandidate?.pr;
    const implPr = implCandidate?.pr;
    const implMeta = implCandidate?.meta ?? null;
    const provenance = buildProvenance(node, specPr, implPr);
    const baseBlockedReasons = forgeAvailable ? [] : ["forge-offline"];

    if (node.provenance.source === "open-spec-pr") {
      const state: ChangeLifecycleState =
        specPr?.isDraft === true ? "drafting_spec" : "spec_in_review";
      statuses.push({
        change,
        state,
        provenance,
        ...(specPr !== undefined ? { specPr } : {}),
        checksState: specPr?.checksState ?? "unknown",
        forgeAvailable,
        blockedReasons: [...baseBlockedReasons],
        reconcileReasons: [],
      });
      continue;
    }

    if (implPr !== undefined) {
      const ageMs = ageMsSince(implPr.lastCommitAt, now);
      const health: LeaseHealth = ageMs > staleAfterMs ? "stale" : "active";
      const lease: DerivedLease = {
        change,
        health,
        owner: implPr.author,
        ...(implMeta?.harness !== undefined ? { harness: implMeta.harness } : {}),
        ...(implMeta?.agent_id !== undefined ? { agentId: implMeta.agent_id } : {}),
        prNumber: implPr.number,
        prUrl: implPr.url,
        branch: implPr.headBranch,
        lastCommitAt: implPr.lastCommitAt,
        ageMs,
      };

      const explicitReasons = [
        ...(reconcileReasonsByChange[change] ?? []),
      ];
      const labelReasons: string[] = [];
      if (implPr.labels.includes(NEEDS_RECONCILE_LABEL)) {
        labelReasons.push(`pr-label:${NEEDS_RECONCILE_LABEL}`);
      }
      const isNonDraft = !implPr.isDraft;
      const contractReasons = isNonDraft
        ? contractGateReasons(node.dependencies, archivedSet)
        : [];
      const reconcileReasons = dedupe([
        ...explicitReasons,
        ...labelReasons,
        ...contractReasons,
      ]);

      const blockedReasons = [...baseBlockedReasons];
      let state: ChangeLifecycleState;
      if (implPr.labels.includes(BLOCKED_LABEL)) {
        state = "blocked_exception";
        blockedReasons.push(`pr-label:${BLOCKED_LABEL}`);
      } else if (reconcileReasons.length > 0) {
        state = "needs_reconcile";
      } else if (isNonDraft) {
        state = "ready_for_review";
      } else {
        state = "implementing";
      }

      statuses.push({
        change,
        state,
        provenance,
        lease,
        ...(specPr !== undefined ? { specPr } : {}),
        implPr,
        checksState: implPr.checksState,
        forgeAvailable,
        blockedReasons: dedupe(blockedReasons),
        reconcileReasons,
      });
      continue;
    }

    if (node.provenance.source === "open-impl-pr") {
      statuses.push({
        change,
        state: "spec_merged_blocked",
        provenance,
        ...(specPr !== undefined ? { specPr } : {}),
        checksState: specPr?.checksState ?? "none",
        forgeAvailable,
        blockedReasons: dedupe([
          ...baseBlockedReasons,
          "impl-pr-unavailable",
        ]),
        reconcileReasons: [],
      });
      continue;
    }

    const blockedReasons: string[] = [];
    for (const edge of node.dependencies) {
      if (!edge.satisfied) {
        blockedReasons.push(
          `${edge.mode}-dependency:${edge.to}:${edge.satisfactionReason}`,
        );
      }
    }

    let lease: DerivedLease | undefined;
    const leaseBranchName = `${SDO_BRANCH_PREFIXES.impl}${change}`;
    const remoteBranch = input.remoteLeaseBranches.find(
      (branchRef) => branchRef.name === leaseBranchName,
    );
    if (remoteBranch !== undefined) {
      const ageMs = ageMsSince(remoteBranch.lastCommitAt, now);
      if (ageMs > orphanGraceMs) {
        lease = {
          change,
          health: "orphaned",
          owner: "unknown",
          branch: remoteBranch.name,
          lastCommitAt: remoteBranch.lastCommitAt,
          ageMs,
        };
        blockedReasons.push("orphaned-lease");
      } else {
        lease = {
          change,
          health: ageMs > staleAfterMs ? "stale" : "active",
          owner: "unknown",
          branch: remoteBranch.name,
          lastCommitAt: remoteBranch.lastCommitAt,
          ageMs,
        };
        blockedReasons.push("lease-branch-pending-pr");
      }
    }

    if (!forgeAvailable) {
      blockedReasons.push("forge-offline");
    }

    const finalBlockedReasons = dedupe(blockedReasons);
    const state: ChangeLifecycleState =
      finalBlockedReasons.length > 0 ? "spec_merged_blocked" : "ready_to_claim";

    statuses.push({
      change,
      state,
      provenance,
      ...(lease !== undefined ? { lease } : {}),
      ...(specPr !== undefined ? { specPr } : {}),
      checksState: specPr?.checksState ?? "none",
      forgeAvailable,
      blockedReasons: finalBlockedReasons,
      reconcileReasons: [],
    });
  }

  for (const change of archivedSet) {
    if (seenChanges.has(change)) {
      continue;
    }
    seenChanges.add(change);
    statuses.push(archivedStatus(change, forgeAvailable));
  }

  const readyToClaim = statuses
    .filter((status) => status.state === "ready_to_claim")
    .map((status) => status.change)
    .sort((a, b) => a.localeCompare(b));
  const staleLeases = statuses
    .flatMap((status) =>
      status.lease !== undefined && status.lease.health === "stale"
        ? [status.lease]
        : [],
    )
    .sort((a, b) => a.change.localeCompare(b.change));
  const orphanedLeases = statuses
    .flatMap((status) =>
      status.lease !== undefined && status.lease.health === "orphaned"
        ? [status.lease]
        : [],
    )
    .sort((a, b) => a.change.localeCompare(b.change));

  return {
    forgeAvailable,
    changes: statuses,
    readyToClaim,
    staleLeases,
    orphanedLeases,
  };
}
