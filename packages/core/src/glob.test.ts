import { describe, expect, it } from "vitest";
import { globMatchesPath, globsPotentiallyOverlap } from "./glob.js";

describe("globsPotentiallyOverlap", () => {
  it("detects exact matches and rejects distinct exact paths", () => {
    expect(globsPotentiallyOverlap("pnpm-lock.yaml", "pnpm-lock.yaml")).toBe(true);
    expect(globsPotentiallyOverlap("pnpm-lock.yaml", "package.json")).toBe(false);
    expect(globsPotentiallyOverlap("./pnpm-lock.yaml", "pnpm-lock.yaml")).toBe(true);
    expect(globsPotentiallyOverlap("packages\\conflicts\\src\\index.ts", "packages/conflicts/src/index.ts")).toBe(true);
  });

  it("detects directory wildcard overlaps with concrete paths and glob-vs-glob", () => {
    expect(globsPotentiallyOverlap(".github/workflows/*", ".github/workflows/ci.yml")).toBe(true);
    expect(globsPotentiallyOverlap(".github/workflows/*.yml", ".github/workflows/ci.yml")).toBe(true);
    expect(globsPotentiallyOverlap(".github/workflows/*", ".github/workflows/nested/ci.yml")).toBe(false);
    expect(globsPotentiallyOverlap("src/*/index.ts", "src/*/index.ts")).toBe(true);
    expect(globsPotentiallyOverlap("src/*/index.ts", "src/foo/*.ts")).toBe(true);
    expect(globsPotentiallyOverlap("src/*/index.ts", "src/foo/other.ts")).toBe(false);
  });

  it("supports ? single-character wildcards", () => {
    expect(globsPotentiallyOverlap("file?.ts", "file1.ts")).toBe(true);
    expect(globsPotentiallyOverlap("file?.ts", "file10.ts")).toBe(false);
    expect(globsPotentiallyOverlap("a?c", "a*c")).toBe(true);
    expect(globsPotentiallyOverlap("a?c", "a*d")).toBe(false);
    expect(globsPotentiallyOverlap("?.md", "?.md")).toBe(true);
    expect(globsPotentiallyOverlap("?.md", "a.md")).toBe(true);
  });

  it("handles ** recursive directory wildcards including zero segments", () => {
    expect(globsPotentiallyOverlap("packages/**", "packages/conflicts/src/index.ts")).toBe(true);
    expect(globsPotentiallyOverlap("packages/**/*.ts", "packages/conflicts/index.ts")).toBe(true);
    expect(globsPotentiallyOverlap("packages/**/*.ts", "packages/a/b/c/index.ts")).toBe(true);
    expect(globsPotentiallyOverlap("**/*.yml", ".github/workflows/ci.yml")).toBe(true);
    expect(globsPotentiallyOverlap("packages/*/src/**", "packages/foo/src/a/b/c.ts")).toBe(true);
    expect(globsPotentiallyOverlap("a/**/b", "a/b")).toBe(true);
    expect(globsPotentiallyOverlap("a/**/b", "a/x/y/b")).toBe(true);
  });

  it("reports disjoint shared surfaces as non-overlapping", () => {
    expect(globsPotentiallyOverlap("packages/forge/**", "packages/conflicts/**")).toBe(false);
    expect(globsPotentiallyOverlap("packages/*/src/**", "packages/*/test/**")).toBe(false);
    expect(globsPotentiallyOverlap("packages/forge/**", "apps/cli/**")).toBe(false);
    expect(globsPotentiallyOverlap("**/*.yml", "**/*.ts")).toBe(false);
  });

  it("handles nested wildcard combinations", () => {
    expect(globsPotentiallyOverlap("docs/*.md", "docs/runbooks/*.md")).toBe(false);
    expect(globsPotentiallyOverlap("docs/**/*.md", "docs/runbooks/*.md")).toBe(true);
    expect(globsPotentiallyOverlap("*", "a/b")).toBe(false);
    expect(globsPotentiallyOverlap("**", "a/b")).toBe(true);
  });
});

describe("globMatchesPath", () => {
  it("matches exact paths after normalization", () => {
    expect(globMatchesPath("package.json", "package.json")).toBe(true);
    expect(globMatchesPath("package.json", "pnpm-lock.yaml")).toBe(false);
    expect(globMatchesPath("./packages/core/src/index.ts", "packages/core/src/index.ts")).toBe(true);
    expect(globMatchesPath("packages//core/src/index.ts", "./packages/core/src/index.ts")).toBe(true);
    expect(globMatchesPath("packages\\core\\src\\index.ts", "packages/core/src/index.ts")).toBe(true);
    expect(globMatchesPath("packages/core/", "packages/core")).toBe(true);
  });

  it("returns false for empty patterns or paths", () => {
    expect(globMatchesPath("", "package.json")).toBe(false);
    expect(globMatchesPath("package.json", "")).toBe(false);
    expect(globMatchesPath("", "")).toBe(false);
    expect(globMatchesPath(".", "package.json")).toBe(false);
    expect(globMatchesPath("package.json", ".")).toBe(false);
    expect(globMatchesPath("   ", "package.json")).toBe(false);
  });

  it("matches single-segment * and ? wildcards without crossing path segments", () => {
    expect(globMatchesPath("packages/*", "packages/core")).toBe(true);
    expect(globMatchesPath("packages/*", "packages/core/src")).toBe(false);
    expect(globMatchesPath("packages/*.ts", "packages/index.ts")).toBe(true);
    expect(globMatchesPath("packages/*.ts", "packages/index.js")).toBe(false);
    expect(globMatchesPath("file?.ts", "file1.ts")).toBe(true);
    expect(globMatchesPath("file?.ts", "file10.ts")).toBe(false);
    expect(globMatchesPath("file?.ts", "file.ts")).toBe(false);
    expect(globMatchesPath("a*b*c", "axxbyyc")).toBe(true);
    expect(globMatchesPath("a*b*c", "axxbyy")).toBe(false);
  });

  it("matches ** as zero or more path segments", () => {
    expect(globMatchesPath("a/**/b", "a/b")).toBe(true);
    expect(globMatchesPath("a/**/b", "a/x/b")).toBe(true);
    expect(globMatchesPath("a/**/b", "a/x/y/b")).toBe(true);
    expect(globMatchesPath("a/**/b", "a/x/y/c")).toBe(false);
    expect(globMatchesPath("packages/core/**", "packages/core/src/a.ts")).toBe(true);
    expect(globMatchesPath("packages/core/**", "packages/conflicts/src/a.ts")).toBe(false);
    expect(globMatchesPath("**/*.ts", "a.ts")).toBe(true);
    expect(globMatchesPath("**/*.ts", "src/a.ts")).toBe(true);
    expect(globMatchesPath("**/*.ts", "src/a.js")).toBe(false);
    expect(globMatchesPath("packages/**/*.ts", "packages/conflicts/index.ts")).toBe(true);
    expect(globMatchesPath("packages/**/*.ts", "packages/a/b/c/index.ts")).toBe(true);
    expect(globMatchesPath("packages/**/*.ts", "apps/a/b/c/index.ts")).toBe(false);
    expect(globMatchesPath("**", "a/b/c")).toBe(true);
  });

  it("treats wildcard characters in filePath as literal characters", () => {
    expect(globMatchesPath("src/*.ts", "src/foo.ts")).toBe(true);
    expect(globMatchesPath("src/?.ts", "src/a.ts")).toBe(true);
    expect(globMatchesPath("src/?.ts", "src/*.ts")).toBe(true);
    expect(globMatchesPath("src/*.ts", "src/?.ts")).toBe(true);
    expect(globMatchesPath("src/a.ts", "src/*.ts")).toBe(false);
    expect(globMatchesPath("src/a.ts", "src/?.ts")).toBe(false);
    expect(globMatchesPath("src/?.ts", "src/a*.ts")).toBe(false);
    expect(globMatchesPath("src/??.ts", "src/*?.ts")).toBe(true);
  });
});
