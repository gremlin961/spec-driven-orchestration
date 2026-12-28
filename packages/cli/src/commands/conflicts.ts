import type { ChangeId } from "@gremlin961/sdo-core";
import type { ConflictFinding } from "@gremlin961/sdo-conflicts";
import type { ConflictsCommand } from "../args.js";
import type { CommandContext } from "../context.js";
import {
  emitOfflineNotice,
  formatFindingProvenance,
  loadForRead,
  writeJson,
} from "./shared.js";

export interface ConflictsPayload {
  forgeAvailable: boolean;
  offlineReason?: string;
  findings: ConflictFinding[];
  hasErrors: boolean;
  reconcileReasonsByChange: Record<ChangeId, string[]>;
}

export async function runConflictsCommand(
  command: ConflictsCommand,
  ctx: CommandContext,
): Promise<number> {
  const portfolio = await loadForRead(ctx, {
    offline: command.offline,
    ...(command.change !== undefined ? { targetChange: command.change } : {}),
  });

  const payload: ConflictsPayload = {
    forgeAvailable: portfolio.forgeAvailable,
    ...(portfolio.offlineReason !== undefined
      ? { offlineReason: portfolio.offlineReason }
      : {}),
    ...portfolio.conflicts,
  };
  const exitCode = portfolio.conflicts.hasErrors ? 1 : 0;

  if (command.json) {
    emitOfflineNotice(ctx, portfolio, true);
    writeJson(ctx, payload);
    return exitCode;
  }

  emitOfflineNotice(ctx, portfolio, false);
  if (payload.findings.length === 0) {
    ctx.stdout("No conflicts detected.\n");
    return exitCode;
  }
  for (const finding of payload.findings) {
    ctx.stdout(`[${finding.severity}] ${finding.kind}: ${finding.message}\n`);
    ctx.stdout(`  provenance: ${formatFindingProvenance(finding)}\n`);
    if (finding.expectedHash !== undefined || finding.actualHash !== undefined) {
      ctx.stdout(
        `  hashes: expected=${finding.expectedHash ?? "n/a"} actual=${finding.actualHash ?? "n/a"}\n`,
      );
    }
  }
  return exitCode;
}
