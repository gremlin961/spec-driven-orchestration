## MODIFIED Requirements

### Requirement: GitHub Actions SDO verification workflow
The repository SHALL provide `.github/workflows/sdo-check.yml` running automated verification on pull requests (including Draft-to-Ready transitions) and pushes to `main` without cross-PR CI deadlocks.

#### Scenario: CI workflow validates packages, custom schema, OpenSpec, and SDO check
- **WHEN** a pull request targeting `main` is opened, synchronized, reopened, or marked `ready_for_review` from an `sdo/{spec,impl,chore}/<change>` branch
- **THEN** `.github/workflows/sdo-check.yml` installs Node `24`, `pnpm`, workspace dependencies (`--frozen-lockfile`), and `@fission-ai/openspec`, runs `pnpm verify`, `openspec schema validate sdo`, `openspec validate --all --strict`, and `openspec validate --archived --strict`, and runs `pnpm sdo check <change> --ci` online with `GH_TOKEN` (failing closed if forge access is unavailable) without auto-publishing any package

#### Scenario: CI workflow runs offline committed-tree check on `push` to `main` and non-SDO pull requests
- **WHEN** a push lands on `main` or a pull request originates from a non-`sdo/*` branch
- **THEN** `.github/workflows/sdo-check.yml` runs `pnpm sdo check --ci --offline` so committed DAG/OpenSpec validation runs without failing `main` due to unreconciled open downstream Draft PRs
