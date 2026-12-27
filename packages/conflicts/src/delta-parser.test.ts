import { describe, expect, it } from "vitest";
import { parseDeltaSpec } from "./delta-parser.js";

describe("parseDeltaSpec", () => {
  it("parses ADDED, MODIFIED, REMOVED, and RENAMED sections including FROM/TO pairs", () => {
    const markdown = [
      "## Purpose",
      "General prose mentioning ### Requirement: Ignored.",
      "",
      "## ADDED Requirements",
      "",
      "### Requirement: New Behavior",
      "The system SHALL do the new thing.",
      "",
      "### Requirement: Another Addition",
      "#### Scenario: Works",
      "- **WHEN** something",
      "",
      "## MODIFIED Requirements",
      "",
      "### Requirement: Existing Behavior",
      "Updated text.",
      "",
      "## REMOVED Requirements",
      "",
      "### Requirement: Legacy Behavior",
      "Removed.",
      "",
      "## RENAMED Requirements",
      "",
      "- FROM: `### Requirement: Old Name`",
      "- TO: `### Requirement: New Name`",
      "- FROM: `### Requirement: Second Old`",
      "- TO: `### Requirement: Second New`",
      "",
    ].join("\n");

    expect(parseDeltaSpec("sdo-core", markdown)).toEqual([
      { capability: "sdo-core", operation: "ADDED", requirement: "New Behavior" },
      { capability: "sdo-core", operation: "ADDED", requirement: "Another Addition" },
      { capability: "sdo-core", operation: "MODIFIED", requirement: "Existing Behavior" },
      { capability: "sdo-core", operation: "REMOVED", requirement: "Legacy Behavior" },
      {
        capability: "sdo-core",
        operation: "RENAMED",
        requirement: "New Name",
        renamedFrom: "Old Name",
      },
      {
        capability: "sdo-core",
        operation: "RENAMED",
        requirement: "Second New",
        renamedFrom: "Second Old",
      },
    ]);
  });

  it("ignores headings inside CommonMark backtick and tilde fenced code blocks", () => {
    const markdown = [
      "## ADDED Requirements",
      "",
      "### Requirement: Real Requirement",
      "",
      "```markdown",
      "## REMOVED Requirements",
      "### Requirement: Fake Backtick Requirement",
      "```",
      "",
      "~~~markdown",
      "## RENAMED Requirements",
      "- FROM: `### Requirement: Fake Old`",
      "- TO: `### Requirement: Fake New`",
      "### Requirement: Fake Tilde Requirement",
      "~~~",
      "",
      "### Requirement: Second Real Requirement",
      "",
    ].join("\n");

    expect(parseDeltaSpec("cap", markdown)).toEqual([
      { capability: "cap", operation: "ADDED", requirement: "Real Requirement" },
      { capability: "cap", operation: "ADDED", requirement: "Second Real Requirement" },
    ]);
  });

  it("handles longer fences, CRLF line endings, and fence info strings containing backticks", () => {
    const markdown = [
      "## MODIFIED Requirements",
      "",
      "```not`a-fence-info",
      "### Requirement: Still Real",
      "",
      "````md",
      "## ADDED Requirements",
      "### Requirement: Inside Four Backticks",
      "```",
      "### Requirement: Still Inside Four Backticks",
      "````",
      "",
      "### Requirement: Another Real",
      "",
    ].join("\r\n");

    expect(parseDeltaSpec("cap", markdown)).toEqual([
      { capability: "cap", operation: "MODIFIED", requirement: "Still Real" },
      { capability: "cap", operation: "MODIFIED", requirement: "Another Real" },
    ]);
  });

  it("returns an empty array when no recognized delta sections are present", () => {
    expect(parseDeltaSpec("cap", "## Purpose\nSome text\n### Requirement: Orphan\n")).toEqual([]);
    expect(parseDeltaSpec("cap", "")).toEqual([]);
  });

  it("resets operations when a non-delta level-two heading closes a section", () => {
    const markdown = [
      "## ADDED Requirements",
      "### Requirement: Included",
      "## Notes",
      "### Requirement: Excluded",
    ].join("\n");

    expect(parseDeltaSpec("cap", markdown)).toEqual([
      { capability: "cap", operation: "ADDED", requirement: "Included" },
    ]);
  });
});
