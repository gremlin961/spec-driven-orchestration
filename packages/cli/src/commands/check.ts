import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  globsPotentiallyOverlap,
  parseTasksMarkdown,
  resolveTaskWaves,
  type ChangeId,
  type SdoDiagnostic,
} from "@gremlin961/sdo-core";
import type { CommandResult, ForgeAdapter } from "@gremlin961/sdo-forge";
import type { SnapshotChangeEntry } from "@gremlin961/sdo-conflicts";
import type { CheckCommand } from "../args.js";
import type { CommandContext } from "../context.js";
import type { CheckPayload, LoadedRepoPortfolio } from "../index.js";
import { emitOfflineNotice, resolveReadPortfolio, writeJson } from "./shared.js";

const OPENSPEC_VALIDATE_ARGS = [
  "validate",
  "--all",
  "--strict",
  "--json",
] as const;

interface OpenspecValidateJsonItem {
  id?: unknown;
  type?: unknown;
  valid?: unknown;
  issues?: unknown;
}

function isOpenspecMissing(result: CommandResult): boolean {
  if (result.exitCode === 127) {
    return true;
  }
  return (
    result.exitCode !== 0 &&
    /ENOENT|command not found|spawn openspec/i.test(result.stderr)
  );
}

function formatOpenspecIssue(issue: unknown): string {
  if (typeof issue === "string") {
    return issue;
  }
  if (issue !== null && typeof issue === "object") {
    const record = issue as Record<string, unknown>;
    if (typeof record.message === "string") {
      return record.message;
    }
    if (typeof record.description === "string") {
      return record.description;
    }
    try {
      return JSON.stringify(issue);
    } catch {
      return String(issue);
    }
  }
  return String(issue);
}

function parseOpenspecFailureDiagnostics(
  result: CommandResult,
): SdoDiagnostic[] {
  const diagnostics: SdoDiagnostic[] = [];
  let parsed: { items?: OpenspecValidateJsonItem[] } | null = null;
  try {
    const raw = JSON.parse(result.stdout) as unknown;
    if (raw !== null && typeof raw === "object") {
      parsed = raw as { items?: OpenspecValidateJsonItem[] };
    }
  } catch {
    parsed = null;
  }

  if (parsed !== null && Array.isArray(parsed.items)) {
    for (const item of parsed.items) {
      if (item.valid !== false) {
        continue;
      }
      const type = typeof item.type === "string" ? item.type : "item";
      const id = typeof item.id === "string" ? item.id : "unknown";
      const issues = Array.isArray(item.issues)
        ? item.issues.map(formatOpenspecIssue).filter((text) => text.length > 0)
        : [];
      diagnostics.push({
        code: "OPENSPEC_VALIDATION_FAILED",
        severity: "error",
        message: `OpenSpec ${type} '${id}' failed validation${issues.length > 0 ? `: ${issues.join("; ")}` : ""}`,
      });
    }
  }

  if (diagnostics.length === 0) {
    const detail =
      result.stderr.trim() ||
      result.stdout.trim() ||
      `exit code ${result.exitCode}`;
    diagnostics.push({
      code: "OPENSPEC_VALIDATION_FAILED",
      severity: "error",
      message: `openspec validate --all --strict --json failed: ${detail}`,
    });
  }

  return diagnostics;
}

async function readTasksMarkdownForCheck(
  ctx: CommandContext,
  portfolio: LoadedRepoPortfolio,
  adapter: ForgeAdapter,
  entry: SnapshotChangeEntry,
): Promise<string | null> {
  const repoPath = `openspec/changes/${entry.change}/tasks.md`;
  try {
    return await readFile(join(ctx.cwd, repoPath), "utf8");
  } catch {
    // Fall through to committed/PR content.
  }
  if (entry.provenance.source === "main") {
    const result = await ctx.runner(
      "git",
      ["show", `${portfolio.baseRef}:${repoPath}`],
      { cwd: ctx.cwd },
    );
    return result.exitCode === 0 ? result.stdout : null;
  }
  if (entry.provenance.headSha !== undefined) {
    try {
      const content = await adapter.readFileAtRef(
        entry.provenance.headSha,
        repoPath,
      );
      if (content !== null) {
        return content;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function collectTaskWaveDiagnostics(
  change: ChangeId,
  markdown: string,
  allChanges: readonly SnapshotChangeEntry[],
): SdoDiagnostic[] {
  const parsed = parseTasksMarkdown(markdown, change);
  const resolved = resolveTaskWaves(parsed.tasks, { changeId: change });
  const diagnostics: SdoDiagnostic[] = [
    ...parsed.diagnostics,
    ...resolved.diagnostics,
  ];

  const seenOverlaps = new Set<string>();
  for (const task of parsed.tasks) {
    if (task.owns.length === 0) {
      continue;
    }
    const taskLabel = task.id ?? `task#${task.index + 1}`;
    for (const other of allChanges) {
      if (other.change === change) {
        continue;
      }
      for (const ownsGlob of task.owns) {
        for (const surfaceGlob of other.manifest.shared_surfaces) {
          if (!globsPotentiallyOverlap(ownsGlob, surfaceGlob)) {
            continue;
          }
          const key = `${change}|${taskLabel}|${other.change}|${ownsGlob}|${surfaceGlob}`;
          if (seenOverlaps.has(key)) {
            continue;
          }
          seenOverlaps.add(key);
          diagnostics.push({
            code: "TASK_SHARED_SURFACE_OVERLAP",
            severity: "warning",
            message: `Task '${taskLabel}' in change '${change}' owns glob '${ownsGlob}', which overlaps shared surface '${surfaceGlob}' of change '${other.change}'`,
            change,
          });
        }
      }
    }
  }

  return diagnostics;
}

export async function runCheckCommand(
  command: CheckCommand,
  ctx: CommandContext,
): Promise<number> {
  const { portfolio, adapter } = await resolveReadPortfolio(ctx, {
    offline: command.offline,
    ...(command.change !== undefined ? { targetChange: command.change } : {}),
  });

  const snapshotErrors = portfolio.snapshot.diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error",
  );
  const dagValid = portfolio.graph.valid && snapshotErrors.length === 0;

  const openspecResult = await ctx.runner("openspec", OPENSPEC_VALIDATE_ARGS, {
    cwd: ctx.cwd,
  });
  const openspecDiagnostics: SdoDiagnostic[] = [];
  let openspecValid = false;
  if (isOpenspecMissing(openspecResult)) {
    openspecDiagnostics.push({
      code: "OPENSPEC_CLI_MISSING",
      severity: "error",
      message:
        "Unable to run 'openspec validate --all --strict --json' because the openspec CLI is not available on PATH. Install @fission-ai/openspec (e.g. npm install -g @fission-ai/openspec).",
    });
  } else if (openspecResult.exitCode !== 0) {
    openspecValid = false;
    openspecDiagnostics.push(
      ...parseOpenspecFailureDiagnostics(openspecResult),
    );
  } else {
    openspecValid = true;
    // Some CLI versions emit JSON warnings/errors even on exit 0; surface invalid items.
    let parsed: { items?: OpenspecValidateJsonItem[] } | null = null;
    try {
      const raw = JSON.parse(openspecResult.stdout) as unknown;
      if (raw !== null && typeof raw === "object") {
        parsed = raw as { items?: OpenspecValidateJsonItem[] };
      }
    } catch {
      parsed = null;
    }
    if (parsed !== null && Array.isArray(parsed.items)) {
      const invalid = parsed.items.filter((item) => item.valid === false);
      if (invalid.length > 0) {
        openspecValid = false;
        openspecDiagnostics.push(...parseOpenspecFailureDiagnostics(openspecResult));
      }
    }
  }

  const conflictErrors = portfolio.conflicts.findings.filter(
    (finding) => finding.severity === "error",
  ).length;
  const conflictWarnings = portfolio.conflicts.findings.filter(
    (finding) => finding.severity === "warning",
  ).length;

  const reconcileGateBlocked = portfolio.state.changes
    .filter(
      (status) =>
        status.state === "needs_reconcile" &&
        status.implPr !== undefined &&
        !status.implPr.isDraft,
    )
    .filter(
      (status) =>
        command.change === undefined || status.change === command.change,
    )
    .map((status) => status.change)
    .sort((a, b) => a.localeCompare(b));

  const diagnostics: SdoDiagnostic[] = [
    ...portfolio.snapshot.diagnostics,
    ...portfolio.graph.diagnostics,
    ...openspecDiagnostics,
  ];

  for (const change of reconcileGateBlocked) {
    const status = portfolio.state.changes.find((item) => item.change === change);
    const reasons = status?.reconcileReasons ?? [];
    diagnostics.push({
      code: "RECONCILE_GATE_BLOCKED",
      severity: "error",
      message: `Change '${change}' has a non-draft Impl PR in needs_reconcile state${reasons.length > 0 ? `: ${reasons.join("; ")}` : ""}`,
      change,
    });
  }

  if (command.ci && !command.offline && !portfolio.forgeAvailable) {
    diagnostics.push({
      code: "FORGE_UNAVAILABLE_IN_CI",
      severity: "error",
      message: `Online CI check requires GitHub forge access, but forge degraded offline (${portfolio.offlineReason ?? "unavailable"}). Provide GH_TOKEN or explicitly pass --offline for committed-tree-only checks.`,
    });
  }

  const taskTargetChanges = portfolio.snapshot.changes.filter(
    (entry) => command.change === undefined || entry.change === command.change,
  );
  for (const entry of taskTargetChanges) {
    const markdown = await readTasksMarkdownForCheck(
      ctx,
      portfolio,
      adapter,
      entry,
    );
    if (markdown === null) {
      continue;
    }
    diagnostics.push(
      ...collectTaskWaveDiagnostics(
        entry.change,
        markdown,
        portfolio.snapshot.changes,
      ),
    );
  }

  const ok =
    dagValid &&
    openspecValid &&
    conflictErrors === 0 &&
    reconcileGateBlocked.length === 0 &&
    !diagnostics.some((diagnostic) => diagnostic.severity === "error");

  const payload: CheckPayload = {
    ok,
    forgeAvailable: portfolio.forgeAvailable,
    ...(portfolio.offlineReason !== undefined
      ? { offlineReason: portfolio.offlineReason }
      : {}),
    dagValid,
    openspecValid,
    conflictErrors,
    conflictWarnings,
    reconcileGateBlocked,
    diagnostics,
    conflicts: portfolio.conflicts,
  };

  const exitCode = ok ? 0 : 1;

  if (command.json) {
    emitOfflineNotice(ctx, portfolio, true);
    writeJson(ctx, payload);
    return exitCode;
  }

  emitOfflineNotice(ctx, portfolio, false);
  ctx.stdout(`Check: ${ok ? "PASS" : "FAIL"}${command.ci ? " (ci)" : ""}\n`);
  ctx.stdout(
    `Forge: ${payload.forgeAvailable ? "online" : "offline"}${payload.offlineReason !== undefined ? ` (${payload.offlineReason})` : ""}\n`,
  );
  ctx.stdout(`DAG: ${payload.dagValid ? "pass" : "fail"}\n`);
  ctx.stdout(`OpenSpec: ${payload.openspecValid ? "pass" : "fail"}\n`);
  ctx.stdout(
    `Conflicts: ${payload.conflictErrors} errors, ${payload.conflictWarnings} warnings\n`,
  );
  ctx.stdout(
    `Reconcile gate: ${payload.reconcileGateBlocked.length === 0 ? "pass" : `blocked (${payload.reconcileGateBlocked.join(", ")})`}\n`,
  );
  if (payload.diagnostics.length > 0) {
    ctx.stdout("Diagnostics:\n");
    for (const diagnostic of payload.diagnostics) {
      const changeSuffix =
        diagnostic.change !== undefined ? ` [${diagnostic.change}]` : "";
      ctx.stdout(
        `  [${diagnostic.severity}] ${diagnostic.code}${changeSuffix}: ${diagnostic.message}\n`,
      );
    }
  }
  return exitCode;
}
