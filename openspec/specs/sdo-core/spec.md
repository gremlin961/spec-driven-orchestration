# sdo-core Specification

## Purpose
Provides the stateless `@sdo/core` TypeScript library for validating `coordination.yaml` manifests, resolving multi-source cross-change dependency DAGs (`hard` and `contract` modes), and computing deterministic interface-contract hashes.

## Requirements

### Requirement: Coordination manifest parsing and schema validation
The `@sdo/core` library SHALL parse YAML text and validate `coordination.yaml` structures deterministically, applying documented defaults and returning structured diagnostics on invalid input.

#### Scenario: Valid manifest applies defaults
- **WHEN** `parseCoordinationManifest` parses a valid `coordination.yaml` containing `version: 1` and `lane: feature` with omitted optional fields and a `depends_on` entry omitting `mode`
- **THEN** it returns `ok: true` with `depends_on` entry `mode` defaulted to `"hard"`, `shared_surfaces` defaulted to `[]`, and `contract_files` defaulted to `[]`

#### Scenario: Invalid version, lane, or change identifier is rejected
- **WHEN** `parseCoordinationManifest` receives malformed YAML, an unsupported `version`, an unknown `lane`, an unknown dependency `mode`, or a non-kebab-case `change` ID
- **THEN** it returns `ok: false` with at least one `error`-severity diagnostic containing a machine-readable `code`, `message`, and `path`

#### Scenario: Self-dependency is rejected
- **WHEN** `resolveDependencyGraph` or manifest validation encounters a change listing itself in `depends_on`
- **THEN** an `error`-severity diagnostic with code `SELF_DEPENDENCY` is reported and the result is marked invalid

### Requirement: Multi-source dependency DAG resolution with conservative gating
The `@sdo/core` library SHALL resolve cross-change dependencies across committed `main` changes, archived changes, and in-flight open PR nodes while enforcing conservative satisfaction rules for `hard` and `contract` modes.

#### Scenario: Hard dependency requires upstream archive on main
- **WHEN** change `B` depends on change `A` with `mode: hard`
- **THEN** the edge is marked `satisfied: true` (`satisfactionReason: "archived-on-main"`) ONLY when `A` is present in `archivedChanges`
- **AND** when `A` is only active on `main` (unarchived), the edge is marked `satisfied: false` (`satisfactionReason: "upstream-not-archived"`)

#### Scenario: Contract dependency unblocks on merged Spec PR with interface contracts
- **WHEN** change `B` depends on change `A` with `mode: contract` and `A` is active with `provenance.source === "main"` and `hasInterfaceContracts === true`
- **THEN** the edge is marked `satisfied: true` (`satisfactionReason: "spec-merged-on-main"`)

#### Scenario: Unmerged Spec PR never satisfies hard or contract dependencies
- **WHEN** change `B` depends on change `A` (in either `hard` or `contract` mode) and `A` exists only with `provenance.source === "open-spec-pr"`
- **THEN** `A` is included in the resolved graph with its `open-spec-pr` provenance
- **AND** the dependency edge is marked `satisfied: false` (`satisfactionReason: "unmerged-spec-pr"`)

#### Scenario: Contract dependency fails validation when upstream lacks Interface Contracts
- **WHEN** change `B` depends on change `A` with `mode: contract` and `A` is active on `main` with `hasInterfaceContracts === false`
- **THEN** the edge is marked `satisfied: false` (`satisfactionReason: "missing-interface-contracts"`)
- **AND** the graph reports an `error`-severity diagnostic with code `MISSING_INTERFACE_CONTRACTS`

#### Scenario: Cycle detection and dangling dependencies
- **WHEN** active changes form a dependency cycle (`A -> B -> A`) or reference an unknown change ID absent from both `activeNodes` and `archivedChanges`
- **THEN** `resolveDependencyGraph` reports `valid: false`, populates `cycles` with the detected cycle(s) or emits `DANGLING_DEPENDENCY` diagnostics, and returns `waves: []` when cyclic

#### Scenario: Deterministic topological wave computation and Mermaid rendering
- **WHEN** `resolveDependencyGraph` resolves an acyclic multi-node graph
- **THEN** it groups active changes into deterministic lexicographically ordered topological `waves` (root changes in Wave 0, dependents in the earliest wave strictly after all active dependencies)
- **AND** `renderGraphMermaid` emits a valid `flowchart TD` Mermaid diagram annotating provenance and `hard` vs. `contract` edges

### Requirement: Deterministic interface contract extraction and hashing
The `@sdo/core` library SHALL extract `## Interface Contracts` sections from `design.md` and compute cross-platform deterministic SHA-256 contract hashes.

#### Scenario: Extract Interface Contracts section while ignoring fenced code blocks
- **WHEN** `extractInterfaceContracts` parses a `design.md` containing a `## Interface Contracts` heading (including Markdown code blocks that themselves contain `## ` lines) followed by another top-level `## ` heading
- **THEN** it returns the exact section body up to the next non-fenced `## ` heading (or EOF)
- **AND** returns `null` when no `## Interface Contracts` heading exists or the section body is blank

#### Scenario: Contract hash is invariant to line endings and input order
- **WHEN** `computeContractHash` is called twice with identical logical `specs`, `interfaceContractsMarkdown`, and `contractFiles` using CRLF vs. LF line endings, trailing spaces, and permuted array ordering
- **THEN** both calls return the exact same `sha256:<64-hex-chars>` digest

#### Scenario: Contract hash changes on any semantic seam edit
- **WHEN** any character in a spec file, the extracted `## Interface Contracts` section, or a declared `contract_files` entry changes
- **THEN** `computeContractHash` returns a different `sha256:` digest

### Requirement: Shared glob matching and intra-PR task-wave library exports
The `@sdo/core` library SHALL export pure glob matching utilities (`globsPotentiallyOverlap`, `globMatchesPath`) and intra-PR task-wave primitives (`parseTasksMarkdown`, `resolveTaskWaves`, `checkTaskScope`) from its package barrel while `@sdo/conflicts` re-exports `globsPotentiallyOverlap` for backward compatibility.

#### Scenario: `globMatchesPath` matches concrete repo-relative paths against glob patterns
- **WHEN** `globMatchesPath` tests concrete POSIX paths against patterns using `*`, `?`, and `**` (including normalized leading `./` and Windows backslashes)
- **THEN** it returns `true` if and only if the concrete path matches the glob pattern without executing filesystem I/O

#### Scenario: `@sdo/conflicts` preserves `globsPotentiallyOverlap` export without duplicating implementation
- **WHEN** consumers import `globsPotentiallyOverlap` from either `@gremlin961/sdo-core` or `@gremlin961/sdo-conflicts`
- **THEN** both resolve to the same pure glob-overlap implementation with identical behavior across all glob test cases
