## Why

External users pointing a local coding harness (Claude Code, Codex, Cursor, OpenCode, Antigravity) at `README.md` need a clear, top-of-page, one-shot setup flow covering prerequisites, stock `openspec init`, harness-specific `--skills-dir` paths, and `@gremlin961/sdo-mcp` registration before monorepo contributor instructions.

## What Changes

- Add a dedicated **Agent & Harness Quickstart (One-Shot Setup)** section at the top of `README.md` covering preflight checks (`node -v`, `openspec --version`, `gh auth status`), stock `openspec init`, harness-specific `--skills-dir` mapping (`.claude/skills`, `.agents/skills`, `.cursor/skills`, `skills`), `npx @gremlin961/sdo-cli init`, `@gremlin961/sdo-mcp` setup (Claude Code CLI, Codex CLI, and JSON MCP config), and post-init verification + GitHub branch protection reminder.
- Reorganize monorepo contributor commands under **Local Development & CLI Reference** and **MCP Server Reference** without duplicating content.

### Non-Goals

- No runtime code, schema, skill, or package version changes (`skip_specs: true`).

## Capabilities

### New Capabilities

<!-- None; documentation chore. -->

### Modified Capabilities

<!-- None; documentation chore. -->

## Impact

- **Files & Packages:** `README.md`.
- **Dependencies:** None.
- **Shared Surfaces:** `README.md`.
