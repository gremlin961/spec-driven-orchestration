## Context

See [proposal.md](proposal.md). Single-PR `sdo/chore/remove-dummy-app` cleanup removing the temporary `dummy_app/` field-test web service and its LinkPulse OpenSpec artifacts while preserving all SDO packages and specs intact.

## Goals / Non-Goals

**Goals:**
- Cleanly remove `dummy_app/`, its workspace registration, and temporary `linkpulse-*` OpenSpec specs/archives.
- Confirm `pnpm verify`, `openspec validate --all --strict`, `openspec validate --archived --strict`, and `pnpm sdo check --ci` remain green.

**Non-Goals:**
- Changing SDO code or behavior (handled in `sdo-field-test-fixes`).

## Decisions

1. **Chore 1-PR workflow (`lane: chore`, `skip_specs: true`):**
   - *Decision:* Propose, apply, and archive in a single `sdo/chore/remove-dummy-app` PR per `AGENTS.md`.

## Risks / Trade-offs

- **Risk:** Stale lockfile entries for `@linkpulse/app`. → **Mitigation:** Re-run `pnpm install` after editing `pnpm-workspace.yaml` and verify `pnpm install --frozen-lockfile`.
