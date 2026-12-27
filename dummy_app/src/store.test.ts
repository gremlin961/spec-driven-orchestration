import { describe, expect, it } from "vitest";
import { InMemoryAnalyticsStore, InMemoryLinkStore } from "./store.js";
import { DuplicateCodeError } from "./types.js";

describe("InMemoryLinkStore", () => {
  it("creates a link with a default ISO timestamp and returns a copy", () => {
    const store = new InMemoryLinkStore();
    const before = Date.now();
    const record = store.create({ code: "abc", url: "https://example.com/a" });
    const after = Date.now();

    expect(record.code).toBe("abc");
    expect(record.url).toBe("https://example.com/a");
    expect(record.createdAt).toBe(record.createdAt.trim());
    expect(Number.isFinite(Date.parse(record.createdAt))).toBe(true);
    expect(record.createdAt.endsWith("Z")).toBe(true);
    const createdMs = Date.parse(record.createdAt);
    expect(createdMs).toBeGreaterThanOrEqual(before);
    expect(createdMs).toBeLessThanOrEqual(after);

    record.url = "https://mutated.example.com";
    expect(store.getByCode("abc")?.url).toBe("https://example.com/a");
  });

  it("preserves an explicit createdAt timestamp", () => {
    const store = new InMemoryLinkStore();
    const createdAt = "2025-01-02T03:04:05.000Z";
    const record = store.create({ code: "x", url: "https://example.com/x", createdAt });
    expect(record.createdAt).toBe(createdAt);
    expect(store.getByCode("x")).toEqual({ code: "x", url: "https://example.com/x", createdAt });
  });

  it("returns null for unknown codes", () => {
    const store = new InMemoryLinkStore();
    expect(store.getByCode("missing")).toBeNull();
  });

  it("throws DuplicateCodeError when creating a duplicate code", () => {
    const store = new InMemoryLinkStore();
    store.create({ code: "dup", url: "https://example.com/one" });

    let caught: unknown;
    try {
      store.create({ code: "dup", url: "https://example.com/two" });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(DuplicateCodeError);
    expect(caught).toBeInstanceOf(Error);
    const error = caught as DuplicateCodeError;
    expect(error.name).toBe("DuplicateCodeError");
    expect(error.code).toBe("dup");
    expect(error.message).toContain("dup");
    expect(store.getByCode("dup")?.url).toBe("https://example.com/one");
    expect(store.list()).toHaveLength(1);
  });

  it("lists links ordered by createdAt then code", () => {
    const store = new InMemoryLinkStore();
    store.create({ code: "b", url: "https://example.com/b", createdAt: "2025-01-02T00:00:00.000Z" });
    store.create({ code: "c", url: "https://example.com/c", createdAt: "2025-01-01T00:00:00.000Z" });
    store.create({ code: "a", url: "https://example.com/a", createdAt: "2025-01-02T00:00:00.000Z" });
    store.create({ code: "d", url: "https://example.com/d", createdAt: "2025-01-01T00:00:00.000Z" });

    expect(store.list().map((record) => record.code)).toEqual(["c", "d", "a", "b"]);
  });

  it("returns an empty list when no links exist", () => {
    const store = new InMemoryLinkStore();
    expect(store.list()).toEqual([]);
  });

  it("deletes existing links and reports whether a link was deleted", () => {
    const store = new InMemoryLinkStore();
    store.create({ code: "gone", url: "https://example.com/gone" });

    expect(store.delete("gone")).toBe(true);
    expect(store.getByCode("gone")).toBeNull();
    expect(store.list()).toEqual([]);
    expect(store.delete("gone")).toBe(false);
    expect(store.delete("never-existed")).toBe(false);

    // A deleted code can be created again.
    expect(store.create({ code: "gone", url: "https://example.com/back" }).code).toBe("gone");
  });

  it("returns list entries that do not mutate stored records", () => {
    const store = new InMemoryLinkStore();
    store.create({ code: "a", url: "https://example.com/a", createdAt: "2025-01-01T00:00:00.000Z" });
    const listed = store.list();
    listed[0]!.url = "https://mutated.example.com";
    expect(store.getByCode("a")?.url).toBe("https://example.com/a");
  });
});

describe("InMemoryAnalyticsStore", () => {
  it("returns an empty list for codes without clicks", () => {
    const store = new InMemoryAnalyticsStore();
    expect(store.getClicksForCode("none")).toEqual([]);
    expect(store.getAllClickCounts().size).toBe(0);
  });

  it("records click events and returns them for a code in chronological order", () => {
    const store = new InMemoryAnalyticsStore();
    store.recordClick({
      code: "abc",
      timestamp: "2025-01-03T00:00:00.000Z",
      referrer: "https://ref.example.com",
      userAgent: "Agent/3",
    });
    store.recordClick({ code: "other", timestamp: "2025-01-02T12:00:00.000Z" });
    store.recordClick({ code: "abc", timestamp: "2025-01-01T00:00:00.000Z", userAgent: "Agent/1" });
    store.recordClick({ code: "abc", timestamp: "2025-01-02T00:00:00.000Z" });

    const clicks = store.getClicksForCode("abc");
    expect(clicks).toEqual([
      { code: "abc", timestamp: "2025-01-01T00:00:00.000Z", userAgent: "Agent/1" },
      { code: "abc", timestamp: "2025-01-02T00:00:00.000Z" },
      {
        code: "abc",
        timestamp: "2025-01-03T00:00:00.000Z",
        referrer: "https://ref.example.com",
        userAgent: "Agent/3",
      },
    ]);
  });

  it("preserves insertion order for clicks with identical timestamps", () => {
    const store = new InMemoryAnalyticsStore();
    const timestamp = "2025-02-01T00:00:00.000Z";
    store.recordClick({ code: "a", timestamp, referrer: "first" });
    store.recordClick({ code: "a", timestamp, referrer: "second" });

    expect(store.getClicksForCode("a").map((click) => click.referrer)).toEqual([
      "first",
      "second",
    ]);
  });

  it("returns copies of recorded click events", () => {
    const store = new InMemoryAnalyticsStore();
    const event = { code: "a", timestamp: "2025-01-01T00:00:00.000Z", referrer: "orig" };
    store.recordClick(event);
    event.referrer = "mutated-input";

    const clicks = store.getClicksForCode("a");
    expect(clicks[0]?.referrer).toBe("orig");
    clicks[0]!.referrer = "mutated-output";
    expect(store.getClicksForCode("a")[0]?.referrer).toBe("orig");
  });

  it("counts total clicks per code across all recorded events", () => {
    const store = new InMemoryAnalyticsStore();
    store.recordClick({ code: "a", timestamp: "2025-01-01T00:00:00.000Z" });
    store.recordClick({ code: "b", timestamp: "2025-01-01T00:00:01.000Z" });
    store.recordClick({ code: "a", timestamp: "2025-01-01T00:00:02.000Z" });
    store.recordClick({ code: "a", timestamp: "2025-01-01T00:00:03.000Z" });

    const counts = store.getAllClickCounts();
    expect(counts).toBeInstanceOf(Map);
    expect(counts.get("a")).toBe(3);
    expect(counts.get("b")).toBe(1);
    expect(counts.get("missing")).toBeUndefined();
    expect(counts.size).toBe(2);
  });
});
