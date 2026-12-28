import {
  SDO_BRANCH_PREFIXES,
  type ChangeId,
  type ContractHash,
  type SdoPrMeta,
} from "@gremlin961/sdo-core";
import { upsertSdoPrTrailer } from "@gremlin961/sdo-forge";
import type { ClaimCommand } from "../args.js";
import type { CommandContext } from "../context.js";
import type { ClaimPayload } from "../index.js";
import {
  loadArchivedContractInfo,
  loadRepoPortfolioWithAdapter,
} from "../loader.js";
import { writeJson } from "./shared.js";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runClaimCommand(
  command: ClaimCommand,
  ctx: CommandContext,
): Promise<number> {
  const change = command.change;
  const branch = `${SDO_BRANCH_PREFIXES.impl}${change}`;
  const dryRun = command.dryRun;
  const upstreamContracts: Record<ChangeId, ContractHash> = {};

  const fail = (error: string): number => {
    const payload: ClaimPayload = {
      ok: false,
      dryRun,
      change,
      branch,
      upstreamContracts,
      error,
    };
    if (command.json) {
      writeJson(ctx, payload);
    } else {
      ctx.stderr(`Claim failed: ${error}\n`);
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
      `Cannot claim '${change}' offline: ${resolved.offlineReason ?? "GitHub forge access is unavailable"}. Authenticate gh and retry.`,
    );
  }

  const portfolio = await loadRepoPortfolioWithAdapter(
    {
      cwd: ctx.cwd,
      offline: false,
      now: ctx.now,
      targetChange: change,
      adapter: resolved.adapter,
      runner: ctx.runner,
    },
    resolved,
  );

  if (!portfolio.forgeAvailable) {
    return fail(
      `Cannot claim '${change}' offline: ${portfolio.offlineReason ?? "GitHub forge access is unavailable"}. Authenticate gh and retry.`,
    );
  }

  if (portfolio.conflicts.hasErrors) {
    const messages = portfolio.conflicts.findings
      .filter((finding) => finding.severity === "error")
      .map((finding) => finding.message);
    return fail(
      `Blocking conflict errors for '${change}': ${messages.join("; ")}`,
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
  if (status.state !== "ready_to_claim") {
    const reasons = [...status.blockedReasons, ...status.reconcileReasons];
    return fail(
      `Change '${change}' is not ready to claim (state: ${status.state}${reasons.length > 0 ? `; reasons: ${reasons.join(", ")}` : ""}).`,
    );
  }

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

  if (dryRun) {
    const payload: ClaimPayload = {
      ok: true,
      dryRun: true,
      change,
      branch,
      upstreamContracts,
    };
    if (command.json) {
      writeJson(ctx, payload);
    } else {
      ctx.stdout(`Dry run: '${change}' is eligible to claim.\n`);
      ctx.stdout(`  Branch: ${branch}\n`);
      const contractEntries = Object.entries(upstreamContracts).sort((a, b) =>
        a[0].localeCompare(b[0]),
      );
      if (contractEntries.length === 0) {
        ctx.stdout("  Upstream contracts: (none)\n");
      } else {
        ctx.stdout("  Upstream contracts:\n");
        for (const [dep, hash] of contractEntries) {
          ctx.stdout(`    ${dep}: ${hash}\n`);
        }
      }
    }
    return 0;
  }

  // Live claim: require a clean working tree, create the lease branch off base,
  // push atomically, then open a Draft PR.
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
      "Working tree has uncommitted changes; commit or stash them before claiming a change.",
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

  const checkoutResult = await ctx.runner(
    "git",
    ["checkout", "-b", branch, portfolio.baseRef],
    { cwd: ctx.cwd },
  );
  if (checkoutResult.exitCode !== 0) {
    return fail(
      `Unable to create branch '${branch}' off '${portfolio.baseRef}': ${checkoutResult.stderr.trim() || checkoutResult.stdout.trim() || `exit code ${checkoutResult.exitCode}`}`,
    );
  }

  const commitResult = await ctx.runner(
    "git",
    ["commit", "--allow-empty", "-m", `chore(sdo): claim ${change}`],
    { cwd: ctx.cwd },
  );
  if (commitResult.exitCode !== 0) {
    await restoreOriginalBranch();
    return fail(
      `Failed to create lease commit: ${commitResult.stderr.trim() || commitResult.stdout.trim() || `exit code ${commitResult.exitCode}`}`,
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
        `Change '${change}' is already claimed: remote branch '${branch}' already exists (${pushResult.message.trim()})`,
      );
    }
    return fail(
      `Failed to push lease branch '${branch}': ${pushResult.message.trim()}`,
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
  const prose = `Implements and archives the \`${change}\` change (SDO Phase 2 Impl PR).`;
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
      `Lease branch '${branch}' was pushed, but opening the Draft PR failed: ${errorMessage(error)}`,
    );
  }

  const payload: ClaimPayload = {
    ok: true,
    dryRun: false,
    change,
    branch,
    prNumber: pr.number,
    prUrl: pr.url,
    headSha: pushResult.headSha,
    upstreamContracts,
  };

  if (command.json) {
    writeJson(ctx, payload);
  } else {
    ctx.stdout(`Claimed '${change}' on branch '${branch}'.\n`);
    if (pr.url.length > 0) {
      ctx.stdout(`Draft PR: ${pr.url}\n`);
    }
    ctx.stdout(`Head: ${pushResult.headSha}\n`);
    const contractEntries = Object.entries(upstreamContracts).sort((a, b) =>
      a[0].localeCompare(b[0]),
    );
    for (const [dep, hash] of contractEntries) {
      ctx.stdout(`Upstream contract ${dep}: ${hash}\n`);
    }
  }
  return 0;
}
