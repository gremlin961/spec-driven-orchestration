## 1. Workspace & Package Scaffold

- [ ] 1.1 Add `"dummy_app"` to `pnpm-workspace.yaml` and create `dummy_app/` (`package.json`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`) and verify `pnpm install && pnpm --filter @linkpulse/app typecheck` succeeds

## 2. Core Types & In-Memory Stores

- [ ] 2.1 Implement `dummy_app/src/types.ts` and `dummy_app/src/store.ts` (`DuplicateCodeError`, `InMemoryLinkStore`, `InMemoryAnalyticsStore`) matching `design.md#interface-contracts`, and verify unit tests in `dummy_app/src/store.test.ts` pass

## 3. Pluggable HTTP Router & Server

- [ ] 3.1 Implement `dummy_app/src/server.ts` (`sendJson`, `createLinkPulseServer`, `createDefaultServer`, `GET /health`, `:param` routing, JSON body parsing, middleware pipeline) and `dummy_app/src/index.ts`, and verify unit tests in `dummy_app/src/server.test.ts` pass using ephemeral port `0`

## 4. Verification & Archive

- [ ] 4.1 Run `rm -rf packages/*/dist dummy_app/dist && pnpm verify`, `openspec validate --all --strict`, and `openspec validate --archived --strict` before and after archiving `linkpulse-core`
