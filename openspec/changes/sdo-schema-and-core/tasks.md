## 1. Custom SDO OpenSpec Schema

- [ ] 1.1 Create `openspec/schemas/sdo/schema.yaml` declaring the `proposal` → `coordination` + `specs` → `design` → `tasks` artifact graph and SDO `apply` instructions, and verify the schema structure parses cleanly
- [ ] 1.2 Create templates under `openspec/schemas/sdo/templates/` (`proposal.md`, `coordination.yaml`, `spec.md`, `design.md` with `## Interface Contracts`, and `tasks.md` with Reconciliation & Archive template) and verify `openspec schema validate sdo` exits with status `0`
- [ ] 1.3 Update `openspec/config.yaml` to set `schema: sdo` as the project default and verify `openspec schemas` lists `sdo` and `openspec validate --all --strict` passes

## 2. TypeScript Workspace & `@sdo/core` Package Scaffold

- [ ] 2.1 Add root workspace files (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`) with `pnpm verify` running typecheck, unit tests, and build, and verify `pnpm install` succeeds cleanly
- [ ] 2.2 Scaffold `packages/core/` (`package.json`, `tsconfig.json`, `vitest.config.ts`, `src/index.ts`) exporting the `@sdo/core` contract surface and verify `pnpm --filter @sdo/core build` succeeds

## 3. Coordination Manifest Parser & Validator

- [ ] 3.1 Implement `parseCoordinationManifest` and `validateCoordinationManifest` in `packages/core/src/manifest.ts` using `yaml` and `zod` with strict validation, default filling (`mode: "hard"`, empty arrays), and stable diagnostic codes, and verify unit tests cover valid defaults, malformed YAML, invalid fields, and self-dependencies

## 4. Multi-Source DAG Resolver & Mermaid Renderer

- [ ] 4.1 Implement `resolveDependencyGraph` in `packages/core/src/graph.ts` enforcing `hard` vs. `contract` satisfaction rules, conservative `open-spec-pr` gating, `MISSING_INTERFACE_CONTRACTS`, `DANGLING_DEPENDENCY`, `DUPLICATE_CHANGE_ID`, cycle detection, and deterministic topological wave computation, and verify unit tests cover all satisfaction modes, cycles, and multi-source provenance
- [ ] 4.2 Implement `renderGraphMermaid` in `packages/core/src/graph.ts` and verify unit tests validate deterministic `flowchart TD` output with edge mode and provenance annotations

## 5. Interface Contract Extraction & Deterministic Hashing

- [ ] 5.1 Implement `extractInterfaceContracts` and `computeContractHash` in `packages/core/src/contracts.ts` handling CommonMark backtick/tilde fences, line-ending normalization, sorted POSIX paths, and `SDO-CONTRACT-V1` length-prefixed SHA-256 framing, and verify unit tests confirm cross-platform determinism and sensitivity to seam edits

## 6. Protocol Constants, Documentation & End-to-End Verification

- [ ] 6.1 Export `SDO_BRANCH_PREFIXES`, `SDO_TRAILER_VERSION`, and `SdoPrMeta` types from `packages/core/src/index.ts` and verify TypeScript declaration emission (`dist/index.d.ts`) matches `design.md#interface-contracts`
- [ ] 6.2 Run `pnpm verify`, `openspec schema validate sdo`, and `openspec validate --all --strict`, update `STATE.md`, `JOURNAL.md`, and `docs/runbooks/openspec-and-sdo.md` with any verified lessons, and confirm all checks pass before archiving
