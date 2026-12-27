import { describe, expect, it } from "vitest";
import { renderGraphMermaid, resolveDependencyGraph } from "./graph.js";
import type { CoordinationManifest, GraphInputNode } from "./types.js";

function makeNode(
  change: string,
  overrides: {
    source?: "main" | "open-spec-pr" | "open-impl-pr";
    prNumber?: number;
    hasInterfaceContracts?: boolean;
    depends_on?: CoordinationManifest["depends_on"];
  } = {},
): GraphInputNode {
  return {
    change,
    manifest: {
      version: 1,
      lane: "feature",
      depends_on: overrides.depends_on ?? [],
      shared_surfaces: [],
      contract_files: [],
    },
    provenance: {
      source: overrides.source ?? "main",
      ...(overrides.prNumber !== undefined ? { prNumber: overrides.prNumber } : {}),
    },
    hasInterfaceContracts: overrides.hasInterfaceContracts ?? true,
  };
}

describe("resolveDependencyGraph", () => {
  it("satisfies hard dependencies only when upstream is archived on main", () => {
    const unarchived = resolveDependencyGraph({
      activeNodes: [
        makeNode("change-a", { source: "main" }),
        makeNode("change-b", {
          source: "main",
          depends_on: [{ change: "change-a", mode: "hard", reason: "Needs runtime code" }],
        }),
      ],
      archivedChanges: [],
    });

    expect(unarchived.valid).toBe(true);
    const bUnarchived = unarchived.nodes.find((n) => n.change === "change-b");
    expect(bUnarchived?.allDependenciesSatisfied).toBe(false);
    expect(bUnarchived?.dependencies[0]?.satisfactionReason).toBe("upstream-not-archived");
    expect(unarchived.waves).toEqual([["change-a"], ["change-b"]]);

    const archived = resolveDependencyGraph({
      activeNodes: [
        makeNode("change-b", {
          source: "main",
          depends_on: [{ change: "change-a", mode: "hard", reason: "Needs runtime code" }],
        }),
      ],
      archivedChanges: ["change-a"],
    });

    expect(archived.valid).toBe(true);
    const bArchived = archived.nodes.find((n) => n.change === "change-b");
    expect(bArchived?.allDependenciesSatisfied).toBe(true);
    expect(bArchived?.dependencies[0]?.satisfactionReason).toBe("archived-on-main");
    expect(archived.waves).toEqual([["change-b"]]);
  });

  it("satisfies contract dependencies when upstream spec is merged on main with Interface Contracts", () => {
    const result = resolveDependencyGraph({
      activeNodes: [
        makeNode("sdo-schema-and-core", { source: "main", hasInterfaceContracts: true }),
        makeNode("github-forge-adapter", {
          source: "main",
          depends_on: [
            { change: "sdo-schema-and-core", mode: "contract", reason: "Uses exported TS types" },
          ],
        }),
        makeNode("delta-conflict-checker", {
          source: "main",
          depends_on: [
            { change: "sdo-schema-and-core", mode: "contract", reason: "Uses manifest & graph types" },
          ],
        }),
      ],
      archivedChanges: [],
    });

    expect(result.valid).toBe(true);
    expect(result.waves).toEqual([
      ["sdo-schema-and-core"],
      ["delta-conflict-checker", "github-forge-adapter"],
    ]);
    for (const edge of result.edges) {
      expect(edge.satisfied).toBe(true);
      expect(edge.satisfactionReason).toBe("spec-merged-on-main");
    }
  });

  it("never satisfies hard or contract dependencies from an unmerged open-spec-pr", () => {
    const result = resolveDependencyGraph({
      activeNodes: [
        makeNode("change-a", { source: "open-spec-pr", prNumber: 7, hasInterfaceContracts: true }),
        makeNode("change-b", {
          source: "open-spec-pr",
          prNumber: 8,
          depends_on: [{ change: "change-a", mode: "contract", reason: "Contract seam" }],
        }),
        makeNode("change-c", {
          source: "main",
          depends_on: [{ change: "change-a", mode: "hard", reason: "Hard dep" }],
        }),
      ],
      archivedChanges: [],
    });

    expect(result.valid).toBe(true);
    expect(result.edges).toHaveLength(2);
    for (const edge of result.edges) {
      expect(edge.satisfied).toBe(false);
      expect(edge.satisfactionReason).toBe("unmerged-spec-pr");
    }
  });

  it("reports MISSING_INTERFACE_CONTRACTS when contract upstream lacks Interface Contracts", () => {
    const result = resolveDependencyGraph({
      activeNodes: [
        makeNode("change-a", { source: "main", hasInterfaceContracts: false }),
        makeNode("change-b", {
          source: "main",
          depends_on: [{ change: "change-a", mode: "contract", reason: "Needs seam" }],
        }),
      ],
      archivedChanges: [],
    });

    expect(result.valid).toBe(false);
    expect(result.edges[0]?.satisfied).toBe(false);
    expect(result.edges[0]?.satisfactionReason).toBe("missing-interface-contracts");
    expect(result.diagnostics.some((d) => d.code === "MISSING_INTERFACE_CONTRACTS")).toBe(true);
  });

  it("detects cycles and clears waves", () => {
    const result = resolveDependencyGraph({
      activeNodes: [
        makeNode("change-a", {
          depends_on: [{ change: "change-b", mode: "hard", reason: "Loop" }],
        }),
        makeNode("change-b", {
          depends_on: [{ change: "change-a", mode: "contract", reason: "Loop" }],
        }),
      ],
      archivedChanges: [],
    });

    expect(result.valid).toBe(false);
    expect(result.waves).toEqual([]);
    expect(result.cycles).toEqual([["change-a", "change-b", "change-a"]]);
    expect(result.diagnostics.some((d) => d.code === "DEPENDENCY_CYCLE")).toBe(true);
    expect(result.nodes.every((n) => n.wave === null)).toBe(true);
  });

  it("reports DANGLING_DEPENDENCY, DUPLICATE_CHANGE_ID, and SELF_DEPENDENCY", () => {
    const result = resolveDependencyGraph({
      activeNodes: [
        makeNode("change-a", {
          depends_on: [
            { change: "change-a", mode: "hard", reason: "Self" },
            { change: "non-existent", mode: "hard", reason: "Missing" },
          ],
        }),
        makeNode("change-a"),
      ],
      archivedChanges: [],
    });

    expect(result.valid).toBe(false);
    const codes = new Set(result.diagnostics.map((d) => d.code));
    expect(codes.has("DUPLICATE_CHANGE_ID")).toBe(true);
    expect(codes.has("SELF_DEPENDENCY")).toBe(true);
    expect(codes.has("DANGLING_DEPENDENCY")).toBe(true);
  });
});

describe("renderGraphMermaid", () => {
  it("renders deterministic flowchart TD with provenance and edge mode annotations", () => {
    const graph = resolveDependencyGraph({
      activeNodes: [
        makeNode("sdo-schema-and-core", { source: "main" }),
        makeNode("github-forge-adapter", {
          source: "open-spec-pr",
          prNumber: 4,
          depends_on: [
            { change: "sdo-schema-and-core", mode: "contract", reason: "Types" },
            { change: "legacy-foundation", mode: "hard", reason: "Archived dep" },
          ],
        }),
      ],
      archivedChanges: ["legacy-foundation"],
    });

    const mermaid = renderGraphMermaid(graph);
    expect(mermaid).toBe(
      [
        "flowchart TD",
        '  n_github_forge_adapter["github-forge-adapter (open-spec-pr #4)"]',
        '  n_sdo_schema_and_core["sdo-schema-and-core (main)"]',
        '  n_legacy_foundation["legacy-foundation (archived)"]',
        "  n_legacy_foundation -->|hard| n_github_forge_adapter",
        "  n_sdo_schema_and_core -.->|contract| n_github_forge_adapter",
        "",
      ].join("\n"),
    );
  });
});
