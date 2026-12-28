import {
  computeContractHash,
  extractInterfaceContracts,
  parseCoordinationManifest,
  type ChangeId,
  type ChangeProvenance,
  type ContractFileEntry,
  type ContractHash,
  type CoordinationManifest,
  type SdoDiagnostic,
} from "@gremlin961/sdo-core";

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

function compareStrings(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function computeContractState(
  specs: readonly ContractFileEntry[],
  designMarkdown: string | null,
  contractFiles?: readonly ContractFileEntry[],
): { hasInterfaceContracts: boolean; contractHash: ContractHash } {
  const interfaceContractsMarkdown =
    designMarkdown !== null ? extractInterfaceContracts(designMarkdown) : null;
  const hasInterfaceContracts =
    interfaceContractsMarkdown !== null && interfaceContractsMarkdown.trim().length > 0;
  const contractHash = computeContractHash({
    specs,
    interfaceContractsMarkdown,
    ...(contractFiles !== undefined ? { contractFiles } : {}),
  });
  return { hasInterfaceContracts, contractHash };
}

function createEntry(
  raw: RawChangeSnapshotInput,
  manifest: CoordinationManifest,
): SnapshotChangeEntry {
  const { hasInterfaceContracts, contractHash } = computeContractState(
    raw.specs,
    raw.designMarkdown,
    raw.contractFiles,
  );
  return {
    change: raw.change,
    manifest,
    provenance: raw.provenance,
    specs: raw.specs,
    hasInterfaceContracts,
    contractHash,
  };
}

function formatPrNumber(prNumber: number | undefined): string {
  return prNumber === undefined ? "unknown PR" : `#${prNumber}`;
}

export function buildPortfolioSnapshot(input: BuildSnapshotInput): PortfolioSnapshot {
  const diagnostics: SdoDiagnostic[] = [];
  const entries = new Map<ChangeId, SnapshotChangeEntry>();

  const archivedChanges: ChangeId[] = [];
  for (const change of input.archivedChanges) {
    if (!archivedChanges.includes(change)) {
      archivedChanges.push(change);
    }
  }
  const archivedSet = new Set(archivedChanges);

  // Source 1: committed main changes (authoritative baseline).
  const mainChanges = [...input.mainChanges].sort((a, b) =>
    compareStrings(a.change, b.change),
  );
  for (const raw of mainChanges) {
    if (entries.has(raw.change) || archivedSet.has(raw.change)) {
      continue;
    }
    const parsed = parseCoordinationManifest(raw.coordinationYaml, raw.change);
    if (!parsed.ok) {
      for (const diagnostic of parsed.diagnostics) {
        diagnostics.push({
          ...diagnostic,
          change: diagnostic.change ?? raw.change,
        });
      }
      continue;
    }
    entries.set(raw.change, createEntry(raw, parsed.value));
  }

  // Source 2: open Spec PRs (never overwrite committed main entries).
  const seenSpecPrs = new Map<ChangeId, number | undefined>();
  for (const raw of input.openSpecPrChanges) {
    if (seenSpecPrs.has(raw.change)) {
      const firstPrNumber = seenSpecPrs.get(raw.change);
      const currentPrNumber = raw.provenance.prNumber;
      if (firstPrNumber !== currentPrNumber) {
        diagnostics.push({
          code: "DUPLICATE_SPEC_PR",
          severity: "error",
          message: `Duplicate open Spec PRs for change '${raw.change}': ${formatPrNumber(firstPrNumber)} and ${formatPrNumber(currentPrNumber)}`,
          change: raw.change,
        });
      }
      continue;
    }
    seenSpecPrs.set(raw.change, raw.provenance.prNumber);

    if (entries.has(raw.change) || archivedSet.has(raw.change)) {
      // Committed main entries are authoritative; skip the unmerged duplicate.
      continue;
    }

    const parsed = parseCoordinationManifest(raw.coordinationYaml, raw.change);
    if (!parsed.ok) {
      for (const diagnostic of parsed.diagnostics) {
        diagnostics.push({
          ...diagnostic,
          change: diagnostic.change ?? raw.change,
        });
      }
      continue;
    }
    entries.set(raw.change, createEntry(raw, parsed.value));
  }

  // Source 3: open Impl PR mid-flight amendments (attached to baseline entries).
  const amendments = [...input.openImplAmendments].sort(
    (a, b) => compareStrings(a.change, b.change) || a.prNumber - b.prNumber,
  );
  for (const raw of amendments) {
    const entry = entries.get(raw.change);
    if (entry === undefined || entry.inFlightImplAmendment !== undefined) {
      continue;
    }
    const { hasInterfaceContracts, contractHash } = computeContractState(
      raw.specs,
      raw.designMarkdown,
      raw.contractFiles,
    );
    entry.inFlightImplAmendment = {
      prNumber: raw.prNumber,
      prUrl: raw.prUrl,
      author: raw.author,
      headSha: raw.headSha,
      specs: raw.specs,
      hasInterfaceContracts,
      contractHash,
    };
  }

  const changes = [...entries.values()].sort((a, b) =>
    compareStrings(a.change, b.change),
  );

  return {
    changes,
    archivedChanges,
    diagnostics,
  };
}
