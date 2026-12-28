import { isValidChangeId } from "@gremlin961/sdo-core";
import type { ParseResult, SdoDiagnostic, SdoPhase, SdoPrMeta } from "@gremlin961/sdo-core";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

const TRAILER_PATTERN = /<!--\s*sdo:v1(?![0-9A-Za-z_-])([\s\S]*?)-->/;
const CONTRACT_HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;
const VALID_PHASES = new Set<SdoPhase>(["spec", "impl", "chore"]);

function invalid(
  code: string,
  message: string,
  path?: string,
): ParseResult<SdoPrMeta | null> {
  const diagnostic: SdoDiagnostic = {
    code,
    severity: "error",
    message,
    ...(path !== undefined ? { path } : {}),
  };
  return { ok: false, diagnostics: [diagnostic] };
}

export function parseSdoPrTrailer(body: string): ParseResult<SdoPrMeta | null> {
  const match = TRAILER_PATTERN.exec(body);
  if (!match) {
    return { ok: true, value: null };
  }

  const yamlText = match[1] ?? "";
  let document: unknown;
  try {
    document = parseYaml(yamlText);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return invalid("INVALID_SDO_TRAILER_YAML", `Malformed sdo:v1 trailer YAML: ${reason}`);
  }

  if (document === null || typeof document !== "object" || Array.isArray(document)) {
    return invalid(
      "INVALID_SDO_TRAILER",
      "sdo:v1 trailer must contain a YAML mapping of metadata fields",
    );
  }

  const record = document as Record<string, unknown>;
  const diagnostics: SdoDiagnostic[] = [];

  if (record.version !== undefined && record.version !== "v1") {
    diagnostics.push({
      code: "INVALID_TRAILER_VERSION",
      severity: "error",
      message: `Unsupported sdo trailer version '${String(record.version)}'`,
      path: "version",
    });
  }

  const change = record.change;
  if (typeof change !== "string" || !isValidChangeId(change)) {
    diagnostics.push({
      code: "INVALID_TRAILER_CHANGE",
      severity: "error",
      message: "sdo:v1 trailer requires a valid logical 'change' id",
      path: "change",
    });
  }

  const phase = record.phase;
  if (typeof phase !== "string" || !VALID_PHASES.has(phase as SdoPhase)) {
    diagnostics.push({
      code: "INVALID_TRAILER_PHASE",
      severity: "error",
      message: "sdo:v1 trailer requires 'phase' to be one of spec, impl, or chore",
      path: "phase",
    });
  }

  const harness = record.harness;
  if (harness !== undefined && (typeof harness !== "string" || harness.length === 0)) {
    diagnostics.push({
      code: "INVALID_TRAILER_HARNESS",
      severity: "error",
      message: "sdo:v1 trailer 'harness' must be a non-empty string when present",
      path: "harness",
    });
  }

  const agentId = record.agent_id;
  if (agentId !== undefined && (typeof agentId !== "string" || agentId.length === 0)) {
    diagnostics.push({
      code: "INVALID_TRAILER_AGENT_ID",
      severity: "error",
      message: "sdo:v1 trailer 'agent_id' must be a non-empty string when present",
      path: "agent_id",
    });
  }

  let upstreamContracts: Record<string, `sha256:${string}`> | undefined;
  const rawContracts = record.upstream_contracts;
  if (rawContracts !== undefined) {
    if (
      rawContracts === null ||
      typeof rawContracts !== "object" ||
      Array.isArray(rawContracts)
    ) {
      diagnostics.push({
        code: "INVALID_TRAILER_UPSTREAM_CONTRACTS",
        severity: "error",
        message: "sdo:v1 trailer 'upstream_contracts' must be a mapping of change id to sha256 hash",
        path: "upstream_contracts",
      });
    } else {
      upstreamContracts = {};
      for (const [key, value] of Object.entries(rawContracts as Record<string, unknown>)) {
        if (!isValidChangeId(key)) {
          diagnostics.push({
            code: "INVALID_TRAILER_UPSTREAM_CONTRACT_KEY",
            severity: "error",
            message: `Invalid change id '${key}' in upstream_contracts`,
            path: `upstream_contracts.${key}`,
          });
          continue;
        }
        if (typeof value !== "string" || !CONTRACT_HASH_PATTERN.test(value)) {
          diagnostics.push({
            code: "INVALID_TRAILER_UPSTREAM_CONTRACT_HASH",
            severity: "error",
            message: `Invalid contract hash for '${key}' in upstream_contracts`,
            path: `upstream_contracts.${key}`,
          });
          continue;
        }
        upstreamContracts[key] = value as `sha256:${string}`;
      }
    }
  }

  if (diagnostics.length > 0) {
    return { ok: false, diagnostics };
  }

  const meta: SdoPrMeta = {
    version: "v1",
    change: change as string,
    phase: phase as SdoPhase,
  };
  if (typeof harness === "string") {
    meta.harness = harness;
  }
  if (typeof agentId === "string") {
    meta.agent_id = agentId;
  }
  if (upstreamContracts !== undefined) {
    meta.upstream_contracts = upstreamContracts;
  }
  return { ok: true, value: meta };
}

function serializeTrailer(meta: SdoPrMeta): string {
  const document: Record<string, unknown> = {
    version: meta.version,
    change: meta.change,
    phase: meta.phase,
  };
  if (meta.harness !== undefined) {
    document.harness = meta.harness;
  }
  if (meta.agent_id !== undefined) {
    document.agent_id = meta.agent_id;
  }
  if (meta.upstream_contracts !== undefined) {
    const sortedContracts: Record<string, string> = {};
    for (const key of Object.keys(meta.upstream_contracts).sort()) {
      sortedContracts[key] = meta.upstream_contracts[key]!;
    }
    document.upstream_contracts = sortedContracts;
  }

  const yamlText = stringifyYaml(document, { lineWidth: 0 }).trimEnd();
  return `<!-- sdo:v1\n${yamlText}\n-->`;
}

export function upsertSdoPrTrailer(body: string, meta: SdoPrMeta): string {
  const block = serializeTrailer(meta);
  if (TRAILER_PATTERN.test(body)) {
    return body.replace(TRAILER_PATTERN, () => block);
  }
  if (body.length === 0) {
    return `${block}\n`;
  }
  const separator = body.endsWith("\n\n")
    ? ""
    : body.endsWith("\n")
      ? "\n"
      : "\n\n";
  return `${body}${separator}${block}\n`;
}
