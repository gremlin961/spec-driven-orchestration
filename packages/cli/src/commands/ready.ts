import type {
  ChangeId,
  ChangeProvenance,
} from "@gremlin961/sdo-core";
import type {
  ChangeLifecycleState,
  ChecksState,
  DerivedLease,
} from "@gremlin961/sdo-forge";
import type { ReadyCommand } from "../args.js";
import type { CommandContext } from "../context.js";
import {
  emitOfflineNotice,
  loadForRead,
  warningsForChange,
  writeJson,
} from "./shared.js";

export interface ReadyChangeEntry {
  change: ChangeId;
  state: ChangeLifecycleState;
  provenance: ChangeProvenance;
  checksState: ChecksState;
  lease?: DerivedLease;
  stale?: boolean;
  warnings: string[];
}

export interface ReadyPayload {
  forgeAvailable: boolean;
  offlineReason?: string;
  claimable: ChangeId[];
  changes: ReadyChangeEntry[];
}

export async function runReadyCommand(
  command: ReadyCommand,
  ctx: CommandContext,
): Promise<number> {
  const portfolio = await loadForRead(ctx, { offline: command.offline });

  const entries: ReadyChangeEntry[] = [];
  for (const status of portfolio.state.changes) {
    const isReady = status.state === "ready_to_claim";
    const isStaleLease =
      command.includeStale && status.lease?.health === "stale";
    if (!isReady && !isStaleLease) {
      continue;
    }
    entries.push({
      change: status.change,
      state: status.state,
      provenance: status.provenance,
      checksState: status.checksState,
      ...(status.lease !== undefined ? { lease: status.lease } : {}),
      ...(isStaleLease && !isReady ? { stale: true } : {}),
      warnings: warningsForChange(portfolio.conflicts, status.change),
    });
  }

  const claimable = entries
    .filter((entry) => entry.state === "ready_to_claim")
    .map((entry) => entry.change)
    .sort((a, b) => a.localeCompare(b));

  const payload: ReadyPayload = {
    forgeAvailable: portfolio.forgeAvailable,
    ...(portfolio.offlineReason !== undefined
      ? { offlineReason: portfolio.offlineReason }
      : {}),
    claimable,
    changes: entries,
  };

  if (command.json) {
    emitOfflineNotice(ctx, portfolio, true);
    writeJson(ctx, payload);
    return 0;
  }

  emitOfflineNotice(ctx, portfolio, false);
  ctx.stdout(
    `Ready to claim (forge: ${payload.forgeAvailable ? "online" : "offline"}):\n`,
  );
  if (entries.length === 0) {
    ctx.stdout("No claimable changes.\n");
    return 0;
  }
  for (const entry of entries) {
    const staleLabel = entry.stale === true ? " [stale]" : "";
    ctx.stdout(`- ${entry.change} [${entry.state}]${staleLabel}\n`);
    if (entry.warnings.length > 0) {
      for (const warning of entry.warnings) {
        ctx.stdout(`    warning: ${warning}\n`);
      }
    }
  }
  return 0;
}
