# Spec-Driven Orchestration (SDO)

**Spec-Driven Orchestration (SDO)** is an additive multi-workstream orchestration layer built on top of stock [OpenSpec](https://openspec.dev/) (`1.11.0+`). It turns repo-native specs into a deterministic, harness-agnostic coordination plane for `N humans × M agents` working across parallel git worktrees, orchestrators (T3 Code, Orca, Herdr), and persistent background agents.

## What This Repo Ships
- **Custom OpenSpec Schema (`openspec/schemas/sdo/`):** Adds per-change `coordination.yaml` (`hard` vs. `contract` DAG edges, `shared_surfaces`, `lane`) and `## Interface Contracts` seam discipline without patching OpenSpec.
- **Agent Skills (`sdo-plan-portfolio`, `sdo-dispatch`, `sdo-execute`, `sdo-reconcile`):** Composable orchestration loops layered on stock `openspec-*` skills.
- **Stateless TypeScript/Node CLI (`sdo`) & `@sdo/core`:** Zero-daemon, zero-DB tooling (`graph`, `status`, `ready`, `conflicts`, `check`, `claim`, `brief`) backed by a pluggable `ForgeAdapter` (GitHub via `gh` in v0).

## Key Documentation
- [AGENTS.md](AGENTS.md) — Agent workflow rules and product invariants
- [docs/architecture.md](docs/architecture.md) — Canonical SDO protocol, state machine, schema, skills, and CLI design
- [docs/upstream-openspec-rfc.md](docs/upstream-openspec-rfc.md) — Tracked upstream OpenSpec proposals
- [STATE.md](STATE.md) — Live v0 wedge status and change DAG
- [JOURNAL.md](JOURNAL.md) — Dated architectural decisions and milestones
