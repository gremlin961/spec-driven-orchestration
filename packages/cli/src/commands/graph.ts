import { renderGraphMermaid, type DependencyGraphResult } from "@gremlin961/sdo-core";
import type { GraphCommand } from "../args.js";
import type { CommandContext } from "../context.js";
import { emitOfflineNotice, loadForRead, writeJson } from "./shared.js";

export interface GraphPayload extends DependencyGraphResult {
  forgeAvailable: boolean;
  offlineReason?: string;
}

export async function runGraphCommand(
  command: GraphCommand,
  ctx: CommandContext,
): Promise<number> {
  const portfolio = await loadForRead(ctx, { offline: command.offline });
  const exitCode = portfolio.graph.valid ? 0 : 1;

  if (command.mermaid) {
    emitOfflineNotice(ctx, portfolio, false);
    ctx.stdout(renderGraphMermaid(portfolio.graph));
    return exitCode;
  }

  if (command.json) {
    emitOfflineNotice(ctx, portfolio, true);
    const payload: GraphPayload = {
      ...portfolio.graph,
      forgeAvailable: portfolio.forgeAvailable,
      ...(portfolio.offlineReason !== undefined
        ? { offlineReason: portfolio.offlineReason }
        : {}),
    };
    writeJson(ctx, payload);
    return exitCode;
  }

  emitOfflineNotice(ctx, portfolio, false);
  ctx.stdout(
    `Dependency graph (forge: ${portfolio.forgeAvailable ? "online" : "offline"})\n`,
  );
  if (portfolio.graph.waves.length === 0) {
    ctx.stdout("No active changes.\n");
  } else {
    portfolio.graph.waves.forEach((wave, index) => {
      ctx.stdout(`Wave ${index}: ${wave.join(", ")}\n`);
    });
  }
  if (portfolio.graph.diagnostics.length > 0) {
    ctx.stdout("Diagnostics:\n");
    for (const diagnostic of portfolio.graph.diagnostics) {
      ctx.stdout(`  [${diagnostic.severity}] ${diagnostic.code}: ${diagnostic.message}\n`);
    }
  }
  return exitCode;
}
