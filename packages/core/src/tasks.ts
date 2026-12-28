import YAML from "yaml";
import { z } from "zod";
import { globMatchesPath, globsPotentiallyOverlap } from "./glob.js";
import type {
  ChangeId,
  CheckTaskScopeOptions,
  ParsedTaskItem,
  ParseTasksResult,
  ResolvedTaskDependency,
  ResolveTaskWavesOptions,
  SdoDiagnostic,
  TaskEdgeReason,
  TaskId,
  TaskScopeResult,
  TaskScopeViolation,
  TaskWave,
  TaskWavesResult,
} from "./types.js";

const TASK_ID_REGEX = /^[0-9]+(?:\.[0-9]+[a-z0-9-]*)*$/;

const MANAGER_EXCLUSIVE_PATTERNS = [
  "openspec/changes/*/tasks.md",
  "openspec/changes/*/coordination.yaml",
] as const;

const LOCKFILE_PATTERNS = [
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
] as const;

const SDO_COMMENT_PREFIX = /^\s*sdo\s*:/;
const TASK_LINE_REGEX = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/;
const SECTION_REGEX = /^##\s+(.*?)\s*#*\s*$/;
const TASK_ID_PREFIX_REGEX = /^([0-9]+(?:\.[0-9]+[a-z0-9-]*)*)(?:\s+|$)/;

const relativePosixPathSchema = z
  .string()
  .trim()
  .min(1, "Path must not be empty")
  .refine((value) => !value.startsWith("/"), "Path must be relative, not absolute")
  .refine((value) => !value.includes("\\"), "Path must use POSIX forward slashes")
  .refine(
    (value) => !value.split("/").includes(".."),
    "Path must not contain parent-directory traversal ('..')",
  );

const taskIdSchema = z
  .string()
  .regex(TASK_ID_REGEX, "Task ID must look like '1.1', '1.2a', or '2.1.3'");

const taskMetadataSchema = z
  .object({
    owns: z.array(relativePosixPathSchema).default([]),
    depends_on: z.array(taskIdSchema).default([]),
    reads: z.array(relativePosixPathSchema).default([]),
  })
  .strict();

interface ScannedComment {
  startLine: number;
  endLine: number;
  startCol: number;
  content: string;
  unclosed: boolean;
}

function findCommentOpenOutsideCodeSpans(line: string, from: number): number {
  let pos = 0;
  while (pos < line.length) {
    if (line[pos] === "`") {
      let tickCount = 1;
      while (pos + tickCount < line.length && line[pos + tickCount] === "`") {
        tickCount++;
      }
      const closeIdx = line.indexOf("`".repeat(tickCount), pos + tickCount);
      if (closeIdx !== -1) {
        pos = closeIdx + tickCount;
        continue;
      }
      pos += tickCount;
      continue;
    }
    if (pos >= from && line.startsWith("<!--", pos)) {
      return pos;
    }
    pos++;
  }
  return -1;
}

function scanMarkdown(markdown: string): {
  lines: string[];
  cleanLines: string[];
  comments: ScannedComment[];
} {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const inFence = new Array<boolean>(lines.length).fill(false);
  let fence: { char: "`" | "~"; len: number } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (fence) {
      inFence[i] = true;
      const escapedChar = fence.char === "`" ? "`" : "~";
      const closeRegex = new RegExp(`^ {0,3}${escapedChar}{${fence.len},}\\s*$`);
      if (closeRegex.test(line)) {
        fence = null;
      }
      continue;
    }

    const openMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (openMatch) {
      const marker = openMatch[1]!;
      const info = openMatch[2] ?? "";
      if (!(marker[0] === "`" && info.includes("`"))) {
        fence = { char: marker[0] as "`" | "~", len: marker.length };
        inFence[i] = true;
      }
    }
  }

  const cleanLines = lines.map((line, index) => (inFence[index] ? "" : line));
  const comments: ScannedComment[] = [];
  let i = 0;

  while (i < lines.length) {
    if (inFence[i]) {
      cleanLines[i] = "";
      i++;
      continue;
    }

    let searchFrom = 0;
    while (true) {
      const current = cleanLines[i]!;
      const start = findCommentOpenOutsideCodeSpans(current, searchFrom);
      if (start === -1) {
        break;
      }

      let endLine = i;
      let endPos = current.indexOf("-->", start + 4);
      while (endPos === -1) {
        endLine++;
        if (endLine >= lines.length || inFence[endLine]) {
          endLine = -1;
          break;
        }
        endPos = cleanLines[endLine]!.indexOf("-->");
      }

      if (endLine === -1) {
        const content = current.slice(start + 4);
        cleanLines[i] = current.slice(0, start);
        comments.push({
          startLine: i + 1,
          endLine: i + 1,
          startCol: start,
          content,
          unclosed: true,
        });
        break;
      }

      if (endLine === i) {
        const content = current.slice(start + 4, endPos);
        const before = current.slice(0, start);
        const after = current.slice(endPos + 3);
        cleanLines[i] = before + " ".repeat(endPos + 3 - start) + after;
        comments.push({
          startLine: i + 1,
          endLine: i + 1,
          startCol: start,
          content,
          unclosed: false,
        });
        searchFrom = endPos + 3;
      } else {
        const contentParts: string[] = [current.slice(start + 4)];
        for (let k = i + 1; k < endLine; k++) {
          contentParts.push(cleanLines[k]!);
          cleanLines[k] = "";
        }
        const endText = cleanLines[endLine]!;
        contentParts.push(endText.slice(0, endPos));
        cleanLines[i] = current.slice(0, start);
        cleanLines[endLine] = " ".repeat(endPos + 3) + endText.slice(endPos + 3);
        comments.push({
          startLine: i + 1,
          endLine: endLine + 1,
          startCol: start,
          content: contentParts.join("\n"),
          unclosed: false,
        });
        i = endLine;
        searchFrom = endPos + 3;
      }
    }

    i++;
  }

  return { lines, cleanLines, comments };
}

function parseTasksMarkdownInternal(
  markdown: string,
  changeId?: ChangeId,
): ParseTasksResult {
  const { lines, cleanLines, comments } = scanMarkdown(markdown);
  const diagnostics: SdoDiagnostic[] = [];

  const pushDiagnostic = (
    code: string,
    severity: "error" | "warning",
    message: string,
    line?: number,
  ): void => {
    diagnostics.push({
      code,
      severity,
      message,
      ...(changeId !== undefined ? { change: changeId } : {}),
      ...(line !== undefined ? { path: `tasks.md:${line}` } : {}),
    });
  };

  const tasks: ParsedTaskItem[] = [];
  const taskIndexByLine = new Map<number, number>();
  let section: string | undefined;

  for (let i = 0; i < cleanLines.length; i++) {
    const line = cleanLines[i]!;
    const sectionMatch = SECTION_REGEX.exec(line);
    if (sectionMatch && sectionMatch[1] !== undefined && sectionMatch[1].trim().length > 0) {
      section = sectionMatch[1].trim();
      continue;
    }

    const taskMatch = TASK_LINE_REGEX.exec(line);
    if (!taskMatch) {
      continue;
    }

    const completed = taskMatch[1] === "x" || taskMatch[1] === "X";
    let text = (taskMatch[2] ?? "").trim();
    let id: TaskId | null = null;

    const idMatch = TASK_ID_PREFIX_REGEX.exec(text);
    if (idMatch && idMatch[1] !== undefined) {
      id = idMatch[1];
      text = text.slice(idMatch[0].length).trim();
    }

    const task: ParsedTaskItem = {
      id,
      index: tasks.length,
      line: i + 1,
      completed,
      title: text,
      ...(section !== undefined ? { section } : {}),
      hasMetadata: false,
      owns: [],
      dependsOn: [],
      reads: [],
    };

    taskIndexByLine.set(i + 1, tasks.length);
    tasks.push(task);
  }

  const sdoComments = comments
    .filter((comment) => SDO_COMMENT_PREFIX.test(comment.content))
    .sort((a, b) => a.startLine - b.startLine || a.startCol - b.startCol);

  const annotationByTask = new Map<number, ScannedComment>();

  for (const comment of sdoComments) {
    let target: number | undefined;

    const sameLine = taskIndexByLine.get(comment.startLine);
    if (sameLine !== undefined) {
      target = sameLine;
    } else {
      let previous = -1;
      for (let taskIdx = 0; taskIdx < tasks.length; taskIdx++) {
        if (tasks[taskIdx]!.line < comment.startLine) {
          previous = taskIdx;
        } else {
          break;
        }
      }

      if (previous !== -1) {
        const previousTask = tasks[previous]!;
        const rawStart = lines[comment.startLine - 1] ?? "";
        const beforeComment = rawStart.slice(0, comment.startCol);
        const indented = /^[ \t]+/.test(rawStart);
        const prefixBlank = beforeComment.trim().length === 0;
        const startResidual = (cleanLines[comment.startLine - 1] ?? "").trim().length === 0;
        const endResidual = (cleanLines[comment.endLine - 1] ?? "").trim().length === 0;

        let betweenBlank = true;
        for (let lineNumber = previousTask.line + 1; lineNumber < comment.startLine; lineNumber++) {
          if ((cleanLines[lineNumber - 1] ?? "").trim().length > 0) {
            betweenBlank = false;
            break;
          }
        }

        if (indented && prefixBlank && startResidual && endResidual && betweenBlank) {
          target = previous;
        }
      }
    }

    if (target === undefined) {
      pushDiagnostic(
        "ORPHAN_TASK_METADATA",
        "error",
        `Orphan <!-- sdo: ... --> comment on line ${comment.startLine} is not attached to a task checkbox`,
        comment.startLine,
      );
      continue;
    }

    if (annotationByTask.has(target)) {
      pushDiagnostic(
        "DUPLICATE_TASK_METADATA",
        "error",
        `Duplicate <!-- sdo: ... --> annotation for task on line ${comment.startLine}`,
        comment.startLine,
      );
      continue;
    }

    annotationByTask.set(target, comment);
  }

  const seenIds = new Set<string>();
  for (const task of tasks) {
    if (task.id === null) {
      continue;
    }
    if (seenIds.has(task.id)) {
      pushDiagnostic(
        "DUPLICATE_TASK_ID",
        "error",
        `Duplicate task ID '${task.id}' on line ${task.line}`,
        task.line,
      );
    } else {
      seenIds.add(task.id);
    }
  }

  const orderedTaskAnnotations = [...annotationByTask.entries()].sort((a, b) => a[0] - b[0]);
  for (const [taskIdx, comment] of orderedTaskAnnotations) {
    const task = tasks[taskIdx]!;
    task.hasMetadata = true;

    if (task.id === null) {
      pushDiagnostic(
        "UNNUMBERED_TASK_METADATA",
        "error",
        `Task on line ${task.line} has <!-- sdo: ... --> metadata but no task ID prefix (e.g. '1.1')`,
        comment.startLine,
      );
    }

    if (comment.unclosed) {
      pushDiagnostic(
        "INVALID_TASK_METADATA",
        "error",
        `Unclosed <!-- sdo: ... --> comment on line ${comment.startLine}`,
        comment.startLine,
      );
      continue;
    }

    const payload = comment.content.replace(/^\s*sdo\s*:/, "");
    let raw: unknown;
    try {
      raw = YAML.parse(payload, { strict: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      pushDiagnostic(
        "INVALID_TASK_METADATA",
        "error",
        `Malformed YAML in task metadata on line ${comment.startLine}: ${message}`,
        comment.startLine,
      );
      continue;
    }

    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      pushDiagnostic(
        "INVALID_TASK_METADATA",
        "error",
        `Task metadata on line ${comment.startLine} must be a YAML mapping object`,
        comment.startLine,
      );
      continue;
    }

    const parsed = taskMetadataSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const location =
          issue.path.length > 0 ? `${issue.path.map(String).join(".")}: ` : "";
        pushDiagnostic(
          "INVALID_TASK_METADATA",
          "error",
          `Invalid task metadata on line ${comment.startLine}: ${location}${issue.message}`,
          comment.startLine,
        );
      }
      continue;
    }

    task.owns = parsed.data.owns;
    task.dependsOn = parsed.data.depends_on;
    task.reads = parsed.data.reads;
  }

  return {
    ok: diagnostics.every((diagnostic) => diagnostic.severity !== "error"),
    tasks,
    diagnostics,
  };
}

export function parseTasksMarkdown(
  markdown: string,
  changeId?: ChangeId,
): ParseTasksResult {
  return parseTasksMarkdownInternal(markdown, changeId);
}

interface InternalEdge {
  from: number;
  to: number;
  reason: TaskEdgeReason;
  detail?: string;
}

function buildAdjacency(edges: readonly InternalEdge[]): Map<number, Set<number>> {
  const adjacency = new Map<number, Set<number>>();
  for (const edge of edges) {
    let targets = adjacency.get(edge.from);
    if (!targets) {
      targets = new Set<number>();
      adjacency.set(edge.from, targets);
    }
    targets.add(edge.to);
  }
  return adjacency;
}

function reachable(
  adjacency: ReadonlyMap<number, ReadonlySet<number>>,
  from: number,
  to: number,
): boolean {
  if (from === to) {
    return true;
  }
  const visited = new Set<number>([from]);
  const stack = [from];
  while (stack.length > 0) {
    const current = stack.pop()!;
    const nextNodes = adjacency.get(current);
    if (!nextNodes) {
      continue;
    }
    for (const next of nextNodes) {
      if (next === to) {
        return true;
      }
      if (!visited.has(next)) {
        visited.add(next);
        stack.push(next);
      }
    }
  }
  return false;
}

function findTaskCycles(
  nodeCount: number,
  labels: readonly string[],
  adjacency: ReadonlyMap<number, ReadonlySet<number>>,
): number[][] {
  const order = Array.from({ length: nodeCount }, (_, index) => index).sort((a, b) => {
    const labelA = labels[a]!;
    const labelB = labels[b]!;
    if (labelA < labelB) return -1;
    if (labelA > labelB) return 1;
    return a - b;
  });
  const rank = new Map<number, number>();
  order.forEach((node, index) => rank.set(node, index));

  const seenKeys = new Set<string>();
  const cycles: number[][] = [];

  for (const start of order) {
    const startRank = rank.get(start)!;
    const path: number[] = [start];
    const inPath = new Set<number>([start]);

    const dfs = (current: number): void => {
      const nextNodes = [...(adjacency.get(current) ?? [])].sort(
        (a, b) => rank.get(a)! - rank.get(b)!,
      );
      for (const next of nextNodes) {
        if (rank.get(next)! < startRank) {
          continue;
        }
        if (next === start) {
          let minIndex = 0;
          for (let i = 1; i < path.length; i++) {
            if (rank.get(path[i]!)! < rank.get(path[minIndex]!)!) {
              minIndex = i;
            }
          }
          const rotated = [...path.slice(minIndex), ...path.slice(0, minIndex)];
          rotated.push(rotated[0]!);
          const key = rotated.join("->");
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            cycles.push(rotated);
          }
          continue;
        }
        if (!inPath.has(next)) {
          inPath.add(next);
          path.push(next);
          dfs(next);
          path.pop();
          inPath.delete(next);
        }
      }
    };

    dfs(start);
  }

  return cycles;
}

export function resolveTaskWaves(
  inputTasks: readonly ParsedTaskItem[],
  options?: ResolveTaskWavesOptions,
): TaskWavesResult {
  const tasks = [...inputTasks];
  const labels = tasks.map((task) => task.id ?? `task#${task.index + 1}`);
  const diagnostics: SdoDiagnostic[] = [];
  const changeId = options?.changeId;

  const pushDiagnostic = (
    code: string,
    severity: "error" | "warning",
    message: string,
  ): void => {
    diagnostics.push({
      code,
      severity,
      message,
      ...(changeId !== undefined ? { change: changeId } : {}),
    });
  };

  const idToIndex = new Map<TaskId, number>();
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i]!;
    if (task.id === null) {
      continue;
    }
    if (idToIndex.has(task.id)) {
      pushDiagnostic(
        "DUPLICATE_TASK_ID",
        "error",
        `Duplicate task ID '${task.id}' in task input`,
      );
    } else {
      idToIndex.set(task.id, i);
    }
  }

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i]!;
    const label = labels[i]!;
    for (const ownsGlob of task.owns) {
      for (const managerPattern of MANAGER_EXCLUSIVE_PATTERNS) {
        if (globsPotentiallyOverlap(ownsGlob, managerPattern)) {
          pushDiagnostic(
            "MANAGER_EXCLUSIVE_PATH",
            "error",
            `Task '${label}' owns manager-exclusive path glob '${ownsGlob}' (overlaps '${managerPattern}')`,
          );
          break;
        }
      }
      for (const lockfile of LOCKFILE_PATTERNS) {
        if (globsPotentiallyOverlap(ownsGlob, lockfile)) {
          pushDiagnostic(
            "LOCKFILE_OWNERSHIP_WARNING",
            "warning",
            `Task '${label}' owns lockfile '${lockfile}' via glob '${ownsGlob}'; coordinate lockfile updates outside parallel waves`,
          );
          break;
        }
      }
    }
  }

  const edges: InternalEdge[] = [];
  const edgeKeys = new Set<string>();
  const addEdge = (
    from: number,
    to: number,
    reason: TaskEdgeReason,
    detail?: string,
  ): boolean => {
    if (from === to) {
      return false;
    }
    const key = `${from}|${to}|${reason}`;
    if (edgeKeys.has(key)) {
      return false;
    }
    edgeKeys.add(key);
    edges.push({ from, to, reason, ...(detail !== undefined ? { detail } : {}) });
    return true;
  };

  let hasSelfDependency = false;
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i]!;
    const label = labels[i]!;
    for (const dependency of task.dependsOn) {
      if (task.id !== null && dependency === task.id) {
        hasSelfDependency = true;
        pushDiagnostic(
          "TASK_SELF_DEPENDENCY",
          "error",
          `Task '${label}' cannot depend on itself`,
        );
        continue;
      }
      const targetIndex = idToIndex.get(dependency);
      if (targetIndex === undefined) {
        pushDiagnostic(
          "DANGLING_TASK_DEPENDENCY",
          "error",
          `Task '${label}' depends on unknown task '${dependency}'`,
        );
        continue;
      }
      if (targetIndex === i) {
        hasSelfDependency = true;
        pushDiagnostic(
          "TASK_SELF_DEPENDENCY",
          "error",
          `Task '${label}' cannot depend on itself`,
        );
        continue;
      }
      addEdge(targetIndex, i, "depends_on");
    }
  }

  const isBarrier = tasks.map((task) => task.owns.length === 0 || task.id === null);

  for (let barrierIndex = 0; barrierIndex < tasks.length; barrierIndex++) {
    if (!isBarrier[barrierIndex]) {
      continue;
    }
    for (let earlier = 0; earlier < barrierIndex; earlier++) {
      addEdge(earlier, barrierIndex, "serial-barrier");
    }
    for (let later = barrierIndex + 1; later < tasks.length; later++) {
      addEdge(barrierIndex, later, "serial-barrier");
    }
  }

  const toResolvedEdges = (): ResolvedTaskDependency[] =>
    [...edges]
      .sort((a, b) => {
        const fromCmp = tasks[a.from]!.index - tasks[b.from]!.index || a.from - b.from;
        if (fromCmp !== 0) return fromCmp;
        const toCmp = tasks[a.to]!.index - tasks[b.to]!.index || a.to - b.to;
        if (toCmp !== 0) return toCmp;
        if (a.reason !== b.reason) return a.reason.localeCompare(b.reason);
        return (a.detail ?? "").localeCompare(b.detail ?? "");
      })
      .map((edge) => ({
        from: labels[edge.from]!,
        to: labels[edge.to]!,
        reason: edge.reason,
        ...(edge.detail !== undefined ? { detail: edge.detail } : {}),
      }));

  const cycleAdjacency = buildAdjacency(edges);
  const indexCycles = findTaskCycles(tasks.length, labels, cycleAdjacency);
  const cycles: TaskId[][] = indexCycles
    .map((cycle) => cycle.map((index) => labels[index]!))
    .sort((a, b) => a.join("->").localeCompare(b.join("->")));

  for (const cycle of cycles) {
    pushDiagnostic(
      "TASK_CYCLE",
      "error",
      `Task dependency cycle detected: ${cycle.join(" -> ")}`,
    );
  }

  if (cycles.length > 0) {
    return {
      valid: false,
      tasks,
      waves: [],
      edges: toResolvedEdges(),
      cycles,
      diagnostics,
    };
  }

  for (let earlier = 0; earlier < tasks.length; earlier++) {
    if (isBarrier[earlier]) {
      continue;
    }
    const earlierTask = tasks[earlier]!;
    for (let later = earlier + 1; later < tasks.length; later++) {
      if (isBarrier[later]) {
        continue;
      }
      const currentAdjacency = buildAdjacency(edges);
      if (reachable(currentAdjacency, earlier, later) || reachable(currentAdjacency, later, earlier)) {
        continue;
      }

      const laterTask = tasks[later]!;
      let added = false;
      for (const ownsGlob of earlierTask.owns) {
        for (const laterOwnsGlob of laterTask.owns) {
          if (globsPotentiallyOverlap(ownsGlob, laterOwnsGlob)) {
            addEdge(earlier, later, "owns-overlap", `${ownsGlob} <-> ${laterOwnsGlob}`);
            added = true;
            break;
          }
        }
        if (added) {
          break;
        }
      }

      if (!added) {
        for (const ownsGlob of earlierTask.owns) {
          for (const readGlob of laterTask.reads) {
            if (globsPotentiallyOverlap(ownsGlob, readGlob)) {
              addEdge(earlier, later, "read-after-write", `${ownsGlob} -> ${readGlob}`);
              added = true;
              break;
            }
          }
          if (added) {
            break;
          }
        }
      }
    }
  }

  const predecessors = new Map<number, number[]>();
  for (let i = 0; i < tasks.length; i++) {
    predecessors.set(i, []);
  }
  for (const edge of edges) {
    predecessors.get(edge.to)!.push(edge.from);
  }

  const levelMemo = new Map<number, number>();
  const computeLevel = (index: number): number => {
    const cached = levelMemo.get(index);
    if (cached !== undefined) {
      return cached;
    }
    let level = 1;
    for (const pred of predecessors.get(index) ?? []) {
      level = Math.max(level, computeLevel(pred) + 1);
    }
    levelMemo.set(index, level);
    return level;
  };

  const tasksByLevel = new Map<number, number[]>();
  for (let i = 0; i < tasks.length; i++) {
    const level = computeLevel(i);
    const bucket = tasksByLevel.get(level) ?? [];
    bucket.push(i);
    tasksByLevel.set(level, bucket);
  }

  const waves: TaskWave[] = [];
  if (cycles.length === 0 && !hasSelfDependency) {
    const levels = [...tasksByLevel.keys()].sort((a, b) => a - b);
    for (const waveNumber of levels) {
      const indices = [...(tasksByLevel.get(waveNumber) ?? [])].sort((a, b) => {
        const indexCmp = tasks[a]!.index - tasks[b]!.index;
        return indexCmp !== 0 ? indexCmp : a - b;
      });
      const waveTasks: TaskWave["tasks"] = indices.map((taskIndex) => {
        const task = tasks[taskIndex]!;
        const incoming = edges
          .filter((edge) => edge.to === taskIndex)
          .sort((a, b) => {
            const fromCmp = tasks[a.from]!.index - tasks[b.from]!.index || a.from - b.from;
            if (fromCmp !== 0) return fromCmp;
            if (a.reason !== b.reason) return a.reason.localeCompare(b.reason);
            return (a.detail ?? "").localeCompare(b.detail ?? "");
          });
        return {
          id: task.id,
          index: task.index,
          completed: task.completed,
          title: task.title,
          owns: [...task.owns],
          reads: [...task.reads],
          dependsOn: [...task.dependsOn],
          serializedBy: incoming.map((edge) => ({
            task: labels[edge.from]!,
            reason: edge.reason,
            ...(edge.detail !== undefined ? { detail: edge.detail } : {}),
          })),
        };
      });

      const onlyTask = indices.length === 1 ? indices[0]! : undefined;
      waves.push({
        wave: waveNumber,
        mode: waveTasks.length > 1 ? "parallel" : "serial",
        barrier: onlyTask !== undefined && isBarrier[onlyTask] === true,
        tasks: waveTasks,
      });
    }
  }

  return {
    valid: cycles.length === 0 && diagnostics.every((diagnostic) => diagnostic.severity !== "error"),
    tasks,
    waves,
    edges: toResolvedEdges(),
    cycles,
    diagnostics,
  };
}

function normalizeChangedFile(file: string): string {
  let normalized = file.trim().replace(/\\/g, "/");
  while (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  }
  return normalized;
}

function isManagerExclusivePath(file: string, changeId?: ChangeId): boolean {
  for (const pattern of MANAGER_EXCLUSIVE_PATTERNS) {
    if (globMatchesPath(pattern, file)) {
      return true;
    }
  }
  if (changeId !== undefined) {
    if (globMatchesPath(`openspec/changes/${changeId}/tasks.md`, file)) {
      return true;
    }
    if (globMatchesPath(`openspec/changes/${changeId}/coordination.yaml`, file)) {
      return true;
    }
  }
  return false;
}

export function checkTaskScope(
  task: ParsedTaskItem,
  changedFiles: readonly string[],
  options?: CheckTaskScopeOptions,
): TaskScopeResult {
  const changeId = options?.changeId;
  const normalizedFiles = [
    ...new Set(
      changedFiles
        .map((file) => normalizeChangedFile(file))
        .filter((file) => file.length > 0),
    ),
  ].sort();

  const diagnostics: SdoDiagnostic[] = [];
  const taskId = task.id ?? "";

  if (task.owns.length === 0) {
    diagnostics.push({
      code: "MISSING_TASK_OWNS",
      severity: "error",
      message: `Task '${task.id ?? task.title}' has no declared 'owns' globs; scope verification requires explicit 'owns' globs on that task`,
      ...(changeId !== undefined ? { change: changeId } : {}),
    });
    return {
      ok: false,
      taskId,
      owns: [],
      changedFiles: normalizedFiles,
      allowedFiles: [],
      violations: [],
      diagnostics,
    };
  }

  const allowedFiles: string[] = [];
  const violations: TaskScopeViolation[] = [];

  for (const file of normalizedFiles) {
    if (isManagerExclusivePath(file, changeId)) {
      violations.push({ file, reason: "manager-exclusive" });
      diagnostics.push({
        code: "MANAGER_EXCLUSIVE_PATH",
        severity: "error",
        message: `Changed file '${file}' is manager-exclusive and cannot be modified by task '${taskId.length > 0 ? taskId : task.title}'`,
        ...(changeId !== undefined ? { change: changeId } : {}),
        path: file,
      });
      continue;
    }

    if (task.owns.some((ownsGlob) => globMatchesPath(ownsGlob, file))) {
      allowedFiles.push(file);
      continue;
    }

    violations.push({ file, reason: "out-of-scope" });
    diagnostics.push({
      code: "TASK_SCOPE_VIOLATION",
      severity: "error",
      message: `Changed file '${file}' is outside declared owns globs for task '${taskId.length > 0 ? taskId : task.title}'`,
      ...(changeId !== undefined ? { change: changeId } : {}),
      path: file,
    });
  }

  return {
    ok: violations.length === 0 && diagnostics.every((diagnostic) => diagnostic.severity !== "error"),
    taskId,
    owns: [...task.owns],
    changedFiles: normalizedFiles,
    allowedFiles,
    violations,
    diagnostics,
  };
}
