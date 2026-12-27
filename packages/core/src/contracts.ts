import { createHash } from "node:crypto";
import type { ContractFileEntry, ContractHash, ContractHashInput } from "./types.js";

const INTERFACE_CONTRACTS_HEADING = /^##\s+Interface Contracts\s*$/i;
const LEVEL_TWO_HEADING = /^##(?!#)(?:\s|$)/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;

function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

function normalizeSectionText(text: string): string {
  const normalizedLines = normalizeLineEndings(text)
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""));

  let end = normalizedLines.length;
  while (end > 0 && normalizedLines[end - 1] === "") {
    end--;
  }
  if (end === 0) {
    return "";
  }
  return `${normalizedLines.slice(0, end).join("\n")}\n`;
}

function normalizePosixPath(filePath: string): string {
  return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

function isClosingFence(line: string, markerChar: string, markerLen: number): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  if (!match) {
    return false;
  }
  const fence = match[1]!;
  return fence[0] === markerChar && fence.length >= markerLen;
}

export function extractInterfaceContracts(designMarkdown: string): string | null {
  const lines = normalizeLineEndings(designMarkdown).split("\n");
  let activeFence: { char: string; length: number } | null = null;
  let capturing = false;
  const captured: string[] = [];

  for (const line of lines) {
    if (activeFence !== null) {
      if (isClosingFence(line, activeFence.char, activeFence.length)) {
        activeFence = null;
      }
      if (capturing) {
        captured.push(line);
      }
      continue;
    }

    const openMatch = FENCE_OPEN.exec(line);
    if (openMatch) {
      const fence = openMatch[1]!;
      const infoString = openMatch[2] ?? "";
      // CommonMark: backtick fence info strings cannot contain backticks
      if (fence[0] === "~" || !infoString.includes("`")) {
        activeFence = { char: fence[0]!, length: fence.length };
        if (capturing) {
          captured.push(line);
        }
        continue;
      }
    }

    if (!capturing) {
      if (INTERFACE_CONTRACTS_HEADING.test(line)) {
        capturing = true;
      }
      continue;
    }

    if (LEVEL_TWO_HEADING.test(line)) {
      break;
    }

    captured.push(line);
  }

  if (!capturing) {
    return null;
  }

  let start = 0;
  let end = captured.length;
  while (start < end && captured[start]!.trim() === "") {
    start++;
  }
  while (end > start && captured[end - 1]!.trim() === "") {
    end--;
  }

  if (start >= end) {
    return null;
  }

  return captured.slice(start, end).join("\n");
}

function writeLengthPrefixedFrame(hash: ReturnType<typeof createHash>, tag: string, payload: string): void {
  const bytes = Buffer.from(payload, "utf8");
  hash.update(`${tag}:${bytes.byteLength}\n`, "utf8");
  hash.update(bytes);
  hash.update("\n", "utf8");
}

function normalizeEntries(entries: readonly ContractFileEntry[]): Array<{ path: string; content: string }> {
  return entries
    .map((entry) => ({
      path: normalizePosixPath(entry.path),
      content: normalizeSectionText(entry.content),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export function computeContractHash(input: ContractHashInput): ContractHash {
  const hash = createHash("sha256");
  hash.update("SDO-CONTRACT-V1\n", "utf8");

  const specs = normalizeEntries(input.specs);
  hash.update(`SPECS:${specs.length}\n`, "utf8");
  for (const spec of specs) {
    writeLengthPrefixedFrame(hash, "PATH", spec.path);
    writeLengthPrefixedFrame(hash, "CONTENT", spec.content);
  }

  const normalizedContracts =
    input.interfaceContractsMarkdown !== null
      ? normalizeSectionText(input.interfaceContractsMarkdown)
      : "";

  if (normalizedContracts.length > 0) {
    hash.update("INTERFACE_CONTRACTS:PRESENT\n", "utf8");
    writeLengthPrefixedFrame(hash, "BODY", normalizedContracts);
  } else {
    hash.update("INTERFACE_CONTRACTS:ABSENT\n", "utf8");
  }

  const contractFiles = normalizeEntries(input.contractFiles ?? []);
  hash.update(`CONTRACT_FILES:${contractFiles.length}\n`, "utf8");
  for (const file of contractFiles) {
    writeLengthPrefixedFrame(hash, "PATH", file.path);
    writeLengthPrefixedFrame(hash, "CONTENT", file.content);
  }

  return `sha256:${hash.digest("hex")}`;
}
