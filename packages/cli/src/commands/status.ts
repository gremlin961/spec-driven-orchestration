import type { ChangeId } from "@gremlin961/sdo-core";
import type { DerivedPortfolioState } from "@gremlin961/sdo-forge";
import type { StatusCommand } from "../args.js";
import type { CommandContext } from "../context.js";
import {
  describeLease,
  describeProvenance,
  emitOfflineNotice,
  loadForRead,
  writeJson,
} from "./shared.js";

export interface StatusPayload extends DerivedPortfolioState {
  offlineReason?: string;
}

export async function runStatusCommand(
  command: StatusCommand,
  ctx: CommandContext,
): Promise<number> {
  const portfolio = await loadForRead(ctx, {
    offline: command.offline,
    staleAfterMs: command.staleAfterMs,
  });

  let allowed: Set<ChangeId> | undefined;
  if (command.portfolio !== undefined) {
    allowed = new Set(
      portfolio.snapshot.changes
        .filter((entry) => entry.manifest.portfolio === command.portfolio)
        .map((entry) => entry.change),
    );
    for (const [change, tag] of Object.entries(
      portfolio.archivedPortfolios ?? {},
    )) {
      if (tag === command.portfolio) {
        allowed.add(change);
      }
    }
  }

  const changes =
    allowed !== undefined
      ? portfolio.state.changes.filter((status) => allowed.has(status.change))
      : portfolio.state.changes;
  const payload: StatusPayload = {
    forgeAvailable: portfolio.state.forgeAvailable,
    ...(portfolio.offlineReason !== undefined
      ? { offlineReason: portfolio.offlineReason }
      : {}),
    changes,
    readyToClaim:
      allowed !== undefined
        ? portfolio.state.readyToClaim.filter((change) => allowed.has(change))
        : portfolio.state.readyToClaim,
    staleLeases:
      allowed !== undefined
        ? portfolio.state.staleLeases.filter((lease) => allowed.has(lease.change))
        : portfolio.state.staleLeases,
    orphanedLeases:
      allowed !== undefined
        ? portfolio.state.orphanedLeases.filter((lease) =>
            allowed.has(lease.change),
          )
        : portfolio.state.orphanedLeases,
  };

  if (command.json) {
    emitOfflineNotice(ctx, portfolio, true);
    writeJson(ctx, payload);
    return 0;
  }

  emitOfflineNotice(ctx, portfolio, false);
  ctx.stdout(
    `Portfolio status (forge: ${payload.forgeAvailable ? "online" : "offline"})\n`,
  );
  if (payload.changes.length === 0) {
    ctx.stdout("No changes.\n");
    return 0;
  }
  for (const status of payload.changes) {
    let line = `- ${status.change} [${status.state}] source=${describeProvenance(status)} checks=${status.checksState}`;
    if (status.lease !== undefined) {
      line += ` ${describeLease(status.lease)}`;
    }
    ctx.stdout(`${line}\n`);
    if (status.blockedReasons.length > 0) {
      ctx.stdout(`    blocked: ${status.blockedReasons.join(", ")}\n`);
    }
    if (status.reconcileReasons.length > 0) {
      ctx.stdout(`    reconcile: ${status.reconcileReasons.join(", ")}\n`);
    }
  }
  return 0;
}
