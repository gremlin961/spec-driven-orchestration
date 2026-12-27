# JOURNAL.md

## 2026-12-27 — Repository Bootstrap & SDO v0 Architecture Lock-In

- **Context:** Initialized `spec-driven-orchestration` to formalize **Spec-Driven Orchestration (SDO)** as a strictly additive multi-workstream coordination layer on top of stock OpenSpec (`1.11.0`).
- **Key Architecture Decisions:**
  1. **Declarative Git + Derived Forge State:** Avoided a central `portfolio.yaml` (merge-conflict hotspot) and avoided local DBs/daemons. Each change declares its own `openspec/changes/<name>/coordination.yaml`; live state is derived dynamically via a pluggable `ForgeAdapter` (GitHub via `gh` in v0).
  2. **Multi-Human Concurrency (`N humans × M agents`):** Read commands scan a 3-source Portfolio Snapshot (`origin/main` + open Spec PRs + open Impl PRs) so in-flight proposals, leases, and mid-flight contract amendments are visible across developers immediately. Unmerged Spec PRs remain non-authoritative for `sdo ready` dependency gating.
  3. **Deterministic Branch Leasing:** Adopted `sdo/impl/<change-id>` pushed with `--force-with-lease=refs/heads/sdo/impl/<change-id>:` as a zero-infra server-side CAS mutex, paired with a Draft PR carrying a `<!-- sdo:v1 ... -->` trailer. Staleness is derived from last commit timestamp; orphan refs are surfaced explicitly and never silently stolen.
  4. **Strict Change-Level Concurrency:** Deliberately excluded task-slice PR claims (`tasks: [1..3]`) from v0 to preserve the 1:1 branch mutex, prevent `tasks.md` conflicts, and keep interface seams explicit at change boundaries.
  5. **Dual Dependency Modes:** Supported `hard` (code-gated, default) and `contract` (spec-gated, explicit opt-in with mandatory reconciliation gate before `ready-for-review`).
- **Artifacts Created:** Initialized Git (`main`), OpenSpec (`openspec/`), `AGENTS.md`, `STATE.md`, `JOURNAL.md`, `README.md`, `docs/architecture.md`, `docs/upstream-openspec-rfc.md`, and runbook stubs.
- **Next:** Configure GitHub remote (if pushing PRs) and start Phase 1 Spec PR for `sdo-schema-and-core`.
