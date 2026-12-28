import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const CLI_DIR = fileURLToPath(new URL("..", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const ASSETS_DIR = join(CLI_DIR, "assets");
const CANONICAL_SCHEMA_DIR = join(REPO_ROOT, "openspec", "schemas", "sdo");
const CANONICAL_SKILLS_DIR = join(REPO_ROOT, "skills");

const EXPECTED_SCHEMA_FILES = [
  "schema.yaml",
  "templates/coordination.yaml",
  "templates/design.md",
  "templates/proposal.md",
  "templates/spec.md",
  "templates/tasks.md",
];

const EXPECTED_SKILL_FILES = [
  "sdo-dispatch/SKILL.md",
  "sdo-execute/SKILL.md",
  "sdo-plan-portfolio/SKILL.md",
  "sdo-reconcile/SKILL.md",
];

function collectRelativeFiles(rootDir: string): string[] {
  const results: string[] = [];
  const walk = (currentDir: string, prefix: string): void => {
    for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
      const rel = prefix.length > 0 ? `${prefix}/${entry.name}` : entry.name;
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, rel);
      } else if (entry.isFile()) {
        results.push(rel);
      }
    }
  };
  walk(rootDir, "");
  return results.sort((a, b) => a.localeCompare(b));
}

describe("bundled @sdo/cli template assets", () => {
  it("declares both dist and assets in packages/cli/package.json files", () => {
    const pkg = JSON.parse(
      readFileSync(join(CLI_DIR, "package.json"), "utf8"),
    ) as { files?: string[] };
    expect(pkg.files).toBeDefined();
    expect(pkg.files).toContain("dist");
    expect(pkg.files).toContain("assets");
  });

  it("matches canonical openspec/schemas/sdo/ files byte-for-byte with no extra or missing files", () => {
    const bundledSchemaDir = join(ASSETS_DIR, "schemas", "sdo");
    expect(existsSync(bundledSchemaDir)).toBe(true);

    const canonicalFiles = collectRelativeFiles(CANONICAL_SCHEMA_DIR);
    const bundledFiles = collectRelativeFiles(bundledSchemaDir);

    expect(canonicalFiles).toEqual(EXPECTED_SCHEMA_FILES);
    expect(bundledFiles).toEqual(canonicalFiles);

    for (const relPath of canonicalFiles) {
      const canonicalBytes = readFileSync(join(CANONICAL_SCHEMA_DIR, relPath));
      const bundledBytes = readFileSync(join(bundledSchemaDir, relPath));
      expect(
        bundledBytes.equals(canonicalBytes),
        `bundled schema file ${relPath} drifted from canonical openspec/schemas/sdo/${relPath}`,
      ).toBe(true);
    }
  });

  it("matches canonical skills/sdo-* files byte-for-byte with no extra or missing files", () => {
    const bundledSkillsDir = join(ASSETS_DIR, "skills");
    expect(existsSync(bundledSkillsDir)).toBe(true);

    const canonicalFiles = collectRelativeFiles(CANONICAL_SKILLS_DIR);
    const bundledFiles = collectRelativeFiles(bundledSkillsDir);

    expect(canonicalFiles).toEqual(EXPECTED_SKILL_FILES);
    expect(bundledFiles).toEqual(canonicalFiles);

    for (const relPath of canonicalFiles) {
      const canonicalBytes = readFileSync(join(CANONICAL_SKILLS_DIR, relPath));
      const bundledBytes = readFileSync(join(bundledSkillsDir, relPath));
      expect(
        bundledBytes.equals(canonicalBytes),
        `bundled skill file ${relPath} drifted from canonical skills/${relPath}`,
      ).toBe(true);
    }
  });

  it("contains only expected top-level asset namespaces", () => {
    const allBundled = collectRelativeFiles(ASSETS_DIR);
    const expectedAll = [
      ...EXPECTED_SCHEMA_FILES.map((file) => `schemas/sdo/${file}`),
      ...EXPECTED_SKILL_FILES.map((file) => `skills/${file}`),
    ].sort((a, b) => a.localeCompare(b));
    expect(allBundled).toEqual(expectedAll);
  });
});
