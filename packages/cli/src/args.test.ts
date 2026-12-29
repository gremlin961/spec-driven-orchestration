import { describe, expect, it } from "vitest";
import {
  DEFAULT_STALE_AFTER_MS,
  getHelpText,
  parseArgs,
  parseDurationMs,
} from "./args.js";
import { runCaptured } from "./__tests__/fixtures.js";

function expectCommand(argv: string[]) {
  const result = parseArgs(argv);
  expect(result.kind).toBe("command");
  if (result.kind !== "command") {
    throw new Error(`expected command, got ${result.kind}`);
  }
  return result.command;
}

function expectError(argv: string[]): string {
  const result = parseArgs(argv);
  expect(result.kind).toBe("error");
  if (result.kind !== "error") {
    throw new Error(`expected error, got ${result.kind}`);
  }
  return result.message;
}

describe("parseDurationMs", () => {
  it("parses supported duration units", () => {
    expect(parseDurationMs("500ms")).toBe(500);
    expect(parseDurationMs("45s")).toBe(45_000);
    expect(parseDurationMs("30m")).toBe(30 * 60_000);
    expect(parseDurationMs("12h")).toBe(12 * 60 * 60_000);
    expect(parseDurationMs("24h")).toBe(24 * 60 * 60_000);
    expect(parseDurationMs("7d")).toBe(7 * 24 * 60 * 60_000);
    expect(parseDurationMs("1w")).toBe(7 * 24 * 60 * 60_000);
    expect(parseDurationMs(" 2H ")).toBe(2 * 60 * 60_000);
  });

  it("rejects invalid or non-positive durations", () => {
    expect(parseDurationMs("")).toBeNull();
    expect(parseDurationMs("24")).toBeNull();
    expect(parseDurationMs("24x")).toBeNull();
    expect(parseDurationMs("0h")).toBeNull();
    expect(parseDurationMs("-5h")).toBeNull();
    expect(parseDurationMs("1.5h")).toBeNull();
    expect(parseDurationMs("hour")).toBeNull();
  });
});

describe("parseArgs valid invocations", () => {
  it("parses graph with defaults and flags", () => {
    expect(expectCommand(["graph"])).toEqual({
      command: "graph",
      json: false,
      mermaid: false,
      offline: false,
    });
    expect(expectCommand(["graph", "--mermaid", "--offline"])).toEqual({
      command: "graph",
      json: false,
      mermaid: true,
      offline: true,
    });
    expect(expectCommand(["graph", "--json"])).toEqual({
      command: "graph",
      json: true,
      mermaid: false,
      offline: false,
    });
  });

  it("parses status with portfolio and stale-after duration", () => {
    expect(expectCommand(["status"])).toEqual({
      command: "status",
      json: false,
      offline: false,
      staleAfterMs: DEFAULT_STALE_AFTER_MS,
    });
    expect(
      expectCommand([
        "status",
        "--portfolio",
        "v0-wedge",
        "--stale-after",
        "12h",
        "--json",
        "--offline",
      ]),
    ).toEqual({
      command: "status",
      json: true,
      offline: true,
      portfolio: "v0-wedge",
      staleAfterMs: 12 * 60 * 60_000,
    });
    expect(
      expectCommand(["status", "--portfolio=core", "--stale-after=7d"]),
    ).toEqual({
      command: "status",
      json: false,
      offline: false,
      portfolio: "core",
      staleAfterMs: 7 * 24 * 60 * 60_000,
    });
  });

  it("parses ready with include-stale", () => {
    expect(expectCommand(["ready", "--include-stale", "--json"])).toEqual({
      command: "ready",
      json: true,
      offline: false,
      includeStale: true,
    });
  });

  it("parses conflicts with optional change", () => {
    expect(expectCommand(["conflicts"])).toEqual({
      command: "conflicts",
      json: false,
      offline: false,
    });
    expect(expectCommand(["conflicts", "alpha-change", "--json", "--offline"])).toEqual({
      command: "conflicts",
      json: true,
      offline: true,
      change: "alpha-change",
    });
  });

  it("parses check with ci and optional change", () => {
    expect(expectCommand(["check"])).toEqual({
      command: "check",
      json: false,
      offline: false,
      ci: false,
    });
    expect(expectCommand(["check", "my-change", "--ci", "--json"])).toEqual({
      command: "check",
      json: true,
      offline: false,
      ci: true,
      change: "my-change",
    });
  });

  it("parses claim with harness, agent, dry-run", () => {
    expect(
      expectCommand([
        "claim",
        "my-change",
        "--harness",
        "codex",
        "--agent",
        "thread-1",
        "--dry-run",
        "--json",
      ]),
    ).toEqual({
      command: "claim",
      json: true,
      change: "my-change",
      harness: "codex",
      agent: "thread-1",
      dryRun: true,
    });
    expect(expectCommand(["claim", "my-change"])).toEqual({
      command: "claim",
      json: false,
      change: "my-change",
      dryRun: false,
    });
  });

  it("parses takeover with mode, stale-after, force, harness, agent, reason, dry-run", () => {
    expect(expectCommand(["takeover", "my-change"])).toEqual({
      command: "takeover",
      json: false,
      change: "my-change",
      staleAfterMs: DEFAULT_STALE_AFTER_MS,
      force: false,
      dryRun: false,
    });
    expect(
      expectCommand([
        "takeover",
        "my-change",
        "--mode",
        "reset",
        "--stale-after",
        "12h",
        "--force",
        "--harness",
        "t3-code",
        "--agent",
        "worker-2",
        "--reason",
        "original agent crashed",
        "--dry-run",
        "--json",
      ]),
    ).toEqual({
      command: "takeover",
      json: true,
      change: "my-change",
      mode: "reset",
      staleAfterMs: 12 * 60 * 60_000,
      force: true,
      harness: "t3-code",
      agent: "worker-2",
      reason: "original agent crashed",
      dryRun: true,
    });
  });

  it("parses brief", () => {
    expect(expectCommand(["brief", "my-change", "--offline", "--json"])).toEqual({
      command: "brief",
      json: true,
      offline: true,
      change: "my-change",
    });
  });

  it("parses tasks with optional scope, base, and flags", () => {
    expect(expectCommand(["tasks", "my-change"])).toEqual({
      command: "tasks",
      json: false,
      offline: false,
      change: "my-change",
    });
    expect(
      expectCommand([
        "tasks",
        "my-change",
        "--check-scope",
        "1.1",
        "--base",
        "origin/main",
        "--json",
        "--offline",
      ]),
    ).toEqual({
      command: "tasks",
      json: true,
      offline: true,
      change: "my-change",
      checkScope: "1.1",
      base: "origin/main",
    });
    expect(
      expectCommand(["tasks", "my-change", "--check-scope=2.1", "--base=HEAD~1"]),
    ).toEqual({
      command: "tasks",
      json: false,
      offline: false,
      change: "my-change",
      checkScope: "2.1",
      base: "HEAD~1",
    });
  });

  it("parses init with defaults and flags", () => {
    expect(expectCommand(["init"])).toEqual({
      command: "init",
      json: false,
      dryRun: false,
      force: false,
      skillsDir: "skills",
      noCi: false,
      noSkills: false,
      noAgents: false,
    });
    expect(
      expectCommand([
        "init",
        "--skills-dir",
        ".agents/skills/",
        "--verify-cmd",
        "npm test",
        "--cli-pkg",
        "@acme/sdo-cli@1.2.3",
        "--no-ci",
        "--no-skills",
        "--no-agents",
        "--force",
        "--dry-run",
        "--json",
      ]),
    ).toEqual({
      command: "init",
      json: true,
      dryRun: true,
      force: true,
      skillsDir: ".agents/skills",
      verifyCmd: "npm test",
      cliPkg: "@acme/sdo-cli@1.2.3",
      noCi: true,
      noSkills: true,
      noAgents: true,
    });
    expect(expectCommand(["init", "--skills-dir=./custom/skills"])).toEqual({
      command: "init",
      json: false,
      dryRun: false,
      force: false,
      skillsDir: "custom/skills",
      noCi: false,
      noSkills: false,
      noAgents: false,
    });
  });

  it("parses help requests", () => {
    expect(parseArgs(["--help"])).toEqual({ kind: "help" });
    expect(parseArgs(["-h"])).toEqual({ kind: "help" });
    expect(parseArgs(["help"])).toEqual({ kind: "help" });
    expect(parseArgs(["help", "claim"])).toEqual({ kind: "help", command: "claim" });
    expect(parseArgs(["graph", "--help"])).toEqual({ kind: "help", command: "graph" });
    expect(parseArgs(["status", "-h"])).toEqual({ kind: "help", command: "status" });
    expect(getHelpText()).toContain("Usage:");
    expect(getHelpText()).toContain("graph");
    expect(getHelpText()).toContain("init");
    expect(getHelpText()).toContain("tasks");
    expect(getHelpText()).toContain("--version, -v");
    expect(getHelpText("graph")).toContain("Usage: sdo graph");
    expect(getHelpText("init")).toContain("Usage: sdo init");
    expect(getHelpText("tasks")).toContain("Usage: sdo tasks <change>");
    expect(parseArgs(["tasks", "--help"])).toEqual({
      kind: "help",
      command: "tasks",
    });
  });

  it("parses top-level version requests", () => {
    expect(parseArgs(["--version"])).toEqual({ kind: "version" });
    expect(parseArgs(["-v"])).toEqual({ kind: "version" });
  });
});

describe("parseArgs usage errors", () => {
  it("rejects missing or unknown commands", () => {
    expect(expectError([])).toMatch(/Missing command/);
    expect(expectError(["frobnicate"])).toMatch(/Unknown command 'frobnicate'/);
    expect(expectError(["--bogus"])).toMatch(/Unknown flag '--bogus'/);
  });

  it("rejects unknown flags per command", () => {
    expect(expectError(["graph", "--nope"])).toMatch(/Unknown flag '--nope'/);
    expect(expectError(["status", "--mermaid"])).toMatch(/Unknown flag '--mermaid'/);
    expect(expectError(["claim", "x", "--offline"])).toMatch(/Unknown flag '--offline'/);
    expect(expectError(["brief", "x", "--ci"])).toMatch(/Unknown flag '--ci'/);
    expect(expectError(["graph", "-j"])).toMatch(/Unknown flag '-j'/);
  });

  it("rejects missing flag values and invalid boolean values", () => {
    expect(expectError(["status", "--portfolio"])).toMatch(/requires a value/);
    expect(expectError(["status", "--stale-after"])).toMatch(/requires a value/);
    expect(expectError(["status", "--portfolio="])).toMatch(/non-empty value/);
    expect(expectError(["graph", "--json=false"])).toMatch(/does not take a value/);
    expect(expectError(["claim", "x", "--harness"])).toMatch(/requires a value/);
  });

  it("rejects invalid durations", () => {
    expect(expectError(["status", "--stale-after", "24x"])).toMatch(/Invalid --stale-after duration/);
    expect(expectError(["status", "--stale-after", "0h"])).toMatch(/Invalid --stale-after duration/);
    expect(expectError(["takeover", "my-change", "--stale-after", "bad"])).toMatch(/Invalid --stale-after duration/);
    expect(expectError(["takeover", "my-change", "--mode", "steal"])).toMatch(/Invalid --mode 'steal'/);
  });

  it("rejects missing change arguments and extra positionals", () => {
    expect(expectError(["claim"])).toMatch(/Missing required <change>/);
    expect(expectError(["brief"])).toMatch(/Missing required <change>/);
    expect(expectError(["claim", "a", "b"])).toMatch(/Unexpected argument 'b'/);
    expect(expectError(["brief", "a", "b"])).toMatch(/Unexpected argument 'b'/);
    expect(expectError(["conflicts", "a", "b"])).toMatch(/Unexpected argument 'b'/);
    expect(expectError(["graph", "a"])).toMatch(/Unexpected argument 'a'/);
    expect(expectError(["conflicts", "Bad_ID"])).toMatch(/Invalid change id/);
    expect(expectError(["claim", "Bad_ID"])).toMatch(/Invalid change id/);
    expect(expectError(["tasks"])).toMatch(/Missing required <change>/);
    expect(expectError(["tasks", "a", "b"])).toMatch(/Unexpected argument 'b'/);
    expect(expectError(["tasks", "Bad_ID"])).toMatch(/Invalid change id/);
  });

  it("rejects --base without --check-scope for tasks", () => {
    expect(
      expectError(["tasks", "my-change", "--base", "HEAD~1"]),
    ).toBe(
      "Flag '--base' requires '--check-scope' for 'sdo tasks'",
    );
    const result = parseArgs(["tasks", "my-change", "--base=HEAD"]);
    expect(result).toEqual({
      kind: "error",
      message: "Flag '--base' requires '--check-scope' for 'sdo tasks'",
    });
  });

  it("rejects combining --mermaid and --json", () => {
    expect(expectError(["graph", "--mermaid", "--json"])).toMatch(/cannot be combined/);
  });

  it("rejects invalid init arguments, path traversal, and unsafe cli-pkg", () => {
    expect(expectError(["init", "extra-arg"])).toMatch(/Unexpected argument 'extra-arg'/);
    expect(expectError(["init", "--skills-dir", "../outside"])).toMatch(/Invalid --skills-dir/);
    expect(expectError(["init", "--skills-dir", "a/../../outside"])).toMatch(/Invalid --skills-dir/);
    expect(expectError(["init", "--skills-dir", "/abs/path"])).toMatch(/Invalid --skills-dir/);
    expect(expectError(["init", "--skills-dir", "."])).toMatch(/Invalid --skills-dir/);
    expect(expectError(["init", "--skills-dir", "   "])).toMatch(/Invalid --skills-dir/);
    expect(expectError(["init", "--cli-pkg", "@sdo/cli; rm -rf /"])).toMatch(/Invalid --cli-pkg/);
    expect(expectError(["init", "--cli-pkg", "$(whoami)"])).toMatch(/Invalid --cli-pkg/);
    expect(expectError(["init", "--verify-cmd", "echo ok\nrm -rf /"])).toMatch(/Invalid --verify-cmd/);
    expect(expectError(["init", "--verify-cmd", "   "])).toMatch(/Invalid --verify-cmd/);
    expect(expectError(["init", "--offline"])).toMatch(/Unknown flag '--offline'/);
  });

  it("rejects trailing arguments and subcommand-scoped version flags", () => {
    expect(expectError(["--version", "extra"])).toBe(
      "Unexpected argument 'extra' for 'sdo --version'",
    );
    expect(expectError(["-v", "--json"])).toBe(
      "Unexpected argument '--json' for 'sdo -v'",
    );
    expect(expectError(["status", "--version"])).toBe(
      "Unknown flag '--version' for 'sdo status'",
    );
    expect(expectError(["graph", "-v"])).toBe(
      "Unknown flag '-v' for 'sdo graph'",
    );
  });

  it("runCli exits 2 on usage errors, 0 on help", async () => {
    const usageErr = await runCaptured(["frobnicate"], {});
    expect(usageErr.exitCode).toBe(2);
    expect(usageErr.stderr).toContain("Unknown command 'frobnicate'");
    expect(usageErr.stdout).toBe("");

    const badDuration = await runCaptured(["status", "--stale-after", "nope"], {});
    expect(badDuration.exitCode).toBe(2);
    expect(badDuration.stderr).toContain("Invalid --stale-after duration");

    const trailingVersion = await runCaptured(["--version", "extra"], {});
    expect(trailingVersion.exitCode).toBe(2);
    expect(trailingVersion.stderr).toContain(
      "Unexpected argument 'extra' for 'sdo --version'",
    );
    expect(trailingVersion.stdout).toBe("");

    const trailingShortVersion = await runCaptured(["-v", "--json"], {});
    expect(trailingShortVersion.exitCode).toBe(2);
    expect(trailingShortVersion.stderr).toContain(
      "Unexpected argument '--json' for 'sdo -v'",
    );
    expect(trailingShortVersion.stdout).toBe("");

    const subcommandVersion = await runCaptured(["status", "--version"], {});
    expect(subcommandVersion.exitCode).toBe(2);
    expect(subcommandVersion.stderr).toContain(
      "Unknown flag '--version' for 'sdo status'",
    );
    expect(subcommandVersion.stdout).toBe("");

    const subcommandShortVersion = await runCaptured(["graph", "-v"], {});
    expect(subcommandShortVersion.exitCode).toBe(2);
    expect(subcommandShortVersion.stderr).toContain(
      "Unknown flag '-v' for 'sdo graph'",
    );
    expect(subcommandShortVersion.stdout).toBe("");

    const help = await runCaptured(["claim", "--help"], {});
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain("Usage: sdo claim");
    expect(help.stderr).toBe("");

    const topHelp = await runCaptured(["--help"], {});
    expect(topHelp.exitCode).toBe(0);
    expect(topHelp.stdout).toContain("--version, -v");
    expect(topHelp.stderr).toBe("");
  });
});
