## Context

Since Wave 3, SDO has shipped Waves 4A–14: the 4-skill orchestration catalog (`sdo-orchestration-skills`), the zero-dependency JSON-RPC 2.0 MCP stdio server (`sdo-mcp-server`), field-test conflict/loader fixes (`sdo-field-test-fixes`), operator-gated CAS takeover and CI fail-closed hardening (`sdo-takeover-and-ci-hardening`), non-destructive repository bootstrap (`sdo-init-command`), `@gremlin961/sdo-*` MIT npm publishing and tag-triggered OIDC Trusted Publishing (`npm-publishing`, `release-automation`, `v0.1.1`, `v0.1.2`), and intra-PR task waves & scope verification (`sdo-task-waves`). `README.md`, `STATE.md`, and `JOURNAL.md` were recently refreshed, while `docs/architecture.md`, the two runbooks under `docs/runbooks/`, and several pre-scaffold phrases in `AGENTS.md` fell behind.

## Goals / Non-Goals

- **Goals:** Align `docs/architecture.md`, `docs/runbooks/cli-and-forge-adapters.md`, `docs/runbooks/openspec-and-sdo.md`, and `AGENTS.md` with the implemented codebase and archived specs under `openspec/specs/`, while keeping `AGENTS.md` concise (< 150 lines) and preserving all SDO product invariants.
- **Non-Goals:** Changing any runtime behavior, CLI flags, MCP schemas, OpenSpec schema files, or skill files.

## Decisions

- **Ground every interface and flag in source code:** Copy the exact `ForgeAdapter` contract from `packages/forge/src/adapter.ts`, exact 10 CLI subcommands and flags from `packages/cli/src/args.ts`, and exact 10 MCP tools and `dryRun: true` defaults from `packages/mcp/src/tools.ts`.
- **Preserve the distinction between npm package names and MCP `serverInfo.name`:** Update package references from `@sdo/*` to `@gremlin961/sdo-*`, while explicitly noting that `@gremlin961/sdo-mcp` intentionally preserves `serverInfo.name = "@sdo/mcp"` per `openspec/specs/sdo-mcp/spec.md`.
- **Keep `docs/architecture.md` focused on architecture and protocol:** Summarize the shipped v0 architecture, 3-layer system map, state machine, concurrency model (change-level PR leasing + optional intra-PR task waves), CI/release architecture, and monorepo package map, pointing to `STATE.md` for live status and `openspec/specs/` for normative capability specs.

## Risks / Trade-offs

- **Doc drift vs. brevity:** Over-detailed prose can drift quickly → keep code snippets pinned to stable public contracts (`ForgeAdapter`, `coordination.yaml`, CLI/MCP command signatures) and cross-link `openspec/specs/` and `STATE.md`.
