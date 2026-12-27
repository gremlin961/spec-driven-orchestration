## 1. Orchestration Skills

- [ ] 1.1 Create `skills/sdo-plan-portfolio/SKILL.md` matching the `sdo-execute` structure and encoding `sdo graph`/`sdo status` inspection, `hard` vs. `contract` decomposition, `openspec-explore`/`openspec-propose` composition, `sdo conflicts` validation, `sdo/spec/<change>` PR creation, and Phase 1 stop gate, and verify frontmatter and markdown formatting
- [ ] 1.2 Create `skills/sdo-dispatch/SKILL.md` encoding `sdo status --json`/`sdo ready --json`/`sdo conflicts --json` portfolio triage, `sdo brief` handoff generation, `needs_reconcile`/`stale`/`orphaned`/`blocked_exception` surfacing, and strict no-lease-stealing/no-auto-merge guardrails, and verify frontmatter and markdown formatting
- [ ] 1.3 Create `skills/sdo-reconcile/SKILL.md` encoding `sdo conflicts <change> --json` diagnosis, `git merge origin/main` (never rebase pushed Draft PRs), stub-to-real-code reconciliation, `openspec-sync-specs`/`openspec-verify-change` composition, `upstream_contracts` trailer SHA refresh, and `pnpm verify` + `sdo check` verification, and verify frontmatter and markdown formatting

## 2. Automated Skill-Contract Verification & Docs

- [ ] 2.1 Add `packages/cli/src/skills.test.ts` validating all 4 `skills/*/SKILL.md` files (existence, YAML frontmatter `name`/`description`, required guardrail phrases, and valid `sdo <subcommand>` references) and verify `pnpm --filter @sdo/cli test` passes
- [ ] 2.2 Update `README.md`, `STATE.md`, and `JOURNAL.md` with the full 4-skill catalog and status

## 3. End-to-End Verification & Archive

- [ ] 3.1 Run `pnpm verify`, `pnpm sdo check --offline`, `openspec schema validate sdo`, `openspec validate --all --strict`, and `openspec validate --archived --strict` before and after archiving `sdo-orchestration-skills`, confirming zero failures
