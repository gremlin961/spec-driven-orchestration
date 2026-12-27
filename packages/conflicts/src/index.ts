export {
  buildPortfolioSnapshot,
  type BuildSnapshotInput,
  type InFlightImplAmendment,
  type PortfolioSnapshot,
  type RawChangeSnapshotInput,
  type RawImplAmendmentInput,
  type SnapshotChangeEntry,
} from "./snapshot.js";

export {
  parseDeltaSpec,
  type DeltaOperation,
  type DeltaRequirementEntry,
} from "./delta-parser.js";

export { globsPotentiallyOverlap } from "./glob-overlap.js";

export {
  detectPortfolioConflicts,
  type ConflictFinding,
  type ConflictKind,
  type ConflictProvenanceRef,
  type ConflictReport,
  type DetectConflictsInput,
  type OpenImplContractState,
} from "./detector.js";
