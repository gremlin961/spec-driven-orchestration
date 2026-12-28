import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  extractInterfaceContracts,
  parseTasksMarkdown,
  resolveTaskWaves,
  type ChangeId,
  type ChangeProvenance,
  type ContractHash,
} from "@gremlin961/sdo-core";
import type { ForgeAdapter } from "@gremlin961/sdo-forge";
import type { SnapshotChangeEntry } from "@gremlin961/sdo-conflicts";
import type { BriefCommand } from "../args.js";
import type { CommandContext } from "../context.js";
import type { BriefPayload, LoadedRepoPortfolio } from "../index.js";
import { loadArchivedContractInfo } from "../loader.js";
import { resolveReadPortfolio, writeJson, emitOfflineNotice } from "./shared.js";

function extractProposalGoal(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let capturing = false;
  const captured: string[] = [];
  for (const line of lines) {
    if (!capturing) {
      if (/^##\s+Why\s*$/i.test(line)) {
        capturing = true;
      }
      continue;
    }
    if (/^##(?!#)(?:\s|$)/.test(line) || /^#\s/.test(line)) {
      break;
    }
    captured.push(line);
  }
  let start = 0;
  let end = captured.length;
  while (start < end && captured[start]!.trim().length === 0) {
    start++;
  }
  while (end > start && captured[end - 1]!.trim().length === 0) {
    end--;
  }
  return captured.slice(start, end).join("\n").trim();
}

function briefSource(provenance: ChangeProvenance): string {
  if (provenance.source === "main") {
    return "main";
  }
  if (provenance.source === "open-spec-pr") {
    return provenance.prNumber !== undefined
      ? `open-spec-pr#${provenance.prNumber}`
      : "local-working-tree";
  }
  if (provenance.source === "open-impl-pr") {
    return provenance.prNumber !== undefined
      ? `open-impl-pr#${provenance.prNumber}`
      : "open-impl-pr";
  }
  return provenance.source;
}

async function readArtifactText(
  ctx: CommandContext,
  portfolio: LoadedRepoPortfolio,
  adapter: ForgeAdapter,
  entry: SnapshotChangeEntry,
  relPath: string,
): Promise<string | null> {
  const repoPath = `openspec/changes/${entry.change}/${relPath}`;
  const provenance = entry.provenance;
  if (provenance.source === "main") {
    const result = await ctx.runner(
      "git",
      ["show", `${portfolio.baseRef}:${repoPath}`],
      { cwd: ctx.cwd },
    );
    return result.exitCode === 0 ? result.stdout : null;
  }
  if (provenance.headSha !== undefined) {
    try {
      const content = await adapter.readFileAtRef(provenance.headSha, repoPath);
      if (content !== null) {
        return content;
      }
    } catch {
      // Fall through to local working-tree read.
    }
  }
  try {
    return await readFile(join(ctx.cwd, repoPath), "utf8");
  } catch {
    return null;
  }
}

async function readGitText(
  ctx: CommandContext,
  repoPath: string,
  baseRef: string,
): Promise<string | null> {
  const result = await ctx.runner("git", ["show", `${baseRef}:${repoPath}`], {
    cwd: ctx.cwd,
  });
  return result.exitCode === 0 ? result.stdout : null;
}

interface BriefTasksSource {
  markdown: string;
  source: string;
}

async function readBriefTasksMarkdown(
  ctx: CommandContext,
  portfolio: LoadedRepoPortfolio,
  adapter: ForgeAdapter,
  entry: SnapshotChangeEntry,
): Promise<BriefTasksSource | null> {
  const repoPath = `openspec/changes/${entry.change}/tasks.md`;
  try {
    const local = await readFile(join(ctx.cwd, repoPath), "utf8");
    return { markdown: local, source: "working-tree" };
  } catch {
    // Fall through to portfolio provenance (main or open PR head).
  }
  const markdown = await readArtifactText(
    ctx,
    portfolio,
    adapter,
    entry,
    "tasks.md",
  );
  if (markdown === null) {
    return null;
  }
  return { markdown, source: briefSource(entry.provenance) };
}

export async function runBriefCommand(
  command: BriefCommand,
  ctx: CommandContext,
): Promise<number> {
  const { portfolio, adapter } = await resolveReadPortfolio(ctx, {
    offline: command.offline,
    targetChange: command.change,
  });

  const entry = portfolio.snapshot.changes.find(
    (item) => item.change === command.change,
  );
  if (entry === undefined) {
    if (portfolio.snapshot.archivedChanges.includes(command.change)) {
      ctx.stderr(
        `sdo brief: change '${command.change}' is archived; brief is available for active changes and open Spec PRs\n`,
      );
    } else {
      ctx.stderr(
        `sdo brief: change '${command.change}' was not found on ${portfolio.baseRef} or in open Spec PRs\n`,
      );
    }
    return 1;
  }

  const proposalMarkdown = await readArtifactText(
    ctx,
    portfolio,
    adapter,
    entry,
    "proposal.md",
  );
  const goal = proposalMarkdown !== null ? extractProposalGoal(proposalMarkdown) : "";

  let archivedInfo:
    | Awaited<ReturnType<typeof loadArchivedContractInfo>>
    | undefined;
  const graphNode = portfolio.graph.nodes.find(
    (node) => node.change === command.change,
  );

  const dependencies: BriefPayload["dependencies"] = [];
  for (const dep of entry.manifest.depends_on) {
    const edge = graphNode?.dependencies.find(
      (candidate) => candidate.to === dep.change && candidate.mode === dep.mode,
    );
    const satisfied = edge?.satisfied ?? false;

    const upstreamEntry = portfolio.snapshot.changes.find(
      (item) => item.change === dep.change,
    );
    let designMarkdown: string | null = null;
    let contractHash: ContractHash | undefined;

    if (upstreamEntry !== undefined) {
      designMarkdown = await readArtifactText(
        ctx,
        portfolio,
        adapter,
        upstreamEntry,
        "design.md",
      );
      contractHash =
        upstreamEntry.inFlightImplAmendment?.contractHash ??
        upstreamEntry.contractHash;
    } else if (portfolio.snapshot.archivedChanges.includes(dep.change)) {
      archivedInfo ??= await loadArchivedContractInfo(
        ctx.runner,
        ctx.cwd,
        portfolio.baseRef,
      );
      const archiveDir = archivedInfo.archiveDirs[dep.change];
      if (archiveDir !== undefined) {
        designMarkdown = await readGitText(
          ctx,
          `openspec/changes/archive/${archiveDir}/design.md`,
          portfolio.baseRef,
        );
      }
      contractHash = archivedInfo.contractHashes[dep.change];
    }

    const interfaceContracts =
      designMarkdown !== null
        ? extractInterfaceContracts(designMarkdown)
        : null;

    dependencies.push({
      change: dep.change,
      mode: dep.mode,
      reason: dep.reason,
      satisfied,
      interfaceContracts,
      ...(contractHash !== undefined ? { contractHash } : {}),
    });
  }

  const warnings = [
    ...new Set(portfolio.conflicts.findings.map((finding) => finding.message)),
  ];

  const tasksSource = await readBriefTasksMarkdown(
    ctx,
    portfolio,
    adapter,
    entry,
  );
  let taskWaves: BriefPayload["taskWaves"];
  if (tasksSource !== null) {
    const parsed = parseTasksMarkdown(tasksSource.markdown, command.change);
    const resolved = resolveTaskWaves(parsed.tasks, {
      changeId: command.change,
    });
    taskWaves = {
      valid: parsed.ok && resolved.valid,
      source: tasksSource.source,
      waves: parsed.ok ? resolved.waves : [],
      diagnostics: [...parsed.diagnostics, ...resolved.diagnostics],
    };
  }

  const payload: BriefPayload = {
    change: command.change,
    source: briefSource(entry.provenance),
    goal,
    artifactPaths: {
      proposal: `openspec/changes/${command.change}/proposal.md`,
      coordination: `openspec/changes/${command.change}/coordination.yaml`,
      design: `openspec/changes/${command.change}/design.md`,
      tasks: `openspec/changes/${command.change}/tasks.md`,
      specs: entry.specs
        .map((spec) => `openspec/changes/${command.change}/${spec.path}`)
        .sort((a, b) => a.localeCompare(b)),
    },
    dependencies,
    sharedSurfaces: [...entry.manifest.shared_surfaces],
    warnings,
    verifyCommand: "pnpm verify",
    ...(taskWaves !== undefined ? { taskWaves } : {}),
  };

  if (command.json) {
    emitOfflineNotice(ctx, portfolio, true);
    writeJson(ctx, payload);
    return 0;
  }

  emitOfflineNotice(ctx, portfolio, false);
  const lines: string[] = [];
  lines.push(`# Handoff Brief: ${payload.change}`);
  lines.push("");
  lines.push(`- Source: ${payload.source}`);
  lines.push(`- Verify command: \`${payload.verifyCommand}\``);
  lines.push("");
  lines.push("## Goal");
  lines.push(payload.goal.length > 0 ? payload.goal : "(goal not found in proposal.md)");
  lines.push("");
  lines.push("## Artifacts");
  lines.push(`- proposal: ${payload.artifactPaths.proposal}`);
  lines.push(`- coordination: ${payload.artifactPaths.coordination}`);
  lines.push(`- design: ${payload.artifactPaths.design}`);
  lines.push(`- tasks: ${payload.artifactPaths.tasks}`);
  if (payload.artifactPaths.specs.length === 0) {
    lines.push("- specs: (none)");
  } else {
    lines.push("- specs:");
    for (const specPath of payload.artifactPaths.specs) {
      lines.push(`  - ${specPath}`);
    }
  }
  lines.push("");
  lines.push("## Dependencies");
  if (payload.dependencies.length === 0) {
    lines.push("(none)");
  } else {
    for (const dep of payload.dependencies) {
      lines.push(
        `- ${dep.change} (${dep.mode}, ${dep.satisfied ? "satisfied" : "unsatisfied"}): ${dep.reason}`,
      );
      if (dep.contractHash !== undefined) {
        lines.push(`  contractHash: ${dep.contractHash}`);
      }
      if (dep.interfaceContracts !== null) {
        lines.push("  Interface Contracts:");
        for (const contractLine of dep.interfaceContracts.split("\n")) {
          lines.push(`    ${contractLine}`);
        }
      }
    }
  }
  lines.push("");
  lines.push("## Shared Surfaces");
  if (payload.sharedSurfaces.length === 0) {
    lines.push("(none)");
  } else {
    for (const surface of payload.sharedSurfaces) {
      lines.push(`- ${surface}`);
    }
  }
  lines.push("");
  lines.push("## Warnings");
  if (payload.warnings.length === 0) {
    lines.push("(none)");
  } else {
    for (const warning of payload.warnings) {
      lines.push(`- ${warning}`);
    }
  }
  lines.push("");
  if (payload.taskWaves !== undefined) {
    lines.push("## Task Waves");
    lines.push(`- Source: ${payload.taskWaves.source}`);
    lines.push(`- Valid: ${payload.taskWaves.valid ? "yes" : "no"}`);
    if (payload.taskWaves.waves.length === 0) {
      lines.push("- Waves: (none)");
    } else {
      for (const wave of payload.taskWaves.waves) {
        const kind = wave.barrier ? "serial barrier" : wave.mode;
        const taskIds = wave.tasks.map(
          (task) => task.id ?? `task#${task.index + 1}`,
        );
        lines.push(`- Wave ${wave.wave} (${kind}): ${taskIds.join(", ")}`);
      }
    }
    if (payload.taskWaves.diagnostics.length > 0) {
      lines.push("- Diagnostics:");
      for (const diagnostic of payload.taskWaves.diagnostics) {
        lines.push(
          `  - [${diagnostic.severity}] ${diagnostic.code}: ${diagnostic.message}`,
        );
      }
    }
    lines.push("");
  }
  ctx.stdout(`${lines.join("\n")}\n`);
  return 0;
}
