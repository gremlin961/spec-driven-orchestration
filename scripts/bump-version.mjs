#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PACKAGE_DIRS = [
  "packages/core",
  "packages/conflicts",
  "packages/forge",
  "packages/cli",
  "packages/mcp",
];

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;

function usage() {
  console.error(
    "Usage: node scripts/bump-version.mjs <patch|minor|major|x.y.z[-prerelease]> [--dry-run]",
  );
  process.exit(2);
}

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const positional = args.filter((arg) => arg !== "--dry-run");
if (positional.length !== 1) {
  usage();
}

const targetArg = positional[0];
const manifests = PACKAGE_DIRS.map((dir) => {
  const path = resolve(REPO_ROOT, dir, "package.json");
  const raw = readFileSync(path, "utf8");
  const json = JSON.parse(raw);
  return { dir, path, raw, json };
});

const currentVersions = [...new Set(manifests.map((m) => m.json.version))];
if (currentVersions.length !== 1) {
  console.error(
    `Refusing to bump: workspace packages are not in lockstep (${currentVersions.join(", ")}).`,
  );
  process.exit(1);
}

const current = currentVersions[0];
const currentMatch = SEMVER_RE.exec(current);
if (!currentMatch) {
  console.error(`Invalid current version '${current}'.`);
  process.exit(1);
}

let nextVersion;
if (targetArg === "patch" || targetArg === "minor" || targetArg === "major") {
  const major = Number(currentMatch[1]);
  const minor = Number(currentMatch[2]);
  const patch = Number(currentMatch[3]);
  if (targetArg === "major") {
    nextVersion = `${major + 1}.0.0`;
  } else if (targetArg === "minor") {
    nextVersion = `${major}.${minor + 1}.0`;
  } else {
    nextVersion = `${major}.${minor}.${patch + 1}`;
  }
} else if (SEMVER_RE.test(targetArg)) {
  nextVersion = targetArg;
} else {
  console.error(
    `Invalid version argument '${targetArg}'. Expected patch, minor, major, or semver (e.g. 0.2.0).`,
  );
  process.exit(2);
}

if (nextVersion === current) {
  console.error(`Packages are already at version ${current}.`);
  process.exit(1);
}

for (const manifest of manifests) {
  if (!dryRun) {
    const updated = manifest.raw.replace(
      /("version"\s*:\s*)"[^"]+"/,
      `$1"${nextVersion}"`,
    );
    if (updated === manifest.raw) {
      console.error(`Failed to update version field in ${manifest.dir}/package.json`);
      process.exit(1);
    }
    writeFileSync(manifest.path, updated, "utf8");
  }
  console.log(
    `${dryRun ? "[dry-run] " : ""}${manifest.json.name}: ${current} -> ${nextVersion}`,
  );
}

console.log("");
console.log(
  dryRun
    ? "Dry run complete (no files modified)."
    : `Updated all ${manifests.length} packages to ${nextVersion}.`,
);
console.log("Next steps:");
console.log("  1. pnpm verify");
console.log(`  2. Commit & merge the version bump PR to main`);
console.log(`  3. git checkout main && git pull --ff-only`);
console.log(`  4. git tag v${nextVersion} && git push origin v${nextVersion}`);
