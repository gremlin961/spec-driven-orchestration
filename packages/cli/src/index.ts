import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type {
  ChangeId,
  ContractHash,
  DependencyGraphResult,
  ParsedTaskItem,
  SdoDiagnostic,
  TaskId,
  TaskScopeViolation,
  TaskWave,
} from "@gremlin961/sdo-core";
import type {
  CommandRunner,
  DerivedPortfolioState,
  ForgeAdapter,
} from "@gremlin961/sdo-forge";
import { execCommandRunner } from "@gremlin961/sdo-forge";
import type {
  ConflictReport,
  PortfolioSnapshot,
} from "@gremlin961/sdo-conflicts";
import { getHelpText, parseArgs, type TakeoverMode } from "./args.js";
import type { CommandContext } from "./context.js";
import {
  defaultAdapterFactory,
  loadRepoPortfolio as loadRepoPortfolioImpl,
} from "./loader.js";
import { runGraphCommand } from "./commands/graph.js";
import { runStatusCommand } from "./commands/status.js";
import { runReadyCommand } from "./commands/ready.js";
import { runConflictsCommand } from "./commands/conflicts.js";
import { runCheckCommand } from "./commands/check.js";
import { runClaimCommand } from "./commands/claim.js";
import { runTakeoverCommand } from "./commands/takeover.js";
import { runBriefCommand } from "./commands/brief.js";
import { runInitCommand } from "./commands/init.js";
import { runTasksCommand } from "./commands/tasks.js";

export type { TakeoverMode };

const CLI_PACKAGE_JSON_PATH = fileURLToPath(
  new URL("../package.json", import.meta.url),
);

export function resolveCliVersion(
  packageJsonPath: string = CLI_PACKAGE_JSON_PATH,
): string {
  try {
    const raw = readFileSync(packageJsonPath, "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown };
    if (
      typeof parsed.version === "string" &&
      parsed.version.trim().length > 0
    ) {
      return parsed.version.trim();
    }
  } catch {
    // Fallback below when package.json cannot be read or parsed.
  }
  return "0.0.0";
}

export interface LoadedRepoPortfolio {
  baseRef: string; // e.g., "origin/main" | "main" | "HEAD"
  forgeAvailable: boolean;
  offlineReason?: string;
  snapshot: PortfolioSnapshot;
  graph: DependencyGraphResult;
  conflicts: ConflictReport;
  state: DerivedPortfolioState;
  archivedPortfolios?: Record<ChangeId, string>;
}

export interface LoadRepoPortfolioOptions {
  cwd: string;
  offline?: boolean;
  staleAfterMs?: number;
  orphanGraceMs?: number;
  targetChange?: ChangeId;
  now?: Date;
  adapter?: ForgeAdapter;
  runner?: CommandRunner;
}

export function loadRepoPortfolio(
  options: LoadRepoPortfolioOptions,
): Promise<LoadedRepoPortfolio> {
  return loadRepoPortfolioImpl(options);
}

export interface CliDependencies {
  cwd?: string;
  now?: () => Date;
  stdout?: (chunk: string) => void;
  stderr?: (chunk: string) => void;
  adapterFactory?: (options: {
    cwd: string;
    offline: boolean;
    runner: CommandRunner;
  }) => Promise<{ adapter: ForgeAdapter; offlineReason?: string }>;
  runner?: CommandRunner;
}

export async function runCli(
  argv: readonly string[],
  deps: CliDependencies = {},
): Promise<number> {
  const stdout =
    deps.stdout ??
    ((chunk: string): void => {
      process.stdout.write(chunk);
    });
  const stderr =
    deps.stderr ??
    ((chunk: string): void => {
      process.stderr.write(chunk);
    });

  const parsed = parseArgs(argv);
  if (parsed.kind === "help") {
    stdout(getHelpText(parsed.command));
    return 0;
  }
  if (parsed.kind === "version") {
    stdout(`${resolveCliVersion()}\n`);
    return 0;
  }
  if (parsed.kind === "error") {
    stderr(`sdo: ${parsed.message}\n`);
    stderr("Run 'sdo --help' for usage.\n");
    return 2;
  }

  const ctx: CommandContext = {
    cwd: deps.cwd ?? process.cwd(),
    now: deps.now ? deps.now() : new Date(),
    runner: deps.runner ?? execCommandRunner,
    stdout,
    stderr,
    adapterFactory: deps.adapterFactory ?? defaultAdapterFactory,
  };

  try {
    const command = parsed.command;
    switch (command.command) {
      case "graph":
        return await runGraphCommand(command, ctx);
      case "status":
        return await runStatusCommand(command, ctx);
      case "ready":
        return await runReadyCommand(command, ctx);
      case "conflicts":
        return await runConflictsCommand(command, ctx);
      case "check":
        return await runCheckCommand(command, ctx);
      case "claim":
        return await runClaimCommand(command, ctx);
      case "takeover":
        return await runTakeoverCommand(command, ctx);
      case "brief":
        return await runBriefCommand(command, ctx);
      case "tasks":
        return await runTasksCommand(command, ctx);
      case "init":
        return await runInitCommand(command, ctx);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    stderr(`sdo: ${message}\n`);
    return 2;
  }
}

// Stable JSON payload types for commands
export interface BriefPayload {
  change: ChangeId;
  source: string;
  goal: string;
  artifactPaths: {
    proposal: string;
    coordination: string;
    design: string;
    tasks: string;
    specs: string[];
  };
  dependencies: Array<{
    change: ChangeId;
    mode: "hard" | "contract";
    reason: string;
    satisfied: boolean;
    interfaceContracts: string | null;
    contractHash?: ContractHash;
  }>;
  sharedSurfaces: string[];
  warnings: string[];
  verifyCommand: string;
  taskWaves?: {
    valid: boolean;
    source: string;
    waves: TaskWave[];
    diagnostics: SdoDiagnostic[];
  };
}

export interface TaskWavesPayload {
  ok: boolean;
  change: ChangeId;
  source: "working-tree" | "main" | string;
  forgeAvailable: boolean;
  offlineReason?: string;
  valid: boolean;
  tasks: ParsedTaskItem[];
  waves: TaskWave[];
  diagnostics: SdoDiagnostic[];
}

export interface TaskScopePayload {
  ok: boolean;
  change: ChangeId;
  taskId: TaskId;
  baseRef: string;
  owns: string[];
  changedFiles: string[];
  allowedFiles: string[];
  violations: TaskScopeViolation[];
  diagnostics: SdoDiagnostic[];
}

export interface CheckPayload {
  ok: boolean;
  forgeAvailable: boolean;
  offlineReason?: string;
  dagValid: boolean;
  openspecValid: boolean;
  conflictErrors: number;
  conflictWarnings: number;
  reconcileGateBlocked: ChangeId[];
  diagnostics: SdoDiagnostic[];
  conflicts: ConflictReport;
}

export interface ClaimPayload {
  ok: boolean;
  dryRun: boolean;
  change: ChangeId;
  branch: string;
  prNumber?: number;
  prUrl?: string;
  headSha?: string;
  upstreamContracts: Record<ChangeId, ContractHash>;
  error?: string;
}

export interface PreviousLeaseSummary {
  health: "active" | "stale" | "orphaned";
  owner: string;
  harness?: string;
  agentId?: string;
  prNumber?: number;
  prUrl?: string;
  expectedHeadSha: string;
  lastCommitAt: string;
}

export interface TakeoverPayload {
  ok: boolean;
  dryRun: boolean;
  change: ChangeId;
  mode: TakeoverMode;
  branch: string;
  previousLease?: PreviousLeaseSummary;
  closedPrNumber?: number;
  prNumber?: number;
  prUrl?: string;
  headSha?: string;
  upstreamContracts: Record<ChangeId, ContractHash>;
  error?: string;
}

export type InitActionStatus = "created" | "updated" | "skipped";

export interface InitAction {
  /** POSIX-style relative path from the resolved repository root (e.g. "openspec/config.yaml"). */
  path: string;
  status: InitActionStatus;
  reason?: string;
}

export interface InitPayload {
  ok: boolean;
  dryRun: boolean;
  /** Resolved Git repository root directory (`git rev-parse --show-toplevel`). */
  cwd: string;
  actions: InitAction[];
  warnings: string[];
  nextSteps: string[];
  error?: string;
}
