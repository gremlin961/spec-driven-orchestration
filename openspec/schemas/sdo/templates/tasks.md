## 1. <!-- Core Implementation -->

- [ ] 1.1 <!-- Task description and explicit verification command or test -->
- [ ] 1.2 Example task with optional task-wave annotation <!-- sdo: { owns: ["packages/cli/**"], depends_on: ["1.1"], reads: ["docs/**"] } -->

## 2. Verification & Archive

<!-- If coordination.yaml declares any `contract` dependency, include reconciliation steps here before archiving. -->
<!-- Unannotated tasks act as exclusive serial barriers; keep this Verification & Archive task unannotated. -->
- [ ] 2.1 Merge `origin/main` (never rebase pushed Draft PR), reconcile any `contract` dependencies against archived upstream implementations, and verify `pnpm verify` and `openspec validate --all --strict` pass
