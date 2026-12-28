import type { ChangeId } from "@gremlin961/sdo-core";
import type {
  ConflictFinding,
  ConflictReport,
} from "@gremlin961/sdo-conflicts";
import type {
  DerivedChangeStatus,
  DerivedLease,
  ForgeAdapter,
} from "@gremlin961/sdo-forge";
import type { CommandContext } from "../context.js";
import type { LoadedRepoPortfolio } from "../index.js";
import { loadRepoPortfolioWithAdapter } from "../loader.js";

export interface LoadedForCommand {
  portfolio: LoadedRepoPortfolio;
  adapter: ForgeAdapter;
}

export interface ReadLoadOptions {
  offline: boolean;
  staleAfterMs?: number;
  targetChange?: ChangeId;
}

export async function resolveReadPortfolio(
  ctx: CommandContext,
  options: ReadLoadOptions,
): Promise<LoadedForCommand> {
  const resolved = await ctx.adapterFactory({
    cwd: ctx.cwd,
    offline: options.offline,
    runner: ctx.runner,
  });
  const portfolio = await loadRepoPortfolioWithAdapter(
    {
      cwd: ctx.cwd,
      offline: options.offline,
      now: ctx.now,
      adapter: resolved.adapter,
      runner: ctx.runner,
      ...(options.staleAfterMs !== undefined
        ? { staleAfterMs: options.staleAfterMs }
        : {}),
      ...(options.targetChange !== undefined
        ? { targetChange: options.targetChange }
        : {}),
    },
    resolved,
  );
  return { portfolio, adapter: resolved.adapter };
}

export async function loadForRead(
  ctx: CommandContext,
  options: ReadLoadOptions,
): Promise<LoadedRepoPortfolio> {
  const loaded = await resolveReadPortfolio(ctx, options);
  return loaded.portfolio;
}

export function writeJson(ctx: CommandContext, payload: unknown): void {
  ctx.stdout(`${JSON.stringify(payload, null, 2)}\n`);
}

export function emitOfflineNotice(
  ctx: CommandContext,
  portfolio: LoadedRepoPortfolio,
  json: boolean,
): void {
  if (portfolio.forgeAvailable) {
    return;
  }
  const reason = portfolio.offlineReason ?? "forge data unavailable";
  const line = `Offline: ${reason} — forge-derived status is unavailable.\n`;
  if (json) {
    ctx.stderr(`sdo: ${line}`);
  } else {
    ctx.stdout(line);
  }
}

export function findingsForChange(
  findings: readonly ConflictFinding[],
  change: ChangeId,
): ConflictFinding[] {
  return findings.filter(
    (finding) =>
      finding.changes.includes(change) || finding.upstreamChange === change,
  );
}

export function warningsForChange(
  report: ConflictReport,
  change: ChangeId,
): string[] {
  const messages = findingsForChange(report.findings, change).map(
    (finding) => finding.message,
  );
  return [...new Set(messages)];
}

export function describeProvenance(
  status: DerivedChangeStatus,
): string {
  const { source, prNumber, author } = status.provenance;
  if (source === "main") {
    return "main";
  }
  let label = source;
  if (prNumber !== undefined) {
    label += ` #${prNumber}`;
  }
  if (author !== undefined) {
    label += ` @${author}`;
  }
  return label;
}

export function describeLease(lease: DerivedLease): string {
  const details: string[] = [];
  if (lease.harness !== undefined) {
    details.push(`harness=${lease.harness}`);
  }
  if (lease.agentId !== undefined) {
    details.push(`agent=${lease.agentId}`);
  }
  const owner = lease.owner.startsWith("@") ? lease.owner : `@${lease.owner}`;
  return `lease=${owner}${details.length > 0 ? ` (${details.join(", ")})` : ""} health=${lease.health} branch=${lease.branch}`;
}

export function formatFindingProvenance(finding: ConflictFinding): string {
  return finding.provenance
    .map((ref) => {
      let label = `${ref.change} (${ref.source}`;
      if (ref.prNumber !== undefined) {
        label += ` #${ref.prNumber}`;
      }
      if (ref.author !== undefined) {
        label += ` @${ref.author}`;
      }
      label += ")";
      return label;
    })
    .join(", ");
}
