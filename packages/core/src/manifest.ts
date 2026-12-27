import YAML from "yaml";
import { z } from "zod";
import {
  CHANGE_ID_REGEX,
  type ChangeId,
  type CoordinationManifest,
  type ParseResult,
  type SdoDiagnostic,
} from "./types.js";

const relativePosixPathSchema = z
  .string()
  .trim()
  .min(1, "Path must not be empty")
  .refine((value) => !value.startsWith("/"), "Path must be relative, not absolute")
  .refine((value) => !value.includes("\\"), "Path must use POSIX forward slashes")
  .refine(
    (value) => !value.split("/").includes(".."),
    "Path must not contain parent-directory traversal ('..')",
  );

const changeIdSchema = z
  .string()
  .regex(CHANGE_ID_REGEX, "Change ID must be lowercase kebab-case (e.g., 'sdo-schema-and-core')");

const dependencyEdgeSchema = z
  .object({
    change: changeIdSchema,
    mode: z.enum(["hard", "contract"]).default("hard"),
    reason: z.string().trim().min(1, "Dependency reason must not be empty"),
  })
  .strict();

const coordinationManifestSchema = z
  .object({
    version: z.literal(1),
    portfolio: z.string().trim().min(1, "Portfolio tag must not be empty").optional(),
    lane: z.enum(["feature", "chore"]),
    depends_on: z.array(dependencyEdgeSchema).default([]),
    shared_surfaces: z
      .array(z.string().trim().min(1, "Shared surface glob must not be empty"))
      .default([]),
    contract_files: z.array(relativePosixPathSchema).default([]),
  })
  .strict();

function formatIssuePath(pathSegments: readonly (string | number)[]): string {
  if (pathSegments.length === 0) {
    return "coordination.yaml";
  }
  return pathSegments
    .map((segment, index) => {
      if (typeof segment === "number") {
        return `[${segment}]`;
      }
      return index === 0 ? segment : `.${segment}`;
    })
    .join("");
}

export function validateCoordinationManifest(
  input: unknown,
  contextChangeId?: ChangeId,
): ParseResult<CoordinationManifest> {
  const parsed = coordinationManifestSchema.safeParse(input);
  if (!parsed.success) {
    const diagnostics: SdoDiagnostic[] = parsed.error.issues.map((issue) => ({
      code: "INVALID_MANIFEST",
      severity: "error",
      message: issue.message,
      ...(contextChangeId !== undefined ? { change: contextChangeId } : {}),
      path: formatIssuePath(issue.path),
    }));
    return { ok: false, diagnostics };
  }

  const manifest: CoordinationManifest = {
    version: parsed.data.version,
    ...(parsed.data.portfolio !== undefined ? { portfolio: parsed.data.portfolio } : {}),
    lane: parsed.data.lane,
    depends_on: parsed.data.depends_on,
    shared_surfaces: parsed.data.shared_surfaces,
    contract_files: parsed.data.contract_files,
  };

  const diagnostics: SdoDiagnostic[] = [];
  const seenTargets = new Set<string>();

  manifest.depends_on.forEach((edge, index) => {
    if (contextChangeId !== undefined && edge.change === contextChangeId) {
      diagnostics.push({
        code: "SELF_DEPENDENCY",
        severity: "error",
        message: `Change '${contextChangeId}' cannot depend on itself`,
        change: contextChangeId,
        path: `depends_on[${index}].change`,
      });
    }
    if (seenTargets.has(edge.change)) {
      diagnostics.push({
        code: "INVALID_MANIFEST",
        severity: "error",
        message: `Duplicate dependency target '${edge.change}' in depends_on`,
        ...(contextChangeId !== undefined ? { change: contextChangeId } : {}),
        path: `depends_on[${index}].change`,
      });
    }
    seenTargets.add(edge.change);
  });

  if (diagnostics.length > 0) {
    return { ok: false, diagnostics };
  }

  return { ok: true, value: manifest };
}

export function parseCoordinationManifest(
  yamlText: string,
  contextChangeId?: ChangeId,
): ParseResult<CoordinationManifest> {
  let raw: unknown;
  try {
    raw = YAML.parse(yamlText, { strict: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      diagnostics: [
        {
          code: "YAML_SYNTAX_ERROR",
          severity: "error",
          message: `Failed to parse coordination.yaml: ${message}`,
          ...(contextChangeId !== undefined ? { change: contextChangeId } : {}),
          path: "coordination.yaml",
        },
      ],
    };
  }

  return validateCoordinationManifest(raw, contextChangeId);
}
