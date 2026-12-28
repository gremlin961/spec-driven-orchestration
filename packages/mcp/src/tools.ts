import { z } from "zod";
import { runCli, type CliDependencies } from "@gremlin961/sdo-cli";

export type SdoMcpToolName =
  | "sdo_graph"
  | "sdo_status"
  | "sdo_ready"
  | "sdo_conflicts"
  | "sdo_check"
  | "sdo_brief"
  | "sdo_tasks"
  | "sdo_claim"
  | "sdo_takeover"
  | "sdo_init";

export interface McpToolDefinition {
  name: SdoMcpToolName;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolCallResult {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: unknown;
  isError?: boolean;
}

export interface SdoToolExecutionOptions {
  defaultCwd?: string;
  cliDeps?: Omit<CliDependencies, "stdout" | "stderr" | "cwd">;
}

const CHANGE_ID_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const cwdSchema = z.string().min(1).optional();
const changeIdSchema = z
  .string()
  .regex(
    CHANGE_ID_REGEX,
    "Change id must be lowercase kebab-case (e.g., 'sdo-mcp-server')",
  );
const offlineSchema = z.boolean().optional();

const graphArgsSchema = z
  .object({
    cwd: cwdSchema,
    mermaid: z.boolean().optional(),
    offline: offlineSchema,
  })
  .strict();

const statusArgsSchema = z
  .object({
    cwd: cwdSchema,
    portfolio: z.string().min(1).optional(),
    staleAfter: z.string().min(1).optional(),
    offline: offlineSchema,
  })
  .strict();

const readyArgsSchema = z
  .object({
    cwd: cwdSchema,
    includeStale: z.boolean().optional(),
    offline: offlineSchema,
  })
  .strict();

const conflictsArgsSchema = z
  .object({
    cwd: cwdSchema,
    change: changeIdSchema.optional(),
    offline: offlineSchema,
  })
  .strict();

const checkArgsSchema = z
  .object({
    cwd: cwdSchema,
    change: changeIdSchema.optional(),
    ci: z.boolean().optional(),
    offline: offlineSchema,
  })
  .strict();

const briefArgsSchema = z
  .object({
    cwd: cwdSchema,
    change: changeIdSchema,
    offline: offlineSchema,
  })
  .strict();

const tasksArgsSchema = z
  .object({
    cwd: cwdSchema,
    change: changeIdSchema,
    checkScope: z.string().min(1).optional(),
    base: z.string().min(1).optional(),
    offline: offlineSchema,
  })
  .strict()
  .refine(
    (value) => value.base === undefined || value.checkScope !== undefined,
    { message: "'base' requires 'checkScope' to be specified", path: ["base"] },
  );

const claimArgsSchema = z
  .object({
    cwd: cwdSchema,
    change: changeIdSchema,
    harness: z.string().min(1).optional(),
    agent: z.string().min(1).optional(),
    dryRun: z.boolean().default(true),
  })
  .strict();

const takeoverArgsSchema = z
  .object({
    cwd: cwdSchema,
    change: changeIdSchema,
    mode: z.enum(["resume", "reset"]).optional(),
    staleAfter: z.string().min(1).optional(),
    force: z.boolean().optional(),
    harness: z.string().min(1).optional(),
    agent: z.string().min(1).optional(),
    reason: z.string().min(1).optional(),
    dryRun: z.boolean().default(true),
  })
  .strict();

const initArgsSchema = z
  .object({
    cwd: cwdSchema,
    skillsDir: z.string().min(1).optional(),
    verifyCmd: z.string().min(1).optional(),
    cliPkg: z.string().min(1).optional(),
    noCi: z.boolean().optional(),
    noSkills: z.boolean().optional(),
    noAgents: z.boolean().optional(),
    force: z.boolean().optional(),
    dryRun: z.boolean().default(true),
  })
  .strict();

const CWD_SCHEMA = {
  type: "string",
  minLength: 1,
  description:
    "Repository working directory to inspect. Defaults to the server process cwd.",
} as const;

const OFFLINE_SCHEMA = {
  type: "boolean",
  description:
    "Force offline GitOnlyAdapter mode so no GitHub/gh calls are made.",
} as const;

export const SDO_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "sdo_graph",
    description:
      "Resolve the multi-source SDO dependency DAG into topological waves (or Mermaid via mermaid: true). Mirrors `sdo graph --json`.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        cwd: CWD_SCHEMA,
        mermaid: {
          type: "boolean",
          description:
            "When true, return Mermaid flowchart output via `--mermaid` instead of JSON.",
        },
        offline: OFFLINE_SCHEMA,
      },
    },
  },
  {
    name: "sdo_status",
    description:
      "Show derived SDO portfolio lifecycle state, leases, CI checks, and blockers with optional portfolio and staleness filters. Mirrors `sdo status --json`.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        cwd: CWD_SCHEMA,
        portfolio: {
          type: "string",
          minLength: 1,
          description: "Only include changes with this coordination portfolio tag.",
        },
        staleAfter: {
          type: "string",
          minLength: 1,
          description:
            "Staleness threshold duration such as 30m, 12h, 24h, or 7d (default 24h).",
        },
        offline: OFFLINE_SCHEMA,
      },
    },
  },
  {
    name: "sdo_ready",
    description:
      "List safely claimable changes, annotated with conflict warnings. Offline calls never fabricate ready_to_claim status. Mirrors `sdo ready --json`.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        cwd: CWD_SCHEMA,
        includeStale: {
          type: "boolean",
          description: "Also include changes surfaced with stale leases.",
        },
        offline: OFFLINE_SCHEMA,
      },
    },
  },
  {
    name: "sdo_conflicts",
    description:
      "Report structural delta-spec overlap, shared-surface overlap, and contract-drift findings. Returns isError: true when error-severity findings exist. Mirrors `sdo conflicts --json`.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        cwd: CWD_SCHEMA,
        change: {
          type: "string",
          pattern: CHANGE_ID_REGEX.source,
          description: "Optional change id to scope findings to.",
        },
        offline: OFFLINE_SCHEMA,
      },
    },
  },
  {
    name: "sdo_check",
    description:
      "Run the composite verification gate (DAG validation, OpenSpec validation, conflicts, and contract reconcile gate). Returns isError: true when any gate fails. Mirrors `sdo check --json`.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        cwd: CWD_SCHEMA,
        change: {
          type: "string",
          pattern: CHANGE_ID_REGEX.source,
          description: "Optional change id to scope the gate to.",
        },
        ci: {
          type: "boolean",
          description: "Annotate the check as a CI invocation (`--ci`).",
        },
        offline: OFFLINE_SCHEMA,
      },
    },
  },
  {
    name: "sdo_brief",
    description:
      "Return a deterministic handoff brief for a change: goal, artifact paths, upstream Interface Contracts, shared surfaces, warnings, and verify command. Mirrors `sdo brief <change> --json`.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["change"],
      properties: {
        cwd: CWD_SCHEMA,
        change: {
          type: "string",
          pattern: CHANGE_ID_REGEX.source,
          description: "Active or open-Spec-PR change id to describe.",
        },
        offline: OFFLINE_SCHEMA,
      },
    },
  },
  {
    name: "sdo_tasks",
    description:
      "Resolve deterministic intra-PR task waves from tasks.md annotations, or with checkScope verify that changed files stay within the task's owns globs. Returns isError: true when wave validation or scope verification fails. Mirrors `sdo tasks <change> [--check-scope <task-id>] [--base <ref>] --json`.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["change"],
      properties: {
        cwd: CWD_SCHEMA,
        change: {
          type: "string",
          pattern: CHANGE_ID_REGEX.source,
          description: "Change id whose tasks.md is inspected.",
        },
        checkScope: {
          type: "string",
          minLength: 1,
          description:
            "Task id to verify changed files against via `--check-scope <task-id>`.",
        },
        base: {
          type: "string",
          minLength: 1,
          description:
            "Base Git ref for scope diffing (`--base <ref>`). Valid only when checkScope is specified.",
        },
        offline: OFFLINE_SCHEMA,
      },
    },
  },
  {
    name: "sdo_claim",
    description:
      "Validate or acquire an atomic sdo/impl/<change> lease branch and open a Draft PR. SAFE BY DEFAULT: dryRun defaults to true so only eligibility is checked; you must pass dryRun: false explicitly to push a remote lease branch and create a Draft PR.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["change"],
      properties: {
        cwd: CWD_SCHEMA,
        change: {
          type: "string",
          pattern: CHANGE_ID_REGEX.source,
          description: "Change id to claim or dry-run validate.",
        },
        harness: {
          type: "string",
          minLength: 1,
          description: "Harness name recorded in the sdo:v1 PR trailer.",
        },
        agent: {
          type: "string",
          minLength: 1,
          description: "Agent id recorded as agent_id in the sdo:v1 PR trailer.",
        },
        dryRun: {
          type: "boolean",
          default: true,
          description:
            "Defaults to true (validation only, zero mutations). Set to false to perform the live atomic lease push and Draft PR creation.",
        },
      },
    },
  },
  {
    name: "sdo_takeover",
    description:
      "Validate or perform an operator-gated CAS handoff for a stale or orphaned sdo/impl/<change> lease (`resume` in place or `reset` off origin/main). SAFE BY DEFAULT: dryRun defaults to true so zero mutations occur unless dryRun: false is passed explicitly.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["change"],
      properties: {
        cwd: CWD_SCHEMA,
        change: {
          type: "string",
          pattern: CHANGE_ID_REGEX.source,
          description: "Change id whose stale or orphaned lease is being taken over.",
        },
        mode: {
          type: "string",
          enum: ["resume", "reset"],
          description:
            "Takeover mode: 'resume' (default for stale PRs) hands off in place via CAS push; 'reset' (default for orphaned refs) CAS-deletes the remote ref, closes any stale PR, and re-claims off origin/main.",
        },
        staleAfter: {
          type: "string",
          minLength: 1,
          description:
            "Staleness threshold duration such as 30m, 12h, 24h, or 7d (default 24h).",
        },
        force: {
          type: "boolean",
          description:
            "Explicitly authorize taking over an active (non-stale) lease. Defaults to false.",
        },
        harness: {
          type: "string",
          minLength: 1,
          description: "Harness name recorded in the sdo:v1 PR trailer.",
        },
        agent: {
          type: "string",
          minLength: 1,
          description: "Agent id recorded as agent_id in the sdo:v1 PR trailer.",
        },
        reason: {
          type: "string",
          minLength: 1,
          description: "Optional human-readable handoff reason recorded in the PR audit comment.",
        },
        dryRun: {
          type: "boolean",
          default: true,
          description:
            "Defaults to true (validation only, zero mutations). Set to false only with explicit operator authorization to perform live CAS takeover.",
        },
      },
    },
  },
  {
    name: "sdo_init",
    description:
      "Non-destructively preview or bootstrap an existing Git repository with SDO schema, openspec/config.yaml, SDO agent skills, .github/workflows/sdo-check.yml, and AGENTS.md. SAFE BY DEFAULT: dryRun defaults to true so zero filesystem mutations occur unless dryRun: false is passed explicitly. Mirrors `sdo init --json`.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        cwd: CWD_SCHEMA,
        skillsDir: {
          type: "string",
          minLength: 1,
          description:
            "Relative path within the repository root for installing SDO skills (default: 'skills').",
        },
        verifyCmd: {
          type: "string",
          minLength: 1,
          description:
            "Repository verification command written to CI and AGENTS.md. Auto-detected from package.json if omitted.",
        },
        cliPkg: {
          type: "string",
          minLength: 1,
          description:
            "npm package specifier used for `npx --yes <cliPkg>` in generated CI workflows. Defaults at runtime to @sdo/cli's package.json name.",
        },
        noCi: {
          type: "boolean",
          description: "Skip generating .github/workflows/sdo-check.yml.",
        },
        noSkills: {
          type: "boolean",
          description: "Skip copying SDO agent skills.",
        },
        noAgents: {
          type: "boolean",
          description: "Skip creating or updating AGENTS.md.",
        },
        force: {
          type: "boolean",
          description:
            "Overwrite differing pre-existing unmanaged files instead of skipping them.",
        },
        dryRun: {
          type: "boolean",
          default: true,
          description:
            "Defaults to true (preview only, zero filesystem writes). Set to false explicitly to write scaffolded files.",
        },
      },
    },
  },
];

function validationErrorResult(
  toolName: SdoMcpToolName,
  error: z.ZodError,
): McpToolCallResult {
  const payload = {
    ok: false,
    tool: toolName,
    error: `Invalid arguments for tool '${toolName}'`,
    issues: error.issues.map((issue) => ({
      path: issue.path.join("."),
      code: issue.code,
      message: issue.message,
    })),
  };
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    isError: true,
  };
}

function validateArgs<TSchema extends z.ZodTypeAny>(
  toolName: SdoMcpToolName,
  schema: TSchema,
  rawArgs: Record<string, unknown> | undefined,
):
  | { ok: true; data: z.infer<TSchema> }
  | { ok: false; result: McpToolCallResult } {
  const parsed = schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return { ok: false, result: validationErrorResult(toolName, parsed.error) };
  }
  return { ok: true, data: parsed.data as z.infer<TSchema> };
}

function errorResult(payload: {
  ok: false;
  error: string;
  [key: string]: unknown;
}): McpToolCallResult {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    isError: true,
  };
}

function buildToolResult(
  stdout: string,
  stderr: string,
  exitCode: number,
): McpToolCallResult {
  const isError = exitCode !== 0;
  const trimmedOut = stdout.trim();
  const trimmedErr = stderr.trim();

  if (trimmedOut.length > 0) {
    try {
      const parsed: unknown = JSON.parse(trimmedOut);
      return {
        content: [
          { type: "text", text: JSON.stringify(parsed, null, 2) },
        ],
        structuredContent: parsed,
        ...(isError ? { isError: true } : {}),
      };
    } catch {
      // Non-JSON success output such as `sdo graph --mermaid`.
      const payload = { output: trimmedOut };
      return {
        content: [{ type: "text", text: trimmedOut }],
        structuredContent: payload,
        ...(isError ? { isError: true } : {}),
      };
    }
  }

  return errorResult({
    ok: false,
    exitCode,
    error: trimmedErr.length > 0 ? trimmedErr : `sdo exited with code ${exitCode}`,
  });
}

async function runToolCli(
  argv: readonly string[],
  requestedCwd: string | undefined,
  options: SdoToolExecutionOptions,
): Promise<McpToolCallResult> {
  const cwd = requestedCwd ?? options.defaultCwd;
  let stdout = "";
  let stderr = "";
  const deps: CliDependencies = {
    ...(options.cliDeps ?? {}),
    ...(cwd !== undefined ? { cwd } : {}),
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  };

  let exitCode: number;
  try {
    exitCode = await runCli(argv, deps);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return errorResult({
      ok: false,
      error: `Failed to execute sdo ${argv[0] ?? "command"}: ${message}`,
    });
  }
  return buildToolResult(stdout, stderr, exitCode);
}

export async function executeSdoMcpTool(
  name: SdoMcpToolName,
  rawArgs: Record<string, unknown> | undefined,
  options: SdoToolExecutionOptions = {},
): Promise<McpToolCallResult> {
  switch (name) {
    case "sdo_graph": {
      const validated = validateArgs(name, graphArgsSchema, rawArgs);
      if (!validated.ok) return validated.result;
      const args = validated.data;
      const argv = ["graph", args.mermaid === true ? "--mermaid" : "--json"];
      if (args.offline === true) argv.push("--offline");
      return runToolCli(argv, args.cwd, options);
    }
    case "sdo_status": {
      const validated = validateArgs(name, statusArgsSchema, rawArgs);
      if (!validated.ok) return validated.result;
      const args = validated.data;
      const argv = ["status", "--json"];
      if (args.portfolio !== undefined) {
        argv.push("--portfolio", args.portfolio);
      }
      if (args.staleAfter !== undefined) {
        argv.push("--stale-after", args.staleAfter);
      }
      if (args.offline === true) argv.push("--offline");
      return runToolCli(argv, args.cwd, options);
    }
    case "sdo_ready": {
      const validated = validateArgs(name, readyArgsSchema, rawArgs);
      if (!validated.ok) return validated.result;
      const args = validated.data;
      const argv = ["ready", "--json"];
      if (args.includeStale === true) argv.push("--include-stale");
      if (args.offline === true) argv.push("--offline");
      return runToolCli(argv, args.cwd, options);
    }
    case "sdo_conflicts": {
      const validated = validateArgs(name, conflictsArgsSchema, rawArgs);
      if (!validated.ok) return validated.result;
      const args = validated.data;
      const argv = ["conflicts"];
      if (args.change !== undefined) argv.push(args.change);
      argv.push("--json");
      if (args.offline === true) argv.push("--offline");
      return runToolCli(argv, args.cwd, options);
    }
    case "sdo_check": {
      const validated = validateArgs(name, checkArgsSchema, rawArgs);
      if (!validated.ok) return validated.result;
      const args = validated.data;
      const argv = ["check"];
      if (args.change !== undefined) argv.push(args.change);
      if (args.ci === true) argv.push("--ci");
      argv.push("--json");
      if (args.offline === true) argv.push("--offline");
      return runToolCli(argv, args.cwd, options);
    }
    case "sdo_brief": {
      const validated = validateArgs(name, briefArgsSchema, rawArgs);
      if (!validated.ok) return validated.result;
      const args = validated.data;
      const argv = ["brief", args.change, "--json"];
      if (args.offline === true) argv.push("--offline");
      return runToolCli(argv, args.cwd, options);
    }
    case "sdo_tasks": {
      const validated = validateArgs(name, tasksArgsSchema, rawArgs);
      if (!validated.ok) return validated.result;
      const args = validated.data;
      const argv = [
        "tasks",
        args.change,
        "--json",
        ...(args.checkScope !== undefined
          ? ["--check-scope", args.checkScope]
          : []),
        ...(args.base !== undefined ? ["--base", args.base] : []),
        ...(args.offline === true ? ["--offline"] : []),
      ];
      return runToolCli(argv, args.cwd, options);
    }
    case "sdo_claim": {
      const validated = validateArgs(name, claimArgsSchema, rawArgs);
      if (!validated.ok) return validated.result;
      const args = validated.data;
      const argv = ["claim", args.change, "--json"];
      if (args.harness !== undefined) {
        argv.push("--harness", args.harness);
      }
      if (args.agent !== undefined) {
        argv.push("--agent", args.agent);
      }
      if (args.dryRun) argv.push("--dry-run");
      return runToolCli(argv, args.cwd, options);
    }
    case "sdo_takeover": {
      const validated = validateArgs(name, takeoverArgsSchema, rawArgs);
      if (!validated.ok) return validated.result;
      const args = validated.data;
      const argv = ["takeover", args.change, "--json"];
      if (args.mode !== undefined) {
        argv.push("--mode", args.mode);
      }
      if (args.staleAfter !== undefined) {
        argv.push("--stale-after", args.staleAfter);
      }
      if (args.force === true) {
        argv.push("--force");
      }
      if (args.harness !== undefined) {
        argv.push("--harness", args.harness);
      }
      if (args.agent !== undefined) {
        argv.push("--agent", args.agent);
      }
      if (args.reason !== undefined) {
        argv.push("--reason", args.reason);
      }
      if (args.dryRun) argv.push("--dry-run");
      return runToolCli(argv, args.cwd, options);
    }
    case "sdo_init": {
      const validated = validateArgs(name, initArgsSchema, rawArgs);
      if (!validated.ok) return validated.result;
      const args = validated.data;
      const argv = ["init", "--json"];
      if (args.skillsDir !== undefined) {
        argv.push("--skills-dir", args.skillsDir);
      }
      if (args.verifyCmd !== undefined) {
        argv.push("--verify-cmd", args.verifyCmd);
      }
      if (args.cliPkg !== undefined) {
        argv.push("--cli-pkg", args.cliPkg);
      }
      if (args.noCi === true) {
        argv.push("--no-ci");
      }
      if (args.noSkills === true) {
        argv.push("--no-skills");
      }
      if (args.noAgents === true) {
        argv.push("--no-agents");
      }
      if (args.force === true) {
        argv.push("--force");
      }
      if (args.dryRun) {
        argv.push("--dry-run");
      }
      return runToolCli(argv, args.cwd, options);
    }
  }
}
