import { describe, expect, it } from "vitest";
import { computeContractHash, extractInterfaceContracts } from "./contracts.js";

describe("extractInterfaceContracts", () => {
  it("extracts section body including ### subheadings and fenced ## lines", () => {
    const design = [
      "## Context",
      "Some context.",
      "",
      "## Interface Contracts",
      "",
      "### Exported API",
      "```ts",
      "// ## Not a heading inside backtick fence",
      "export interface Foo { id: string; }",
      "```",
      "",
      "~~~md",
      "## Not a heading inside tilde fence",
      "~~~",
      "",
      "## Risks / Trade-offs",
      "- Risk -> Mitigation",
    ].join("\n");

    const extracted = extractInterfaceContracts(design);
    expect(extracted).toBe(
      [
        "### Exported API",
        "```ts",
        "// ## Not a heading inside backtick fence",
        "export interface Foo { id: string; }",
        "```",
        "",
        "~~~md",
        "## Not a heading inside tilde fence",
        "~~~",
      ].join("\n"),
    );
  });

  it("returns null when heading is absent or empty", () => {
    expect(extractInterfaceContracts("## Context\nNo contracts here.")).toBeNull();
    expect(extractInterfaceContracts("## Interface Contracts\n   \n\n## Risks\nDone")).toBeNull();
  });
});

describe("computeContractHash", () => {
  it("is deterministic across CRLF vs LF, trailing whitespace, and input array permutations", () => {
    const hashA = computeContractHash({
      specs: [
        { path: "specs/b/spec.md", content: "## Purpose\nBeta  \n" },
        { path: "specs/a/spec.md", content: "## Purpose\nAlpha\n" },
      ],
      interfaceContractsMarkdown: "export type Id = string;\n",
      contractFiles: [
        { path: "./packages/core/src/b.ts", content: "export const b = 2;\n" },
        { path: "packages\\core\\src\\a.ts", content: "export const a = 1;  \n" },
      ],
    });

    const hashB = computeContractHash({
      specs: [
        { path: "specs/a/spec.md", content: "## Purpose\r\nAlpha\r\n" },
        { path: "specs/b/spec.md", content: "## Purpose\r\nBeta\r\n\r\n" },
      ],
      interfaceContractsMarkdown: "export type Id = string;   \r\n\r\n",
      contractFiles: [
        { path: "packages/core/src/a.ts", content: "export const a = 1;\r\n" },
        { path: "packages/core/src/b.ts", content: "export const b = 2;\r\n" },
      ],
    });

    expect(hashA).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(hashA).toBe(hashB);
  });

  it("changes whenever any spec, interface contract, or contract file changes", () => {
    const base = computeContractHash({
      specs: [{ path: "specs/sdo-core/spec.md", content: "## Purpose\nCore.\n" }],
      interfaceContractsMarkdown: "export type X = number;",
      contractFiles: [{ path: "packages/core/src/types.ts", content: "export type Y = string;" }],
    });

    const specChanged = computeContractHash({
      specs: [{ path: "specs/sdo-core/spec.md", content: "## Purpose\nCore v2.\n" }],
      interfaceContractsMarkdown: "export type X = number;",
      contractFiles: [{ path: "packages/core/src/types.ts", content: "export type Y = string;" }],
    });

    const contractChanged = computeContractHash({
      specs: [{ path: "specs/sdo-core/spec.md", content: "## Purpose\nCore.\n" }],
      interfaceContractsMarkdown: "export type X = string;",
      contractFiles: [{ path: "packages/core/src/types.ts", content: "export type Y = string;" }],
    });

    const fileChanged = computeContractHash({
      specs: [{ path: "specs/sdo-core/spec.md", content: "## Purpose\nCore.\n" }],
      interfaceContractsMarkdown: "export type X = number;",
      contractFiles: [{ path: "packages/core/src/types.ts", content: "export type Y = number;" }],
    });

    expect(specChanged).not.toBe(base);
    expect(contractChanged).not.toBe(base);
    expect(fileChanged).not.toBe(base);
  });
});
