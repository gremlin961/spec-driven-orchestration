import { describe, expect, it } from "vitest";
import { globsPotentiallyOverlap } from "./glob-overlap.js";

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
