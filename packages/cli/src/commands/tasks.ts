import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  checkTaskScope,
  parseTasksMarkdown,
  resolveTaskWaves,
  type ChangeId,
  type ChangeProvenance,
  type ParsedTaskItem,
  type SdoDiagnostic,
} from "@gremlin961/sdo-core";
import type { ForgeAdapter } from "@gremlin961/sdo-forge";
import type { SnapshotChangeEntry } from "@gremlin961/sdo-conflicts";
import type { TasksCommand } from "../args.js";
import type { CommandContext } from "../context.js";
import type {
  LoadedRepoPortfolio,
  TaskScopePayload,
  TaskWavesPayload,
} from "../index.js";
import { resolveReadPortfolio, writeJson } from "./shared.js";

interface ResolvedTasksSource {
  markdown: string | null;
  source: string;
  forgeAvailable: boolean;
  offlineReason?: string;
  diagnostics: SdoDiagnostic[];
}

function sourceLabel(provenance: ChangeProvenance): string {
  if (provenance.source === "main") {
    return "main";
  }
  if (provenance.source === "open-spec-pr") {
    return provenance.prNumber !== undefined
      ? `open-spec-pr#${provenance.prNumber}`
      : "open-spec-pr";
  }
  if (provenance.source === "open-impl-pr") {
    return provenance.prNumber !== undefined
      ? `open-impl-pr#${provenance.prNumber}`
      : "open-impl-pr";
  }
  return provenance.source;
}

async function readFromPortfolio(
  ctx: CommandContext,
  portfolio: LoadedRepoPortfolio,
  adapter: ForgeAdapter,
  entry: SnapshotChangeEntry,
  change: ChangeId,
): Promise<string | null> {
  const repoPath = `openspec/changes/${change}/tasks.md`;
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
      const content = await adapter.readFileAtRef(
        provenance.headSha,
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

async function resolveTasksSource(
  command: TasksCommand,
  ctx: CommandContext,
  needForge: boolean,
): Promise<ResolvedTasksSource> {
  const localPath = join(
    ctx.cwd,
    "openspec",
    "changes",
    command.change,
    "tasks.md",
  );
  let localMarkdown: string | null = null;
  try {
    localMarkdown = await readFile(localPath, "utf8");
  } catch {
    localMarkdown = null;
  }

  if (localMarkdown !== null) {
    if (!needForge) {
      return {
        markdown: localMarkdown,
        source: "working-tree",
        forgeAvailable: false,
        diagnostics: [],
      };
    }
    const resolved = await ctx.adapterFactory({
      cwd: ctx.cwd,
      offline: command.offline,
      runner: ctx.runner,
    });
    const forgeAvailable = resolved.adapter.availability === "online";
    const offlineReason = forgeAvailable
      ? undefined
      : (resolved.offlineReason ??
        (command.offline
          ? "offline mode requested (--offline)"
          : "forge unavailable"));
    return {
      markdown: localMarkdown,
      source: "working-tree",
      forgeAvailable,
      ...(offlineReason !== undefined ? { offlineReason } : {}),
      diagnostics: [],
    };
  }

  const { portfolio, adapter } = await resolveReadPortfolio(ctx, {
    offline: command.offline,
    targetChange: command.change,
  });

  const base = {
    forgeAvailable: portfolio.forgeAvailable,
    ...(portfolio.offlineReason !== undefined
      ? { offlineReason: portfolio.offlineReason }
      : {}),
  };

  const entry = portfolio.snapshot.changes.find(
    (item) => item.change === command.change,
  );
  if (entry === undefined) {
    const archived = portfolio.snapshot.archivedChanges.includes(
      command.change,
    );
    return {
      markdown: null,
      source: archived ? "archived" : "unavailable",
      ...base,
      diagnostics: [
        {
          code: archived ? "CHANGE_ARCHIVED" : "CHANGE_NOT_FOUND",
          severity: "error",
          message: archived
            ? `Change '${command.change}' is archived and has no active tasks.md`
            : `Change '${command.change}' was not found locally, on ${portfolio.baseRef}, or in open Spec/Impl PRs`,
          change: command.change,
        },
      ],
    };
  }

  const markdown = await readFromPortfolio(
    ctx,
    portfolio,
    adapter,
    entry,
    command.change,
  );
  if (markdown === null) {
    return {
      markdown: null,
      source: sourceLabel(entry.provenance),
      ...base,
      diagnostics: [
        {
          code: "TASKS_MD_NOT_FOUND",
          severity: "error",
          message: `openspec/changes/${command.change}/tasks.md was not found for change '${command.change}'`,
          change: command.change,
          path: `openspec/changes/${command.change}/tasks.md`,
        },
      ],
    };
  }

  return {
    markdown,
    source: sourceLabel(entry.provenance),
    ...base,
    diagnostics: [],
  };
}

function emitOfflineForTasks(
  ctx: CommandContext,
  forgeAvailable: boolean,
  offlineReason: string | undefined,
  json: boolean,
): void {
  if (forgeAvailable) {
    return;
  }
  const reason = offlineReason ?? "forge data unavailable";
  const line = `Offline: ${reason} — forge-derived status is unavailable.\n`;
  if (json) {
    ctx.stderr(`sdo: ${line}`);
  } else {
    ctx.stdout(line);
  }
}

function formatDiagnostics(
  ctx: CommandContext,
  diagnostics: readonly SdoDiagnostic[],
): void {
  if (diagnostics.length === 0) {
    return;
  }
  ctx.stdout("Diagnostics:\n");
  for (const diagnostic of diagnostics) {
    const changeSuffix =
      diagnostic.change !== undefined ? ` [${diagnostic.change}]` : "";
    const pathSuffix =
      diagnostic.path !== undefined ? ` (${diagnostic.path})` : "";
    ctx.stdout(
      `  [${diagnostic.severity}] ${diagnostic.code}${changeSuffix}: ${diagnostic.message}${pathSuffix}\n`,
    );
  }
}

function renderWavesHuman(
  ctx: CommandContext,
  payload: TaskWavesPayload,
): void {
  emitOfflineForTasks(
    ctx,
    payload.forgeAvailable,
    payload.offlineReason,
    false,
  );
  ctx.stdout(
    `Task waves: ${payload.change} (${payload.valid ? "valid" : payload.ok ? "warnings" : "invalid"})\n`,
  );
  ctx.stdout(`Source: ${payload.source}\n`);
  if (payload.waves.length === 0) {
    ctx.stdout("Waves: (none)\n");
  } else {
    for (const wave of payload.waves) {
      const kind = wave.barrier
        ? "serial barrier"
        : wave.mode;
      ctx.stdout(`Wave ${wave.wave} (${kind}):\n`);
      for (const task of wave.tasks) {
        const idLabel = task.id ?? `task#${task.index + 1}`;
        const ownsLabel =
          task.owns.length > 0 ? task.owns.join(", ") : "(none)";
        const serializedBy =
          task.serializedBy.length > 0
            ? ` serializedBy=${task.serializedBy
                .map(
                  (item) =>
                    `${item.task}:${item.reason}${item.detail !== undefined ? `(${item.detail})` : ""}`,
                )
                .join(",")}`
            : "";
        ctx.stdout(
          `  - ${idLabel}${task.completed ? " [x]" : " [ ]"} ${task.title} owns=${ownsLabel}${serializedBy}\n`,
        );
      }
    }
  }
  formatDiagnostics(ctx, payload.diagnostics);
}

async function runWavePlanning(
  command: TasksCommand,
  ctx: CommandContext,
): Promise<number> {
  const source = await resolveTasksSource(command, ctx, true);
  if (source.markdown === null) {
    const diagnostics = source.diagnostics;
    const payload: TaskWavesPayload = {
      ok: false,
      change: command.change,
      source: source.source,
      forgeAvailable: source.forgeAvailable,
      ...(source.offlineReason !== undefined
        ? { offlineReason: source.offlineReason }
        : {}),
      valid: false,
      tasks: [],
      waves: [],
      diagnostics,
    };
    if (command.json) {
      emitOfflineForTasks(
        ctx,
        payload.forgeAvailable,
        payload.offlineReason,
        true,
      );
      writeJson(ctx, payload);
    } else {
      emitOfflineForTasks(
        ctx,
        payload.forgeAvailable,
        payload.offlineReason,
        false,
      );
      const message = diagnostics[0]?.message ?? "tasks.md not found";
      ctx.stderr(`sdo tasks: ${message}\n`);
      formatDiagnostics(ctx, diagnostics);
    }
    return 1;
  }

  const parsed = parseTasksMarkdown(source.markdown, command.change);
  const resolved = resolveTaskWaves(parsed.tasks, {
    changeId: command.change,
  });
  const diagnostics = [...parsed.diagnostics, ...resolved.diagnostics];
  const valid = parsed.ok && resolved.valid;
  const ok = valid;

  const payload: TaskWavesPayload = {
    ok,
    change: command.change,
    source: source.source,
    forgeAvailable: source.forgeAvailable,
    ...(source.offlineReason !== undefined
      ? { offlineReason: source.offlineReason }
      : {}),
    valid,
    tasks: parsed.tasks,
    waves: parsed.ok ? resolved.waves : [],
    diagnostics,
  };

  if (command.json) {
    emitOfflineForTasks(
      ctx,
      payload.forgeAvailable,
      payload.offlineReason,
      true,
    );
    writeJson(ctx, payload);
    return ok ? 0 : 1;
  }

  renderWavesHuman(ctx, payload);
  return ok ? 0 : 1;
}

function splitGitLines(output: string): string[] {
  return output
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function renderScopeHuman(
  ctx: CommandContext,
  payload: TaskScopePayload,
): void {
  ctx.stdout(
    `Scope check: ${payload.ok ? "PASS" : "FAIL"} (change=${payload.change}, task=${payload.taskId}, base=${payload.baseRef})\n`,
  );
  ctx.stdout(
    `Owns: ${payload.owns.length > 0 ? payload.owns.join(", ") : "(none)"}\n`,
  );
  ctx.stdout(
    `Changed files: ${payload.changedFiles.length > 0 ? payload.changedFiles.join(", ") : "(none)"}\n`,
  );
  ctx.stdout(
    `Allowed files: ${payload.allowedFiles.length > 0 ? payload.allowedFiles.join(", ") : "(none)"}\n`,
  );
  if (payload.violations.length > 0) {
    ctx.stdout("Violations:\n");
    for (const violation of payload.violations) {
      ctx.stdout(`  - ${violation.file} (${violation.reason})\n`);
    }
  }
  formatDiagnostics(ctx, payload.diagnostics);
}

function scopeFailurePayload(
  command: TasksCommand,
  baseRef: string,
  diagnostics: SdoDiagnostic[],
  taskId?: string,
): TaskScopePayload {
  return {
    ok: false,
    change: command.change,
    taskId: taskId ?? command.checkScope ?? "",
    baseRef,
    owns: [],
    changedFiles: [],
    allowedFiles: [],
    violations: [],
    diagnostics,
  };
}

async function runScopeCheck(
  command: TasksCommand,
  ctx: CommandContext,
): Promise<number> {
  const scopeTaskId = command.checkScope ?? "";
  const baseRef = command.base ?? "HEAD";
  const source = await resolveTasksSource(command, ctx, false);

  if (source.markdown === null) {
    const payload = scopeFailurePayload(
      command,
      baseRef,
      source.diagnostics,
      scopeTaskId,
    );
    if (command.json) {
      writeJson(ctx, payload);
    } else {
      const message = source.diagnostics[0]?.message ?? "tasks.md not found";
      ctx.stderr(`sdo tasks: ${message}\n`);
      formatDiagnostics(ctx, source.diagnostics);
    }
    return 1;
  }

  const parsed = parseTasksMarkdown(source.markdown, command.change);
  if (!parsed.ok) {
    const payload = scopeFailurePayload(
      command,
      baseRef,
      parsed.diagnostics,
      scopeTaskId,
    );
    if (command.json) {
      writeJson(ctx, payload);
    } else {
      ctx.stderr("sdo tasks: tasks.md task metadata is invalid\n");
      formatDiagnostics(ctx, parsed.diagnostics);
    }
    return 1;
  }

  const task: ParsedTaskItem | undefined = parsed.tasks.find(
    (item) => item.id === scopeTaskId,
  );
  if (task === undefined) {
    const diagnostics: SdoDiagnostic[] = [
      {
        code: "TASK_NOT_FOUND",
        severity: "error",
        message: `Task '${scopeTaskId}' was not found in openspec/changes/${command.change}/tasks.md`,
        change: command.change,
      },
    ];
    const payload = scopeFailurePayload(
      command,
      baseRef,
      diagnostics,
      scopeTaskId,
    );
    if (command.json) {
      writeJson(ctx, payload);
    } else {
      ctx.stderr(`sdo tasks: ${diagnostics[0]!.message}\n`);
      formatDiagnostics(ctx, diagnostics);
    }
    return 1;
  }

  const diffResult = await ctx.runner(
    "git",
    ["diff", "--name-only", baseRef],
    { cwd: ctx.cwd },
  );
  if (diffResult.exitCode !== 0) {
    const detail =
      diffResult.stderr.trim() ||
      diffResult.stdout.trim() ||
      `exit code ${diffResult.exitCode}`;
    const diagnostics: SdoDiagnostic[] = [
      {
        code: "INVALID_BASE_REF",
        severity: "error",
        message: `Unable to diff against base ref '${baseRef}': ${detail}`,
        change: command.change,
      },
    ];
    const payload = scopeFailurePayload(
      command,
      baseRef,
      diagnostics,
      scopeTaskId,
    );
    if (command.json) {
      writeJson(ctx, payload);
    } else {
      ctx.stderr(`sdo tasks: ${diagnostics[0]!.message}\n`);
      formatDiagnostics(ctx, diagnostics);
    }
    return 1;
  }

  const untrackedResult = await ctx.runner(
    "git",
    ["ls-files", "--others", "--exclude-standard"],
    { cwd: ctx.cwd },
  );
  const untracked =
    untrackedResult.exitCode === 0
      ? splitGitLines(untrackedResult.stdout)
      : [];

  const changedFiles = [
    ...splitGitLines(diffResult.stdout),
    ...untracked,
  ];

  const result = checkTaskScope(task, changedFiles, {
    changeId: command.change,
  });

  const payload: TaskScopePayload = {
    ok: result.ok,
    change: command.change,
    taskId: command.checkScope ?? result.taskId,
    baseRef,
    owns: result.owns,
    changedFiles: result.changedFiles,
    allowedFiles: result.allowedFiles,
    violations: result.violations,
    diagnostics: result.diagnostics,
  };

  if (command.json) {
    writeJson(ctx, payload);
  } else {
    renderScopeHuman(ctx, payload);
  }
  return result.ok ? 0 : 1;
}

export async function runTasksCommand(
  command: TasksCommand,
  ctx: CommandContext,
): Promise<number> {
  if (command.checkScope !== undefined) {
    return await runScopeCheck(command, ctx);
  }
  return await runWavePlanning(command, ctx);
}
