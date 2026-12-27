export type ChangeId = string;

export const CHANGE_ID_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidChangeId(value: string): value is ChangeId {
  return CHANGE_ID_REGEX.test(value);
}

export type ChangeSource = "main" | "open-spec-pr" | "open-impl-pr";

export interface ChangeProvenance {
  source: ChangeSource;
  prNumber?: number;
  prUrl?: string;
  author?: string;
  headSha?: string;
}

export type Lane = "feature" | "chore";
export type DependencyMode = "hard" | "contract";

export interface DependencyEdge {
  change: ChangeId;
  mode: DependencyMode;
  reason: string;
}

export interface CoordinationManifest {
  version: 1;
  portfolio?: string;
  lane: Lane;
  depends_on: DependencyEdge[];
  shared_surfaces: string[];
  contract_files: string[];
}

export type DiagnosticSeverity = "error" | "warning";

export interface SdoDiagnostic {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  change?: ChangeId;
  path?: string;
}

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; diagnostics: SdoDiagnostic[] };

export interface GraphInputNode {
  change: ChangeId;
  manifest: CoordinationManifest;
  provenance: ChangeProvenance;
  hasInterfaceContracts: boolean;
}

export interface ResolveGraphInput {
  activeNodes: readonly GraphInputNode[];
  archivedChanges: readonly ChangeId[];
}

export type SatisfactionReason =
  | "archived-on-main"
  | "spec-merged-on-main"
  | "unmerged-spec-pr"
  | "upstream-not-archived"
  | "missing-interface-contracts"
  | "missing-upstream";

export interface ResolvedEdge {
  from: ChangeId;
  to: ChangeId;
  mode: DependencyMode;
  reason: string;
  satisfied: boolean;
  satisfactionReason: SatisfactionReason;
}

export interface ResolvedGraphNode {
  change: ChangeId;
  manifest: CoordinationManifest;
  provenance: ChangeProvenance;
  hasInterfaceContracts: boolean;
  dependencies: ResolvedEdge[];
  allDependenciesSatisfied: boolean;
  wave: number | null;
}

export interface DependencyGraphResult {
  nodes: ResolvedGraphNode[];
  edges: ResolvedEdge[];
  waves: ChangeId[][];
  cycles: ChangeId[][];
  diagnostics: SdoDiagnostic[];
  valid: boolean;
}

export interface ContractFileEntry {
  path: string;
  content: string;
}

export interface ContractHashInput {
  specs: readonly ContractFileEntry[];
  interfaceContractsMarkdown: string | null;
  contractFiles?: readonly ContractFileEntry[];
}

export type ContractHash = `sha256:${string}`;

export const SDO_BRANCH_PREFIXES = {
  spec: "sdo/spec/",
  impl: "sdo/impl/",
  chore: "sdo/chore/",
} as const;

export const SDO_TRAILER_VERSION = "v1" as const;

export type SdoPhase = "spec" | "impl" | "chore";

export interface SdoPrMeta {
  version: typeof SDO_TRAILER_VERSION;
  change: ChangeId;
  phase: SdoPhase;
  harness?: string;
  agent_id?: string;
  upstream_contracts?: Record<ChangeId, ContractHash>;
}
