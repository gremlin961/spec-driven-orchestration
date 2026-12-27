## 1. Remove Temporary Field-Test App & Artifacts

- [x] 1.1 Delete `dummy_app/`, remove `"dummy_app"` from `pnpm-workspace.yaml`, remove `openspec/specs/linkpulse-*` and `openspec/changes/archive/2026-12-27-linkpulse-*`, and refresh `pnpm-lock.yaml` via `pnpm install`

## 2. Verification & Archive

- [x] 2.1 Run `pnpm verify`, `openspec schema validate sdo`, `openspec validate --all --strict`, `openspec validate --archived --strict`, and `pnpm sdo check --offline` before and after archiving `remove-dummy-app`
