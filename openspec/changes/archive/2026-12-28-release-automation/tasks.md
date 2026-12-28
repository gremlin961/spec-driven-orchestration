## 1. Release Workflow & Lockstep Bump Helper

- [x] 1.1 Create `scripts/bump-version.mjs` and add `"release:bump"` to root `package.json`; verify `pnpm release:bump patch --dry-run` and `pnpm release:bump 0.2.0 --dry-run` output expected lockstep updates without modifying files.
- [x] 1.2 Create `.github/workflows/release.yml` triggered on `v[0-9]+.[0-9]+.[0-9]+*` tags and `workflow_dispatch` (`dry_run`), with `id-token: write`, `contents: write`, Node 24 (npm `>= 11.5.1`), lockstep/tag verification, `pnpm verify`, OpenSpec validation, `pnpm pack` + native `npm publish --access public --provenance` (idempotent skip if already published), and GitHub Release creation; verify YAML syntax and test the version/pack verification logic locally.

## 2. Agent Policy, Docs & Archive

- [x] 2.1 Add concise lockstep-versioning and OIDC release-reminder rules to `AGENTS.md` (keeping it under 150 lines) and update `README.md`, `docs/runbooks/cli-and-forge-adapters.md`, `STATE.md`, and `JOURNAL.md`.
- [x] 2.2 Run `pnpm verify`, `openspec schema validate sdo`, `openspec validate --all --strict`, archive `release-automation` via `openspec archive release-automation -y`, re-verify all checks + `pnpm sdo check --ci --offline`, and open `sdo/chore/release-automation` PR.
