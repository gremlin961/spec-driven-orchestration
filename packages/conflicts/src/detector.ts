import type {
  ChangeId,
  ChangeProvenance,
  ChangeSource,
  ContractFileEntry,
  ContractHash,
  SdoPrMeta,
} from "@gremlin961/sdo-core";
import { parseDeltaSpec, type DeltaRequirementEntry } from "./delta-parser.js";
import { globsPotentiallyOverlap } from "./glob-overlap.js";
import type {
  InFlightImplAmendment,
  PortfolioSnapshot,
  SnapshotChangeEntry,
} from "./snapshot.js";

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

interface FindingWithReconcile {
  finding: ConflictFinding;
  reconcileChange?: ChangeId;
  reconcileReason?: string;
}

interface CapabilityDeltaIndex {
  display: string;
  requirements: Map<string, string>;
}

interface ChangeDeltaView {
  change: ChangeId;
  provenance: ConflictProvenanceRef;
  capabilities: Map<string, CapabilityDeltaIndex>;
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

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function provenanceRef(change: ChangeId, provenance: ChangeProvenance): ConflictProvenanceRef {
  return {
    change,
    source: provenance.source,
    ...(provenance.prNumber !== undefined ? { prNumber: provenance.prNumber } : {}),
    ...(provenance.author !== undefined ? { author: provenance.author } : {}),
  };
}

function amendmentProvenanceRef(
  change: ChangeId,
  amendment: InFlightImplAmendment,
): ConflictProvenanceRef {
  return {
    change,
    source: "open-impl-pr",
    prNumber: amendment.prNumber,
    author: amendment.author,
  };
}

function capabilityFromSpecPath(specPath: string): string | null {
  const normalized = specPath.replace(/\\/g, "/").replace(/^\.\//, "");
  const segments = normalized.split("/").filter((segment) => segment.length > 0);
  if (segments[0] === "specs" && segments.length >= 3) {
    return segments.slice(1, -1).join("/");
  }
  if (segments.length >= 2) {
    return segments.slice(0, -1).join("/");
  }
  return null;
}

function buildDeltaView(entry: SnapshotChangeEntry): ChangeDeltaView {
  const amendment = entry.inFlightImplAmendment;
  const specs: readonly ContractFileEntry[] = amendment?.specs ?? entry.specs;
  const provenance = amendment
    ? amendmentProvenanceRef(entry.change, amendment)
    : provenanceRef(entry.change, entry.provenance);

  const capabilities = new Map<string, CapabilityDeltaIndex>();
  for (const specFile of specs) {
    const capability = capabilityFromSpecPath(specFile.path);
    if (capability === null) {
      continue;
    }
    const parsed: DeltaRequirementEntry[] = parseDeltaSpec(capability, specFile.content);
    for (const requirementEntry of parsed) {
      const capabilityKey = normalizeKey(requirementEntry.capability);
      let capabilityIndex = capabilities.get(capabilityKey);
      if (capabilityIndex === undefined) {
        capabilityIndex = {
          display: requirementEntry.capability,
          requirements: new Map<string, string>(),
        };
        capabilities.set(capabilityKey, capabilityIndex);
      }
      const addRequirement = (name: string): void => {
        const key = normalizeKey(name);
        if (key.length > 0 && !capabilityIndex!.requirements.has(key)) {
          capabilityIndex!.requirements.set(key, name.trim());
        }
      };
      addRequirement(requirementEntry.requirement);
      if (requirementEntry.renamedFrom !== undefined) {
        addRequirement(requirementEntry.renamedFrom);
      }
    }
  }

  return { change: entry.change, provenance, capabilities };
}

function uniqueStrings(values: readonly string[]): string[] {
  const result: string[] = [];
  for (const value of values) {
    if (!result.includes(value)) {
      result.push(value);
    }
  }
  return result;
}

/**
 * Returns true iff `start` has a direct `hard` dependency edge to some node `z`
 * from which `target` is reachable via zero or more `hard` or `contract` edges
 * (`start --hard--> z --(hard|contract)*--> target`). Because `start` cannot
 * begin until `z` is archived and `z` cannot archive until `target` is archived,
 * `start` and `target` can never implement concurrently.
 */
function isHardOrderedAfter(
  changesById: ReadonlyMap<ChangeId, SnapshotChangeEntry>,
  start: ChangeId,
  target: ChangeId,
): boolean {
  const startEntry = changesById.get(start);
  if (startEntry === undefined) {
    return false;
  }
  const visited = new Set<ChangeId>([start]);
  const queue: ChangeId[] = [];
  for (const dep of startEntry.manifest.depends_on) {
    if (dep.mode !== "hard") {
      continue;
    }
    if (dep.change === target) {
      return true;
    }
    if (!visited.has(dep.change)) {
      visited.add(dep.change);
      queue.push(dep.change);
    }
  }
  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentEntry = changesById.get(current);
    if (currentEntry === undefined) {
      continue;
    }
    for (const dep of currentEntry.manifest.depends_on) {
      if (dep.change === target) {
        return true;
      }
      if (!visited.has(dep.change)) {
        visited.add(dep.change);
        queue.push(dep.change);
      }
    }
  }
  return false;
}

export function detectPortfolioConflicts(input: DetectConflictsInput): ConflictReport {
  const { snapshot } = input;
  const collected: FindingWithReconcile[] = [];
  const changesById = new Map<ChangeId, SnapshotChangeEntry>(
    snapshot.changes.map((entry) => [entry.change, entry]),
  );
  const archivedSet = new Set<ChangeId>(snapshot.archivedChanges);

  const sortedEntries = [...snapshot.changes].sort((a, b) =>
    compareStrings(a.change, b.change),
  );

  // 1. Delta-spec collisions and same-capability co-edits.
  const views = sortedEntries.map((entry) => buildDeltaView(entry));
  for (let i = 0; i < views.length; i++) {
    const viewA = views[i]!;
    for (let j = i + 1; j < views.length; j++) {
      const viewB = views[j]!;
      if (viewA.change === viewB.change) {
        continue;
      }
      const sharedCapabilities = [...viewA.capabilities.keys()]
        .filter((capabilityKey) => viewB.capabilities.has(capabilityKey))
        .sort(compareStrings);

      for (const capabilityKey of sharedCapabilities) {
        const capabilityA = viewA.capabilities.get(capabilityKey)!;
        const capabilityB = viewB.capabilities.get(capabilityKey)!;
        const capabilityDisplay = capabilityA.display;

        collected.push({
          finding: {
            kind: "capability-co-edit",
            severity: "warning",
            message: `Changes '${viewA.change}' and '${viewB.change}' both modify capability '${capabilityDisplay}'`,
            changes: [viewA.change, viewB.change],
            provenance: [viewA.provenance, viewB.provenance],
            capability: capabilityDisplay,
          },
        });

        const sharedRequirements = [...capabilityA.requirements.keys()]
          .filter((requirementKey) => capabilityB.requirements.has(requirementKey))
          .sort(compareStrings);

        for (const requirementKey of sharedRequirements) {
          const requirementDisplay = capabilityA.requirements.get(requirementKey)!;
          collected.push({
            finding: {
              kind: "delta-requirement-collision",
              severity: "error",
              message: `Changes '${viewA.change}' and '${viewB.change}' both modify requirement '${requirementDisplay}' in capability '${capabilityDisplay}'`,
              changes: [viewA.change, viewB.change],
              provenance: [viewA.provenance, viewB.provenance],
              capability: capabilityDisplay,
              requirement: requirementDisplay,
            },
          });
        }
      }
    }
  }

  // 2. Shared-surface glob overlaps.
  for (let i = 0; i < sortedEntries.length; i++) {
    const entryA = sortedEntries[i]!;
    for (let j = i + 1; j < sortedEntries.length; j++) {
      const entryB = sortedEntries[j]!;
      if (entryA.change === entryB.change) {
        continue;
      }
      if (
        isHardOrderedAfter(changesById, entryA.change, entryB.change) ||
        isHardOrderedAfter(changesById, entryB.change, entryA.change)
      ) {
        continue;
      }
      const patternsA = uniqueStrings(entryA.manifest.shared_surfaces);
      const patternsB = uniqueStrings(entryB.manifest.shared_surfaces);
      for (const surfaceA of patternsA) {
        for (const surfaceB of patternsB) {
          if (!globsPotentiallyOverlap(surfaceA, surfaceB)) {
            continue;
          }
          collected.push({
            finding: {
              kind: "shared-surface-overlap",
              severity: "warning",
              message: `Changes '${entryA.change}' and '${entryB.change}' declare overlapping shared surfaces '${surfaceA}' and '${surfaceB}'`,
              changes: [entryA.change, entryB.change],
              provenance: [
                provenanceRef(entryA.change, entryA.provenance),
                provenanceRef(entryB.change, entryB.provenance),
              ],
              surfaceA,
              surfaceB,
            },
          });
        }
      }
    }
  }

  // 3. Contract drift, pending drift, and archived-upstream reconciliation.
  const openImplPrs = [...(input.openImplPrs ?? [])].sort(
    (a, b) => compareStrings(a.change, b.change) || a.prNumber - b.prNumber,
  );

  for (const implPr of openImplPrs) {
    const implRef: ConflictProvenanceRef = {
      change: implPr.change,
      source: "open-impl-pr",
      prNumber: implPr.prNumber,
      author: implPr.author,
    };
    const implEntry = changesById.get(implPr.change);
    const contractDeps = (implEntry?.manifest.depends_on ?? []).filter(
      (dependency) => dependency.mode === "contract",
    );
    const recordedMap = implPr.meta.upstream_contracts ?? {};
    const candidateUpstreams = new Set<ChangeId>([
      ...Object.keys(recordedMap),
      ...contractDeps.map((dependency) => dependency.change),
    ]);
    const sortedUpstreams = [...candidateUpstreams].sort(compareStrings);

    for (const upstreamChange of sortedUpstreams) {
      const recordedHash = recordedMap[upstreamChange];
      const upstreamEntry = changesById.get(upstreamChange);
      const hasContractDep = contractDeps.some(
        (dependency) => dependency.change === upstreamChange,
      );
      const dynamicBaseFlag = (
        implPr as OpenImplContractState & { baseMainHasArchivedUpstream?: boolean }
      ).baseMainHasArchivedUpstream;

      if (archivedSet.has(upstreamChange)) {
        if (!hasContractDep) {
          continue;
        }
        const finalArchivedHash = input.archivedContractHashes?.[upstreamChange];
        const mergedArchived = implPr.mergedArchivedUpstreams ?? [];
        const merged =
          dynamicBaseFlag === true || mergedArchived.includes(upstreamChange);
        const hashUnreconciled =
          recordedHash === undefined ||
          (finalArchivedHash !== undefined && recordedHash !== finalArchivedHash);
        if (merged && !hashUnreconciled && dynamicBaseFlag !== false) {
          continue;
        }

        const upstreamRef: ConflictProvenanceRef = upstreamEntry
          ? provenanceRef(upstreamChange, upstreamEntry.provenance)
          : { change: upstreamChange, source: "main" };
        const reasonParts: string[] = [];
        if (!merged || dynamicBaseFlag === false) {
          reasonParts.push("merge origin/main (archived upstream not merged)");
        }
        if (hashUnreconciled) {
          reasonParts.push(
            finalArchivedHash !== undefined
              ? `record upstream_contracts['${upstreamChange}'] = ${finalArchivedHash}`
              : `record upstream_contracts['${upstreamChange}'] for the final archived contract`,
          );
        }
        const reason = `Reconcile '${implPr.change}' with archived upstream '${upstreamChange}': ${reasonParts.join("; ")}.`;
        collected.push({
          finding: {
            kind: "upstream-contract-archived",
            severity: "error",
            message: `Open Impl PR #${implPr.prNumber} for '${implPr.change}' has a 'contract' dependency on archived upstream '${upstreamChange}' that is not yet reconciled`,
            changes: [implPr.change, upstreamChange],
            provenance: [implRef, upstreamRef],
            upstreamChange,
            ...(recordedHash !== undefined ? { expectedHash: recordedHash } : {}),
            ...(finalArchivedHash !== undefined
              ? { actualHash: finalArchivedHash }
              : upstreamEntry !== undefined
                ? { actualHash: upstreamEntry.contractHash }
                : {}),
          },
          reconcileChange: implPr.change,
          reconcileReason: reason,
        });
        continue;
      }

      if (upstreamEntry === undefined || recordedHash === undefined) {
        continue;
      }

      if (recordedHash !== upstreamEntry.contractHash) {
        const upstreamRef = provenanceRef(upstreamChange, upstreamEntry.provenance);
        const reason = `Reconcile '${implPr.change}' with '${upstreamChange}': update upstream_contracts['${upstreamChange}'] from ${recordedHash} to ${upstreamEntry.contractHash}.`;
        collected.push({
          finding: {
            kind: "contract-drift",
            severity: "error",
            message: `Open Impl PR #${implPr.prNumber} for '${implPr.change}' records upstream_contracts['${upstreamChange}'] = ${recordedHash}, but '${upstreamChange}' has contract hash ${upstreamEntry.contractHash}`,
            changes: [implPr.change, upstreamChange],
            provenance: [implRef, upstreamRef],
            upstreamChange,
            expectedHash: recordedHash,
            actualHash: upstreamEntry.contractHash,
          },
          reconcileChange: implPr.change,
          reconcileReason: reason,
        });
        continue;
      }

      const amendment = upstreamEntry.inFlightImplAmendment;
      if (amendment !== undefined && amendment.contractHash !== recordedHash) {
        collected.push({
          finding: {
            kind: "pending-contract-drift",
            severity: "warning",
            message: `Upstream '${upstreamChange}' has open Impl PR #${amendment.prNumber} amending its contract hash to ${amendment.contractHash}; '${implPr.change}' records ${recordedHash} and will need reconciliation before '${upstreamChange}' merges`,
            changes: [implPr.change, upstreamChange],
            provenance: [
              implRef,
              amendmentProvenanceRef(upstreamChange, amendment),
            ],
            upstreamChange,
            expectedHash: recordedHash,
            actualHash: amendment.contractHash,
          },
        });
      }
    }
  }

  let selected = collected;
  if (input.targetChange !== undefined) {
    const targetChange = input.targetChange;
    selected = collected.filter((item) => {
      if (item.reconcileChange !== undefined) {
        return item.reconcileChange === targetChange;
      }
      return (
        item.finding.changes.includes(targetChange) ||
        item.finding.upstreamChange === targetChange ||
        item.finding.provenance.some((ref) => ref.change === targetChange)
      );
    });
  }

  const findings = selected.map((item) => item.finding);
  const reconcileReasonsByChange: Record<ChangeId, string[]> = {};
  for (const item of selected) {
    if (item.reconcileChange === undefined || item.reconcileReason === undefined) {
      continue;
    }
    const existing = reconcileReasonsByChange[item.reconcileChange] ?? [];
    if (!existing.includes(item.reconcileReason)) {
      existing.push(item.reconcileReason);
    }
    reconcileReasonsByChange[item.reconcileChange] = existing;
  }

  return {
    findings,
    hasErrors: findings.some((finding) => finding.severity === "error"),
    reconcileReasonsByChange,
  };
}
