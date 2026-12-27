## Context

See [proposal.md](proposal.md) and [docs/architecture.md](../../../docs/architecture.md) for the multi-human 3-source Portfolio Snapshot and left-shifted conflict-checking architecture. Wave 1 (`sdo-schema-and-core`) is archived on `main` and exports `parseCoordinationManifest`, `extractInterfaceContracts`, `computeContractHash`, and provenance types from `@sdo/core`. This change adds `@sdo/conflicts` (`packages/conflicts/`) as a pure, zero-I/O Wave 2 package independent of `github-forge-adapter` (`@sdo/forge`).

## Goals / Non-Goals

**Goals:**
- Keep `@sdo/conflicts` 100% pure/stateless (in-memory inputs, zero `git`/`gh`/`fs` calls) so Wave 3 CLI and CI can feed snapshot data from any `ForgeAdapter` and unit tests run deterministically in milliseconds.
- Catch real cross-workstream collisions early: `(capability, requirement)` collisions, `shared_surfaces` overlaps, committed `contract-drift`, archived-upstream reconciliation, and early-warning `pending-contract-drift`.
- Output `reconcileReasonsByChange` directly matching `@sdo/forge`'s `DerivePortfolioStateInput.reconcileReasonsByChange` seam.

**Non-Goals:**
- Fetching files from Git or GitHub (Wave 3 CLI bridges `ForgeAdapter` + local Git into `BuildSnapshotInput`).
- Replacing `openspec validate` (Wave 3 `sdo check` composes `openspec validate --all --strict --json` alongside `detectPortfolioConflicts`).

## Decisions

1. **Separate workspace package `packages/conflicts/` (`@sdo/conflicts`):**
   - *Decision:* Place snapshot assembly and conflict detection in `packages/conflicts/` depending only on `@sdo/core`.
   - *Rationale:* Zero file-level overlap with parallel Wave 2 sibling `packages/forge/` (`@sdo/forge`), enabling clean parallel implementation.
2. **Dependency-free segment-based glob overlap checker (`globsPotentiallyOverlap`):**
   - *Decision:* Implement a clean, deterministic segment-level glob intersection algorithm (handling `*`, `?`, `**`, and POSIX normalization) directly in TypeScript rather than pulling in heavy glob libraries that only support glob-vs-concrete-path matching.
   - *Rationale:* Standard glob libraries (like `picomatch`) test whether a *path* matches a *glob*, NOT whether two *globs* (e.g., `.github/workflows/*` and `.github/**/*.yml`) can intersect. A small NFA/memoized segment-intersection matcher handles both glob-vs-path and glob-vs-glob cleanly with zero extra runtime dependencies!
3. **Effective delta-spec view for open Impl PR amendments:**
   - *Decision:* When a change on `main` has an `inFlightImplAmendment` on an open Impl PR, conflict detection checks the amended delta specs (tagged with `open-impl-pr` provenance) so mid-flight spec additions/modifications are immediately visible to other developers' Spec PRs.
4. **Optional target filter (`targetChange`):**
   - *Decision:* `detectPortfolioConflicts` computes portfolio-wide conflicts and optionally filters to findings involving `targetChange` (used by `sdo conflicts <change>` and `sdo check <change>`).

## Interface Contracts

> **Locked Seam Contract for Wave 3 (`sdo-cli-and-execute-skill`).**

```ts
import type {
  ChangeId,
  ChangeProvenance,
  ChangeSource,
  ContractFileEntry,
  ContractHash,
  CoordinationManifest,
  SdoDiagnostic,
  SdoPrMeta,
} from "@sdo/core";

// 3-source Portfolio Snapshot inputs & output
export interface RawChangeSnapshotInput {
  change: ChangeId;
  coordinationYaml: string;
  provenance: ChangeProvenance;
  specs: readonly ContractFileEntry[]; // paths relative to change root, e.g. "specs/sdo-core/spec.md"
  designMarkdown: string | null;
  contractFiles?: readonly ContractFileEntry[];
}

export interface RawImplAmendmentInput {
  change: ChangeId;
  prNumber: number;
  prUrl: string;
  author: string;
  headSha: string;
  specs: readonly ContractFileEntry[];
  designMarkdown: string | null;
  contractFiles?: readonly ContractFileEntry[];
}

export interface BuildSnapshotInput {
  mainChanges: readonly RawChangeSnapshotInput[];
  archivedChanges: readonly ChangeId[];
  openSpecPrChanges: readonly RawChangeSnapshotInput[];
  openImplAmendments: readonly RawImplAmendmentInput[];
}

export interface InFlightImplAmendment {
  prNumber: number;
  prUrl: string;
  author: string;
  headSha: string;
  specs: readonly ContractFileEntry[];
  hasInterfaceContracts: boolean;
  contractHash: ContractHash;
}

export interface SnapshotChangeEntry {
  change: ChangeId;
  manifest: CoordinationManifest;
  provenance: ChangeProvenance;
  specs: readonly ContractFileEntry[];
  hasInterfaceContracts: boolean;
  contractHash: ContractHash;
  inFlightImplAmendment?: InFlightImplAmendment;
}

export interface PortfolioSnapshot {
  changes: SnapshotChangeEntry[];
  archivedChanges: ChangeId[];
  diagnostics: SdoDiagnostic[];
}

export function buildPortfolioSnapshot(
  input: BuildSnapshotInput,
): PortfolioSnapshot;

// Structural delta-spec parsing
export type DeltaOperation = "ADDED" | "MODIFIED" | "REMOVED" | "RENAMED";

export interface DeltaRequirementEntry {
  capability: string;
  operation: DeltaOperation;
  requirement: string;
  renamedFrom?: string;
}

export function parseDeltaSpec(
  capability: string,
  markdown: string,
): DeltaRequirementEntry[];

// Shared-surface glob overlap
export function globsPotentiallyOverlap(
  patternA: string,
  patternB: string,
): boolean;

// Conflict & contract-drift detection
export type ConflictKind =
  | "delta-requirement-collision"
  | "capability-co-edit"
  | "shared-surface-overlap"
  | "contract-drift"
  | "pending-contract-drift"
  | "upstream-contract-archived";

export interface ConflictProvenanceRef {
  change: ChangeId;
  source: ChangeSource;
  prNumber?: number;
  author?: string;
}

export interface ConflictFinding {
  kind: ConflictKind;
  severity: "error" | "warning";
  message: string;
  changes: ChangeId[];
  provenance: ConflictProvenanceRef[];
  capability?: string;
  requirement?: string;
  surfaceA?: string;
  surfaceB?: string;
  upstreamChange?: ChangeId;
  expectedHash?: ContractHash;
  actualHash?: ContractHash;
}

export interface OpenImplContractState {
  change: ChangeId;
  prNumber: number;
  author: string;
  meta: SdoPrMeta;
  /** Archived upstream changes already merged into this Impl PR branch (via origin/main merge). */
  mergedArchivedUpstreams?: readonly ChangeId[];
}

export interface DetectConflictsInput {
  snapshot: PortfolioSnapshot;
  openImplPrs?: readonly OpenImplContractState[];
  /** Optional final contract hashes for archived changes (for reconciliation verification). */
  archivedContractHashes?: Readonly<Record<ChangeId, ContractHash>>;
  targetChange?: ChangeId;
}

export interface ConflictReport {
  findings: ConflictFinding[];
  hasErrors: boolean;
  reconcileReasonsByChange: Record<ChangeId, string[]>;
}

export function detectPortfolioConflicts(
  input: DetectConflictsInput,
): ConflictReport;
```

## Risks / Trade-offs

- **Risk:** Glob-vs-glob intersection with complex brace expansions (`{a,b}`) or extglobs. → **Mitigation:** Support standard POSIX path globs (`*`, `?`, `**`) cleanly and treat unsupported syntax conservatively (returning `true` only if static prefixes match) while documenting supported glob syntax.
- **Risk:** Two open Spec PRs touching the same new capability with different requirement names could still conflict on `## Purpose` when archiving. → **Mitigation:** Emit `capability-co-edit` (`warning`) whenever two concurrent changes touch the same capability, even on distinct requirement names, so reviewers catch `## Purpose` conflicts early.
- **Risk:** `RENAMED` delta blocks use bullet syntax (`- FROM: \`### Requirement: Old\`` / `- TO: \`### Requirement: New\``). → **Mitigation:** Parse both `FROM:` and `TO:` requirement names and index collisions against BOTH names so a rename colliding with another change's `MODIFIED`/`REMOVED` on the old name is caught!
