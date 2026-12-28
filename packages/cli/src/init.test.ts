import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  SDO_AGENTS_END,
  SDO_AGENTS_START,
  resolveDefaultCliPkg,
} from "./commands/init.js";
import type { InitPayload } from "./index.js";
import {
  createTempRepo,
  runCaptured,
  writeRepoFiles,
  type TempRepo,
} from "./__tests__/fixtures.js";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CLI_PKG_JSON = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../package.json", import.meta.url)),
    "utf8",
  ),
) as { name: string };

const repos: TempRepo[] = [];
const tempDirs: string[] = [];

afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.cleanup();
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function freshRepo(): TempRepo {
  const repo = createTempRepo();
  repos.push(repo);
  return repo;
}

function makeNonGitDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "sdo-init-nongit-"));
  tempDirs.push(dir);
  return dir;
}

describe("sdo init command", () => {
  it("scaffolds all SDO files in a fresh Git repository and returns structured JSON", async () => {
    const repo = freshRepo();
    writeRepoFiles(repo.cwd, {
      "package.json": JSON.stringify({
        name: "adopter-app",
        packageManager: "pnpm@12.0.0",
        scripts: { verify: "pnpm typecheck && pnpm test" },
      }),
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
    });

    const result = await runCaptured(["init", "--json"], { cwd: repo.cwd });
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");

    const payload = result.json<InitPayload>();
    expect(payload.ok).toBe(true);
    expect(payload.dryRun).toBe(false);
    expect(payload.cwd).toBe(realpathSync(repo.cwd));
    expect(payload.warnings).toEqual([]);
    expect(payload.nextSteps.length).toBeGreaterThan(0);

    const createdPaths = payload.actions
      .filter((action) => action.status === "created")
      .map((action) => action.path);
    expect(createdPaths).toEqual([
      "openspec/schemas/sdo/schema.yaml",
      "openspec/schemas/sdo/templates/coordination.yaml",
      "openspec/schemas/sdo/templates/design.md",
      "openspec/schemas/sdo/templates/proposal.md",
      "openspec/schemas/sdo/templates/spec.md",
      "openspec/schemas/sdo/templates/tasks.md",
      "openspec/config.yaml",
      "skills/sdo-dispatch/SKILL.md",
      "skills/sdo-execute/SKILL.md",
      "skills/sdo-plan-portfolio/SKILL.md",
      "skills/sdo-reconcile/SKILL.md",
      ".github/workflows/sdo-check.yml",
      "AGENTS.md",
    ]);

    // Verify canonical schema and skill parity on disk.
    expect(
      readFileSync(join(repo.cwd, "openspec/schemas/sdo/schema.yaml")),
    ).toEqual(readFileSync(join(REPO_ROOT, "openspec/schemas/sdo/schema.yaml")));
    expect(
      readFileSync(join(repo.cwd, "skills/sdo-execute/SKILL.md")),
    ).toEqual(readFileSync(join(REPO_ROOT, "skills/sdo-execute/SKILL.md")));

    // Verify openspec/config.yaml
    const config = readFileSync(join(repo.cwd, "openspec/config.yaml"), "utf8");
    expect(config).toMatch(/^schema: sdo$/m);

    // Verify generated CI workflow mirrors hardened gate and uses runtime CLI package name.
    const workflow = readFileSync(
      join(repo.cwd, ".github/workflows/sdo-check.yml"),
      "utf8",
    );
    expect(workflow).toContain("ready_for_review");
    expect(workflow).toContain("run: pnpm verify");
    expect(workflow).toContain("openspec schema validate sdo");
    expect(workflow).toContain("openspec validate --all --strict");
    expect(workflow).toContain("openspec validate --archived --strict");
    expect(workflow).toContain(
      `npx --yes ${CLI_PKG_JSON.name} check "\${SDO_CHANGE}" --ci`,
    );
    expect(workflow).toContain(
      `npx --yes ${CLI_PKG_JSON.name} check --ci --offline`,
    );
    expect(workflow).toContain("GH_TOKEN: ${{ github.token }}");

    // Verify AGENTS.md managed markers.
    const agents = readFileSync(join(repo.cwd, "AGENTS.md"), "utf8");
    expect(agents).toContain(SDO_AGENTS_START);
    expect(agents).toContain(SDO_AGENTS_END);
    expect(agents).toContain("pnpm verify");
  });

  it("is idempotent on immediate re-run (all files reported as skipped)", async () => {
    const repo = freshRepo();
    writeRepoFiles(repo.cwd, {
      "package.json": JSON.stringify({ scripts: { verify: "echo ok" } }),
    });

    const first = await runCaptured(["init", "--json"], { cwd: repo.cwd });
    expect(first.exitCode).toBe(0);
    expect(first.json<InitPayload>().actions.every((a) => a.status === "created")).toBe(
      true,
    );

    const second = await runCaptured(["init", "--json"], { cwd: repo.cwd });
    expect(second.exitCode).toBe(0);
    const secondPayload = second.json<InitPayload>();
    expect(secondPayload.actions.every((a) => a.status === "skipped")).toBe(true);
    expect(
      secondPayload.actions.find((a) => a.path === "openspec/config.yaml")?.reason,
    ).toBe("already configured with schema: sdo");
    expect(
      secondPayload.actions.find((a) => a.path === "AGENTS.md")?.reason,
    ).toBe("already up to date");
    expect(
      secondPayload.actions.find(
        (a) => a.path === ".github/workflows/sdo-check.yml",
      )?.reason,
    ).toBe("already up to date");
  });

  it("resolves repository root when invoked from a nested subdirectory", async () => {
    const repo = freshRepo();
    const nestedDir = join(repo.cwd, "apps", "web");
    mkdirSync(nestedDir, { recursive: true });

    const result = await runCaptured(["init", "--json"], { cwd: nestedDir });
    expect(result.exitCode).toBe(0);
    const payload = result.json<InitPayload>();
    expect(payload.cwd).toBe(realpathSync(repo.cwd));
    expect(existsSync(join(repo.cwd, "openspec/config.yaml"))).toBe(true);
    expect(existsSync(join(nestedDir, "openspec/config.yaml"))).toBe(false);
  });

  it("surgically updates existing openspec/config.yaml while preserving comments, context, and rules", async () => {
    const repo = freshRepo();
    const existingConfig = `# Team OpenSpec settings
schema: spec-driven

context: |
  Custom project context.
  Keep every line intact.

rules:
  proposal:
    - Custom rule A
`;
    writeRepoFiles(repo.cwd, { "openspec/config.yaml": existingConfig });

    const result = await runCaptured(["init", "--no-ci", "--no-skills", "--no-agents", "--json"], {
      cwd: repo.cwd,
    });
    expect(result.exitCode).toBe(0);
    const payload = result.json<InitPayload>();
    const configAction = payload.actions.find(
      (action) => action.path === "openspec/config.yaml",
    );
    expect(configAction).toEqual({
      path: "openspec/config.yaml",
      status: "updated",
      reason: "set schema: sdo (preserved existing config)",
    });

    const updatedConfig = readFileSync(
      join(repo.cwd, "openspec/config.yaml"),
      "utf8",
    );
    expect(updatedConfig).toBe(
      existingConfig.replace("schema: spec-driven", "schema: sdo"),
    );

    // Also test existing config with no top-level schema key at all.
    const repo2 = freshRepo();
    const configWithoutSchema = `# No schema line yet\ncontext: |\n  Hello\n`;
    writeRepoFiles(repo2.cwd, { "openspec/config.yaml": configWithoutSchema });
    const res2 = await runCaptured(
      ["init", "--no-ci", "--no-skills", "--no-agents", "--json"],
      { cwd: repo2.cwd },
    );
    expect(res2.exitCode).toBe(0);
    expect(readFileSync(join(repo2.cwd, "openspec/config.yaml"), "utf8")).toBe(
      `schema: sdo\n${configWithoutSchema}`,
    );

    // Also test quoted schema: "sdo" is skipped.
    const repo3 = freshRepo();
    writeRepoFiles(repo3.cwd, {
      "openspec/config.yaml": 'schema: "sdo"\ncontext: kept\n',
    });
    const res3 = await runCaptured(
      ["init", "--no-ci", "--no-skills", "--no-agents", "--json"],
      { cwd: repo3.cwd },
    );
    expect(
      res3
        .json<InitPayload>()
        .actions.find((a) => a.path === "openspec/config.yaml"),
    ).toEqual({
      path: "openspec/config.yaml",
      status: "skipped",
      reason: "already configured with schema: sdo",
    });
  });

  it("handles AGENTS.md append, managed-section update, and malformed markers safely", async () => {
    // 1. Existing AGENTS.md without markers -> appends section preserving existing prose.
    const repo = freshRepo();
    writeRepoFiles(repo.cwd, {
      "AGENTS.md": "# My Repo Agents\n\nKeep all team rules here.\n",
      "package.json": JSON.stringify({ scripts: { verify: "echo ok" } }),
    });

    const first = await runCaptured(["init", "--no-ci", "--no-skills", "--json"], {
      cwd: repo.cwd,
    });
    expect(first.exitCode).toBe(0);
    expect(
      first.json<InitPayload>().actions.find((a) => a.path === "AGENTS.md"),
    ).toEqual({
      path: "AGENTS.md",
      status: "updated",
      reason: "appended managed SDO section",
    });
    const afterAppend = readFileSync(join(repo.cwd, "AGENTS.md"), "utf8");
    expect(afterAppend).toContain("# My Repo Agents\n\nKeep all team rules here.");
    expect(afterAppend).toContain(SDO_AGENTS_START);
    expect(afterAppend).toContain(SDO_AGENTS_END);

    // 2. Outdated marker block -> replaces only the marked block, keeping before & after verbatim.
    writeRepoFiles(repo.cwd, {
      "AGENTS.md": `Before prose.\n\n${SDO_AGENTS_START}\noutdated sdo section\n${SDO_AGENTS_END}\n\nAfter prose.\n`,
    });
    const second = await runCaptured(
      ["init", "--no-ci", "--no-skills", "--json"],
      { cwd: repo.cwd },
    );
    expect(second.exitCode).toBe(0);
    expect(
      second.json<InitPayload>().actions.find((a) => a.path === "AGENTS.md"),
    ).toEqual({
      path: "AGENTS.md",
      status: "updated",
      reason: "updated managed SDO section",
    });
    const afterReplace = readFileSync(join(repo.cwd, "AGENTS.md"), "utf8");
    expect(afterReplace.startsWith("Before prose.\n\n")).toBe(true);
    expect(afterReplace.endsWith("\n\nAfter prose.\n")).toBe(true);
    expect(afterReplace).not.toContain("outdated sdo section");

    // 3. Malformed markers (inverted or missing pair) -> never mutates, skips with warning.
    const malformed = `Header\n${SDO_AGENTS_END}\nmiddle\n${SDO_AGENTS_START}\n`;
    writeRepoFiles(repo.cwd, { "AGENTS.md": malformed });
    const third = await runCaptured(["init", "--no-ci", "--no-skills", "--json"], {
      cwd: repo.cwd,
    });
    expect(third.exitCode).toBe(0);
    const thirdPayload = third.json<InitPayload>();
    expect(thirdPayload.actions.find((a) => a.path === "AGENTS.md")).toEqual({
      path: "AGENTS.md",
      status: "skipped",
      reason: "malformed SDO marker comments",
    });
    expect(thirdPayload.warnings.some((w) => w.includes("malformed"))).toBe(true);
    expect(readFileSync(join(repo.cwd, "AGENTS.md"), "utf8")).toBe(malformed);
  });

  it("skips differing unmanaged files by default and overwrites only with --force", async () => {
    const repo = freshRepo();
    writeRepoFiles(repo.cwd, {
      "package.json": JSON.stringify({ scripts: { verify: "echo ok" } }),
      ".github/workflows/sdo-check.yml": "# user custom workflow\n",
      "skills/sdo-execute/SKILL.md": "# user custom skill\n",
      "openspec/schemas/sdo/schema.yaml": "# user custom schema\n",
    });

    const withoutForce = await runCaptured(["init", "--json"], {
      cwd: repo.cwd,
    });
    expect(withoutForce.exitCode).toBe(0);
    const payload = withoutForce.json<InitPayload>();
    for (const path of [
      ".github/workflows/sdo-check.yml",
      "skills/sdo-execute/SKILL.md",
      "openspec/schemas/sdo/schema.yaml",
    ]) {
      expect(payload.actions.find((a) => a.path === path)).toEqual({
        path,
        status: "skipped",
        reason: "already exists (use --force to overwrite)",
      });
    }
    expect(
      readFileSync(join(repo.cwd, ".github/workflows/sdo-check.yml"), "utf8"),
    ).toBe("# user custom workflow\n");

    const withForce = await runCaptured(["init", "--force", "--json"], {
      cwd: repo.cwd,
    });
    expect(withForce.exitCode).toBe(0);
    const forcedPayload = withForce.json<InitPayload>();
    for (const path of [
      ".github/workflows/sdo-check.yml",
      "skills/sdo-execute/SKILL.md",
      "openspec/schemas/sdo/schema.yaml",
    ]) {
      expect(forcedPayload.actions.find((a) => a.path === path)).toEqual({
        path,
        status: "updated",
        reason: "overwritten with --force",
      });
    }
    expect(
      readFileSync(join(repo.cwd, ".github/workflows/sdo-check.yml"), "utf8"),
    ).toContain("ready_for_review");
  });

  it("honors opt-out flags (--no-ci, --no-skills, --no-agents) and custom --skills-dir", async () => {
    const repo = freshRepo();
    writeRepoFiles(repo.cwd, {
      "openspec/schemas/sdo/schema.yaml": "old-schema\n",
    });

    const optOut = await runCaptured(
      ["init", "--force", "--no-ci", "--no-skills", "--no-agents", "--json"],
      { cwd: repo.cwd },
    );
    expect(optOut.exitCode).toBe(0);
    const optOutPayload = optOut.json<InitPayload>();
    expect(
      optOutPayload.actions.find(
        (a) => a.path === "openspec/schemas/sdo/schema.yaml",
      )?.status,
    ).toBe("updated");
    expect(existsSync(join(repo.cwd, ".github/workflows/sdo-check.yml"))).toBe(
      false,
    );
    expect(existsSync(join(repo.cwd, "skills"))).toBe(false);
    expect(existsSync(join(repo.cwd, "AGENTS.md"))).toBe(false);

    const repo2 = freshRepo();
    const customSkills = await runCaptured(
      ["init", "--skills-dir", ".agents/skills", "--no-ci", "--no-agents", "--json"],
      { cwd: repo2.cwd },
    );
    expect(customSkills.exitCode).toBe(0);
    expect(
      existsSync(join(repo2.cwd, ".agents/skills/sdo-plan-portfolio/SKILL.md")),
    ).toBe(true);
    expect(existsSync(join(repo2.cwd, "skills"))).toBe(false);
  });

  it("performs zero filesystem writes in --dry-run mode", async () => {
    const repo = freshRepo();
    writeRepoFiles(repo.cwd, {
      "openspec/config.yaml": "schema: spec-driven\n",
      "AGENTS.md": "# Existing\n",
    });

    const dry = await runCaptured(["init", "--dry-run", "--json"], {
      cwd: repo.cwd,
    });
    expect(dry.exitCode).toBe(0);
    const payload = dry.json<InitPayload>();
    expect(payload.ok).toBe(true);
    expect(payload.dryRun).toBe(true);
    expect(payload.actions.some((a) => a.status === "created")).toBe(true);
    expect(payload.actions.some((a) => a.status === "updated")).toBe(true);

    // Verify nothing was created or modified on disk.
    expect(existsSync(join(repo.cwd, "openspec/schemas/sdo"))).toBe(false);
    expect(existsSync(join(repo.cwd, "skills"))).toBe(false);
    expect(existsSync(join(repo.cwd, ".github"))).toBe(false);
    expect(readFileSync(join(repo.cwd, "openspec/config.yaml"), "utf8")).toBe(
      "schema: spec-driven\n",
    );
    expect(readFileSync(join(repo.cwd, "AGENTS.md"), "utf8")).toBe(
      "# Existing\n",
    );
  });

  it("auto-detects --verify-cmd from package.json and lockfiles, with fallback warning", async () => {
    // 1. npm with scripts.verify
    const npmVerifyRepo = freshRepo();
    writeRepoFiles(npmVerifyRepo.cwd, {
      "package.json": JSON.stringify({
        scripts: { verify: "tsc && vitest", test: "vitest" },
      }),
      "package-lock.json": "{}\n",
    });
    await runCaptured(["init", "--no-skills", "--no-agents", "--json"], {
      cwd: npmVerifyRepo.cwd,
    });
    const npmWorkflow = readFileSync(
      join(npmVerifyRepo.cwd, ".github/workflows/sdo-check.yml"),
      "utf8",
    );
    expect(npmWorkflow).toContain("run: npm run verify");
    expect(npmWorkflow).toContain("run: npm ci");

    // 2. yarn with scripts.test only
    const yarnTestRepo = freshRepo();
    writeRepoFiles(yarnTestRepo.cwd, {
      "package.json": JSON.stringify({ scripts: { test: "jest" } }),
      "yarn.lock": "",
    });
    await runCaptured(["init", "--no-skills", "--no-agents", "--json"], {
      cwd: yarnTestRepo.cwd,
    });
    const yarnWorkflow = readFileSync(
      join(yarnTestRepo.cwd, ".github/workflows/sdo-check.yml"),
      "utf8",
    );
    expect(yarnWorkflow).toContain("run: yarn test");
    expect(yarnWorkflow).toContain("yarn install --frozen-lockfile");

    // 3. bun via packageManager field with scripts.test
    const bunTestRepo = freshRepo();
    writeRepoFiles(bunTestRepo.cwd, {
      "package.json": JSON.stringify({
        packageManager: "bun@1.2.0",
        scripts: { test: "bun test" },
      }),
    });
    await runCaptured(["init", "--no-skills", "--no-agents", "--json"], {
      cwd: bunTestRepo.cwd,
    });
    expect(
      readFileSync(
        join(bunTestRepo.cwd, ".github/workflows/sdo-check.yml"),
        "utf8",
      ),
    ).toContain("run: bun test");

    // 4. Polyglot repo (no package.json) -> fallback to pnpm verify + warning
    const polyglotRepo = freshRepo();
    const polyRes = await runCaptured(
      ["init", "--no-skills", "--no-agents", "--json"],
      { cwd: polyglotRepo.cwd },
    );
    const polyPayload = polyRes.json<InitPayload>();
    expect(
      polyPayload.warnings.some((w) => w.includes("defaulting verify command")),
    ).toBe(true);
    const polyWorkflow = readFileSync(
      join(polyglotRepo.cwd, ".github/workflows/sdo-check.yml"),
      "utf8",
    );
    expect(polyWorkflow).toContain("run: pnpm verify");
    expect(polyWorkflow).not.toContain("pnpm install --frozen-lockfile");

    // 5. Explicit --verify-cmd with shell operators -> safely YAML-quoted, no warning
    const explicitRepo = freshRepo();
    const explicitRes = await runCaptured(
      [
        "init",
        "--verify-cmd",
        "cargo test && cargo clippy",
        "--no-skills",
        "--no-agents",
        "--json",
      ],
      { cwd: explicitRepo.cwd },
    );
    expect(explicitRes.json<InitPayload>().warnings).toEqual([]);
    expect(
      readFileSync(
        join(explicitRepo.cwd, ".github/workflows/sdo-check.yml"),
        "utf8",
      ),
    ).toContain('run: "cargo test && cargo clippy"');
  });

  it("resolves --cli-pkg dynamically from package.json and honors explicit --cli-pkg override", async () => {
    // Unit-check dynamic package.json reading with a custom scope name.
    const tmp = makeNonGitDir();
    const customPkgPath = join(tmp, "package.json");
    writeFileSync(
      customPkgPath,
      JSON.stringify({ name: "@custom-scope/sdo-cli" }),
      "utf8",
    );
    expect(resolveDefaultCliPkg(customPkgPath)).toBe("@custom-scope/sdo-cli");
    expect(resolveDefaultCliPkg(join(tmp, "missing.json"))).toBe("@gremlin961/sdo-cli");

    // Integration-check explicit --cli-pkg override in generated workflow.
    const repo = freshRepo();
    const res = await runCaptured(
      [
        "init",
        "--cli-pkg",
        "@acme/sdo-cli",
        "--verify-cmd",
        "npm test",
        "--no-skills",
        "--no-agents",
        "--json",
      ],
      { cwd: repo.cwd },
    );
    expect(res.exitCode).toBe(0);
    const workflow = readFileSync(
      join(repo.cwd, ".github/workflows/sdo-check.yml"),
      "utf8",
    );
    expect(workflow).toContain(
      'npx --yes @acme/sdo-cli check "${SDO_CHANGE}" --ci',
    );
    expect(workflow).toContain("npx --yes @acme/sdo-cli check --ci --offline");
  });

  it("fails cleanly with exit 1 and zero writes outside a Git repository", async () => {
    const nonGit = makeNonGitDir();

    const jsonRes = await runCaptured(["init", "--json"], { cwd: nonGit });
    expect(jsonRes.exitCode).toBe(1);
    const payload = jsonRes.json<InitPayload>();
    expect(payload.ok).toBe(false);
    expect(payload.dryRun).toBe(false);
    expect(payload.actions).toEqual([]);
    expect(payload.error).toMatch(/not inside a Git repository/i);
    expect(readdirSync(nonGit)).toEqual([]);

    const dryRes = await runCaptured(["init", "--dry-run", "--json"], {
      cwd: nonGit,
    });
    expect(dryRes.exitCode).toBe(1);
    expect(dryRes.json<InitPayload>().ok).toBe(false);
    expect(dryRes.json<InitPayload>().dryRun).toBe(true);

    const humanRes = await runCaptured(["init"], { cwd: nonGit });
    expect(humanRes.exitCode).toBe(1);
    expect(humanRes.stdout).toBe("");
    expect(humanRes.stderr).toMatch(/not inside a Git repository/i);
    expect(readdirSync(nonGit)).toEqual([]);
  });

  it("prints concise human-readable output when --json is not set", async () => {
    const repo = freshRepo();
    const res = await runCaptured(["init", "--dry-run"], { cwd: repo.cwd });
    expect(res.exitCode).toBe(0);
    expect(res.stderr).toBe("");
    expect(res.stdout).toContain("dry run");
    expect(res.stdout).toContain("[created] openspec/config.yaml");
    expect(res.stdout).toContain("Next steps:");
  });
});
