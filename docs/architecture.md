# Spec-Driven Orchestration (SDO) Architecture

> Canonical protocol and architecture overview for **Spec-Driven Orchestration (SDO)** v0—an additive multi-workstream coordination layer built on stock OpenSpec (`1.11.0+`). Normative capability specifications live under [`openspec/specs/`](../openspec/specs/); live release and portfolio status lives in [`STATE.md`](../STATE.md).

## 1. Core Thesis & Operating Envelope

As model alignment improves, single-agent Spec-Driven Development (specs as coding guardrails) delivers diminishing returns while **concurrency and coordination** become the primary engineering bottleneck. SDO repurposes OpenSpec as a **versioned, repo-native, harness-agnostic control plane** across parallel git worktrees, coding harnesses (Claude Code, Codex, Cursor, OpenCode, Antigravity), orchestrators (T3 Code, Orca, Herdr), and persistent background agents.

### Locked v0 Constraints
- **Strictly additive over stock OpenSpec:** Zero patches to `openspec`. Uses native custom schemas (`openspec/schemas/sdo/`), companion skills (`skills/sdo-*`), and stateless TypeScript/Node tooling (`sdo`, `sdo-mcp`).
- **Multi-human ready (`N humans × M agents`):** Designed for Trunk-Based Development + GitHub PRs, safe for multiple developers' agents operating concurrently without a central coordinator or lock server.
- **Logical change IDs:** Change references stay clean kebab-case logical IDs (`<change-name>`), ready for future `<store>:<change-name>` multi-repo support with OpenSpec Stores.
- **Stateless tooling:** Zero daemon, zero local SQLite/JSON database, zero central registry file in Git. Core logic lives in `@gremlin961/sdo-core`, `@gremlin961/sdo-conflicts`, and `@gremlin961/sdo-forge`, exposed via the `@gremlin961/sdo-cli` (`sdo`) CLI (`--json` on every command) and the zero-dependency `@gremlin961/sdo-mcp` (`sdo-mcp`) stdio MCP server.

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
   - Prevents "waterfall in disguise": `design.md` stays concise on internals, while any change exposing cross-workstream seams (or referenced by a `contract` edge) MUST include a standardized `## Interface Contracts` section defining observable interfaces (types, CLI flags, API/event payloads, invariants) and explicit canonical module/barrel import paths so parallel `contract`-mode consumers do not guess internal paths.
   - **Deterministic Contract Hash (`SDO-CONTRACT-V1`):** Computed at runtime from `(specs/**/*.md + design.md#interface-contracts + contract_files)` using SHA-256 over normalized content (ignoring CommonMark `` ``` `` / `~~~` code fences when locating headings). Never committed as mutable state in Git.

3. **Optional Intra-PR Task-Wave Annotations (`tasks.md`)**:
   - Numbered tasks (`- [ ] X.Y ...`) may optionally carry inline or indented YAML-in-HTML-comment annotations (`<!-- sdo: { owns: [...], depends_on: [...], reads: [...] } -->`) parsed by `@gremlin961/sdo-core` (ignoring fenced code blocks and inline backtick code spans).
   - Enables deterministic intra-PR parallel waves and diff scope verification inside a single change lease without adding task-slice PR metadata.

### 2.2 Ephemeral Execution Plane (Derived via `ForgeAdapter`)

#### Unified 3-Source Portfolio Snapshot
All read commands (`graph`, `status`, `ready`, `conflicts`, `check`, `brief`, `tasks`) construct a deterministic in-memory snapshot from three sources (with targeted local working-tree fallback for pre-PR reads):
1. **`origin/main`:** Canonical `openspec/specs/`, merged active `openspec/changes/*`, and normalized `openspec/changes/archive/YYYY-MM-DD-<change>` archives.
2. **Open Spec PRs (`sdo/spec/<change-id>` — Draft & Ready):** In-flight `coordination.yaml`, delta `specs/**/*.md`, and `design.md#interface-contracts`, so Human 2's agents immediately see Human 1's proposed capabilities and overlaps before merge.
3. **Open Impl PRs (`sdo/impl/<change-id>` — Draft & Ready):** Active lease ownership, last commit timestamp, PR metadata trailer, **mid-flight `openspec/` amendments** (enabling early `pending-contract-drift` warnings before upstream merges), and **archive-aware loading** when an Impl PR has already moved its change into `openspec/changes/archive/`.

**Conservative gating & conflict scoping rules:**
- Open Spec PRs are visible for collision detection and portfolio awareness, but **never satisfy `hard` or `contract` dependencies** for `sdo ready` until merged to `main`.
- Every node and conflict carries provenance (`source: "main" | "open-spec-pr" | "open-impl-pr"`, `prNumber`, `author`).
- Transitive `hard`-dependency `shared_surfaces` overlaps are suppressed when two changes are already strictly serialized.
- Downstream-owned `contract-drift` and `upstream-contract-archived` errors are scoped strictly to the downstream `reconcileChange` so downstream lag never deadlocks an upstream PR, while `pending-contract-drift` warnings remain visible on both sides.

#### Deterministic Branch Leasing (Atomic Distributed Mutex)
- **Branch namespace:**
  - Phase 1 Spec PR: `sdo/spec/<change-id>`
  - Phase 2 Impl PR (mutex): `sdo/impl/<change-id>`
  - 1-PR Chore: `sdo/chore/<change-id>`
  - *(Read path also matches PRs carrying a valid `<!-- sdo:v1 ... -->` trailer on legacy branch names.)*
- **Atomic Claim Sequence (`sdo claim <change-id>`):**
  1. Verify `<change-id>` is `ready_to_claim` against the 3-source snapshot, the working tree is clean, and no blocking conflicts exist.
  2. Create local branch `sdo/impl/<change-id>` off `origin/main` with an empty lease commit (`chore(sdo): claim <change-id>`).
  3. Execute server-side atomic create-only CAS push asserting the remote ref does not exist:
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
- **Lease ownership, staleness, orphan recovery & operator-gated takeover:**
  - **Owner:** Derived from PR `author` + trailer `harness` / `agent_id`.
  - **Staleness:** Derived from PR head's **last commit timestamp** (`now - last_commit_at > stale_after`, default `24h`). Flips lease health `active` → `stale` (surfaces via `sdo status` and `sdo ready --include-stale`).
  - **Orphaned lease:** Remote `sdo/impl/<change-id>` ref exists with no open PR past grace window (default `10m`, handles crash between push and PR create). Blocks `ready_to_claim` with `"orphaned-lease"`.
  - **No silent lease stealing:** Background agents never auto-close or delete another actor's stale/orphaned lease.
  - **Operator-gated CAS takeover (`sdo takeover <change-id>`):** When explicitly authorized by a human operator, reclaims a stale or orphaned lease safely via CAS:
    - `--mode resume` (default for stale open PRs): fetches `origin/sdo/impl/<change>`, pushes a handoff commit with `--force-with-lease=refs/heads/sdo/impl/<change>:<expectedHeadSha>`, updates the `<!-- sdo:v1 ... -->` trailer, and posts an audit comment. Aborts with `cas-mismatch` and zero PR mutations if the original actor pushed concurrently.
    - `--mode reset` (default for orphaned refs, optional for stale PRs): CAS-deletes the remote branch **first** (so a concurrent push aborts before closing any PR), comments on and closes the stale PR (if any), and acquires a fresh lease branch + Draft PR off `origin/main`.
    - Active (non-stale) leases are refused unless `--force` is explicitly passed.

#### Change-Level PR Concurrency + Optional Intra-PR Task Waves
PR-level concurrency in v0 remains strictly **change-level** (`1 change = 1 sdo/impl/<change-id> = 1 Impl PR`). Task-slice claims (e.g., `tasks: [1..3]`) are deliberately excluded from `sdo:v1` PR metadata (parsers ignore unknown keys for forward compatibility):
- Preserves the 1:1 `sdo/impl/<change-id>` atomic branch mutex and avoids cross-PR `tasks.md` merge conflicts and partial-archive ambiguity.
- Forces cross-workstream parallelism onto atomic changes separated by explicit `## Interface Contracts`.
- **Intra-PR Manager Agent task waves (`sdo tasks`):** Inside a single `sdo/impl/<change-id>` lease, a Manager Agent can optionally refine `<!-- sdo: { owns, depends_on, reads } -->` annotations in `tasks.md` and run `sdo tasks <change> --json` to compute deterministic parallel waves:
  - Tasks with overlapping `owns` globs are auto-serialized; `reads` vs. `owns` enforces read-after-write ordering; unannotated tasks act as exclusive serial barriers.
  - Parallel subagents run only on disjoint tasks within a wave, and each subagent's diff is verified against its declared `owns` globs via `sdo tasks <change> --check-scope <task-id> --base <ref>`.
  - `tasks.md` checkbox edits and branch commits remain strictly **manager-exclusive** (`sdo tasks` flags manager-exclusive paths in `owns` as violations).

### 2.3 Derived Change State Machine

```mermaid
stateDiagram-v2
  [*] --> drafting_spec: sdo/spec/<c> draft PR
  drafting_spec --> spec_in_review: Spec PR ready
  spec_in_review --> spec_merged_blocked: Spec PR merged (deps unmet or offline)
  spec_in_review --> ready_to_claim: Spec PR merged (deps met, online)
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
- **Mandatory `contract` gate:** A change with any `contract` dependency may implement in parallel once upstream's Spec PR merges, but MUST NOT transition to `ready_for_review` until upstream's Impl PR is archived on `main`, `origin/main` is merged (never rebased), and `upstream_contracts` hashes are reconciled and verified.
- **CI & TOCTOU enforcement:** `.github/workflows/sdo-check.yml` subscribes to `pull_request` types `[opened, synchronize, reopened, ready_for_review]` so leaving Draft always re-runs change-scoped online `sdo check <change> --ci` (which fails closed with `FORGE_UNAVAILABLE_IN_CI` if forge access degrades offline), while `push` to `main` runs `--ci --offline`. GitHub `main` branch protection enables **"Require branches to be up to date before merging"** (`strict: true`) to prevent TOCTOU races after an upstream contract amendment lands.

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
- **`apply:` block:** `requires: [tasks]`, `tracks: tasks.md`; encodes the SDO Phase 2 lease, optional intra-PR task-wave, reconcile, and archive discipline.
- **`chore` lane:** Sets `skip_specs: true` in `.openspec.yaml` and `lane: chore` in `coordination.yaml`; ships as a single `sdo/chore/<name>` PR (proposed, applied, and archived in the same PR).
- **Bundled distribution:** `packages/cli/scripts/sync-assets.mjs` mirrors `openspec/schemas/sdo/` and `skills/sdo-*` into `packages/cli/assets/` (verified byte-for-byte by `packages/cli/src/assets.test.ts`), enabling one-shot non-destructive repository bootstrap via `sdo init`.

### Layer 2: Agent Skills (`skills/*/SKILL.md` — Composing with Stock `openspec-*`)
All 4 skills are shipped under `skills/`, validated mechanically by `packages/cli/src/skills.test.ts` (frontmatter, valid `sdo` subcommands, core protocol guardrails, concision), and bundled in `@gremlin961/sdo-cli`:
1. **`sdo-plan-portfolio`** (`skills/sdo-plan-portfolio/SKILL.md`) — Phase 1 planning: inspects `sdo graph`/`sdo status`, decomposes work into atomic changes (`hard` default vs. opt-in `contract` with `## Interface Contracts`), authors artifacts via `openspec-explore` + `openspec-propose`, validates with `openspec validate --strict` + `sdo conflicts`, opens `sdo/spec/<change>` PR(s), and stops for human review.
2. **`sdo-dispatch`** (`skills/sdo-dispatch/SKILL.md`) — Portfolio control loop: inspects `sdo status --json`, `sdo ready --json`, and `sdo conflicts --json`, emits deterministic `sdo brief` handoff packets for unblocked work, and triages `needs_reconcile`, `stale`/`orphaned` leases (recommending operator-authorized `sdo takeover`), and `blocked_exception` PRs.
3. **`sdo-execute`** (`skills/sdo-execute/SKILL.md`) — Phase 2 worker loop: `sdo ready`/`sdo brief` → `sdo claim` → `openspec-apply-change` (with optional Manager Agent intra-PR waves via `sdo tasks` + `--check-scope`) → `sdo conflicts` → `openspec-verify-change` → merge-not-rebase sync + mandatory reconcile gate (`sdo check`) → `openspec-archive-change` → ready-for-review, then stop for human merge.
4. **`sdo-reconcile`** (`skills/sdo-reconcile/SKILL.md`) — Drift/conflict resolution on `sdo/impl/<change>` Draft PRs: merges `origin/main` (never rebases pushed Draft PRs), replaces stubs with landed upstream code, runs `openspec-sync-specs` / `openspec-verify-change`, refreshes `upstream_contracts` trailer SHAs, re-verifies `sdo check`, and clears `sdo:needs-reconcile` only when green.

### Layer 3: Stateless Packages, `ForgeAdapter`, CLI & MCP Server

#### `ForgeAdapter` Contract (`@gremlin961/sdo-forge`, `packages/forge/src/adapter.ts`)
```ts
export interface ForgeAdapter {
  readonly availability: ForgeAvailability;
  listOpenPullRequests(): Promise<PullRequestSummary[]>;
  getPullRequestChangedFiles(prId: string, pathPrefix?: string): Promise<string[]>;
  readFileAtRef(ref: string, filePath: string): Promise<string | null>;
  listRemoteLeaseBranches(prefix?: string): Promise<RemoteBranchRef[]>;
  pushLeaseBranchAtomically(branch: string, localRef: string): Promise<LeasePushResult>;
  pushBranchWithExpectedSha(
    branch: string,
    localRef: string,
    expectedRemoteSha: string,
  ): Promise<LeasePushResult>;
  deleteRemoteBranchWithExpectedSha(
    branch: string,
    expectedRemoteSha: string,
  ): Promise<LeaseDeleteResult>;
  createDraftPullRequest(input: CreatePrInput): Promise<PullRequestSummary>;
  updatePullRequestTrailer(prId: string, meta: SdoPrMeta): Promise<void>;
  commentOnPullRequest(prId: string, body: string): Promise<void>;
  closePullRequest(prId: string, comment?: string): Promise<void>;
}
```
- **`GitHubForgeAdapter` (v0):** Paginated `gh api graphql` scan for open PRs (including normalized `CheckRun`/`StatusContext` rollup in `PullRequestSummary.checksState`) + targeted changed-file fetches only for PRs touching `openspec/` + CAS git pushes/deletes and PR handoff helpers via an injectable `CommandRunner`.
- **`GitOnlyAdapter`:** Offline fallback (`availability: "offline"`) reading local `origin/*` refs; explicitly reports `forgeAvailable: false` and never fabricates `ready_to_claim` or unclaimed status.

#### CLI Commands (`@gremlin961/sdo-cli`, `packages/cli/`; 10 commands)
All read commands support `--json` and `--offline` (offline notices go to `stderr` in `--json` mode so `stdout` stays pure JSON):
- `sdo graph [--mermaid] [--json] [--offline]` — DAG resolution & topological waves (or Mermaid flowchart) across `main` + open Spec PRs.
- `sdo status [--portfolio <tag>] [--stale-after 24h] [--json] [--offline]` — Full portfolio FSM board with lease owners, staleness, orphans, checks, and blockers.
- `sdo ready [--include-stale] [--json] [--offline]` — Dispatchable `ready_to_claim` changes with provenance & in-flight warnings (empty offline).
- `sdo conflicts [change] [--json] [--offline]` — Structural `(capability-path, requirement-name)` delta-spec overlaps, `shared_surfaces` overlaps, and `contract-drift` / `pending-contract-drift` / `upstream-contract-archived`.
- `sdo check [change] [--ci] [--json] [--offline]` — Composite pre-PR & CI gate: DAG validation + `openspec validate --all --strict --json` + `sdo conflicts` + `tasks.md` annotation validation (`TASK_SHARED_SURFACE_OVERLAP` warnings) + `contract` reconciliation gate + fail-closed `FORGE_UNAVAILABLE_IN_CI` in online `--ci` mode.
- `sdo claim <change> [--harness <name>] [--agent <id>] [--dry-run] [--json]` — Atomic branch lease push + Draft PR creation with `<!-- sdo:v1 ... -->` trailer.
- `sdo takeover <change> [--mode resume|reset] [--stale-after 24h] [--force] [--harness <name>] [--agent <id>] [--reason <text>] [--dry-run] [--json]` — Operator-gated CAS handoff (`resume` in place or `reset` off `origin/main`) for stale/orphaned leases.
- `sdo brief <change> [--json] [--offline]` — Deterministic, harness-agnostic handoff packet with goal, artifact paths, upstream `## Interface Contracts`, `shared_surfaces`, resolved `taskWaves`, active warnings, and verify command.
- `sdo tasks <change> [--check-scope <task-id>] [--base <ref>] [--json] [--offline]` — Resolves deterministic intra-PR task waves from `tasks.md`, or with `--check-scope` verifies git changed/untracked files against a task's declared `owns` globs.
- `sdo init [--skills-dir <dir>] [--verify-cmd <cmd>] [--cli-pkg <pkg>] [--no-ci] [--no-skills] [--no-agents] [--force] [--dry-run] [--json]` — Non-destructively bootstraps an existing Git repository with `openspec/schemas/sdo/`, surgical `openspec/config.yaml` update, SDO skills, `.github/workflows/sdo-check.yml`, and marker-managed `AGENTS.md`.

Exit codes: `0` success / gates passed; `1` domain failure (invalid DAG, OpenSpec validation error, error-severity conflicts, invalid task waves or scope violations, blocked reconcile gate, online CI forge unavailability, ineligible/raced `claim`/`takeover`, non-Git `init`); `2` usage or unexpected runtime error.

#### Stateless MCP Server (`@gremlin961/sdo-mcp`, `packages/mcp/`, `sdo-mcp` binary)
- Zero-dependency newline-delimited JSON-RPC 2.0 MCP stdio server delegating in-process to `@gremlin961/sdo-cli` `runCli` (`stdout` strictly JSON-RPC, diagnostics to `stderr`).
- Supports MCP protocol versions `2025-03-26` (default) and `2024-11-05`, preserving `serverInfo.name = "@sdo/mcp"` per [`openspec/specs/sdo-mcp/spec.md`](../openspec/specs/sdo-mcp/spec.md).
- Exposes all 10 CLI commands 1-to-1 with Zod `.strict()` validation and optional per-call `cwd`: `sdo_graph`, `sdo_status`, `sdo_ready`, `sdo_conflicts`, `sdo_check`, `sdo_brief`, `sdo_tasks`, `sdo_claim`, `sdo_takeover`, and `sdo_init`.
- **Safe-by-default mutations:** `sdo_claim`, `sdo_takeover`, and `sdo_init` default `dryRun: true`; live git/PR/filesystem mutations occur only when `dryRun: false` is passed explicitly. `sdo_tasks` is read-only and takes no `dryRun`.

---

## 4. Workspace Architecture & Release Model

### Monorepo Package Map (`@gremlin961/sdo-*`, MIT, Lockstep Semver)
Packages build and publish in strict topological order (Node `>=22`, `pnpm` 12 workspace):
1. **`@gremlin961/sdo-core` (`packages/core/`)** — Zero-I/O protocol foundation: `coordination.yaml` Zod parser, DAG resolver & Mermaid renderer, `SDO-CONTRACT-V1` hasher, shared glob matcher (`globsPotentiallyOverlap`, `globMatchesPath`), and `tasks.md` task-wave parser/solver/scope checker.
2. **`@gremlin961/sdo-conflicts` (`packages/conflicts/`)** — Zero-I/O 3-source `PortfolioSnapshot` builder, delta-spec parser, structural overlap & downstream-scoped contract-drift detector (depends on `sdo-core`).
3. **`@gremlin961/sdo-forge` (`packages/forge/`)** — `ForgeAdapter`, `GitHubForgeAdapter`, `GitOnlyAdapter`, PR trailer codec, and 9-state `derivePortfolioState` (depends on `sdo-core`).
4. **`@gremlin961/sdo-cli` (`packages/cli/`)** — `sdo` binary (10 commands), 3-source repo loader, bundled schema/skill assets (`sdo init`), and skill/asset contract test suites (depends on `sdo-core`, `sdo-conflicts`, `sdo-forge`).
5. **`@gremlin961/sdo-mcp` (`packages/mcp/`)** — Stateless JSON-RPC 2.0 MCP stdio server (`sdo-mcp` binary, 10 tools) delegating in-process to `@gremlin961/sdo-cli` (depends on `sdo-cli`, `sdo-core`, `sdo-conflicts`, `sdo-forge`).

### CI & OIDC Release Architecture
- **Continuous verification (`.github/workflows/sdo-check.yml`):** Merging to `main` validates specs, tests, builds, and SDO gates only — it never auto-publishes packages.
- **Tag-triggered OIDC Trusted Publishing (`.github/workflows/release.yml`):** Lockstep version bumps run via `pnpm release:bump <patch|minor|major|x.y.z>` on a chore PR. Pushing a matching `vX.Y.Z` tag (or manual `workflow_dispatch`) runs verification, packs tarballs via `pnpm pack` (rewriting `workspace:*` → exact semver), publishes in topological order with `npm publish --access public --provenance` using OIDC (zero stored `NPM_TOKEN`), and creates the GitHub Release.
- **Normative specs & history:** All shipped v0 capabilities (`sdo-schema`, `sdo-core`, `portfolio-snapshot`, `conflict-detection`, `forge-adapter`, `lease-state-machine`, `sdo-cli`, `sdo-skills-and-ci`, `sdo-orchestration-skills`, `sdo-mcp`, `task-waves`) are archived in [`openspec/specs/`](../openspec/specs/), with the complete delivery log tracked in [`STATE.md`](../STATE.md) and [`JOURNAL.md`](../JOURNAL.md).
