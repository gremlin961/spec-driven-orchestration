## Context

See `proposal.md`. `@gremlin961/sdo-{core,conflicts,forge,cli,mcp}` are published at `0.1.0` on npmjs.org. Subsequent releases should require zero long-lived `NPM_TOKEN` secrets by using npm Trusted Publishing (OIDC) from GitHub Actions, triggered explicitly via semver tag or `workflow_dispatch`.

## Goals / Non-Goals

**Goals:**
- Guarantee zero auto-publish on merge to `main` while making intentional releases a one-tag operation (`git tag vX.Y.Z && git push origin vX.Y.Z`).
- Use `pnpm pack` (resolving `workspace:*` → exact semver) followed by native `npm publish <tarball> --access public --provenance` on Node 24 (npm `>= 11.5.1`) with `id-token: write` and zero `NPM_TOKEN`/`NODE_AUTH_TOKEN` env vars for guaranteed OIDC compatibility.
- Keep re-runs idempotent by checking whether `<pkg>@<version>` is already published before uploading.
- Keep `AGENTS.md` concise (< 150 lines) while ensuring agents remind the maintainer whenever merged PRs leave unreleased package changes.

**Non-Goals:**
- Adopting Changesets or changing package runtime contracts.

## Decisions

1. **`pnpm pack` + native `npm publish --provenance` in topological order:**
   - *Decision:* Pack each workspace package into a temp directory with `pnpm --filter <pkg> pack --pack-destination`, assert zero `"workspace:"` specifiers remain in packed manifests, and publish each `.tgz` with native `npm publish --access public --provenance`.
   - *Rationale:* Preserves pnpm's `workspace:*` rewriting while invoking Node 24's native `npm` CLI directly for reliable OIDC Trusted Publishing and Sigstore provenance attestations.
2. **Lockstep version bump helper (`scripts/bump-version.mjs`):**
   - *Decision:* Ship a zero-dependency Node script invoked via `pnpm release:bump <patch|minor|major|x.y.z> [--dry-run]`.
   - *Rationale:* Prevents mismatched versions across the 5 packages before tagging; `.github/workflows/release.yml` independently verifies lockstep parity and tag match.

## Risks / Trade-offs

- **Risk:** Release job fails on npm OIDC auth if a package's Trusted Publisher isn't configured in npmjs.com UI yet. → **Mitigation:** Document exact npm Trusted Publisher fields (`gremlin961`, `spec-driven-orchestration`, `release.yml`) in `docs/runbooks/cli-and-forge-adapters.md` and `README.md`, and make the publish loop idempotent per package so re-running resumes cleanly.
