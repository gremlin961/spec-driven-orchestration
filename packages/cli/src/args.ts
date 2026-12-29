import { isValidChangeId, type ChangeId } from "@gremlin961/sdo-core";

export const COMMAND_NAMES = [
  "graph",
  "status",
  "ready",
  "conflicts",
  "check",
  "claim",
  "takeover",
  "brief",
  "tasks",
  "init",
] as const;

export type CommandName = (typeof COMMAND_NAMES)[number];

export const DEFAULT_STALE_AFTER_MS = 24 * 60 * 60 * 1000;

const DURATION_UNITS: Readonly<Record<string, number>> = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
};

/**
 * Parse concise duration strings such as `30m`, `12h`, `24h`, `7d`, `1w`, `45s`, `500ms`.
 * Returns `null` for invalid or non-positive durations.
 */
export function parseDurationMs(value: string): number | null {
  const trimmed = value.trim();
  const match = /^(\d+)(ms|s|m|h|d|w)$/i.exec(trimmed);
  if (!match) {
    return null;
  }
  const amount = Number.parseInt(match[1]!, 10);
  const unit = match[2]!.toLowerCase();
  const multiplier = DURATION_UNITS[unit];
  if (!Number.isFinite(amount) || amount <= 0 || multiplier === undefined) {
    return null;
  }
  const result = amount * multiplier;
  if (!Number.isSafeInteger(result) || result <= 0) {
    return null;
  }
  return result;
}

export interface GraphCommand {
  command: "graph";
  json: boolean;
  mermaid: boolean;
  offline: boolean;
}

export interface StatusCommand {
  command: "status";
  json: boolean;
  offline: boolean;
  portfolio?: string;
  staleAfterMs: number;
}

export interface ReadyCommand {
  command: "ready";
  json: boolean;
  offline: boolean;
  includeStale: boolean;
}

export interface ConflictsCommand {
  command: "conflicts";
  json: boolean;
  offline: boolean;
  change?: ChangeId;
}

export interface CheckCommand {
  command: "check";
  json: boolean;
  offline: boolean;
  ci: boolean;
  change?: ChangeId;
}

export interface ClaimCommand {
  command: "claim";
  json: boolean;
  change: ChangeId;
  harness?: string;
  agent?: string;
  dryRun: boolean;
}

export type TakeoverMode = "resume" | "reset";

export interface TakeoverCommand {
  command: "takeover";
  json: boolean;
  change: ChangeId;
  mode?: TakeoverMode;
  staleAfterMs: number;
  force: boolean;
  harness?: string;
  agent?: string;
  reason?: string;
  dryRun: boolean;
}

export interface BriefCommand {
  command: "brief";
  json: boolean;
  offline: boolean;
  change: ChangeId;
}

export interface TasksCommand {
  command: "tasks";
  json: boolean;
  offline: boolean;
  change: ChangeId;
  checkScope?: string;
  base?: string;
}

export interface InitCommand {
  command: "init";
  json: boolean;
  dryRun: boolean;
  force: boolean;
  skillsDir: string;
  verifyCmd?: string;
  cliPkg?: string;
  noCi: boolean;
  noSkills: boolean;
  noAgents: boolean;
}

export type ParsedCommand =
  | GraphCommand
  | StatusCommand
  | ReadyCommand
  | ConflictsCommand
  | CheckCommand
  | ClaimCommand
  | TakeoverCommand
  | BriefCommand
  | TasksCommand
  | InitCommand;

export type ParseArgsResult =
  | { kind: "command"; command: ParsedCommand }
  | { kind: "help"; command?: CommandName }
  | { kind: "version" }
  | { kind: "error"; message: string };

interface FlagSpec {
  kind: "boolean" | "string";
  prop: string;
}

const COMMON_READ_FLAGS: Record<string, FlagSpec> = {
  "--json": { kind: "boolean", prop: "json" },
  "--offline": { kind: "boolean", prop: "offline" },
};

const COMMAND_FLAGS: Readonly<Record<CommandName, Record<string, FlagSpec>>> = {
  graph: {
    ...COMMON_READ_FLAGS,
    "--mermaid": { kind: "boolean", prop: "mermaid" },
  },
  status: {
    ...COMMON_READ_FLAGS,
    "--portfolio": { kind: "string", prop: "portfolio" },
    "--stale-after": { kind: "string", prop: "staleAfter" },
  },
  ready: {
    ...COMMON_READ_FLAGS,
    "--include-stale": { kind: "boolean", prop: "includeStale" },
  },
  conflicts: {
    ...COMMON_READ_FLAGS,
  },
  check: {
    ...COMMON_READ_FLAGS,
    "--ci": { kind: "boolean", prop: "ci" },
  },
  claim: {
    "--json": { kind: "boolean", prop: "json" },
    "--harness": { kind: "string", prop: "harness" },
    "--agent": { kind: "string", prop: "agent" },
    "--dry-run": { kind: "boolean", prop: "dryRun" },
  },
  takeover: {
    "--json": { kind: "boolean", prop: "json" },
    "--mode": { kind: "string", prop: "mode" },
    "--stale-after": { kind: "string", prop: "staleAfter" },
    "--force": { kind: "boolean", prop: "force" },
    "--harness": { kind: "string", prop: "harness" },
    "--agent": { kind: "string", prop: "agent" },
    "--reason": { kind: "string", prop: "reason" },
    "--dry-run": { kind: "boolean", prop: "dryRun" },
  },
  brief: {
    ...COMMON_READ_FLAGS,
  },
  tasks: {
    ...COMMON_READ_FLAGS,
    "--check-scope": { kind: "string", prop: "checkScope" },
    "--base": { kind: "string", prop: "base" },
  },
  init: {
    "--json": { kind: "boolean", prop: "json" },
    "--dry-run": { kind: "boolean", prop: "dryRun" },
    "--force": { kind: "boolean", prop: "force" },
    "--skills-dir": { kind: "string", prop: "skillsDir" },
    "--verify-cmd": { kind: "string", prop: "verifyCmd" },
    "--cli-pkg": { kind: "string", prop: "cliPkg" },
    "--no-ci": { kind: "boolean", prop: "noCi" },
    "--no-skills": { kind: "boolean", prop: "noSkills" },
    "--no-agents": { kind: "boolean", prop: "noAgents" },
  },
};

const CLI_PKG_SPECIFIER_REGEX =
  /^(?:@[a-zA-Z0-9][a-zA-Z0-9._-]*\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*(?:@[a-zA-Z0-9._+-]+)?$/;

export function normalizeSkillsDir(raw: string): string | null {
  if (raw.trim().length === 0 || /[\0\r\n]/.test(raw)) {
    return null;
  }
  const trimmed = raw.trim();
  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("\\") ||
    /^[a-zA-Z]:/.test(trimmed)
  ) {
    return null;
  }
  const slashNormalized = trimmed.replace(/\\/g, "/");
  const rawSegments = slashNormalized.split("/");
  const segments: string[] = [];
  for (const segment of rawSegments) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      return null;
    }
    segments.push(segment);
  }
  if (segments.length === 0) {
    return null;
  }
  return segments.join("/");
}

export function isValidCliPkgSpecifier(value: string): boolean {
  return CLI_PKG_SPECIFIER_REGEX.test(value);
}

export function isCommandName(value: string): value is CommandName {
  return (COMMAND_NAMES as readonly string[]).includes(value);
}

function error(message: string): ParseArgsResult {
  return { kind: "error", message };
}

function parseFlagValues(
  command: CommandName,
  rest: readonly string[],
): { ok: true; positionals: string[]; values: Record<string, boolean | string> } | { ok: false; message: string } {
  const specs = COMMAND_FLAGS[command];
  const values: Record<string, boolean | string> = {};
  const positionals: string[] = [];

  for (let i = 0; i < rest.length; i++) {
    const token = rest[i]!;
    if (token === "--") {
      positionals.push(...rest.slice(i + 1));
      break;
    }
    if (token.startsWith("--")) {
      let flagName = token;
      let inlineValue: string | undefined;
      const equalsIndex = token.indexOf("=");
      if (equalsIndex !== -1) {
        flagName = token.slice(0, equalsIndex);
        inlineValue = token.slice(equalsIndex + 1);
      }
      const spec = specs[flagName];
      if (spec === undefined) {
        return { ok: false, message: `Unknown flag '${flagName}' for 'sdo ${command}'` };
      }
      if (spec.kind === "boolean") {
        if (inlineValue !== undefined) {
          return { ok: false, message: `Flag '${flagName}' does not take a value` };
        }
        values[spec.prop] = true;
        continue;
      }
      let value = inlineValue;
      if (value === undefined) {
        const next = rest[i + 1];
        if (next === undefined || next.startsWith("--")) {
          return { ok: false, message: `Flag '${flagName}' requires a value` };
        }
        i += 1;
        value = next;
      }
      if (value.length === 0) {
        return { ok: false, message: `Flag '${flagName}' requires a non-empty value` };
      }
      values[spec.prop] = value;
    } else if (token.startsWith("-") && token !== "-") {
      return { ok: false, message: `Unknown flag '${token}' for 'sdo ${command}'` };
    } else {
      positionals.push(token);
    }
  }

  return { ok: true, positionals, values };
}

function validateOptionalChange(
  command: CommandName,
  positionals: readonly string[],
): { ok: true; change?: ChangeId } | { ok: false; message: string } {
  if (positionals.length > 1) {
    return {
      ok: false,
      message: `Unexpected argument '${positionals[1]!}' for 'sdo ${command}'`,
    };
  }
  const change = positionals[0];
  if (change === undefined) {
    return { ok: true };
  }
  if (!isValidChangeId(change)) {
    return { ok: false, message: `Invalid change id '${change}'` };
  }
  return { ok: true, change };
}

function requirePositionalChange(
  command: CommandName,
  positionals: readonly string[],
): { ok: true; change: ChangeId } | { ok: false; message: string } {
  if (positionals.length === 0) {
    return {
      ok: false,
      message: `Missing required <change> argument for 'sdo ${command}'`,
    };
  }
  if (positionals.length > 1) {
    return {
      ok: false,
      message: `Unexpected argument '${positionals[1]!}' for 'sdo ${command}'`,
    };
  }
  const change = positionals[0]!;
  if (!isValidChangeId(change)) {
    return { ok: false, message: `Invalid change id '${change}'` };
  }
  return { ok: true, change };
}

function expectNoPositionals(
  command: CommandName,
  positionals: readonly string[],
): { ok: true } | { ok: false; message: string } {
  if (positionals.length > 0) {
    return {
      ok: false,
      message: `Unexpected argument '${positionals[0]!}' for 'sdo ${command}'`,
    };
  }
  return { ok: true };
}

export function parseArgs(argv: readonly string[]): ParseArgsResult {
  if (argv.length === 0) {
    return error("Missing command. Run 'sdo --help' for usage.");
  }

  const first = argv[0]!;
  if (first === "--help" || first === "-h" || first === "help") {
    const second = argv[1];
    if (first === "help" && second !== undefined && isCommandName(second)) {
      return { kind: "help", command: second };
    }
    return { kind: "help" };
  }

  if (first === "--version" || first === "-v") {
    if (argv.length > 1) {
      return error(`Unexpected argument '${argv[1]!}' for 'sdo ${first}'`);
    }
    return { kind: "version" };
  }

  if (!isCommandName(first)) {
    if (first.startsWith("-")) {
      return error(`Unknown flag '${first}'. Run 'sdo --help' for usage.`);
    }
    return error(`Unknown command '${first}'. Run 'sdo --help' for usage.`);
  }

  const command = first;
  const rest = argv.slice(1);

  if (rest.includes("--help") || rest.includes("-h")) {
    return { kind: "help", command };
  }

  const parsed = parseFlagValues(command, rest);
  if (!parsed.ok) {
    return error(parsed.message);
  }
  const { positionals, values } = parsed;
  const json = values["json"] === true;
  const offline = values["offline"] === true;

  switch (command) {
    case "graph": {
      const positionalCheck = expectNoPositionals(command, positionals);
      if (!positionalCheck.ok) {
        return error(positionalCheck.message);
      }
      const mermaid = values["mermaid"] === true;
      if (mermaid && json) {
        return error("Flags '--mermaid' and '--json' cannot be combined for 'sdo graph'");
      }
      return {
        kind: "command",
        command: { command: "graph", json, mermaid, offline },
      };
    }
    case "status": {
      const positionalCheck = expectNoPositionals(command, positionals);
      if (!positionalCheck.ok) {
        return error(positionalCheck.message);
      }
      let staleAfterMs = DEFAULT_STALE_AFTER_MS;
      const rawDuration = values["staleAfter"];
      if (typeof rawDuration === "string") {
        const parsedDuration = parseDurationMs(rawDuration);
        if (parsedDuration === null) {
          return error(
            `Invalid --stale-after duration '${rawDuration}' (expected e.g. 30m, 12h, 24h, 7d)`,
          );
        }
        staleAfterMs = parsedDuration;
      }
      const portfolio = values["portfolio"];
      return {
        kind: "command",
        command: {
          command: "status",
          json,
          offline,
          staleAfterMs,
          ...(typeof portfolio === "string" ? { portfolio } : {}),
        },
      };
    }
    case "ready": {
      const positionalCheck = expectNoPositionals(command, positionals);
      if (!positionalCheck.ok) {
        return error(positionalCheck.message);
      }
      return {
        kind: "command",
        command: {
          command: "ready",
          json,
          offline,
          includeStale: values["includeStale"] === true,
        },
      };
    }
    case "conflicts": {
      const changeCheck = validateOptionalChange(command, positionals);
      if (!changeCheck.ok) {
        return error(changeCheck.message);
      }
      return {
        kind: "command",
        command: {
          command: "conflicts",
          json,
          offline,
          ...(changeCheck.change !== undefined ? { change: changeCheck.change } : {}),
        },
      };
    }
    case "check": {
      const changeCheck = validateOptionalChange(command, positionals);
      if (!changeCheck.ok) {
        return error(changeCheck.message);
      }
      return {
        kind: "command",
        command: {
          command: "check",
          json,
          offline,
          ci: values["ci"] === true,
          ...(changeCheck.change !== undefined ? { change: changeCheck.change } : {}),
        },
      };
    }
    case "claim": {
      const changeCheck = requirePositionalChange(command, positionals);
      if (!changeCheck.ok) {
        return error(changeCheck.message);
      }
      const harness = values["harness"];
      const agent = values["agent"];
      return {
        kind: "command",
        command: {
          command: "claim",
          json,
          change: changeCheck.change,
          dryRun: values["dryRun"] === true,
          ...(typeof harness === "string" ? { harness } : {}),
          ...(typeof agent === "string" ? { agent } : {}),
        },
      };
    }
    case "takeover": {
      const changeCheck = requirePositionalChange(command, positionals);
      if (!changeCheck.ok) {
        return error(changeCheck.message);
      }
      let mode: TakeoverMode | undefined;
      const rawMode = values["mode"];
      if (typeof rawMode === "string") {
        if (rawMode !== "resume" && rawMode !== "reset") {
          return error(
            `Invalid --mode '${rawMode}' for 'sdo takeover' (expected 'resume' or 'reset')`,
          );
        }
        mode = rawMode;
      }
      let staleAfterMs = DEFAULT_STALE_AFTER_MS;
      const rawDuration = values["staleAfter"];
      if (typeof rawDuration === "string") {
        const parsedDuration = parseDurationMs(rawDuration);
        if (parsedDuration === null) {
          return error(
            `Invalid --stale-after duration '${rawDuration}' (expected e.g. 30m, 12h, 24h, 7d)`,
          );
        }
        staleAfterMs = parsedDuration;
      }
      const harness = values["harness"];
      const agent = values["agent"];
      const reason = values["reason"];
      return {
        kind: "command",
        command: {
          command: "takeover",
          json,
          change: changeCheck.change,
          ...(mode !== undefined ? { mode } : {}),
          staleAfterMs,
          force: values["force"] === true,
          dryRun: values["dryRun"] === true,
          ...(typeof harness === "string" ? { harness } : {}),
          ...(typeof agent === "string" ? { agent } : {}),
          ...(typeof reason === "string" ? { reason } : {}),
        },
      };
    }
    case "brief": {
      const changeCheck = requirePositionalChange(command, positionals);
      if (!changeCheck.ok) {
        return error(changeCheck.message);
      }
      return {
        kind: "command",
        command: {
          command: "brief",
          json,
          offline,
          change: changeCheck.change,
        },
      };
    }
    case "tasks": {
      const changeCheck = requirePositionalChange(command, positionals);
      if (!changeCheck.ok) {
        return error(changeCheck.message);
      }
      const checkScope = values["checkScope"];
      const base = values["base"];
      if (typeof base === "string" && typeof checkScope !== "string") {
        return error(
          "Flag '--base' requires '--check-scope' for 'sdo tasks'",
        );
      }
      return {
        kind: "command",
        command: {
          command: "tasks",
          json,
          offline,
          change: changeCheck.change,
          ...(typeof checkScope === "string" ? { checkScope } : {}),
          ...(typeof base === "string" ? { base } : {}),
        },
      };
    }
    case "init": {
      const positionalCheck = expectNoPositionals(command, positionals);
      if (!positionalCheck.ok) {
        return error(positionalCheck.message);
      }
      let skillsDir = "skills";
      const rawSkillsDir = values["skillsDir"];
      if (typeof rawSkillsDir === "string") {
        const normalized = normalizeSkillsDir(rawSkillsDir);
        if (normalized === null) {
          return error(
            `Invalid --skills-dir '${rawSkillsDir}' (must be a relative path within the repository without '..' segments)`,
          );
        }
        skillsDir = normalized;
      }
      let verifyCmd: string | undefined;
      const rawVerifyCmd = values["verifyCmd"];
      if (typeof rawVerifyCmd === "string") {
        const trimmed = rawVerifyCmd.trim();
        if (trimmed.length === 0 || /[\0\r\n]/.test(trimmed)) {
          return error(
            "Invalid --verify-cmd (must be a non-empty single-line command)",
          );
        }
        verifyCmd = trimmed;
      }
      let cliPkg: string | undefined;
      const rawCliPkg = values["cliPkg"];
      if (typeof rawCliPkg === "string") {
        if (!isValidCliPkgSpecifier(rawCliPkg)) {
          return error(
            `Invalid --cli-pkg '${rawCliPkg}' (must be a valid npm package specifier without whitespace or shell metacharacters)`,
          );
        }
        cliPkg = rawCliPkg;
      }
      return {
        kind: "command",
        command: {
          command: "init",
          json,
          dryRun: values["dryRun"] === true,
          force: values["force"] === true,
          skillsDir,
          ...(verifyCmd !== undefined ? { verifyCmd } : {}),
          ...(cliPkg !== undefined ? { cliPkg } : {}),
          noCi: values["noCi"] === true,
          noSkills: values["noSkills"] === true,
          noAgents: values["noAgents"] === true,
        },
      };
    }
  }
}

const TOP_LEVEL_HELP = `sdo — Spec-Driven Orchestration CLI

Usage:
  sdo <command> [options]

Commands:
  graph      Resolve the multi-source dependency DAG and topological waves
  status     Show derived portfolio lifecycle state, leases, checks, and blockers
  ready      List safely claimable changes (plus stale leases with --include-stale)
  conflicts  Report structural overlaps and contract drift
  check      Run the composite pre-PR and CI verification gate
  claim      Atomically acquire a change lease and open a Draft PR
  takeover   Reclaim a stale or orphaned change lease via CAS handoff (resume|reset)
  brief      Print a deterministic, harness-agnostic handoff brief for a change
  tasks      Plan intra-PR task waves and verify task scope against git diffs
  init       Non-destructively bootstrap SDO schema, config, skills, CI, and AGENTS.md

Options:
  --help, -h     Show this help message
  --version, -v  Show CLI version

Run 'sdo <command> --help' for command-specific usage.
`;

const COMMAND_HELP: Readonly<Record<CommandName, string>> = {
  graph: `Usage: sdo graph [--mermaid] [--json] [--offline]

Resolve the multi-source dependency DAG across main and open Spec PRs.
Exits 1 when the graph has error-severity diagnostics.
`,
  status: `Usage: sdo status [--portfolio <tag>] [--stale-after <duration>] [--json] [--offline]

Show derived portfolio lifecycle state, lease owners/health, CI checks, and blockers.
--stale-after accepts durations like 30m, 12h, 24h, 7d (default: 24h).
`,
  ready: `Usage: sdo ready [--include-stale] [--json] [--offline]

List changes in ready_to_claim state, annotated with in-flight conflict warnings.
With --include-stale, also include changes with stale leases.
Returns an empty claimable list when offline.
`,
  conflicts: `Usage: sdo conflicts [change] [--json] [--offline]

Report structural overlaps and contract drift across main, open Spec PRs, and open Impl PRs.
Exits 1 when error-severity findings exist.
`,
  check: `Usage: sdo check [change] [--ci] [--json] [--offline]

Run the composite verification gate: DAG validation, openspec validate --all --strict --json,
conflict/drift checks, and non-draft contract reconciliation gating.
Exits 1 when any gate fails.
`,
  claim: `Usage: sdo claim <change> [--harness <name>] [--agent <id>] [--dry-run] [--json]

Atomically acquire the sdo/impl/<change> lease branch and open a Draft PR with an
sdo:v1 metadata trailer. Exits 1 when offline, not ready, or already claimed.
`,
  takeover: `Usage: sdo takeover <change> [--mode resume|reset] [--stale-after <duration>] [--force] [--harness <name>] [--agent <id>] [--reason <text>] [--dry-run] [--json]

Operator-gated CAS handoff for reclaiming stale or orphaned sdo/impl/<change> leases.
--mode resume (default for stale PRs): pushes a handoff commit via CAS and updates the PR trailer.
--mode reset (default for orphaned refs): CAS-deletes the remote ref first, closes any stale PR, and re-claims off origin/main.
Refuses active leases unless --force is explicitly passed.
`,
  brief: `Usage: sdo brief <change> [--json] [--offline]

Print a deterministic handoff brief with goal, artifact paths, upstream Interface Contracts,
shared surfaces, active warnings, and the repository verify command.
`,
  tasks: `Usage: sdo tasks <change> [--check-scope <task-id>] [--base <ref>] [--json] [--offline]

Compute deterministic intra-PR execution waves from openspec/changes/<change>/tasks.md.
With --check-scope <task-id>, verify git changed/untracked files (relative to --base,
default HEAD) against that task's declared owns globs.
Exits 1 when task metadata/waves are invalid or scope violations exist.
`,
  init: `Usage: sdo init [--skills-dir <dir>] [--verify-cmd <cmd>] [--cli-pkg <pkg>] [--no-ci] [--no-skills] [--no-agents] [--force] [--dry-run] [--json]

Non-destructively bootstrap an existing Git repository with the SDO OpenSpec schema,
openspec/config.yaml, SDO agent skills, .github/workflows/sdo-check.yml, and AGENTS.md.
Exits 1 if the target directory is not inside a Git repository.
`,
};

export function getHelpText(command?: CommandName): string {
  return command !== undefined ? COMMAND_HELP[command] : TOP_LEVEL_HELP;
}
