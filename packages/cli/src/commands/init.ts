import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { InitCommand } from "../args.js";
import type { CommandContext } from "../context.js";
import type { InitAction, InitPayload } from "../index.js";
import { writeJson } from "./shared.js";

export const SDO_AGENTS_START = "<!-- sdo:agents:start -->";
export const SDO_AGENTS_END = "<!-- sdo:agents:end -->";

const ASSETS_ROOT = fileURLToPath(new URL("../../assets/", import.meta.url));
const CLI_PACKAGE_JSON_PATH = fileURLToPath(
  new URL("../../package.json", import.meta.url),
);

const DEFAULT_OPENSPEC_CONFIG = `schema: sdo

rules:
  proposal:
    - Keep proposals concise and explicitly state Non-Goals.
    - Call out cross-change dependencies (hard vs. contract) and shared surfaces.
  design:
    - Include an explicit "## Interface Contracts" section whenever exposing seams consumed by other changes.
  tasks:
    - Every task checkbox must include how to verify completion.
`;

type PackageManager = "pnpm" | "yarn" | "npm" | "bun";

interface DetectedProjectInfo {
  hasPackageJson: boolean;
  packageManager: PackageManager;
  lockfilePm: PackageManager | null;
  verifyCmd: string;
  verifyCmdAutoDetected: boolean;
  warnings: string[];
}

export function resolveDefaultCliPkg(
  packageJsonPath: string = CLI_PACKAGE_JSON_PATH,
): string {
  try {
    const raw = readFileSync(packageJsonPath, "utf8");
    const parsed = JSON.parse(raw) as { name?: unknown };
    if (typeof parsed.name === "string" && parsed.name.trim().length > 0) {
      return parsed.name.trim();
    }
  } catch {
    // Fallback below when package.json cannot be read.
  }
  return "@gremlin961/sdo-cli";
}

function collectRelativeFiles(rootDir: string): string[] {
  const files: string[] = [];
  const walk = (currentDir: string, prefix: string): void => {
    const entries = readdirSync(currentDir, { withFileTypes: true }).sort(
      (a, b) => a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const rel = prefix.length > 0 ? `${prefix}/${entry.name}` : entry.name;
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, rel);
      } else if (entry.isFile()) {
        files.push(rel);
      }
    }
  };
  walk(rootDir, "");
  return files;
}

function detectLockfilePackageManager(repoRoot: string): PackageManager | null {
  if (existsSync(join(repoRoot, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(repoRoot, "yarn.lock"))) return "yarn";
  if (
    existsSync(join(repoRoot, "bun.lock")) ||
    existsSync(join(repoRoot, "bun.lockb"))
  ) {
    return "bun";
  }
  if (existsSync(join(repoRoot, "package-lock.json"))) return "npm";
  return null;
}

function detectPackageManagerFromField(
  packageManagerField: unknown,
): PackageManager | null {
  if (typeof packageManagerField !== "string") {
    return null;
  }
  const trimmed = packageManagerField.trim().toLowerCase();
  if (trimmed.startsWith("pnpm@") || trimmed === "pnpm") return "pnpm";
  if (trimmed.startsWith("yarn@") || trimmed === "yarn") return "yarn";
  if (trimmed.startsWith("bun@") || trimmed === "bun") return "bun";
  if (trimmed.startsWith("npm@") || trimmed === "npm") return "npm";
  return null;
}

function formatScriptCommand(
  pm: PackageManager,
  script: "verify" | "test",
): string {
  if (script === "verify") {
    switch (pm) {
      case "pnpm":
        return "pnpm verify";
      case "yarn":
        return "yarn verify";
      case "npm":
        return "npm run verify";
      case "bun":
        return "bun run verify";
    }
  }
  switch (pm) {
    case "pnpm":
      return "pnpm test";
    case "yarn":
      return "yarn test";
    case "npm":
      return "npm test";
    case "bun":
      return "bun test";
  }
}

function detectProjectInfo(
  repoRoot: string,
  explicitVerifyCmd: string | undefined,
): DetectedProjectInfo {
  const warnings: string[] = [];
  const pkgPath = join(repoRoot, "package.json");
  const hasPackageJson = existsSync(pkgPath);
  const lockfilePm = detectLockfilePackageManager(repoRoot);

  let parsedPkg: {
    packageManager?: unknown;
    scripts?: Record<string, unknown>;
  } | null = null;
  if (hasPackageJson) {
    try {
      const raw = readFileSync(pkgPath, "utf8");
      const json: unknown = JSON.parse(raw);
      if (json !== null && typeof json === "object" && !Array.isArray(json)) {
        parsedPkg = json as {
          packageManager?: unknown;
          scripts?: Record<string, unknown>;
        };
      }
    } catch {
      warnings.push(
        "Unable to parse package.json; falling back to default package manager detection.",
      );
    }
  }

  const fieldPm = detectPackageManagerFromField(parsedPkg?.packageManager);
  const packageManager: PackageManager = fieldPm ?? lockfilePm ?? "pnpm";

  if (explicitVerifyCmd !== undefined) {
    return {
      hasPackageJson,
      packageManager,
      lockfilePm,
      verifyCmd: explicitVerifyCmd,
      verifyCmdAutoDetected: false,
      warnings,
    };
  }

  const scripts = parsedPkg?.scripts;
  if (
    scripts !== undefined &&
    typeof scripts["verify"] === "string" &&
    scripts["verify"].trim().length > 0
  ) {
    return {
      hasPackageJson,
      packageManager,
      lockfilePm,
      verifyCmd: formatScriptCommand(packageManager, "verify"),
      verifyCmdAutoDetected: true,
      warnings,
    };
  }

  if (
    scripts !== undefined &&
    typeof scripts["test"] === "string" &&
    scripts["test"].trim().length > 0
  ) {
    return {
      hasPackageJson,
      packageManager,
      lockfilePm,
      verifyCmd: formatScriptCommand(packageManager, "test"),
      verifyCmdAutoDetected: true,
      warnings,
    };
  }

  warnings.push(
    "No 'verify' or 'test' script detected in package.json; defaulting verify command to 'pnpm verify'. Pass --verify-cmd <cmd> or edit .github/workflows/sdo-check.yml to customize.",
  );
  return {
    hasPackageJson,
    packageManager,
    lockfilePm,
    verifyCmd: "pnpm verify",
    verifyCmdAutoDetected: false,
    warnings,
  };
}

function formatYamlScalar(value: string): string {
  if (
    value.length > 0 &&
    /^[A-Za-z0-9./_-](?:[A-Za-z0-9 ./_=-]*[A-Za-z0-9./_-])?$/.test(value)
  ) {
    return value;
  }
  return JSON.stringify(value);
}

function buildWorkflowYaml(options: {
  cliPkg: string;
  verifyCmd: string;
  projectInfo: DetectedProjectInfo;
}): string {
  const { cliPkg, verifyCmd, projectInfo } = options;
  const setupSteps: string[] = [];

  if (projectInfo.hasPackageJson || projectInfo.lockfilePm !== null) {
    const pm = projectInfo.packageManager;
    if (pm === "pnpm") {
      setupSteps.push(`      - name: Set up pnpm
        uses: pnpm/action-setup@v4

      - name: Set up Node.js 24
        uses: actions/setup-node@v4
        with:
          node-version: 24${projectInfo.lockfilePm === "pnpm" ? "\n          cache: pnpm" : ""}

      - name: Install dependencies
        run: ${projectInfo.lockfilePm === "pnpm" ? "pnpm install --frozen-lockfile" : "pnpm install"}`);
    } else if (pm === "yarn") {
      setupSteps.push(`      - name: Enable Corepack
        run: corepack enable

      - name: Set up Node.js 24
        uses: actions/setup-node@v4
        with:
          node-version: 24${projectInfo.lockfilePm === "yarn" ? "\n          cache: yarn" : ""}

      - name: Install dependencies
        run: ${projectInfo.lockfilePm === "yarn" ? "yarn install --frozen-lockfile" : "yarn install"}`);
    } else if (pm === "bun") {
      setupSteps.push(`      - name: Set up Bun
        uses: oven-sh/setup-bun@v2

      - name: Set up Node.js 24
        uses: actions/setup-node@v4
        with:
          node-version: 24

      - name: Install dependencies
        run: ${projectInfo.lockfilePm === "bun" ? "bun install --frozen-lockfile" : "bun install"}`);
    } else {
      setupSteps.push(`      - name: Set up Node.js 24
        uses: actions/setup-node@v4
        with:
          node-version: 24${projectInfo.lockfilePm === "npm" ? "\n          cache: npm" : ""}

      - name: Install dependencies
        run: ${projectInfo.lockfilePm === "npm" ? "npm ci" : "npm install"}`);
    }
  } else {
    setupSteps.push(`      - name: Set up Node.js 24
        uses: actions/setup-node@v4
        with:
          node-version: 24`);
  }

  return `name: SDO Check

on:
  pull_request:
    branches: [main]
    types: [opened, synchronize, reopened, ready_for_review]
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: read

concurrency:
  group: sdo-check-\${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

jobs:
  sdo-check:
    name: Verify & SDO gate
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

${setupSteps.join("\n\n")}

      - name: Install OpenSpec CLI
        run: npm install -g @fission-ai/openspec

      - name: Verify repository
        run: ${formatYamlScalar(verifyCmd)}

      - name: Validate SDO schema
        run: openspec schema validate sdo

      - name: Validate active OpenSpec changes
        run: openspec validate --all --strict

      - name: Validate archived OpenSpec changes
        run: openspec validate --archived --strict

      - name: Run SDO composite check
        run: |
          if [ "\${GITHUB_EVENT_NAME}" = "pull_request" ] && [[ "\${GITHUB_HEAD_REF}" =~ ^sdo/(spec|impl|chore)/([a-z0-9]+(-[a-z0-9]+)*)$ ]]; then
            SDO_CHANGE="\${BASH_REMATCH[2]}"
            echo "Running change-scoped online SDO gate for '\${SDO_CHANGE}'"
            npx --yes ${cliPkg} check "\${SDO_CHANGE}" --ci
          else
            echo "Running committed-tree offline SDO gate (event=\${GITHUB_EVENT_NAME}, head=\${GITHUB_HEAD_REF:-main})"
            npx --yes ${cliPkg} check --ci --offline
          fi
        env:
          GH_TOKEN: \${{ github.token }}
`;
}

function buildAgentsManagedBlock(options: {
  skillsDir: string;
  verifyCmd: string;
  noSkills: boolean;
}): string {
  const skillsLine = options.noSkills
    ? ""
    : `\n- **Agent Skills (\`${options.skillsDir}/\`):** Plan with \`sdo-plan-portfolio\`, dispatch with \`sdo-dispatch\`, implement with \`sdo-execute\`, and resolve drift with \`sdo-reconcile\`.`;

  return `${SDO_AGENTS_START}
## Spec-Driven Orchestration (SDO) Workflow

- **Branch/worktree discipline:** Never edit or commit directly on \`main\`. Always start Phase 2 implementation in a fresh branch/worktree off updated \`origin/main\`.
- **Phase 1 — Spec PR (\`sdo/spec/<change>\`):** Author OpenSpec artifacts under \`openspec/changes/<change>/\` using the \`sdo\` schema (including \`coordination.yaml\`), run \`openspec validate <change> --type change --strict\` and \`sdo conflicts\`, open a Spec PR targeting \`main\`, and **STOP** until merged.
- **Phase 2 — Implementation & Archive PR (\`sdo/impl/<change>\`):** Acquire the deterministic lease atomically via \`sdo claim <change> --harness <name> --agent <id>\` (opening a Draft PR with the \`<!-- sdo:v1 ... -->\` trailer). Implement, sync via \`git fetch origin && git merge origin/main\` (**never rebase** a pushed Draft PR), reconcile any \`contract\` dependencies before leaving Draft, run \`${options.verifyCmd}\` + \`openspec validate --all --strict\` + \`sdo check <change>\`, archive via \`openspec archive <change>\`, re-verify, mark ready for review, and **STOP** — only the human merges.
- **Invariants:** Never commit mutable leases or a central \`portfolio.yaml\`; never silently steal or delete another actor's \`sdo/impl/*\` branch/PR (use operator-gated \`sdo takeover\`); unmerged Spec PRs never satisfy \`hard\` or \`contract\` dependencies.${skillsLine}
${SDO_AGENTS_END}`;
}

function updateOpenspecConfigContent(existing: string): {
  changed: boolean;
  content: string;
} {
  const eol = existing.includes("\r\n") ? "\r\n" : "\n";
  const lines = existing.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const match = /^schema:[ \t]*(.*)$/.exec(lines[i]!);
    if (match === null) {
      continue;
    }
    const rawValuePart = match[1]!;
    const commentIndex = rawValuePart.search(/(?:^|[ \t])#/);
    const valuePart = (
      commentIndex === -1 ? rawValuePart : rawValuePart.slice(0, commentIndex)
    ).trim();
    const unquoted =
      (valuePart.startsWith('"') && valuePart.endsWith('"')) ||
      (valuePart.startsWith("'") && valuePart.endsWith("'"))
        ? valuePart.slice(1, -1).trim()
        : valuePart;
    if (unquoted === "sdo") {
      return { changed: false, content: existing };
    }
    lines[i] = "schema: sdo";
    return { changed: true, content: lines.join(eol) };
  }

  return { changed: true, content: `schema: sdo${eol}${existing}` };
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let offset = 0;
  while (true) {
    const idx = haystack.indexOf(needle, offset);
    if (idx === -1) break;
    count += 1;
    offset = idx + needle.length;
  }
  return count;
}

function writeFileIfLive(
  repoRoot: string,
  relPath: string,
  content: Buffer | string,
  dryRun: boolean,
): void {
  if (dryRun) {
    return;
  }
  const absPath = join(repoRoot, ...relPath.split("/"));
  mkdirSync(dirname(absPath), { recursive: true });
  writeFileSync(absPath, content);
}

function handleUnmanagedFile(options: {
  repoRoot: string;
  relPath: string;
  desiredBytes: Buffer;
  force: boolean;
  dryRun: boolean;
}): InitAction {
  const { repoRoot, relPath, desiredBytes, force, dryRun } = options;
  const absPath = join(repoRoot, ...relPath.split("/"));
  if (!existsSync(absPath)) {
    writeFileIfLive(repoRoot, relPath, desiredBytes, dryRun);
    return { path: relPath, status: "created" };
  }
  const existingBytes = readFileSync(absPath);
  if (existingBytes.equals(desiredBytes)) {
    return {
      path: relPath,
      status: "skipped",
      reason: "already up to date",
    };
  }
  if (!force) {
    return {
      path: relPath,
      status: "skipped",
      reason: "already exists (use --force to overwrite)",
    };
  }
  writeFileIfLive(repoRoot, relPath, desiredBytes, dryRun);
  return {
    path: relPath,
    status: "updated",
    reason: "overwritten with --force",
  };
}

function handleOpenspecConfig(options: {
  repoRoot: string;
  dryRun: boolean;
}): InitAction {
  const relPath = "openspec/config.yaml";
  const absPath = join(options.repoRoot, "openspec", "config.yaml");
  if (!existsSync(absPath)) {
    writeFileIfLive(
      options.repoRoot,
      relPath,
      DEFAULT_OPENSPEC_CONFIG,
      options.dryRun,
    );
    return { path: relPath, status: "created" };
  }
  const existing = readFileSync(absPath, "utf8");
  const updated = updateOpenspecConfigContent(existing);
  if (!updated.changed) {
    return {
      path: relPath,
      status: "skipped",
      reason: "already configured with schema: sdo",
    };
  }
  writeFileIfLive(options.repoRoot, relPath, updated.content, options.dryRun);
  return {
    path: relPath,
    status: "updated",
    reason: "set schema: sdo (preserved existing config)",
  };
}

function handleAgentsFile(options: {
  repoRoot: string;
  managedBlock: string;
  dryRun: boolean;
  warnings: string[];
}): InitAction {
  const relPath = "AGENTS.md";
  const absPath = join(options.repoRoot, "AGENTS.md");
  if (!existsSync(absPath)) {
    const content = `# AGENTS.md\n\n${options.managedBlock}\n`;
    writeFileIfLive(options.repoRoot, relPath, content, options.dryRun);
    return { path: relPath, status: "created" };
  }

  const existing = readFileSync(absPath, "utf8");
  const eol = existing.includes("\r\n") ? "\r\n" : "\n";
  const managedWithEol = options.managedBlock.replace(/\n/g, eol);

  const startCount = countOccurrences(existing, SDO_AGENTS_START);
  const endCount = countOccurrences(existing, SDO_AGENTS_END);

  if (startCount === 0 && endCount === 0) {
    const updated =
      existing.trim().length === 0
        ? `${managedWithEol}${eol}`
        : `${existing.trimEnd()}${eol}${eol}${managedWithEol}${eol}`;
    writeFileIfLive(options.repoRoot, relPath, updated, options.dryRun);
    return {
      path: relPath,
      status: "updated",
      reason: "appended managed SDO section",
    };
  }

  const startIdx = existing.indexOf(SDO_AGENTS_START);
  const endIdx = existing.indexOf(SDO_AGENTS_END);
  if (startCount !== 1 || endCount !== 1 || startIdx >= endIdx) {
    options.warnings.push(
      `AGENTS.md contains malformed SDO marker comments (${SDO_AGENTS_START} / ${SDO_AGENTS_END}); left untouched. Fix or remove the markers and re-run 'sdo init'.`,
    );
    return {
      path: relPath,
      status: "skipped",
      reason: "malformed SDO marker comments",
    };
  }

  const existingBlock = existing.slice(
    startIdx,
    endIdx + SDO_AGENTS_END.length,
  );
  if (existingBlock.replace(/\r\n/g, "\n") === options.managedBlock) {
    return {
      path: relPath,
      status: "skipped",
      reason: "already up to date",
    };
  }

  const updated =
    existing.slice(0, startIdx) +
    managedWithEol +
    existing.slice(endIdx + SDO_AGENTS_END.length);
  writeFileIfLive(options.repoRoot, relPath, updated, options.dryRun);
  return {
    path: relPath,
    status: "updated",
    reason: "updated managed SDO section",
  };
}

export async function runInitCommand(
  command: InitCommand,
  ctx: CommandContext,
): Promise<number> {
  const fail = (error: string): number => {
    const payload: InitPayload = {
      ok: false,
      dryRun: command.dryRun,
      cwd: ctx.cwd,
      actions: [],
      warnings: [],
      nextSteps: [],
      error,
    };
    if (command.json) {
      writeJson(ctx, payload);
    } else {
      ctx.stderr(`sdo init: ${error}\n`);
    }
    return 1;
  };

  // 1. Verify target directory is inside a Git repository.
  const gitRootResult = await ctx.runner(
    "git",
    ["rev-parse", "--show-toplevel"],
    { cwd: ctx.cwd },
  );
  const repoRoot = gitRootResult.stdout.trim();
  if (gitRootResult.exitCode !== 0 || repoRoot.length === 0) {
    return fail(
      `Directory '${ctx.cwd}' is not inside a Git repository. Run 'git init' first, then re-run 'sdo init'.`,
    );
  }

  // 2. Verify bundled template assets exist.
  const bundledSchemaDir = join(ASSETS_ROOT, "schemas", "sdo");
  const bundledSkillsDir = join(ASSETS_ROOT, "skills");
  if (!existsSync(join(bundledSchemaDir, "schema.yaml"))) {
    return fail(
      `Bundled SDO schema assets were not found at '${bundledSchemaDir}'. Rebuild '@sdo/cli' and retry.`,
    );
  }
  if (!command.noSkills && !existsSync(bundledSkillsDir)) {
    return fail(
      `Bundled SDO skill assets were not found at '${bundledSkillsDir}'. Rebuild '@sdo/cli' and retry.`,
    );
  }

  // 3. Resolve defaults: --cli-pkg and --verify-cmd.
  const cliPkg = command.cliPkg ?? resolveDefaultCliPkg();
  const projectInfo = detectProjectInfo(repoRoot, command.verifyCmd);
  const verifyCmd = projectInfo.verifyCmd;
  const warnings: string[] = [...projectInfo.warnings];
  const actions: InitAction[] = [];

  // 4. Copy canonical SDO OpenSpec schema into openspec/schemas/sdo/.
  for (const relSchemaFile of collectRelativeFiles(bundledSchemaDir)) {
    const desiredBytes = readFileSync(join(bundledSchemaDir, relSchemaFile));
    actions.push(
      handleUnmanagedFile({
        repoRoot,
        relPath: `openspec/schemas/sdo/${relSchemaFile}`,
        desiredBytes,
        force: command.force,
        dryRun: command.dryRun,
      }),
    );
  }

  // 5. Create or surgically update openspec/config.yaml.
  actions.push(
    handleOpenspecConfig({
      repoRoot,
      dryRun: command.dryRun,
    }),
  );

  // 6. Copy SDO agent skills unless --no-skills.
  if (!command.noSkills) {
    for (const relSkillFile of collectRelativeFiles(bundledSkillsDir)) {
      const desiredBytes = readFileSync(join(bundledSkillsDir, relSkillFile));
      actions.push(
        handleUnmanagedFile({
          repoRoot,
          relPath: `${command.skillsDir}/${relSkillFile}`,
          desiredBytes,
          force: command.force,
          dryRun: command.dryRun,
        }),
      );
    }
  }

  // 7. Generate .github/workflows/sdo-check.yml unless --no-ci.
  if (!command.noCi) {
    const workflowYaml = buildWorkflowYaml({
      cliPkg,
      verifyCmd,
      projectInfo,
    });
    actions.push(
      handleUnmanagedFile({
        repoRoot,
        relPath: ".github/workflows/sdo-check.yml",
        desiredBytes: Buffer.from(workflowYaml, "utf8"),
        force: command.force,
        dryRun: command.dryRun,
      }),
    );
  }

  // 8. Create or update AGENTS.md via managed marker comments unless --no-agents.
  if (!command.noAgents) {
    const managedBlock = buildAgentsManagedBlock({
      skillsDir: command.skillsDir,
      verifyCmd,
      noSkills: command.noSkills,
    });
    actions.push(
      handleAgentsFile({
        repoRoot,
        managedBlock,
        dryRun: command.dryRun,
        warnings,
      }),
    );
  }

  const nextSteps: string[] = [
    "Install OpenSpec CLI if not already installed: npm install -g @fission-ai/openspec",
    "Validate the SDO setup: openspec schema validate sdo && openspec validate --all --strict",
    "Authenticate GitHub CLI for online PR/lease checks: gh auth status",
  ];
  if (!command.noCi) {
    nextSteps.push(
      'In GitHub branch protection for main, enable "Require branches to be up to date before merging" (or Merge Queue) to prevent post-green-check TOCTOU merges.',
    );
  }
  nextSteps.push(
    "Commit the bootstrapped SDO files on a branch/PR, then plan changes with openspec and sdo.",
  );

  const payload: InitPayload = {
    ok: true,
    dryRun: command.dryRun,
    cwd: repoRoot,
    actions,
    warnings,
    nextSteps,
  };

  if (command.json) {
    writeJson(ctx, payload);
    return 0;
  }

  const header = command.dryRun
    ? `SDO init (dry run — no files written) in ${repoRoot}`
    : `SDO init complete in ${repoRoot}`;
  ctx.stdout(`${header}\n`);
  for (const action of actions) {
    const suffix = action.reason !== undefined ? ` (${action.reason})` : "";
    ctx.stdout(`  [${action.status}] ${action.path}${suffix}\n`);
  }
  if (warnings.length > 0) {
    ctx.stdout("\nWarnings:\n");
    for (const warning of warnings) {
      ctx.stdout(`  - ${warning}\n`);
    }
  }
  if (nextSteps.length > 0) {
    ctx.stdout("\nNext steps:\n");
    for (const step of nextSteps) {
      ctx.stdout(`  - ${step}\n`);
    }
  }
  return 0;
}
