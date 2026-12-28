import { describe, expect, it } from "vitest";
import type { ChangeProvenance, ContractFileEntry, ContractHash, SdoPrMeta } from "@gremlin961/sdo-core";
import { detectPortfolioConflicts, type OpenImplContractState } from "./detector.js";
import { buildPortfolioSnapshot, type RawChangeSnapshotInput } from "./snapshot.js";

function manifestYaml(options: {
  dependsOn?: Array<{ change: string; mode: string; reason: string }>;
  sharedSurfaces?: string[];
} = {}): string {
  const lines = ["version: 1", "lane: feature"];
  if (!options.dependsOn || options.dependsOn.length === 0) {
    lines.push("depends_on: []");
  } else {
    lines.push("depends_on:");
    for (const dependency of options.dependsOn) {
      lines.push(`  - change: ${dependency.change}`);
      lines.push(`    mode: ${dependency.mode}`);
      lines.push(`    reason: ${dependency.reason}`);
    }
  }
  if (!options.sharedSurfaces || options.sharedSurfaces.length === 0) {
    lines.push("shared_surfaces: []");
  } else {
    lines.push("shared_surfaces:");
    for (const surface of options.sharedSurfaces) {
      lines.push(`  - "${surface}"`);
    }
  }
  lines.push("contract_files: []");
  return lines.join("\n");
}

function specFile(capability: string, markdown: string): ContractFileEntry {
  return { path: `specs/${capability}/spec.md`, content: markdown };
}

function rawChange(
  change: string,
  provenance: ChangeProvenance,
  options: {
    specs?: ContractFileEntry[];
    designMarkdown?: string | null;
    manifest?: ReturnType<typeof manifestYaml>;
  } = {},
): RawChangeSnapshotInput {
  return {
    change,
    coordinationYaml: options.manifest ?? manifestYaml(),
    provenance,
    specs: options.specs ?? [specFile(change, "## ADDED Requirements\n### Requirement: Base\n")],
    designMarkdown: options.designMarkdown ?? null,
  };
}

function mainProvenance(): ChangeProvenance {
  return { source: "main" };
}

function specPrProvenance(prNumber: number, author: string): ChangeProvenance {
  return {
    source: "open-spec-pr",
    prNumber,
    prUrl: `https://example.test/pr/${prNumber}`,
    author,
  };
}

function implPrState(
  change: string,
  prNumber: number,
  author: string,
  upstreamContracts: Record<string, ContractHash> = {},
  mergedArchivedUpstreams?: string[],
): OpenImplContractState {
  const meta: SdoPrMeta = {
    version: "v1",
    change,
    phase: "impl",
    ...(Object.keys(upstreamContracts).length > 0
      ? { upstream_contracts: upstreamContracts }
      : {}),
  };
  return {
    change,
    prNumber,
    author,
    meta,
    ...(mergedArchivedUpstreams !== undefined ? { mergedArchivedUpstreams } : {}),
  };
}

describe("detectPortfolioConflicts: delta-spec collisions and capability co-edit", () => {
  it("emits delta-requirement-collision error with provenance for same requirement across changes (case-insensitive)", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          specs: [
            specFile(
              "sdo-core",
              "## MODIFIED Requirements\n### Requirement: Dependency Resolution\nUpdated.\n",
            ),
          ],
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [
        rawChange("beta", specPrProvenance(12, "alice"), {
          specs: [
            specFile(
              "sdo-core",
              "## MODIFIED Requirements\n### Requirement: dependency   resolution\nOther.\n",
            ),
          ],
        }),
      ],
      openImplAmendments: [],
    });

    const report = detectPortfolioConflicts({ snapshot });

    const collisions = report.findings.filter(
      (finding) => finding.kind === "delta-requirement-collision",
    );
    expect(collisions).toHaveLength(1);
    const collision = collisions[0]!;
    expect(collision.severity).toBe("error");
    expect(collision.capability).toBe("sdo-core");
    expect(collision.requirement?.toLowerCase()).toContain("dependency");
    expect(collision.changes).toEqual(["alpha", "beta"]);
    expect(collision.provenance).toEqual([
      { change: "alpha", source: "main" },
      { change: "beta", source: "open-spec-pr", prNumber: 12, author: "alice" },
    ]);
    expect(report.hasErrors).toBe(true);
    expect(report.reconcileReasonsByChange).toEqual({});
  });

  it("detects collisions against RENAMED FROM and TO requirement names", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          specs: [
            specFile(
              "sdo-core",
              [
                "## RENAMED Requirements",
                "- FROM: `### Requirement: Old Resolution`",
                "- TO: `### Requirement: New Resolution`",
              ].join("\n"),
            ),
          ],
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [
        rawChange("beta", specPrProvenance(15, "bob"), {
          specs: [
            specFile(
              "sdo-core",
              [
                "## MODIFIED Requirements",
                "### Requirement: Old Resolution",
                "## REMOVED Requirements",
                "### Requirement: New Resolution",
              ].join("\n"),
            ),
          ],
        }),
      ],
      openImplAmendments: [],
    });

    const report = detectPortfolioConflicts({ snapshot });
    const collisions = report.findings.filter(
      (finding) => finding.kind === "delta-requirement-collision",
    );
    expect(collisions.map((finding) => finding.requirement).sort()).toEqual([
      "New Resolution",
      "Old Resolution",
    ]);
    expect(collisions.every((finding) => finding.severity === "error")).toBe(true);
    expect(report.hasErrors).toBe(true);
  });

  it("emits capability-co-edit warning for disjoint requirements in the same capability", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          specs: [specFile("sdo-core", "## ADDED Requirements\n### Requirement: First\n")],
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [
        rawChange("beta", specPrProvenance(18, "carol"), {
          specs: [specFile("sdo-core", "## ADDED Requirements\n### Requirement: Second\n")],
        }),
      ],
      openImplAmendments: [],
    });

    const report = detectPortfolioConflicts({ snapshot });

    expect(report.findings.filter((finding) => finding.kind === "delta-requirement-collision")).toEqual([]);
    const coEdits = report.findings.filter((finding) => finding.kind === "capability-co-edit");
    expect(coEdits).toHaveLength(1);
    expect(coEdits[0]!.severity).toBe("warning");
    expect(coEdits[0]!.capability).toBe("sdo-core");
    expect(coEdits[0]!.changes).toEqual(["alpha", "beta"]);
    expect(report.hasErrors).toBe(false);
  });

  it("uses open Impl PR amended specs as the effective delta view with open-impl-pr provenance", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          specs: [specFile("sdo-core", "## ADDED Requirements\n### Requirement: Baseline\n")],
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [
        rawChange("beta", specPrProvenance(21, "dave"), {
          specs: [specFile("sdo-core", "## ADDED Requirements\n### Requirement: Mid-flight\n")],
        }),
      ],
      openImplAmendments: [
        {
          change: "alpha",
          prNumber: 7,
          prUrl: "https://example.test/pr/7",
          author: "erin",
          headSha: "abc",
          specs: [specFile("sdo-core", "## MODIFIED Requirements\n### Requirement: Mid-flight\n")],
          designMarkdown: null,
        },
      ],
    });

    const report = detectPortfolioConflicts({ snapshot });
    const collision = report.findings.find(
      (finding) => finding.kind === "delta-requirement-collision",
    );
    expect(collision).toBeDefined();
    expect(collision!.changes).toEqual(["alpha", "beta"]);
    expect(collision!.provenance).toEqual([
      { change: "alpha", source: "open-impl-pr", prNumber: 7, author: "erin" },
      { change: "beta", source: "open-spec-pr", prNumber: 21, author: "dave" },
    ]);
  });
});

describe("detectPortfolioConflicts: shared-surface-overlap", () => {
  it("emits shared-surface-overlap warning for overlapping directory wildcard and concrete path", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          manifest: manifestYaml({ sharedSurfaces: [".github/workflows/*"] }),
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [
        rawChange("beta", specPrProvenance(25, "frank"), {
          manifest: manifestYaml({ sharedSurfaces: [".github/workflows/ci.yml"] }),
        }),
      ],
      openImplAmendments: [],
    });

    const report = detectPortfolioConflicts({ snapshot });
    const overlaps = report.findings.filter(
      (finding) => finding.kind === "shared-surface-overlap",
    );
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0]!.severity).toBe("warning");
    expect(overlaps[0]!.changes).toEqual(["alpha", "beta"]);
    expect(overlaps[0]!.surfaceA).toBe(".github/workflows/*");
    expect(overlaps[0]!.surfaceB).toBe(".github/workflows/ci.yml");
    expect(overlaps[0]!.provenance[1]).toEqual({
      change: "beta",
      source: "open-spec-pr",
      prNumber: 25,
      author: "frank",
    });
    expect(report.hasErrors).toBe(false);
  });

  it("emits overlap for identical concrete shared surfaces and no finding for disjoint surfaces", () => {
    const identical = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          manifest: manifestYaml({ sharedSurfaces: ["pnpm-lock.yaml"] }),
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [
        rawChange("beta", specPrProvenance(26, "grace"), {
          manifest: manifestYaml({ sharedSurfaces: ["pnpm-lock.yaml"] }),
        }),
      ],
      openImplAmendments: [],
    });
    expect(
      detectPortfolioConflicts({ snapshot: identical }).findings.filter(
        (finding) => finding.kind === "shared-surface-overlap",
      ),
    ).toHaveLength(1);

    const disjoint = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          manifest: manifestYaml({ sharedSurfaces: ["packages/forge/**"] }),
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [
        rawChange("beta", specPrProvenance(27, "heidi"), {
          manifest: manifestYaml({ sharedSurfaces: ["packages/conflicts/**"] }),
        }),
      ],
      openImplAmendments: [],
    });
    expect(
      detectPortfolioConflicts({ snapshot: disjoint }).findings.filter(
        (finding) => finding.kind === "shared-surface-overlap",
      ),
    ).toEqual([]);
  });
});

describe("detectPortfolioConflicts: contract drift and reconciliation", () => {
  it("emits contract-drift error and reconcile reason when recorded upstream hash differs from committed upstream", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          designMarkdown: "## Interface Contracts\n```ts\nexport const current = true;\n```\n",
        }),
        rawChange("beta", mainProvenance()),
      ],
      archivedChanges: [],
      openSpecPrChanges: [],
      openImplAmendments: [],
    });
    const alphaHash = snapshot.changes.find((entry) => entry.change === "alpha")!.contractHash;
    const staleHash: ContractHash = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    const report = detectPortfolioConflicts({
      snapshot,
      openImplPrs: [
        implPrState("beta", 40, "ivan", { alpha: staleHash }),
      ],
    });

    const drift = report.findings.filter((finding) => finding.kind === "contract-drift");
    expect(drift).toHaveLength(1);
    const finding = drift[0]!;
    expect(finding.severity).toBe("error");
    expect(finding.upstreamChange).toBe("alpha");
    expect(finding.expectedHash).toBe(staleHash);
    expect(finding.actualHash).toBe(alphaHash);
    expect(finding.changes).toEqual(["beta", "alpha"]);
    expect(finding.provenance).toEqual([
      { change: "beta", source: "open-impl-pr", prNumber: 40, author: "ivan" },
      { change: "alpha", source: "main" },
    ]);
    expect(report.hasErrors).toBe(true);
    expect(report.reconcileReasonsByChange.beta).toHaveLength(1);
    expect(report.reconcileReasonsByChange.beta![0]).toContain("alpha");
    expect(report.reconcileReasonsByChange.beta![0]).toContain(alphaHash);
  });

  it("emits pending-contract-drift warning naming the upstream open Impl PR before it merges", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          designMarkdown: "## Interface Contracts\n```ts\nexport const baseline = true;\n```\n",
        }),
        rawChange("beta", mainProvenance()),
      ],
      archivedChanges: [],
      openSpecPrChanges: [],
      openImplAmendments: [
        {
          change: "alpha",
          prNumber: 7,
          prUrl: "https://example.test/pr/7",
          author: "judy",
          headSha: "def",
          specs: [specFile("alpha", "## ADDED Requirements\n### Requirement: Base\n")],
          designMarkdown: "## Interface Contracts\n```ts\nexport const amended = true;\n```\n",
        },
      ],
    });
    const alphaEntry = snapshot.changes.find((entry) => entry.change === "alpha")!;
    const baselineHash = alphaEntry.contractHash;
    const amendedHash = alphaEntry.inFlightImplAmendment!.contractHash;
    expect(amendedHash).not.toBe(baselineHash);

    const report = detectPortfolioConflicts({
      snapshot,
      openImplPrs: [
        implPrState("beta", 41, "karl", { alpha: baselineHash }),
      ],
    });

    expect(report.findings.filter((finding) => finding.kind === "contract-drift")).toEqual([]);
    const pending = report.findings.filter(
      (finding) => finding.kind === "pending-contract-drift",
    );
    expect(pending).toHaveLength(1);
    const finding = pending[0]!;
    expect(finding.severity).toBe("warning");
    expect(finding.message).toContain("#7");
    expect(finding.upstreamChange).toBe("alpha");
    expect(finding.expectedHash).toBe(baselineHash);
    expect(finding.actualHash).toBe(amendedHash);
    expect(finding.provenance).toEqual([
      { change: "beta", source: "open-impl-pr", prNumber: 41, author: "karl" },
      { change: "alpha", source: "open-impl-pr", prNumber: 7, author: "judy" },
    ]);
    expect(report.hasErrors).toBe(false);
    expect(report.reconcileReasonsByChange).toEqual({});
  });

  it("does not emit pending-contract-drift when the amendment hash matches the recorded hash", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          designMarkdown: "## Interface Contracts\n```ts\nexport const baseline = true;\n```\n",
        }),
        rawChange("beta", mainProvenance()),
      ],
      archivedChanges: [],
      openSpecPrChanges: [],
      openImplAmendments: [
        {
          change: "alpha",
          prNumber: 7,
          prUrl: "https://example.test/pr/7",
          author: "judy",
          headSha: "def",
          specs: [specFile("alpha", "## ADDED Requirements\n### Requirement: Base\n")],
          designMarkdown: "## Interface Contracts\n```ts\nexport const amended = true;\n```\n",
        },
      ],
    });
    const alphaEntry = snapshot.changes.find((entry) => entry.change === "alpha")!;
    const amendedHash = alphaEntry.inFlightImplAmendment!.contractHash;

    const report = detectPortfolioConflicts({
      snapshot,
      openImplPrs: [implPrState("beta", 42, "liam", { alpha: amendedHash })],
    });

    // Baseline differs from recorded hash, so this is committed drift rather than pending drift.
    expect(
      report.findings.some((finding) => finding.kind === "pending-contract-drift"),
    ).toBe(false);
  });

  it("emits upstream-contract-archived error when archived contract upstream is unreconciled", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("beta", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "alpha", mode: "contract", reason: "uses alpha seam" }],
          }),
        }),
      ],
      archivedChanges: ["alpha"],
      openSpecPrChanges: [],
      openImplAmendments: [],
    });
    const finalHash: ContractHash = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const oldHash: ContractHash = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

    const report = detectPortfolioConflicts({
      snapshot,
      openImplPrs: [
        implPrState("beta", 50, "mallory", { alpha: oldHash }, []),
      ],
      archivedContractHashes: { alpha: finalHash },
    });

    const archived = report.findings.filter(
      (finding) => finding.kind === "upstream-contract-archived",
    );
    expect(archived).toHaveLength(1);
    const finding = archived[0]!;
    expect(finding.severity).toBe("error");
    expect(finding.upstreamChange).toBe("alpha");
    expect(finding.expectedHash).toBe(oldHash);
    expect(finding.actualHash).toBe(finalHash);
    expect(finding.changes).toEqual(["beta", "alpha"]);
    expect(report.hasErrors).toBe(true);
    expect(report.reconcileReasonsByChange.beta).toHaveLength(1);
    expect(report.reconcileReasonsByChange.beta![0]).toContain("alpha");
  });

  it("does not emit upstream-contract-archived when merged and reconciled against final archived hash", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("beta", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "alpha", mode: "contract", reason: "uses alpha seam" }],
          }),
        }),
      ],
      archivedChanges: ["alpha"],
      openSpecPrChanges: [],
      openImplAmendments: [],
    });
    const finalHash: ContractHash = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

    const report = detectPortfolioConflicts({
      snapshot,
      openImplPrs: [
        implPrState("beta", 51, "nina", { alpha: finalHash }, ["alpha"]),
      ],
      archivedContractHashes: { alpha: finalHash },
    });

    expect(
      report.findings.filter((finding) => finding.kind === "upstream-contract-archived"),
    ).toEqual([]);
    expect(report.reconcileReasonsByChange).toEqual({});
  });

  it("emits upstream-contract-archived when archived upstream is not merged or recorded hash is missing", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("beta", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "alpha", mode: "contract", reason: "uses alpha seam" }],
          }),
        }),
      ],
      archivedChanges: ["alpha"],
      openSpecPrChanges: [],
      openImplAmendments: [],
    });
    const finalHash: ContractHash = "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";

    const notMerged = detectPortfolioConflicts({
      snapshot,
      openImplPrs: [implPrState("beta", 52, "oscar", { alpha: finalHash }, [])],
      archivedContractHashes: { alpha: finalHash },
    });
    expect(
      notMerged.findings.filter((finding) => finding.kind === "upstream-contract-archived"),
    ).toHaveLength(1);

    const missingRecorded = detectPortfolioConflicts({
      snapshot,
      openImplPrs: [implPrState("beta", 53, "peggy", {}, ["alpha"])],
      archivedContractHashes: { alpha: finalHash },
    });
    expect(
      missingRecorded.findings.filter((finding) => finding.kind === "upstream-contract-archived"),
    ).toHaveLength(1);
  });

  it("ignores archived upstream entries for hard dependencies and absent upstreams", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("beta", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "alpha", mode: "hard", reason: "code dependency" }],
          }),
        }),
      ],
      archivedChanges: ["alpha"],
      openSpecPrChanges: [],
      openImplAmendments: [],
    });
    const report = detectPortfolioConflicts({
      snapshot,
      openImplPrs: [implPrState("beta", 54, "quinn", { alpha: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" }, [])],
    });
    expect(report.findings.filter((finding) => finding.kind === "upstream-contract-archived")).toEqual([]);
  });
});

describe("detectPortfolioConflicts: filtering and clean portfolios", () => {
  it("supports targetChange filtering of findings and reconcile reasons", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          specs: [specFile("sdo-core", "## ADDED Requirements\n### Requirement: Shared\n")],
          manifest: manifestYaml({ sharedSurfaces: ["pnpm-lock.yaml"] }),
        }),
        rawChange("beta", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "gamma", mode: "contract", reason: "uses gamma" }],
          }),
        }),
        rawChange("gamma", mainProvenance()),
        rawChange("delta", mainProvenance(), {
          specs: [specFile("other-cap", "## ADDED Requirements\n### Requirement: Solo\n")],
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [
        rawChange("epsilon", specPrProvenance(60, "rita"), {
          specs: [specFile("sdo-core", "## MODIFIED Requirements\n### Requirement: Shared\n")],
        }),
      ],
      openImplAmendments: [],
    });
    const gammaHash = snapshot.changes.find((entry) => entry.change === "gamma")!.contractHash;
    const staleHash: ContractHash = "sha256:1111111111111111111111111111111111111111111111111111111111111111";

    const full = detectPortfolioConflicts({
      snapshot,
      openImplPrs: [implPrState("beta", 61, "sam", { gamma: staleHash })],
      targetChange: "alpha",
    });

    expect(full.findings.length).toBeGreaterThan(0);
    expect(full.findings.every((finding) => finding.changes.includes("alpha"))).toBe(true);
    expect(full.findings.some((finding) => finding.kind === "contract-drift")).toBe(false);
    expect(full.reconcileReasonsByChange.beta).toBeUndefined();

    const betaFiltered = detectPortfolioConflicts({
      snapshot,
      openImplPrs: [implPrState("beta", 62, "sam", { gamma: staleHash })],
      targetChange: "beta",
    });
    expect(betaFiltered.findings.some((finding) => finding.kind === "contract-drift")).toBe(true);
    expect(betaFiltered.findings.every((finding) => finding.changes.includes("beta"))).toBe(true);
    expect(betaFiltered.reconcileReasonsByChange.beta).toHaveLength(1);
    expect(betaFiltered.hasErrors).toBe(true);
    // Keep the gamma hash referenced for readability of fixture intent.
    expect(gammaHash).not.toBe(staleHash);
  });

  it("returns an empty report for a clean portfolio", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          specs: [specFile("cap-one", "## ADDED Requirements\n### Requirement: One\n")],
          manifest: manifestYaml({ sharedSurfaces: ["packages/one/**"] }),
        }),
        rawChange("beta", mainProvenance(), {
          specs: [specFile("cap-two", "## ADDED Requirements\n### Requirement: Two\n")],
          manifest: manifestYaml({ sharedSurfaces: ["packages/two/**"] }),
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [],
      openImplAmendments: [],
    });

    const report = detectPortfolioConflicts({ snapshot });
    expect(report).toEqual({
      findings: [],
      hasErrors: false,
      reconcileReasonsByChange: {},
    });
  });

  it("suppresses shared-surface-overlap across transitive hard-first chains while preserving contract-mode and sibling warnings", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("core", mainProvenance(), {
          manifest: manifestYaml({ sharedSurfaces: ["src/server.ts"] }),
        }),
        rawChange("shortener", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "core", mode: "contract", reason: "uses core seam" }],
            sharedSurfaces: ["src/server.ts"],
          }),
        }),
        rawChange("analytics", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "core", mode: "contract", reason: "uses core seam" }],
            sharedSurfaces: ["src/server.ts"],
          }),
        }),
        rawChange("rate-limit", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [
              { change: "shortener", mode: "hard", reason: "needs shortener landed" },
              { change: "analytics", mode: "hard", reason: "needs analytics landed" },
            ],
            sharedSurfaces: ["src/server.ts"],
          }),
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [],
      openImplAmendments: [],
    });

    const report = detectPortfolioConflicts({ snapshot });
    const surfacePairs = report.findings
      .filter((finding) => finding.kind === "shared-surface-overlap")
      .map((finding) => finding.changes.join("+"));

    // rate-limit cannot run concurrently with shortener, analytics, OR core (hard -> contract chain)
    expect(surfacePairs.some((pair) => pair.includes("rate-limit"))).toBe(false);
    // contract-mode children and parallel siblings CAN run concurrently and retain warnings
    expect(surfacePairs).toEqual([
      "analytics+core",
      "analytics+shortener",
      "core+shortener",
    ]);
  });

  it("handles cyclic hard dependencies safely without infinite looping during shared-surface checks", () => {
    const snapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("cycle-a", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "cycle-b", mode: "hard", reason: "loop" }],
            sharedSurfaces: ["shared.ts"],
          }),
        }),
        rawChange("cycle-b", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "cycle-a", mode: "hard", reason: "loop" }],
            sharedSurfaces: ["shared.ts"],
          }),
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [],
      openImplAmendments: [],
    });

    const report = detectPortfolioConflicts({ snapshot });
    expect(
      report.findings.filter((finding) => finding.kind === "shared-surface-overlap"),
    ).toEqual([]);
  });

  it("excludes downstream-owned contract-drift and upstream-contract-archived errors when targetChange is the upstream while keeping pending-contract-drift warnings", () => {
    const staleHash: ContractHash =
      "sha256:1111111111111111111111111111111111111111111111111111111111111111";

    // Case 1: committed upstream contract changed -> contract-drift belongs to downstream 'beta'
    const driftSnapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          designMarkdown: "## Interface Contracts\n\n```ts\nexport type A = 2;\n```\n",
        }),
        rawChange("beta", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "alpha", mode: "contract", reason: "uses alpha" }],
          }),
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [],
      openImplAmendments: [],
    });

    const alphaDrift = detectPortfolioConflicts({
      snapshot: driftSnapshot,
      openImplPrs: [implPrState("beta", 71, "sam", { alpha: staleHash })],
      targetChange: "alpha",
    });
    expect(alphaDrift.hasErrors).toBe(false);
    expect(alphaDrift.findings.some((f) => f.kind === "contract-drift")).toBe(false);

    const betaDrift = detectPortfolioConflicts({
      snapshot: driftSnapshot,
      openImplPrs: [implPrState("beta", 71, "sam", { alpha: staleHash })],
      targetChange: "beta",
    });
    expect(betaDrift.hasErrors).toBe(true);
    expect(betaDrift.findings.some((f) => f.kind === "contract-drift")).toBe(true);

    // Case 2: upstream archived -> upstream-contract-archived belongs to downstream 'beta'
    const archivedSnapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("beta", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "alpha", mode: "contract", reason: "uses alpha" }],
          }),
        }),
      ],
      archivedChanges: ["alpha"],
      openSpecPrChanges: [],
      openImplAmendments: [],
    });

    const alphaArchived = detectPortfolioConflicts({
      snapshot: archivedSnapshot,
      openImplPrs: [implPrState("beta", 72, "sam", { alpha: staleHash })],
      targetChange: "alpha",
    });
    expect(alphaArchived.hasErrors).toBe(false);
    expect(
      alphaArchived.findings.some((f) => f.kind === "upstream-contract-archived"),
    ).toBe(false);

    const betaArchived = detectPortfolioConflicts({
      snapshot: archivedSnapshot,
      openImplPrs: [implPrState("beta", 72, "sam", { alpha: staleHash })],
      targetChange: "beta",
    });
    expect(betaArchived.hasErrors).toBe(true);
    expect(
      betaArchived.findings.some((f) => f.kind === "upstream-contract-archived"),
    ).toBe(true);

    // Case 3: in-flight upstream Impl amendment -> pending-contract-drift warning remains visible on upstream 'alpha'
    const pendingSnapshot = buildPortfolioSnapshot({
      mainChanges: [
        rawChange("alpha", mainProvenance(), {
          designMarkdown: "## Interface Contracts\n\n```ts\nexport type A = 1;\n```\n",
        }),
        rawChange("beta", mainProvenance(), {
          manifest: manifestYaml({
            dependsOn: [{ change: "alpha", mode: "contract", reason: "uses alpha" }],
          }),
        }),
      ],
      archivedChanges: [],
      openSpecPrChanges: [],
      openImplAmendments: [
        {
          change: "alpha",
          prNumber: 73,
          prUrl: "https://github.com/o/r/pull/73",
          author: "alice",
          headSha: "abc1234",
          specs: [],
          designMarkdown: "## Interface Contracts\n\n```ts\nexport type A = 2;\n```\n",
        },
      ],
    });
    const alphaMainHash = pendingSnapshot.changes.find((c) => c.change === "alpha")!.contractHash;
    const alphaPending = detectPortfolioConflicts({
      snapshot: pendingSnapshot,
      openImplPrs: [implPrState("beta", 74, "sam", { alpha: alphaMainHash })],
      targetChange: "alpha",
    });
    expect(alphaPending.hasErrors).toBe(false);
    expect(alphaPending.findings.some((f) => f.kind === "pending-contract-drift")).toBe(true);
  });
});
