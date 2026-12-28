import { describe, expect, it } from "vitest";
import {
  computeContractHash,
  extractInterfaceContracts,
  type ChangeProvenance,
} from "@gremlin961/sdo-core";
import {
  buildPortfolioSnapshot,
  type RawChangeSnapshotInput,
  type RawImplAmendmentInput,
} from "./snapshot.js";

function manifestYaml(options: {
  lane?: string;
  dependsOn?: Array<{ change: string; mode: string; reason: string }>;
  sharedSurfaces?: string[];
} = {}): string {
  const dependsOn = options.dependsOn ?? [];
  const sharedSurfaces = options.sharedSurfaces ?? [];
  const lines = [
    "version: 1",
    "lane: " + (options.lane ?? "feature"),
  ];
  if (dependsOn.length === 0) {
    lines.push("depends_on: []");
  } else {
    lines.push("depends_on:");
    for (const dependency of dependsOn) {
      lines.push(`  - change: ${dependency.change}`);
      lines.push(`    mode: ${dependency.mode}`);
      lines.push(`    reason: ${dependency.reason}`);
    }
  }
  if (sharedSurfaces.length === 0) {
    lines.push("shared_surfaces: []");
  } else {
    lines.push("shared_surfaces:");
    for (const surface of sharedSurfaces) {
      lines.push(`  - "${surface}"`);
    }
  }
  lines.push("contract_files: []");
  return lines.join("\n");
}

function rawChange(
  change: string,
  provenance: ChangeProvenance,
  overrides: Partial<RawChangeSnapshotInput> = {},
): RawChangeSnapshotInput {
  return {
    change,
    coordinationYaml: manifestYaml(),
    provenance,
    specs: [
      {
        path: `specs/${change}/spec.md`,
        content: "## ADDED Requirements\n### Requirement: Base\n",
      },
    ],
    designMarkdown: null,
    ...overrides,
  };
}

describe("buildPortfolioSnapshot", () => {
  it("merges main and open Spec PRs with distinct provenance, manifests, and contract hashes", () => {
    const designA = "## Context\nA\n\n## Interface Contracts\n```ts\nexport type A = string;\n```\n";
    const mainA = rawChange(
      "alpha",
      { source: "main" },
      {
        designMarkdown: designA,
        specs: [{ path: "specs/sdo-core/spec.md", content: "## ADDED Requirements\n### Requirement: Alpha\n" }],
      },
    );
    const specB = rawChange(
      "beta",
      {
        source: "open-spec-pr",
        prNumber: 12,
        prUrl: "https://example.test/pr/12",
        author: "alice",
        headSha: "abc123",
      },
      {
        coordinationYaml: manifestYaml({ sharedSurfaces: ["pnpm-lock.yaml"] }),
      },
    );

    const snapshot = buildPortfolioSnapshot({
      mainChanges: [mainA],
      archivedChanges: ["archived-one"],
      openSpecPrChanges: [specB],
      openImplAmendments: [],
    });

    expect(snapshot.diagnostics).toEqual([]);
    expect(snapshot.archivedChanges).toEqual(["archived-one"]);
    expect(snapshot.changes.map((entry) => entry.change)).toEqual(["alpha", "beta"]);

    const alpha = snapshot.changes[0]!;
    expect(alpha.provenance).toEqual({ source: "main" });
    expect(alpha.manifest.lane).toBe("feature");
    expect(alpha.hasInterfaceContracts).toBe(true);
    expect(alpha.contractHash).toBe(
      computeContractHash({
        specs: mainA.specs,
        interfaceContractsMarkdown: extractInterfaceContracts(designA),
      }),
    );

    const beta = snapshot.changes[1]!;
    expect(beta.provenance).toEqual({
      source: "open-spec-pr",
      prNumber: 12,
      prUrl: "https://example.test/pr/12",
      author: "alice",
      headSha: "abc123",
    });
    expect(beta.manifest.shared_surfaces).toEqual(["pnpm-lock.yaml"]);
    expect(beta.hasInterfaceContracts).toBe(false);
    expect(beta.contractHash).toBe(
      computeContractHash({
        specs: specB.specs,
        interfaceContractsMarkdown: null,
      }),
    );
    expect(beta.inFlightImplAmendment).toBeUndefined();
  });

  it("attaches open Impl PR amendments without mutating baseline main provenance or contractHash", () => {
    const mainA = rawChange("alpha", { source: "main" });
    const amendedSpecs = [
      {
        path: "specs/sdo-core/spec.md",
        content: "## MODIFIED Requirements\n### Requirement: Alpha Amended\n",
      },
    ];
    const amendmentDesign = "## Interface Contracts\n~~~ts\nexport type Amended = number;\n~~~\n";
    const amendment: RawImplAmendmentInput = {
      change: "alpha",
      prNumber: 7,
      prUrl: "https://example.test/pr/7",
      author: "bob",
      headSha: "deadbeef",
      specs: amendedSpecs,
      designMarkdown: amendmentDesign,
      contractFiles: [{ path: "packages/conflicts/src/index.ts", content: "export {};\n" }],
    };

    const snapshot = buildPortfolioSnapshot({
      mainChanges: [mainA],
      archivedChanges: [],
      openSpecPrChanges: [],
      openImplAmendments: [amendment],
    });

    expect(snapshot.diagnostics).toEqual([]);
    const entry = snapshot.changes[0]!;
    const baselineHash = computeContractHash({
      specs: mainA.specs,
      interfaceContractsMarkdown: null,
    });
    const amendedHash = computeContractHash({
      specs: amendedSpecs,
      interfaceContractsMarkdown: extractInterfaceContracts(amendmentDesign),
      contractFiles: amendment.contractFiles,
    });

    expect(entry.provenance).toEqual({ source: "main" });
    expect(entry.contractHash).toBe(baselineHash);
    expect(entry.inFlightImplAmendment).toEqual({
      prNumber: 7,
      prUrl: "https://example.test/pr/7",
      author: "bob",
      headSha: "deadbeef",
      specs: amendedSpecs,
      hasInterfaceContracts: true,
      contractHash: amendedHash,
    });
    expect(entry.inFlightImplAmendment?.contractHash).not.toBe(entry.contractHash);
  });

  it("emits DUPLICATE_SPEC_PR diagnostics naming both PR numbers and keeps the first entry", () => {
    const first = rawChange("beta", {
      source: "open-spec-pr",
      prNumber: 12,
      author: "alice",
    });
    const second = rawChange("beta", {
      source: "open-spec-pr",
      prNumber: 14,
      author: "carol",
    });

    const snapshot = buildPortfolioSnapshot({
      mainChanges: [],
      archivedChanges: [],
      openSpecPrChanges: [first, second],
      openImplAmendments: [],
    });

    expect(snapshot.changes).toHaveLength(1);
    expect(snapshot.changes[0]!.provenance.prNumber).toBe(12);
    expect(snapshot.diagnostics).toHaveLength(1);
    const diagnostic = snapshot.diagnostics[0]!;
    expect(diagnostic.code).toBe("DUPLICATE_SPEC_PR");
    expect(diagnostic.severity).toBe("error");
    expect(diagnostic.change).toBe("beta");
    expect(diagnostic.message).toContain("#12");
    expect(diagnostic.message).toContain("#14");
  });

  it("never allows unmerged Spec PRs to overwrite committed main entries", () => {
    const mainA = rawChange("alpha", { source: "main" });
    const specA = rawChange("alpha", {
      source: "open-spec-pr",
      prNumber: 20,
      author: "mallory",
    });

    const snapshot = buildPortfolioSnapshot({
      mainChanges: [mainA],
      archivedChanges: [],
      openSpecPrChanges: [specA],
      openImplAmendments: [],
    });

    expect(snapshot.changes).toHaveLength(1);
    expect(snapshot.changes[0]!.provenance).toEqual({ source: "main" });
  });

  it("forwards @sdo/core diagnostics for invalid manifests in main and Spec PRs and continues processing valid changes", () => {
    const invalidMain = rawChange(
      "broken-main",
      { source: "main" },
      { coordinationYaml: "version: 1\nlane: invalid-lane\n" },
    );
    const invalidSpec = rawChange(
      "broken-spec",
      { source: "open-spec-pr", prNumber: 33, author: "dana" },
      { coordinationYaml: "version: 1\nlane: feature\nunknown_key: true\n" },
    );
    const yamlSyntaxError = rawChange(
      "malformed-spec",
      { source: "open-spec-pr", prNumber: 34, author: "dana" },
      { coordinationYaml: "version: [unterminated\nlane: feature\n" },
    );
    const valid = rawChange("valid-change", { source: "main" });

    const snapshot = buildPortfolioSnapshot({
      mainChanges: [invalidMain, valid],
      archivedChanges: [],
      openSpecPrChanges: [invalidSpec, yamlSyntaxError],
      openImplAmendments: [],
    });

    expect(snapshot.changes.map((entry) => entry.change)).toEqual(["valid-change"]);
    expect(snapshot.diagnostics.every((diagnostic) => diagnostic.severity === "error")).toBe(true);

    const brokenMainDiagnostic = snapshot.diagnostics.find(
      (diagnostic) => diagnostic.change === "broken-main",
    );
    expect(brokenMainDiagnostic?.code).toBe("INVALID_MANIFEST");

    const brokenSpecDiagnostic = snapshot.diagnostics.find(
      (diagnostic) => diagnostic.change === "broken-spec",
    );
    expect(brokenSpecDiagnostic?.code).toBe("INVALID_MANIFEST");

    const yamlDiagnostic = snapshot.diagnostics.find(
      (diagnostic) => diagnostic.change === "malformed-spec",
    );
    expect(yamlDiagnostic?.code).toBe("YAML_SYNTAX_ERROR");
  });

  it("includes contractFiles in contract hash computation and dedupes archived changes", () => {
    const contractFiles = [{ path: "packages/conflicts/src/index.ts", content: "export {};\n" }];
    const raw = rawChange("alpha", { source: "main" }, { contractFiles });
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [raw],
      archivedChanges: ["old", "old"],
      openSpecPrChanges: [],
      openImplAmendments: [],
    });

    expect(snapshot.archivedChanges).toEqual(["old"]);
    expect(snapshot.changes[0]!.contractHash).toBe(
      computeContractHash({
        specs: raw.specs,
        interfaceContractsMarkdown: null,
        contractFiles,
      }),
    );
    expect(snapshot.changes[0]!.contractHash).not.toBe(
      computeContractHash({
        specs: raw.specs,
        interfaceContractsMarkdown: null,
      }),
    );
  });
});
