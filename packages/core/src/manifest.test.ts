import { describe, expect, it } from "vitest";
import { parseCoordinationManifest, validateCoordinationManifest } from "./manifest.js";

describe("parseCoordinationManifest", () => {
  it("applies defaults for optional arrays and dependency mode", () => {
    const yaml = `
version: 1
lane: feature
depends_on:
  - change: sdo-schema-and-core
    reason: "Consumes shared types"
`;
    const result = parseCoordinationManifest(yaml, "github-forge-adapter");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value).toEqual({
      version: 1,
      lane: "feature",
      depends_on: [
        {
          change: "sdo-schema-and-core",
          mode: "hard",
          reason: "Consumes shared types",
        },
      ],
      shared_surfaces: [],
      contract_files: [],
    });
  });

  it("parses explicit portfolio, contract mode, shared_surfaces, and contract_files", () => {
    const yaml = `
version: 1
portfolio: v0-wedge
lane: feature
depends_on:
  - change: sdo-schema-and-core
    mode: contract
    reason: "Uses locked TS interfaces"
shared_surfaces:
  - ".github/workflows/*"
  - "package.json"
contract_files:
  - "packages/core/src/types.ts"
`;
    const result = parseCoordinationManifest(yaml, "delta-conflict-checker");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.portfolio).toBe("v0-wedge");
    expect(result.value.depends_on[0]?.mode).toBe("contract");
    expect(result.value.shared_surfaces).toEqual([".github/workflows/*", "package.json"]);
    expect(result.value.contract_files).toEqual(["packages/core/src/types.ts"]);
  });

  it("returns YAML_SYNTAX_ERROR on malformed YAML", () => {
    const result = parseCoordinationManifest("version: 1\nlane: [unclosed", "bad-yaml");
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.code).toBe("YAML_SYNTAX_ERROR");
    expect(result.diagnostics[0]?.severity).toBe("error");
    expect(result.diagnostics[0]?.change).toBe("bad-yaml");
  });

  it("rejects invalid version, lane, mode, unknown keys, and non-kebab-case change IDs", () => {
    const result = validateCoordinationManifest(
      {
        version: 2,
        lane: "bugfix",
        extraField: true,
        depends_on: [
          {
            change: "Not_Kebab_Case",
            mode: "soft",
            reason: "",
          },
        ],
        contract_files: ["/abs/path.ts", "../escape.ts"],
      },
      "invalid-change",
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.diagnostics.length).toBeGreaterThanOrEqual(4);
    expect(result.diagnostics.every((d) => d.code === "INVALID_MANIFEST")).toBe(true);
    expect(result.diagnostics.every((d) => d.severity === "error")).toBe(true);
    expect(result.diagnostics.some((d) => d.path === "version")).toBe(true);
    expect(result.diagnostics.some((d) => d.path === "lane")).toBe(true);
    expect(result.diagnostics.some((d) => d.path === "depends_on[0].change")).toBe(true);
  });

  it("rejects self-dependencies with SELF_DEPENDENCY", () => {
    const yaml = `
version: 1
lane: feature
depends_on:
  - change: alpha-change
    reason: "Self reference"
`;
    const result = parseCoordinationManifest(yaml, "alpha-change");
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.code).toBe("SELF_DEPENDENCY");
    expect(result.diagnostics[0]?.change).toBe("alpha-change");
  });
});
