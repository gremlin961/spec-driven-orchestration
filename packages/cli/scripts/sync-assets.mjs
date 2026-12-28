#!/usr/bin/env node
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CLI_DIR = fileURLToPath(new URL("..", import.meta.url));
const REPO_ROOT = resolve(CLI_DIR, "../..");
const ASSETS_DIR = join(CLI_DIR, "assets");
const CANONICAL_SCHEMA_DIR = join(REPO_ROOT, "openspec", "schemas", "sdo");
const CANONICAL_SKILLS_DIR = join(REPO_ROOT, "skills");

const EXPECTED_SKILLS = [
  "sdo-dispatch",
  "sdo-execute",
  "sdo-plan-portfolio",
  "sdo-reconcile",
];

function copyDirRecursive(srcDir, destDir) {
  if (!existsSync(srcDir)) {
    throw new Error(`Canonical source directory not found: ${srcDir}`);
  }
  mkdirSync(destDir, { recursive: true });
  const entries = readdirSync(srcDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    const srcPath = join(srcDir, entry.name);
    const destPath = join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      mkdirSync(dirname(destPath), { recursive: true });
      copyFileSync(srcPath, destPath);
    }
  }
}

function syncAssets() {
  rmSync(ASSETS_DIR, { recursive: true, force: true });

  // 1. Copy canonical SDO OpenSpec schema (schema.yaml + templates/)
  const destSchemaDir = join(ASSETS_DIR, "schemas", "sdo");
  copyDirRecursive(CANONICAL_SCHEMA_DIR, destSchemaDir);

  // 2. Copy the 4 canonical SDO skills (SKILL.md per skill)
  for (const skill of EXPECTED_SKILLS) {
    const srcSkill = join(CANONICAL_SKILLS_DIR, skill, "SKILL.md");
    if (!existsSync(srcSkill)) {
      throw new Error(`Canonical skill file not found: ${srcSkill}`);
    }
    const destSkill = join(ASSETS_DIR, "skills", skill, "SKILL.md");
    mkdirSync(dirname(destSkill), { recursive: true });
    copyFileSync(srcSkill, destSkill);
  }
}

syncAssets();
