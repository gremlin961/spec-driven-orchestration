import { afterEach, describe, expect, it } from "vitest";
import { computeContractHash, extractInterfaceContracts } from "@gremlin961/sdo-core";
import {
  FIXED_NOW,
  MockForgeAdapter,
  addMainChange,
  initCommittedRepo,
  makePr,
  prFilesAtHead,
  runCaptured,
  writeChange,
  type TempRepo,
} from "./__tests__/fixtures.js";
import type { BriefPayload } from "./index.js";

const repos: TempRepo[] = [];
afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.cleanup();
  }
});

function committedRepo(): TempRepo {
  const repo = initCommittedRepo();
  repos.push(repo);
  return repo;
}

const ALPHA_DESIGN =
  "## Context\n\nArchived upstream.\n\n## Interface Contracts\n\n```ts\nexport type Alpha = string;\n```\n";
const ALPHA_SPEC =
  "## ADDED Requirements\n\n### Requirement: Alpha behavior\n\nThe system SHALL provide alpha.\n\n#### Scenario: Works\n- **WHEN** invoked\n- **THEN** it works\n";
const GAMMA_DESIGN =
  "## Context\n\nGamma.\n\n## Interface Contracts\n\n```ts\nexport type Gamma = number;\n```\n";

function setupBriefRepo() {
  const repo = committedRepo();
  addMainChange(repo.cwd, {
    change: "alpha-upstream",
    archivedDate: "2026-12-26",
    design: ALPHA_DESIGN,
    specs: { "alpha-cap": ALPHA_SPEC },
  });
  addMainChange(repo.cwd, {
    change: "gamma-active",
    design: GAMMA_DESIGN,
  });
  addMainChange(repo.cwd, {
    change: "beta-consumer",
    why: "Consumers need beta to compose alpha and gamma.\n\nDeliver the beta handoff.",
    design: "## Context\n\nBeta design.\n",
    specs: {
      "cap-beta":
        "## ADDED Requirements\n\n### Requirement: Beta behavior\n\nThe system SHALL provide beta.\n",
    },
    dependsOn: [
      { change: "alpha-upstream", mode: "contract", reason: "uses alpha" },
      { change: "gamma-active", mode: "hard", reason: "after gamma" },
    ],
    sharedSurfaces: ["packages/core/src/index.ts", "README.md"],
  });

  const epsilonCoordination = [
    "version: 1",
    "lane: feature",
    "depends_on: []",
    'shared_surfaces:\n  - "packages/core/src/index.ts"',
    "contract_files: []",
    "",
  ].join("\n");
  const specPr = makePr({
    number: 12,
    headBranch: "sdo/spec/epsilon-spec",
    isDraft: false,
    author: "carol",
    headSha: "spec-head-12",
    body: "",
  });
  const adapter = new MockForgeAdapter({
    pullRequests: [specPr],
    changedFiles: {
      "12": [
        "openspec/changes/epsilon-spec/coordination.yaml",
        "openspec/changes/epsilon-spec/design.md",
        "openspec/changes/epsilon-spec/proposal.md",
        "openspec/changes/epsilon-spec/tasks.md",
        "openspec/changes/epsilon-spec/specs/cap-epsilon/spec.md",
      ],
    },
    files: {
      "spec-head-12:openspec/changes/epsilon-spec/coordination.yaml":
        epsilonCoordination,
      "spec-head-12:openspec/changes/epsilon-spec/design.md":
        "## Context\n\nEpsilon.\n",
      "spec-head-12:openspec/changes/epsilon-spec/proposal.md":
        "## Why\n\nEpsilon brief goal.\n\n## What Changes\n\n- Adds epsilon\n",
      "spec-head-12:openspec/changes/epsilon-spec/tasks.md":
        "## 1. Work\n\n- [ ] 1.1 Do epsilon\n",
      "spec-head-12:openspec/changes/epsilon-spec/specs/cap-epsilon/spec.md":
        "## ADDED Requirements\n\n### Requirement: Epsilon behavior\n",
    },
  });
  return { repo, adapter };
}

describe("sdo brief", () => {
  it("emits the exact JSON payload schema for a main change with upstream contracts and warnings", async () => {
    const { repo, adapter } = setupBriefRepo();
    const result = await runCaptured(["brief", "beta-consumer", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(result.exitCode).toBe(0);
    const payload = result.json<BriefPayload>();
    expect(Object.keys(payload).sort()).toEqual(
      [
        "change",
        "source",
        "goal",
        "artifactPaths",
        "dependencies",
        "sharedSurfaces",
        "warnings",
        "verifyCommand",
      ].sort(),
    );
    expect(payload.change).toBe("beta-consumer");
    expect(payload.source).toBe("main");
    expect(payload.goal).toBe(
      "Consumers need beta to compose alpha and gamma.\n\nDeliver the beta handoff.",
    );
    expect(payload.artifactPaths).toEqual({
      proposal: "openspec/changes/beta-consumer/proposal.md",
      coordination: "openspec/changes/beta-consumer/coordination.yaml",
      design: "openspec/changes/beta-consumer/design.md",
      tasks: "openspec/changes/beta-consumer/tasks.md",
      specs: ["openspec/changes/beta-consumer/specs/cap-beta/spec.md"],
    });
    expect(payload.sharedSurfaces).toEqual([
      "packages/core/src/index.ts",
      "README.md",
    ]);
    expect(payload.verifyCommand).toBe("pnpm verify");

    const expectedArchivedHash = computeContractHash({
      specs: [{ path: "specs/alpha-cap/spec.md", content: ALPHA_SPEC }],
      interfaceContractsMarkdown: extractInterfaceContracts(ALPHA_DESIGN),
    });

    expect(payload.dependencies).toHaveLength(2);
    const alpha = payload.dependencies.find(
      (dep) => dep.change === "alpha-upstream",
    )!;
    expect(Object.keys(alpha).sort()).toEqual(
      [
        "change",
        "mode",
        "reason",
        "satisfied",
        "interfaceContracts",
        "contractHash",
      ].sort(),
    );
    expect(alpha).toMatchObject({
      change: "alpha-upstream",
      mode: "contract",
      reason: "uses alpha",
      satisfied: true,
      contractHash: expectedArchivedHash,
    });
    expect(alpha.interfaceContracts).toContain("export type Alpha = string;");
    expect(alpha.interfaceContracts).not.toContain("## Context");

    const gamma = payload.dependencies.find(
      (dep) => dep.change === "gamma-active",
    )!;
    expect(gamma).toMatchObject({
      change: "gamma-active",
      mode: "hard",
      reason: "after gamma",
      satisfied: false,
    });
    expect(gamma.interfaceContracts).toContain("export type Gamma = number;");
    expect(gamma.contractHash).toMatch(/^sha256:[0-9a-f]{64}$/);

    expect(payload.warnings.length).toBeGreaterThan(0);
    expect(payload.warnings.join("\n")).toContain("beta-consumer");
    expect(payload.warnings.join("\n")).toContain("overlapping shared surfaces");
  });

  it("renders deterministic Markdown in human mode", async () => {
    const { repo, adapter } = setupBriefRepo();
    const result = await runCaptured(["brief", "beta-consumer"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("# Handoff Brief: beta-consumer");
    expect(result.stdout).toContain("- Source: main");
    expect(result.stdout).toContain("- Verify command: `pnpm verify`");
    expect(result.stdout).toContain("## Goal");
    expect(result.stdout).toContain("Consumers need beta to compose alpha and gamma.");
    expect(result.stdout).toContain("## Artifacts");
    expect(result.stdout).toContain(
      "- proposal: openspec/changes/beta-consumer/proposal.md",
    );
    expect(result.stdout).toContain(
      "  - openspec/changes/beta-consumer/specs/cap-beta/spec.md",
    );
    expect(result.stdout).toContain("## Dependencies");
    expect(result.stdout).toContain(
      "- alpha-upstream (contract, satisfied): uses alpha",
    );
    expect(result.stdout).toContain(
      "- gamma-active (hard, unsatisfied): after gamma",
    );
    expect(result.stdout).toContain("  Interface Contracts:");
    expect(result.stdout).toContain("    export type Alpha = string;");
    expect(result.stdout).toContain("## Shared Surfaces");
    expect(result.stdout).toContain("- packages/core/src/index.ts");
    expect(result.stdout).toContain("## Warnings");
    expect(result.stdout).toContain("overlapping shared surfaces");
  });

  it("describes open Spec PR changes with PR provenance and goal from the PR head", async () => {
    const { repo, adapter } = setupBriefRepo();
    const result = await runCaptured(["brief", "epsilon-spec", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(result.exitCode).toBe(0);
    const payload = result.json<BriefPayload>();
    expect(payload.source).toBe("open-spec-pr#12");
    expect(payload.change).toBe("epsilon-spec");
    expect(payload.goal).toBe("Epsilon brief goal.");
    expect(payload.artifactPaths).toEqual({
      proposal: "openspec/changes/epsilon-spec/proposal.md",
      coordination: "openspec/changes/epsilon-spec/coordination.yaml",
      design: "openspec/changes/epsilon-spec/design.md",
      tasks: "openspec/changes/epsilon-spec/tasks.md",
      specs: ["openspec/changes/epsilon-spec/specs/cap-epsilon/spec.md"],
    });
    expect(payload.dependencies).toEqual([]);
    expect(payload.sharedSurfaces).toEqual(["packages/core/src/index.ts"]);
    expect(payload.warnings.join("\n")).toContain("overlapping shared surfaces");
    expect(payload.verifyCommand).toBe("pnpm verify");

    const human = await runCaptured(["brief", "epsilon-spec"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("# Handoff Brief: epsilon-spec");
    expect(human.stdout).toContain("- Source: open-spec-pr#12");
    expect(human.stdout).toContain("Epsilon brief goal.");
  });

  it("describes local working-tree changes before an open Spec PR exists", async () => {
    const { repo, adapter } = setupBriefRepo();
    writeChange(repo.cwd, {
      change: "local-change",
      why: "Local working tree goal.",
    });
    const result = await runCaptured(["brief", "local-change", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(result.exitCode).toBe(0);
    const payload = result.json<BriefPayload>();
    expect(payload.source).toBe("local-working-tree");
    expect(payload.goal).toBe("Local working tree goal.");
  });

  it("reports offline fallback explicitly in human and JSON modes", async () => {
    const { repo, adapter } = setupBriefRepo();
    const json = await runCaptured(
      ["brief", "beta-consumer", "--json", "--offline"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(json.exitCode).toBe(0);
    const payload = json.json<BriefPayload>();
    expect(payload.change).toBe("beta-consumer");
    expect(json.stderr).toContain("Offline:");
    // JSON stdout must remain pure JSON.
    expect(() => json.json()).not.toThrow();

    const human = await runCaptured(["brief", "beta-consumer", "--offline"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("Offline:");
    expect(human.stdout).toContain("# Handoff Brief: beta-consumer");
  });

  it("exits 1 with a clear error for unknown and archived changes", async () => {
    const { repo, adapter } = setupBriefRepo();
    const unknown = await runCaptured(
      ["brief", "no-such-change", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(unknown.exitCode).toBe(1);
    expect(unknown.stdout).toBe("");
    expect(unknown.stderr).toContain("no-such-change");
    expect(unknown.stderr).toContain("was not found");

    const archived = await runCaptured(["brief", "alpha-upstream"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(archived.exitCode).toBe(1);
    expect(archived.stderr).toContain("is archived");

    const invalid = await runCaptured(["brief", "Bad_Id"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(invalid.exitCode).toBe(2);
  });

  it("resolves upstream design contracts declared via contract_files on an active change", async () => {
    const repo = committedRepo();
    // Contract file at repo root, declared by upstream coordination.yaml.
    const { writeRepoFiles } = await import("./__tests__/fixtures.js");
    writeRepoFiles(repo.cwd, {
      "contracts/alpha.d.ts": "export interface AlphaContract { alpha: string }\n",
    });
    addMainChange(repo.cwd, {
      change: "contract-upstream",
      contractFiles: ["contracts/alpha.d.ts"],
      design:
        "## Context\n\nUpstream using contract_files.\n\n## Interface Contracts\n\n```ts\nexport type Upstream = number;\n```\n",
    });
    addMainChange(repo.cwd, {
      change: "contract-downstream",
      dependsOn: [
        { change: "contract-upstream", mode: "contract", reason: "consumes" },
      ],
    });
    const adapter = new MockForgeAdapter();
    const result = await runCaptured(
      ["brief", "contract-downstream", "--json"],
      {
        cwd: repo.cwd,
        now: () => FIXED_NOW,
        adapterFactory: async () => ({ adapter }),
      },
    );
    expect(result.exitCode).toBe(0);
    const payload = result.json<BriefPayload>();
    const dep = payload.dependencies.find(
      (item) => item.change === "contract-upstream",
    )!;
    expect(dep.satisfied).toBe(true);
    expect(dep.interfaceContracts).toContain("export type Upstream = number;");
    expect(dep.contractHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(adapter.changedFileCalls).toEqual([]);
  });

  it("keeps open Impl PR files attached when briefing a change with an open Impl PR", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, {
      change: "delta-impl",
      why: "Delta goal.",
    });
    const adapter = new MockForgeAdapter({
      pullRequests: [
        makePr({
          number: 55,
          headBranch: "sdo/impl/delta-impl",
          isDraft: true,
          author: "bob",
          headSha: "impl-head-55",
          body: "<!-- sdo:v1\nversion: v1\nchange: delta-impl\nphase: impl\n-->\n",
        }),
      ],
      files: prFilesAtHead(repo.cwd, "delta-impl", "impl-head-55"),
    });
    const result = await runCaptured(["brief", "delta-impl", "--json"], {
      cwd: repo.cwd,
      now: () => FIXED_NOW,
      adapterFactory: async () => ({ adapter }),
    });
    expect(result.exitCode).toBe(0);
    const payload = result.json<BriefPayload>();
    expect(payload.change).toBe("delta-impl");
    expect(payload.source).toBe("main");
    expect(payload.goal).toBe("Delta goal.");
  });
});
