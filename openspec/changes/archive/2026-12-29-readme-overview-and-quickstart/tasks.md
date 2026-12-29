## 1. README Updates

- [x] 1.1 Add the **Why SDO / How It Works** section (bullets, GitHub-safe Mermaid diagram, and authentic `sdo status` / `sdo ready` snippet) right after the opening paragraph in `README.md`; verify formatting and Mermaid syntax by inspecting `git diff README.md`.
- [x] 1.2 Update **Agent & Harness Quickstart** in `README.md` to pin `@gremlin961/sdo-cli@latest` (with `npx -y`) across Steps 1, 3, and 5 without mentioning `--version`, and add the **Brownfield OpenSpec repos** note under Step 5; verify with `git diff README.md`.

## 2. Verification & Archive

- [x] 2.1 Validate the change (`openspec validate readme-overview-and-quickstart --type change --strict`), archive it (`openspec archive readme-overview-and-quickstart --yes`), and verify `pnpm verify && openspec validate --all --strict && pnpm sdo check --offline` all pass cleanly.
