## Why

Stock OpenSpec (`1.11.0+`) governs individual changes cleanly, but provides no declarative primitive for cross-change dependencies (`hard` vs. `contract`), shared high-contention surfaces, or seam contract hashing across concurrent workstreams. Establishing the custom `sdo` OpenSpec schema and stateless `@sdo/core` domain foundation first unlocks parallel Wave 2 implementation (`github-forge-adapter` and `delta-conflict-checker`) against locked TypeScript and file-format contracts.

## What Changes

- Add the project-local custom OpenSpec schema at `openspec/schemas/sdo/` (`schema.yaml` and templates for `proposal.md`, `coordination.yaml`, `spec.md`, `design.md`, and `tasks.md`), strictly additive over stock OpenSpec `1.11.0+`.
- Update `openspec/config.yaml` during implementation to use `schema: sdo` as the project default.
- Scaffold the TypeScript/Node (`v24+`, `pnpm`) workspace and `@sdo/core` package (`packages/core/`) with a root `pnpm verify` pipeline (typecheck, test, build).
- Implement Zod-backed parsing and validation for per-change `coordination.yaml` manifests (`lane`, optional `portfolio`, `depends_on` edges with `hard` | `contract` mode, `shared_surfaces`, and opt-in `contract_files`).
- Implement deterministic multi-source DAG resolution (`resolveDependencyGraph`) supporting `main`, `open-spec-pr`, and `open-impl-pr` provenance, cycle detection, dangling-edge errors, and topological wave grouping.
- Implement deterministic interface-contract extraction and SHA-256 hashing (`extractInterfaceContracts`, `computeContractHash`) over normalized `specs/**/*.md`, `design.md#interface-contracts`, and declared `contract_files`.
- Export stable domain types and error contracts for downstream Wave 2 changes.

### Non-Goals

- GitHub/forge I/O (`ForgeAdapter`, `GitHubForgeAdapter`, `GitOnlyAdapter`), PR metadata trailer parsing, or live FSM/lease derivation (deferred to `github-forge-adapter`).
- Structural delta-spec `(capability, requirement)` overlap parsing or multi-PR conflict detection (deferred to `delta-conflict-checker`).
- CLI command executables (`sdo graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`), agent skills, or CI workflows (deferred to `sdo-cli-and-execute-skill`).
- Patching upstream `openspec` or adding custom keys to `.openspec.yaml`.

## Capabilities

### New Capabilities

- `sdo-schema`: Project-local `sdo` custom OpenSpec schema, `coordination.yaml` artifact format, `## Interface Contracts` seam section convention, and `chore` lane rules compatible with `openspec validate --all --strict`.
- `sdo-core`: Stateless `@sdo/core` TypeScript library providing `coordination.yaml` parsing/validation, multi-source dependency DAG resolution with `hard`/`contract` edges, and deterministic contract hashing.

### Modified Capabilities

*(None — initial capabilities for this repository.)*

## Impact

- **Files & Packages:** Adds `openspec/schemas/sdo/`, root workspace manifests (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`), and `packages/core/` (`@sdo/core`). Updates `openspec/config.yaml` to set `schema: sdo`.
- **Dependencies:** None (Wave 1 foundation). Once this Spec PR merges to `main`, it unblocks Wave 2 siblings `github-forge-adapter` (`contract` dependency) and `delta-conflict-checker` (`contract` dependency) in parallel.
- **Shared Surfaces:** `openspec/config.yaml`, `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`.
