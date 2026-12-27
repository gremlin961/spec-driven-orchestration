# Upstream OpenSpec RFC / Wishlist

SDO v0 is **strictly additive** on top of stock OpenSpec (`1.11.0+`) and requires zero upstream patches. This document tracks capabilities that would provide first-class leverage if eventually proposed to upstream OpenSpec.

## 1. Native `depends_on` Awareness in `openspec list` & `openspec view`
- **Current SDO workaround:** Stored in per-change `coordination.yaml` (custom `sdo` schema artifact) and rendered by `sdo graph` / `sdo status`.
- **Upstream opportunity:** Optional dependency edges recognized natively by `openspec list --json` and the interactive `openspec view` dashboard so teams see change ordering without a companion CLI.

## 2. Built-In Structural Delta-Spec Collision Detection
- **Current SDO workaround:** `sdo conflicts` parses `openspec/changes/*/specs/**/*.md` across `main` and open PRs to detect `(capability-path, requirement-name)` overlaps before merge/archive.
- **Upstream opportunity:** An `openspec check-conflicts` command (or pre-flight step inside `openspec-bulk-archive-change`) that flags overlapping `ADDED`/`MODIFIED`/`REMOVED`/`RENAMED` requirements across active changes locally.

## 3. Cross-Store Logical Change References (`<store>:<change>`)
- **Current SDO workaround:** `coordination.yaml` uses clean logical change IDs (`<change-name>`) designed to accept `<store>:<change-name>` syntax later.
- **Upstream opportunity:** First-class cross-store dependency and spec references integrated with `openspec store` and `openspec doctor` for multi-repo portfolios.

## 4. Schema Artifact Validators (Custom Validation Hooks)
- **Current SDO workaround:** `openspec validate` checks artifact existence and delta-spec syntax; `sdo check` validates `coordination.yaml` contents (Zod schema, DAG cycles, dangling edges).
- **Upstream opportunity:** Optional schema-level validation hooks or JSON Schema declarations inside `schema.yaml` so `openspec validate` can validate structured YAML/JSON artifacts natively.
