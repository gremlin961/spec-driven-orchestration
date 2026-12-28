import {
  SDO_BRANCH_PREFIXES,
  type ChangeId,
  type ContractHash,
  type SdoPrMeta,
} from "@gremlin961/sdo-core";
import { parseSdoPrTrailer, upsertSdoPrTrailer } from "@gremlin961/sdo-forge";
import type { TakeoverCommand, TakeoverMode } from "../args.js";
import type { CommandContext } from "../context.js";
import type { PreviousLeaseSummary, TakeoverPayload } from "../index.js";
import {
  loadArchivedContractInfo,
  loadRepoPortfolioWithAdapter,
} from "../loader.js";
import { writeJson } from "./shared.js";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function buildHandoffComment(options: {
  change: ChangeId;
  mode: TakeoverMode;
  previousLease: PreviousLeaseSummary;
  harness?: string;
  agent?: string;
  reason?: string;
}): string {
  const { change, mode, previousLease, harness, agent, reason } = options;
  const newActor =
    harness !== undefined || agent !== undefined
      ? `${harness ?? "unknown"}${agent !== undefined ? ` / ${agent}` : ""}`
      : "operator";
  const lines = [
    `SDO lease takeover (\`${mode}\`) authorized for \`${change}\`.`,
    `- Previous lease: @${previousLease.owner} (${previousLease.health}, head \`${previousLease.expectedHeadSha}\`, last commit ${previousLease.lastCommitAt})`,
    `- New actor: ${newActor}`,
  ];
  if (reason !== undefined && reason.length > 0) {
    lines.push(`- Reason: ${reason}`);
  }
  return lines.join("\n");
}

export async function runTakeoverCommand(
  command: TakeoverCommand,
  ctx: CommandContext,
): Promise<number> {
  const change = command.change;
  const branch = `${SDO_BRANCH_PREFIXES.impl}${change}`;
  const dryRun = command.dryRun;
  let effectiveMode: TakeoverMode = command.mode ?? "resume";
  let previousLease: PreviousLeaseSummary | undefined;
  const upstreamContracts: Record<ChangeId, ContractHash> = {};

  const fail = (error: string): number => {
    const payload: TakeoverPayload = {
      ok: false,
      dryRun,
      change,
      mode: effectiveMode,
      branch,
      ...(previousLease !== undefined ? { previousLease } : {}),
      upstreamContracts,
      error,
    };
    if (command.json) {
      writeJson(ctx, payload);
    } else {
      ctx.stderr(`Takeover failed: ${error}\n`);
    }
    return 1;
  };

  let resolved;
  try {
    resolved = await ctx.adapterFactory({
      cwd: ctx.cwd,
      offline: false,
      runner: ctx.runner,
    });
  } catch (error) {
    return fail(`Unable to resolve forge adapter: ${errorMessage(error)}`);
  }

  if (resolved.adapter.availability !== "online") {
    return fail(
      `Cannot take over '${change}' offline: ${resolved.offlineReason ?? "GitHub forge access is unavailable"}. Authenticate gh and retry.`,
    );
  }

  const portfolio = await loadRepoPortfolioWithAdapter(
    {
      cwd: ctx.cwd,
      offline: false,
      now: ctx.now,
      staleAfterMs: command.staleAfterMs,
      targetChange: change,
      adapter: resolved.adapter,
      runner: ctx.runner,
    },
    resolved,
  );

  if (!portfolio.forgeAvailable) {
    return fail(
      `Cannot take over '${change}' offline: ${portfolio.offlineReason ?? "GitHub forge access is unavailable"}. Authenticate gh and retry.`,
    );
  }

  const entry = portfolio.snapshot.changes.find(
    (item) => item.change === change,
  );
  if (entry === undefined) {
    return fail(`Change '${change}' was not found among active changes.`);
  }

  const status = portfolio.state.changes.find(
    (item) => item.change === change,
  );
  if (status === undefined) {
    return fail(`Change '${change}' was not found in derived portfolio state.`);
  }

  if (status.lease === undefined) {
    return fail(
      `Change '${change}' has no active, stale, or orphaned lease (state: ${status.state}). Use 'sdo claim ${change}' instead.`,
    );
  }

  const implPr = status.implPr;
  effectiveMode =
    command.mode ?? (implPr !== undefined ? "resume" : "reset");

  if (effectiveMode === "resume" && implPr === undefined) {
    return fail(
      `Cannot resume '${change}' because lease '${branch}' is orphaned (no open Impl PR). Re-run with '--mode reset' to reclaim cleanly.`,
    );
  }

  let expectedHeadSha = implPr?.headSha?.trim() ?? "";
  if (expectedHeadSha.length === 0) {
    try {
      const remoteBranches = await resolved.adapter.listRemoteLeaseBranches(
        SDO_BRANCH_PREFIXES.impl,
      );
      const matching = remoteBranches.find(
        (ref) => ref.name === status.lease!.branch || ref.name === branch,
      );
      expectedHeadSha = matching?.headSha?.trim() ?? "";
    } catch (error) {
      return fail(
        `Unable to resolve remote head SHA for '${branch}': ${errorMessage(error)}`,
      );
    }
  }
  if (expectedHeadSha.length === 0) {
    return fail(
      `Unable to determine expected remote head SHA for lease branch '${branch}'.`,
    );
  }

  previousLease = {
    health: status.lease.health,
    owner: status.lease.owner,
    ...(status.lease.harness !== undefined
      ? { harness: status.lease.harness }
      : {}),
    ...(status.lease.agentId !== undefined
      ? { agentId: status.lease.agentId }
      : {}),
    ...(status.lease.prNumber !== undefined
      ? { prNumber: status.lease.prNumber }
      : {}),
    ...(status.lease.prUrl !== undefined ? { prUrl: status.lease.prUrl } : {}),
    expectedHeadSha,
    lastCommitAt: status.lease.lastCommitAt,
  };

  if (status.lease.health === "active" && !command.force) {
    return fail(
      `Lease for '${change}' is still active (owner: @${status.lease.owner}, last commit: ${status.lease.lastCommitAt}). Wait until stale or pass '--force' to explicitly authorize takeover.`,
    );
  }

  // Resolve upstream_contracts:
  // - In resume mode, preserve existing PR trailer upstream_contracts when present.
  // - Otherwise (or in reset mode), compute fresh upstream_contracts from main/archive.
  const existingTrailer =
    implPr !== undefined ? parseSdoPrTrailer(implPr.body) : null;
  const existingMeta =
    existingTrailer !== null && existingTrailer.ok
      ? existingTrailer.value
      : null;

  if (
    effectiveMode === "resume" &&
    existingMeta?.upstream_contracts !== undefined &&
    Object.keys(existingMeta.upstream_contracts).length > 0
  ) {
    for (const [dep, hash] of Object.entries(existingMeta.upstream_contracts)) {
      upstreamContracts[dep] = hash;
    }
  } else {
    const contractDeps = entry.manifest.depends_on
      .filter((dependency) => dependency.mode === "contract")
      .map((dependency) => dependency.change)
      .sort((a, b) => a.localeCompare(b));

    let archivedInfo:
      | Awaited<ReturnType<typeof loadArchivedContractInfo>>
      | undefined;
    for (const dep of contractDeps) {
      const upstream = portfolio.snapshot.changes.find(
        (item) => item.change === dep,
      );
      if (upstream !== undefined) {
        upstreamContracts[dep] = upstream.contractHash;
        continue;
      }
      if (portfolio.snapshot.archivedChanges.includes(dep)) {
        archivedInfo ??= await loadArchivedContractInfo(
          ctx.runner,
          ctx.cwd,
          portfolio.baseRef,
        );
        const hash = archivedInfo.contractHashes[dep];
        if (hash !== undefined) {
          upstreamContracts[dep] = hash;
        }
      }
    }
  }

  if (dryRun) {
    const payload: TakeoverPayload = {
      ok: true,
      dryRun: true,
      change,
      mode: effectiveMode,
      branch,
      previousLease,
      upstreamContracts,
    };
    if (command.json) {
      writeJson(ctx, payload);
    } else {
      ctx.stdout(
        `Dry run: '${change}' is eligible for takeover (mode: ${effectiveMode}).\n`,
      );
      ctx.stdout(`  Branch: ${branch}\n`);
      ctx.stdout(
        `  Previous lease: @${previousLease.owner} (${previousLease.health}, head ${previousLease.expectedHeadSha})\n`,
      );
      if (previousLease.prUrl !== undefined) {
        ctx.stdout(`  Previous PR: ${previousLease.prUrl}\n`);
      }
    }
    return 0;
  }

  // Live takeover: require a clean working tree.
  const statusResult = await ctx.runner("git", ["status", "--porcelain"], {
    cwd: ctx.cwd,
  });
  if (statusResult.exitCode !== 0) {
    return fail(
      `Unable to inspect working tree: ${statusResult.stderr.trim() || `exit code ${statusResult.exitCode}`}`,
    );
  }
  if (statusResult.stdout.trim().length > 0) {
    return fail(
      "Working tree has uncommitted changes; commit or stash them before taking over a lease.",
    );
  }

  const originalBranchResult = await ctx.runner(
    "git",
    ["symbolic-ref", "--short", "HEAD"],
    { cwd: ctx.cwd },
  );
  const originalBranch =
    originalBranchResult.exitCode === 0
      ? originalBranchResult.stdout.trim()
      : null;
  const restoreOriginalBranch = async (): Promise<void> => {
    if (originalBranch !== null && originalBranch.length > 0) {
      await ctx.runner("git", ["checkout", originalBranch], { cwd: ctx.cwd });
    }
  };

  const handoffComment = buildHandoffComment({
    change,
    mode: effectiveMode,
    previousLease,
    ...(command.harness !== undefined ? { harness: command.harness } : {}),
    ...(command.agent !== undefined ? { agent: command.agent } : {}),
    ...(command.reason !== undefined ? { reason: command.reason } : {}),
  });

  if (effectiveMode === "resume") {
    const targetPr = implPr!;
    const fetchResult = await ctx.runner(
      "git",
      ["fetch", "origin", `refs/heads/${branch}:refs/remotes/origin/${branch}`],
      { cwd: ctx.cwd },
    );
    if (fetchResult.exitCode !== 0) {
      return fail(
        `Unable to fetch remote lease branch '${branch}': ${fetchResult.stderr.trim() || fetchResult.stdout.trim() || `exit code ${fetchResult.exitCode}`}`,
      );
    }

    const checkoutResult = await ctx.runner(
      "git",
      ["checkout", "-B", branch, expectedHeadSha],
      { cwd: ctx.cwd },
    );
    if (checkoutResult.exitCode !== 0) {
      return fail(
        `Unable to check out '${branch}' at '${expectedHeadSha}': ${checkoutResult.stderr.trim() || checkoutResult.stdout.trim() || `exit code ${checkoutResult.exitCode}`}`,
      );
    }

    const commitResult = await ctx.runner(
      "git",
      [
        "commit",
        "--allow-empty",
        "-m",
        `chore(sdo): takeover ${change} (resume)`,
      ],
      { cwd: ctx.cwd },
    );
    if (commitResult.exitCode !== 0) {
      await restoreOriginalBranch();
      return fail(
        `Failed to create takeover handoff commit: ${commitResult.stderr.trim() || commitResult.stdout.trim() || `exit code ${commitResult.exitCode}`}`,
      );
    }

    const pushResult = await resolved.adapter.pushBranchWithExpectedSha(
      branch,
      `refs/heads/${branch}`,
      expectedHeadSha,
    );
    if (!pushResult.ok) {
      await restoreOriginalBranch();
      if (pushResult.reason === "cas-mismatch") {
        return fail(
          `CAS mismatch taking over '${change}': remote branch '${branch}' moved from ${expectedHeadSha} (${pushResult.message.trim()}). Aborted with zero PR edits.`,
        );
      }
      return fail(
        `Failed to push takeover branch '${branch}': ${pushResult.message.trim()}`,
      );
    }

    const updatedMeta: SdoPrMeta = {
      version: "v1",
      change,
      phase: "impl",
      ...(command.harness !== undefined ? { harness: command.harness } : {}),
      ...(command.agent !== undefined ? { agent_id: command.agent } : {}),
      ...(Object.keys(upstreamContracts).length > 0
        ? { upstream_contracts: upstreamContracts }
        : {}),
    };

    try {
      await resolved.adapter.updatePullRequestTrailer(targetPr.id, updatedMeta);
      await resolved.adapter.commentOnPullRequest(targetPr.id, handoffComment);
    } catch (error) {
      return fail(
        `Takeover commit pushed to '${branch}' (${pushResult.headSha}), but updating PR #${targetPr.number} failed: ${errorMessage(error)}`,
      );
    }

    const payload: TakeoverPayload = {
      ok: true,
      dryRun: false,
      change,
      mode: "resume",
      branch,
      previousLease,
      prNumber: targetPr.number,
      prUrl: targetPr.url,
      headSha: pushResult.headSha,
      upstreamContracts,
    };

    if (command.json) {
      writeJson(ctx, payload);
    } else {
      ctx.stdout(`Took over '${change}' in place (resume) on branch '${branch}'.\n`);
      ctx.stdout(`PR: ${targetPr.url}\n`);
      ctx.stdout(`Head: ${pushResult.headSha}\n`);
    }
    return 0;
  }

  // Live --mode reset: CAS-delete the remote branch FIRST so a concurrent push
  // aborts before any PR is commented on or closed.
  const deleteResult = await resolved.adapter.deleteRemoteBranchWithExpectedSha(
    branch,
    expectedHeadSha,
  );
  if (!deleteResult.ok) {
    if (deleteResult.reason === "cas-mismatch") {
      return fail(
        `CAS mismatch resetting '${change}': remote branch '${branch}' moved from ${expectedHeadSha} (${deleteResult.message.trim()}). Aborted without closing any PR.`,
      );
    }
    return fail(
      `Failed to delete remote lease branch '${branch}': ${deleteResult.message.trim()}`,
    );
  }

  if (implPr !== undefined) {
    try {
      await resolved.adapter.commentOnPullRequest(implPr.id, handoffComment);
      await resolved.adapter.closePullRequest(implPr.id);
    } catch (error) {
      return fail(
        `Remote lease branch '${branch}' was deleted, but commenting/closing stale PR #${implPr.number} failed: ${errorMessage(error)}`,
      );
    }
  }

  const checkoutResult = await ctx.runner(
    "git",
    ["checkout", "-B", branch, portfolio.baseRef],
    { cwd: ctx.cwd },
  );
  if (checkoutResult.exitCode !== 0) {
    return fail(
      `Remote lease branch '${branch}' was reset, but creating fresh branch off '${portfolio.baseRef}' failed: ${checkoutResult.stderr.trim() || checkoutResult.stdout.trim() || `exit code ${checkoutResult.exitCode}`}`,
    );
  }

  const commitResult = await ctx.runner(
    "git",
    [
      "commit",
      "--allow-empty",
      "-m",
      `chore(sdo): takeover ${change} (reset)`,
    ],
    { cwd: ctx.cwd },
  );
  if (commitResult.exitCode !== 0) {
    await restoreOriginalBranch();
    return fail(
      `Failed to create reset lease commit: ${commitResult.stderr.trim() || commitResult.stdout.trim() || `exit code ${commitResult.exitCode}`}`,
    );
  }

  const pushResult = await resolved.adapter.pushLeaseBranchAtomically(
    branch,
    `refs/heads/${branch}`,
  );
  if (!pushResult.ok) {
    await restoreOriginalBranch();
    if (pushResult.reason === "already-claimed") {
      return fail(
        `Change '${change}' was claimed by another actor right after reset (${pushResult.message.trim()}).`,
      );
    }
    return fail(
      `Failed to push fresh lease branch '${branch}': ${pushResult.message.trim()}`,
    );
  }

  const meta: SdoPrMeta = {
    version: "v1",
    change,
    phase: "impl",
    ...(command.harness !== undefined ? { harness: command.harness } : {}),
    ...(command.agent !== undefined ? { agent_id: command.agent } : {}),
    ...(Object.keys(upstreamContracts).length > 0
      ? { upstream_contracts: upstreamContracts }
      : {}),
  };
  const replacedNote =
    implPr !== undefined ? ` Replaces stale PR #${implPr.number}.` : "";
  const prose = `Implements and archives the \`${change}\` change (SDO Phase 2 Impl PR, reclaimed via \`sdo takeover --mode reset\`).${replacedNote}`;
  const body = upsertSdoPrTrailer(prose, meta);

  let pr;
  try {
    pr = await resolved.adapter.createDraftPullRequest({
      title: `impl(${change}): implement ${change}`,
      body,
      headBranch: branch,
      baseBranch: "main",
    });
  } catch (error) {
    return fail(
      `Fresh lease branch '${branch}' was pushed, but opening the replacement Draft PR failed: ${errorMessage(error)}`,
    );
  }

  const payload: TakeoverPayload = {
    ok: true,
    dryRun: false,
    change,
    mode: "reset",
    branch,
    previousLease,
    ...(implPr !== undefined ? { closedPrNumber: implPr.number } : {}),
    prNumber: pr.number,
    prUrl: pr.url,
    headSha: pushResult.headSha,
    upstreamContracts,
  };

  if (command.json) {
    writeJson(ctx, payload);
  } else {
    ctx.stdout(`Reclaimed '${change}' cleanly (reset) on branch '${branch}'.\n`);
    if (implPr !== undefined) {
      ctx.stdout(`Closed stale PR: #${implPr.number}\n`);
    }
    if (pr.url.length > 0) {
      ctx.stdout(`New Draft PR: ${pr.url}\n`);
    }
    ctx.stdout(`Head: ${pushResult.headSha}\n`);
  }
  return 0;
}
