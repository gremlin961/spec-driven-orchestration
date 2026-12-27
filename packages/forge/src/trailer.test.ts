import { describe, expect, it } from "vitest";
import { parseSdoPrTrailer, upsertSdoPrTrailer } from "./trailer.js";

const VALID_BODY = `Some PR description.

<!-- sdo:v1
version: v1
change: github-forge-adapter
phase: impl
harness: opencode
agent_id: thread-8a2f
upstream_contracts:
  sdo-schema-and-core: sha256:${"a".repeat(64)}
-->

More human prose.`;

describe("parseSdoPrTrailer", () => {
  it("returns null when no sdo:v1 trailer is present", () => {
    expect(parseSdoPrTrailer("Just a normal PR body")).toEqual({
      ok: true,
      value: null,
    });
  });

  it("parses a valid v1 trailer including upstream contract hashes", () => {
    const result = parseSdoPrTrailer(VALID_BODY);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value).toEqual({
      version: "v1",
      change: "github-forge-adapter",
      phase: "impl",
      harness: "opencode",
      agent_id: "thread-8a2f",
      upstream_contracts: {
        "sdo-schema-and-core": `sha256:${"a".repeat(64)}`,
      },
    });
  });

  it("defaults version to v1 when omitted in the trailer YAML", () => {
    const result = parseSdoPrTrailer(`<!-- sdo:v1
change: my-change
phase: spec
-->`);
    expect(result).toEqual({
      ok: true,
      value: { version: "v1", change: "my-change", phase: "spec" },
    });
  });

  it("ignores unknown future fields instead of failing", () => {
    const result = parseSdoPrTrailer(`<!-- sdo:v1
version: v1
change: my-change
phase: impl
tasks: [1, 2]
future_flag: true
-->`);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        version: "v1",
        change: "my-change",
        phase: "impl",
      });
      expect(result.value).not.toHaveProperty("tasks");
    }
  });

  it("rejects malformed trailer YAML", () => {
    const result = parseSdoPrTrailer(`<!-- sdo:v1
change: [unterminated
-->`);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.diagnostics[0]?.code).toBe("INVALID_SDO_TRAILER_YAML");
      expect(result.diagnostics[0]?.severity).toBe("error");
    }
  });

  it("rejects non-mapping trailer content and missing required fields", () => {
    expect(parseSdoPrTrailer("<!-- sdo:v1\n- just\n- a list\n-->").ok).toBe(false);
    const missing = parseSdoPrTrailer("<!-- sdo:v1\nharness: codex\n-->");
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      const codes = missing.diagnostics.map((d) => d.code);
      expect(codes).toContain("INVALID_TRAILER_CHANGE");
      expect(codes).toContain("INVALID_TRAILER_PHASE");
    }
  });

  it("rejects invalid change ids, phases, and contract hashes", () => {
    expect(
      parseSdoPrTrailer("<!-- sdo:v1\nchange: Bad_ID\nphase: impl\n-->").ok,
    ).toBe(false);
    expect(
      parseSdoPrTrailer("<!-- sdo:v1\nchange: ok-change\nphase: deploy\n-->").ok,
    ).toBe(false);
    expect(
      parseSdoPrTrailer(`<!-- sdo:v1
change: ok-change
phase: impl
upstream_contracts:
  upstream: not-a-hash
-->`).ok,
    ).toBe(false);
    expect(
      parseSdoPrTrailer(`<!-- sdo:v1
version: v2
change: ok-change
phase: impl
-->`).ok,
    ).toBe(false);
  });
});

describe("upsertSdoPrTrailer", () => {
  const meta = {
    version: "v1" as const,
    change: "github-forge-adapter",
    phase: "impl" as const,
    harness: "opencode",
    agent_id: "thread-123",
    upstream_contracts: {
      "sdo-schema-and-core": `sha256:${"b".repeat(64)}` as const,
    },
  };

  it("inserts a trailer into an empty body", () => {
    const updated = upsertSdoPrTrailer("", meta);
    expect(updated).toContain("<!-- sdo:v1");
    expect(updated).toContain("change: github-forge-adapter");
    expect(updated.endsWith("-->\n")).toBe(true);
    const parsed = parseSdoPrTrailer(updated);
    expect(parsed).toEqual({ ok: true, value: meta });
  });

  it("appends a trailer while preserving human prose", () => {
    const updated = upsertSdoPrTrailer("## Summary\n\nPlease review carefully.", meta);
    expect(updated.startsWith("## Summary\n\nPlease review carefully.")).toBe(true);
    expect(updated).toContain("<!-- sdo:v1");
    const parsed = parseSdoPrTrailer(updated);
    expect(parsed).toEqual({ ok: true, value: meta });
  });

  it("replaces an existing trailer in place without touching surrounding prose", () => {
    const original = `Intro line.

<!-- sdo:v1
version: v1
change: github-forge-adapter
phase: impl
harness: old-harness
-->

Outro line.`;
    const updatedMeta = { ...meta, harness: "new-harness" };
    const updated = upsertSdoPrTrailer(original, updatedMeta);
    expect(updated.startsWith("Intro line.\n\n")).toBe(true);
    expect(updated.endsWith("\nOutro line.")).toBe(true);
    expect(updated).toContain("harness: new-harness");
    expect(updated).not.toContain("old-harness");
    expect(updated.match(/<!-- sdo:v1/g)).toHaveLength(1);
    expect(parseSdoPrTrailer(updated)).toEqual({ ok: true, value: updatedMeta });
  });

  it("essentially idempotent when re-upserting the same metadata", () => {
    const once = upsertSdoPrTrailer("Body.", meta);
    const twice = upsertSdoPrTrailer(once, meta);
    expect(twice).toBe(once);
  });
});
