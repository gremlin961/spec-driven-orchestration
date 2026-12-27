# Spec-Driven Orchestration (SDO) Architecture

> Canonical protocol and architecture design for **Spec-Driven Orchestration (SDO)** v0—an additive multi-workstream coordination layer built on stock OpenSpec (`1.11.0+`).

## 1. Core Thesis & Operating Envelope

As model alignment improves, single-agent Spec-Driven Development (specs as coding guardrails) delivers diminishing returns while **concurrency and coordination** become the primary engineering bottleneck. SDO repurposes OpenSpec as a **versioned, repo-native, harness-agnostic control plane** across parallel git worktrees, coding harnesses (Claude Code, Codex, Cursor, Antigravity), orchestrators (T3 Code, Orca, Herdr), and persistent background agents (Claude Duet, Grok Bot, OpenAI Dots).

### Locked v0 Constraints
- **Strictly additive over stock OpenSpec:** Zero patches to `openspec`. Uses native custom schemas (`openspec/schemas/sdo/`), companion skills, and a stateless TypeScript/Node CLI (`sdo`).
- **Multi-human ready (`N humans × M agents`):** Designed for Trunk-Based Development + GitHub PRs, dogfooded first by 1 human with 3–10 concurrent workstreams, and natively safe for multiple developers' agents without rework.
- **Logical change IDs:** Change references stay clean logical IDs (`<change-name>`), ready for future `<store>:<change-name>` multi-repo support with OpenSpec Stores.
- **Stateless tooling:** Zero daemon, zero local SQLite/JSON database. Core logic lives in `@sdo/core`, exposed via `sdo` CLI (`--json` on every command) and later wrapped by an optional thin `@sdo/mcp` adapter.

---

## 2. Minimal Primitive Set

### 2.1 Static Contract Plane (`openspec/`, Tracked in Git)

SDO deliberately avoids a central `portfolio.yaml` file (which would become a merge-conflict hotspot across parallel PRs). All declarations are decentralized per change:

1. **Per-change `coordination.yaml`** (`openspec/changes/<name>/coordination.yaml`):
   ```yaml
   version: 1
   portfolio: auth-v2              # optional logical grouping tag
   lane: feature                   # feature (2-PR) | chore (1-PR, skip_specs: true)
   depends_on:
     - change: session-store       # logical ID
       mode: contract              # hard (default) | contract (explicit opt-in)
       reason: "Consumes SessionStore interface contract"
     - change: jwt-signing-keys
       mode: hard
       reason: "Requires runtime key rotation implementation"
   shared_surfaces:                # high-contention globs checked for overlap
     - ".github/workflows/*"
     - "packages/auth/src/types.ts"
   contract_files: []              # optional type/stub files allowed in Spec PR (default: empty)
   ```
   - Stored in its own schema artifact (never injected into `.openspec.yaml`) so `openspec validate --all --strict` passes unmodified and archived changes retain full DAG history in `openspec/changes/archive/`.

2. **Thin Seam Contracts (`design.md#interface-contracts`)**:
   - Prevents "waterfall in disguise": `design.md` stays concise on internals, while any change exposing cross-workstream seams (or referenced by a `contract` edge) MUST include a standardized `## Interface Contracts` section defining observable interfaces (types, CLI flags, API/event payloads, invariants).
   - **Deterministic Contract Hash:** Computed at runtime from `(specs/**/*.md + design.md#interface-contracts + contract_files)` using SHA-256 over normalized content. Never committed as mutable state in Git.

### 2.2 Ephemeral Execution Plane (Derived via `ForgeAdapter`)

#### Unified 3-Source Portfolio Snapshot
All read commands (`graph`, `status`, `ready`, `conflicts`, `check`) construct a single deterministic in-memory snapshot from three sources:
1. **`origin/main`:** Canonical `openspec/specs/`, merged active `openspec/changes/*`, and `openspec/changes/archive/*`.
2. **Open Spec PRs (`sdo/spec/<change-id>` — Draft & Ready):** In-flight `coordination.yaml`, delta `specs/**/*.md`, and `design.md#interface-contracts`, so Human 2's agents immediately see Human 1's proposed capabilities and overlaps before merge.
3. **Open Impl PRs (`sdo/impl/<change-id>` — Draft & Ready):** Active lease ownership, last commit timestamp, PR metadata trailer, **and any mid-flight `openspec/` amendments**—enabling early `pending-contract-drift` warnings before upstream merges.

**Conservative gating rule:** Open Spec PRs are visible for collision detection and portfolio awareness, but **never satisfy `hard` or `contract` dependencies** for `sdo ready` until merged to `main`. Every node and conflict carries provenance (`source: "main" | "open-spec-pr" | "open-impl-pr"`, `pr_number`, `author`).

#### Deterministic Branch Leasing (Atomic Distributed Mutex)
- **Branch namespace:**
  - Phase 1 Spec PR: `sdo/spec/<change-id>`
  - Phase 2 Impl PR (mutex): `sdo/impl/<change-id>`
  - 1-PR Chore: `sdo/chore/<change-id>`
  - *(Read path also matches PRs carrying a valid `<!-- sdo:v1 ... -->` trailer on legacy branch names.)*
- **Atomic Claim Sequence (`sdo claim <change-id>`):**
  1. Verify `<change-id>` is `ready_to_claim` against the 3-source snapshot and has no blocking conflicts.
  2. Create local branch `sdo/impl/<change-id>` off `origin/main` with an empty lease commit (`chore(sdo): claim <change-id>`).
  3. Execute server-side atomic CAS push asserting the remote ref does not exist:
     ```bash
     git push --force-with-lease=refs/heads/sdo/impl/<change-id>: origin HEAD:refs/heads/sdo/impl/<change-id>
     ```
  4. Immediately open a Draft PR carrying the `<!-- sdo:v1 ... -->` metadata trailer:
     ```html
     <!-- sdo:v1
     change: oauth-token-refresh
     phase: impl
     harness: codex
     agent_id: thread-8a2f
     upstream_contracts:
       session-store: sha256:9f3c...
     -->
     ```
- **Lease ownership, staleness & orphan recovery:**
  - **Owner:** Derived from PR `author` + trailer `harness` / `agent_id`.
  - **Staleness:** Derived from PR head's **last commit timestamp** (`now - last_commit_at > stale_after`, default `24h`). Flips lease state `active` → `stale` (surfaces as reclaimable).
  - **Orphaned lease:** Remote `sdo/impl/<change-id>` ref exists with no open PR past grace window (default `10m`, handles crash between push and PR create).
  - **No silent lease stealing:** Background agents never auto-close or delete another actor's stale/orphaned lease; reclamation requires explicit human action.

#### Change-Level Concurrency (Deliberate Exclusion of Task-Slices)
Concurrency in v0 is strictly **change-level** (`1 change = 1 sdo/impl/<change-id> = 1 Impl PR`). Task-slice claims (e.g., `tasks: [1..3]`) are deliberately excluded from `sdo:v1` PR metadata (while parsers ignore unknown keys for future `v2` compatibility):
- Preserves the 1:1 `sdo/impl/<change-id>` atomic branch mutex and avoids `tasks.md` merge conflicts and partial-archive ambiguity.
- Forces real parallelism onto atomic changes separated by explicit `## Interface Contracts`.
- Still permits a single orchestrator to fan out local subagents across tasks *inside* one `sdo/impl/<change-id>` lease before opening/updating the single Impl PR.

### 2.3 Derived Change State Machine

```mermaid
stateDiagram-v2
  [*] --> drafting_spec: sdo/spec/<c> draft PR
  drafting_spec --> spec_in_review: Spec PR ready
  spec_in_review --> spec_merged_blocked: Spec PR merged (deps unmet)
  spec_in_review --> ready_to_claim: Spec PR merged (deps met)
  spec_merged_blocked --> ready_to_claim: Upstream archived (hard) or Spec merged (contract)
  ready_to_claim --> implementing: Atomic push sdo/impl/<c> + Draft PR
  implementing --> needs_reconcile: Upstream contract-dep landed OR contract hash drifted
  implementing --> blocked_exception: Label sdo:blocked (seam flaw/ambiguity)
  needs_reconcile --> implementing: Merged origin/main + re-verified + SHA refreshed
  blocked_exception --> implementing: Human resolves exception
  implementing --> ready_for_review: Tasks done + archived + checks green + reconcile met
  ready_for_review --> archived: Human merges PR
```

- **Optional PR labels:** `sdo:spec`, `sdo:impl`, `sdo:needs-reconcile`, `sdo:blocked`, `sdo:conflict`.
- **Mandatory `contract` gate:** A change with any `contract` dependency may implement in parallel once upstream's Spec PR merges, but MUST NOT transition to `ready_for_review` until upstream's Impl PR is archived on `main` and reconciliation succeeds.

---

## 3. Three-Layer System Map

### Layer 1: Custom OpenSpec Schema (`openspec/schemas/sdo/`)
```text
openspec/schemas/sdo/
├── schema.yaml
└── templates/
    ├── proposal.md
    ├── coordination.yaml
    ├── spec.md
    ├── design.md
    └── tasks.md
```
- **Artifact DAG:** `proposal` → `coordination` (`requires: [proposal]`), `specs` (`requires: [proposal]`), `design` (`requires: [proposal, coordination]`), `tasks` (`requires: [specs, design, coordination]`).
- **`apply:` block:** `requires: [tasks]`, `tracks: tasks.md`; encodes the SDO Phase 2 lease/reconcile/archive discipline.
- **`chore` lane:** Sets `skip_specs: true` in `.openspec.yaml` and `lane: chore` in `coordination.yaml`; ships as a single `sdo/chore/<name>` PR.

### Layer 2: Agent Skills (Composing with Stock `openspec-*`)
1. **`sdo-plan-portfolio`** — Decomposes an initiative into atomic changes, classifies `hard`/`contract` edges, drafts Spec PR(s) via `openspec-propose`, runs `sdo conflicts`, stops for human review.
2. **`sdo-dispatch`** — Runs `sdo status --json` and `sdo ready --json`, produces harness-agnostic `sdo brief` packets for unblocked work, and triages `needs-reconcile`, `stale`/`orphaned`, and `blocked-exception` PRs.
3. **`sdo-execute`** (`skills/sdo-execute/SKILL.md`) — Worker loop for any harness/bot: `sdo ready`/`sdo brief` → `sdo claim` → `openspec-apply-change` → `sdo conflicts` → `openspec-verify-change` → merge-not-rebase sync + mandatory reconcile gate (`sdo check`) → `openspec-archive-change` → ready-for-review, then stop for human merge.
4. **`sdo-reconcile`** — Resolves `needs-reconcile` / `sdo:conflict`: merges `origin/main` (never rebases pushed Draft PRs), replaces stubs with landed upstream code, runs `openspec-sync-specs` / `openspec-verify-change`, refreshes `upstream_contracts` SHAs.

### Layer 3: Thin Stateless CLI & `ForgeAdapter` (`@sdo/core`, `sdo`)

#### `ForgeAdapter` Contract
```ts
export interface ForgeAdapter {
  listOpenPullRequests(): Promise<PullRequestSummary[]>;
  getPullRequestChangedFiles(prId: string, pathPrefix?: string): Promise<string[]>;
  readFileAtRef(ref: string, filePath: string): Promise<string | null>;
  listRemoteLeaseBranches(prefix?: string): Promise<RemoteBranchRef[]>;
  getChecksStatus(prId: string): Promise<ChecksSummary>;

  pushLeaseBranchAtomically(branch: string, localRef: string): Promise<LeasePushResult>;
  createDraftPullRequest(input: CreatePrInput): Promise<PullRequestSummary>;
  updatePullRequestTrailer(prId: string, meta: SdoPrMeta): Promise<void>;
}
```
- **`GitHubForgeAdapter` (v0):** Single GraphQL query via `gh api graphql` for open PR metadata + targeted file fetches only for PRs touching `openspec/`.
- **`GitOnlyAdapter`:** Offline fallback reading local `origin/*` refs; explicitly reports forge-derived fields as unavailable.

#### CLI Commands (`@sdo/cli`, `packages/cli/`; all read commands support `--json` and `--offline`)
- `sdo graph [--mermaid] [--json] [--offline]` — DAG resolution & topological waves across `main` + open Spec PRs.
- `sdo status [--portfolio <tag>] [--stale-after 24h] [--json] [--offline]` — Full portfolio FSM board with lease owners, staleness, orphans, and checks.
- `sdo ready [--include-stale] [--json] [--offline]` — Dispatchable `ready_to_claim` changes with provenance & in-flight warnings.
- `sdo conflicts [change] [--json] [--offline]` — Structural `(capability-path, requirement-name)` delta-spec overlaps, `shared_surfaces` overlaps, and `contract-drift` / `pending-contract-drift`.
- `sdo check [change] [--ci] [--json] [--offline]` — Composite pre-PR & CI gate: DAG validation + `openspec validate --all --strict --json` + `sdo conflicts` + `contract` reconciliation gate.
- `sdo claim <change> [--harness <name>] [--agent <id>] [--dry-run] [--json]` — Atomic branch lease push + Draft PR creation with `<!-- sdo:v1 ... -->` trailer.
- `sdo brief <change> [--json] [--offline]` — Deterministic, harness-agnostic handoff packet for any orchestrator or persistent agent.

Exit codes: `0` success, `1` domain failure (`sdo check` gate fail, invalid DAG, OpenSpec validation error, error-severity conflicts, blocked reconcile gate, ineligible/raced `sdo claim`), `2` usage or unexpected runtime error.

---

## 4. v0 Self-Dogfooding Wedge

1. **`sdo-schema-and-core`** (`feature`, Wave 1): Custom `openspec/schemas/sdo/`, `coordination.yaml` Zod parser, DAG resolver, deterministic contract hasher, TypeScript/pnpm package scaffold.
2. **`github-forge-adapter`** (`feature`, Wave 2, `depends_on: sdo-schema-and-core [contract]`): `ForgeAdapter` interface, `GitHubForgeAdapter`, `GitOnlyAdapter`, PR trailer parser, derived FSM & lease staleness/orphan logic.
3. **`delta-conflict-checker`** (`feature`, Wave 2, `depends_on: sdo-schema-and-core [contract]`): 3-source Portfolio Snapshot builder, `(capability, requirement)` delta-spec parser & overlap detector, `shared_surfaces` matcher, contract-drift checker.
4. **`sdo-cli-and-execute-skill`** (`feature`, Wave 3, `depends_on: github-forge-adapter [hard], delta-conflict-checker [hard]`): Wires the 7 CLI commands, `sdo-execute` skill, and `.github/workflows/sdo-check.yml`.
