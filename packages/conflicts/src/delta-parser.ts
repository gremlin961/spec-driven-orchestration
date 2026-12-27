// Structural delta-spec parsing
export type DeltaOperation = "ADDED" | "MODIFIED" | "REMOVED" | "RENAMED";

export interface DeltaRequirementEntry {
  capability: string;
  operation: DeltaOperation;
  requirement: string;
  renamedFrom?: string;
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const SECTION_HEADING = /^ {0,3}##\s+(ADDED|MODIFIED|REMOVED|RENAMED)\s+Requirements\s*$/i;
const LEVEL_TWO_HEADING = /^ {0,3}##(?!#)(?:\s|$)/;
const REQUIREMENT_HEADING = /^ {0,3}###\s+Requirement\s*:\s*(.+?)\s*$/i;
const RENAME_PAIR_LINE = /^\s*(?:[-*]\s*)?(FROM|TO)\s*:\s*(.+?)\s*$/i;

function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

function isClosingFence(line: string, markerChar: string, markerLen: number): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  if (!match) {
    return false;
  }
  const fence = match[1]!;
  return fence[0] === markerChar && fence.length >= markerLen;
}

function extractRequirementName(raw: string): string {
  let value = raw.trim();
  if (value.startsWith("`") && value.endsWith("`") && value.length >= 2) {
    value = value.slice(1, -1).trim();
  }
  const headingMatch = /^#{1,6}\s+Requirement\s*:\s*(.+)$/i.exec(value);
  if (headingMatch) {
    value = headingMatch[1]!.trim();
  }
  return value;
}

export function parseDeltaSpec(capability: string, markdown: string): DeltaRequirementEntry[] {
  const lines = normalizeLineEndings(markdown).split("\n");
  const entries: DeltaRequirementEntry[] = [];
  let activeFence: { char: string; length: number } | null = null;
  let currentOperation: DeltaOperation | null = null;
  let pendingRenameFrom: string | null = null;

  for (const line of lines) {
    if (activeFence !== null) {
      if (isClosingFence(line, activeFence.char, activeFence.length)) {
        activeFence = null;
      }
      continue;
    }

    const openMatch = FENCE_OPEN.exec(line);
    if (openMatch) {
      const fence = openMatch[1]!;
      const infoString = openMatch[2] ?? "";
      // CommonMark: backtick fence info strings cannot contain backticks.
      if (fence[0] === "~" || !infoString.includes("`")) {
        activeFence = { char: fence[0]!, length: fence.length };
        continue;
      }
    }

    const sectionMatch = SECTION_HEADING.exec(line);
    if (sectionMatch) {
      currentOperation = sectionMatch[1]!.toUpperCase() as DeltaOperation;
      pendingRenameFrom = null;
      continue;
    }

    if (LEVEL_TWO_HEADING.test(line)) {
      currentOperation = null;
      pendingRenameFrom = null;
      continue;
    }

    if (currentOperation === null) {
      continue;
    }

    if (currentOperation === "RENAMED") {
      const pairMatch = RENAME_PAIR_LINE.exec(line);
      if (!pairMatch) {
        continue;
      }
      const kind = pairMatch[1]!.toUpperCase();
      const name = extractRequirementName(pairMatch[2]!);
      if (name.length === 0) {
        continue;
      }
      if (kind === "FROM") {
        pendingRenameFrom = name;
      } else if (pendingRenameFrom !== null) {
        entries.push({
          capability,
          operation: "RENAMED",
          requirement: name,
          renamedFrom: pendingRenameFrom,
        });
        pendingRenameFrom = null;
      }
      continue;
    }

    const requirementMatch = REQUIREMENT_HEADING.exec(line);
    if (requirementMatch) {
      const requirement = requirementMatch[1]!.trim();
      if (requirement.length > 0) {
        entries.push({
          capability,
          operation: currentOperation,
          requirement,
        });
      }
    }
  }

  return entries;
}
