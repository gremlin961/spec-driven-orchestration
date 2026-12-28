import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SKILLS_DIR = fileURLToPath(new URL("../../../skills/", import.meta.url));
const EXPECTED_SKILLS = [
  "sdo-dispatch",
  "sdo-execute",
  "sdo-plan-portfolio",
  "sdo-reconcile",
] as const;
type ExpectedSkill = (typeof EXPECTED_SKILLS)[number];

const VALID_SUBCOMMANDS = new Set([
  "graph",
  "status",
  "ready",
  "conflicts",
  "check",
  "claim",
  "takeover",
  "brief",
  "tasks",
  "init",
]);

interface SkillDoc {
  name: string;
  description: string;
  body: string;
  raw: string;
}

function readSkill(skillName: string): SkillDoc {
  const filePath = `${SKILLS_DIR}${skillName}/SKILL.md`;
  expect(existsSync(filePath), `missing ${filePath}`).toBe(true);
  const raw = readFileSync(filePath, "utf8");
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
  expect(match, `${skillName} must start with YAML frontmatter`).not.toBeNull();
  const frontmatter = match?.[1] ?? "";
  const body = match?.[2] ?? "";
  const name = /^name:\s*(.+?)\s*$/m.exec(frontmatter)?.[1] ?? "";
  const description = /^description:\s*(.+?)\s*$/m.exec(frontmatter)?.[1] ?? "";
  return { name, description, body, raw };
}

function extractSdoInvocations(raw: string): string[] {
  const invocations: string[] = [];
  for (const match of raw.matchAll(/\bsdo[ \t]+([a-z][a-z0-9-]*)/g)) {
    const subcommand = match[1];
    if (subcommand !== undefined) {
      invocations.push(subcommand);
    }
  }
  return invocations;
}

const REQUIRED_CONTENT: Record<ExpectedSkill, Array<[string, RegExp]>> = {
  "sdo-plan-portfolio": [
    ["graph inspection", /\bsdo graph\b/],
    ["status inspection", /\bsdo status\b/],
    ["hard dependency mode", /\bhard\b/],
    ["contract dependency mode", /\bcontract\b/],
    ["mandatory Interface Contracts section", /## Interface Contracts/],
    ["openspec-explore composition", /openspec-explore/],
    ["openspec-propose composition", /openspec-propose/],
    ["strict change validation", /openspec validate <change> --type change --strict/],
    ["conflict check", /\bsdo conflicts\b/],
    ["Spec PR branch namespace", /sdo\/spec\/<change>/],
    ["PR metadata trailer", /<!-- sdo:v1/],
    ["Phase 1 human stop gate", /\bSTOP\b/],
  ],
  "sdo-dispatch": [
    ["status snapshot", /\bsdo status --json\b/],
    ["ready snapshot", /\bsdo ready --json\b/],
    ["conflict snapshot", /\bsdo conflicts --json\b/],
    ["brief handoff packet", /\bsdo brief <change>/],
    ["needs_reconcile triage", /needs_reconcile/],
    ["stale lease surfacing", /\bstale\b/i],
    ["orphaned lease surfacing", /orphan/i],
    ["blocked exception surfacing", /blocked_exception/],
    ["no silent lease stealing", /no silent lease stealing/i],
    ["user-only merges", /only the human merges/i],
  ],
  "sdo-reconcile": [
    ["conflict diagnosis", /\bsdo conflicts <change-id> --json\b/],
    ["composite check", /\bsdo check <change-id> --json\b/],
    ["main sync fetch", /git fetch origin/],
    ["merge origin/main", /git merge --no-edit origin\/main/],
    ["explicit never-rebase rule", /never run `git rebase`/i],
    ["openspec-sync-specs composition", /openspec-sync-specs/],
    ["openspec-verify-change composition", /openspec-verify-change/],
    ["upstream_contracts trailer refresh", /upstream_contracts/],
    ["PR metadata trailer", /<!-- sdo:v1/],
    ["repo verification", /pnpm verify/],
    ["reconcile label", /sdo:needs-reconcile/],
  ],
  "sdo-execute": [
    ["ready pre-flight", /\bsdo ready\b/],
    ["brief handoff packet", /\bsdo brief\b/],
    ["atomic lease claim", /\bsdo claim\b/],
    ["contract amendment check", /\bsdo conflicts\b/],
    ["composite check", /\bsdo check\b/],
    ["openspec-apply-change composition", /openspec-apply-change/],
    ["openspec-verify-change composition", /openspec-verify-change/],
    ["openspec-archive-change composition", /openspec-archive-change/],
    ["merge-not-rebase sync", /git merge origin\/main/],
    ["intra-PR task waves", /\bsdo tasks\b/],
    ["task scope check", /--check-scope/],
  ],
};

describe("SDO orchestration skills", () => {
  it("ships the complete 4-skill catalog with a SKILL.md per directory", () => {
    const directories = readdirSync(SKILLS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(directories).toEqual([...EXPECTED_SKILLS].sort());
    for (const skill of EXPECTED_SKILLS) {
      expect(existsSync(`${SKILLS_DIR}${skill}/SKILL.md`), `${skill}/SKILL.md`).toBe(true);
    }
  });

  it.each(EXPECTED_SKILLS)("declares matching YAML frontmatter for %s", (skill) => {
    const doc = readSkill(skill);
    expect(doc.name).toBe(skill);
    expect(doc.name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(doc.description.length).toBeGreaterThan(20);
    expect(doc.description).not.toMatch(/[\r\n]/);
    expect(doc.body.trim().length).toBeGreaterThan(0);
  });

  it.each(EXPECTED_SKILLS)("references only valid sdo CLI subcommands in %s", (skill) => {
    const doc = readSkill(skill);
    const invocations = extractSdoInvocations(doc.raw);
    expect(invocations.length).toBeGreaterThan(0);
    const invalid = invocations.filter((subcommand) => !VALID_SUBCOMMANDS.has(subcommand));
    expect(invalid, `${skill} references unknown sdo subcommands`).toEqual([]);
  });

  it.each(EXPECTED_SKILLS)("preserves core SDO protocol guardrails in %s", (skill) => {
    const doc = readSkill(skill);
    // No silent lease stealing / never overwrite another actor's lease or branch.
    expect(
      doc.raw,
      `${skill} must forbid silently stealing/reusing another actor's lease`,
    ).toMatch(/(never|do not)[^.\n]*(steal|force-push|delete another actor|reuse a stale|overwrite the remote)/i);
    // Merge-not-rebase on pushed Draft PRs.
    expect(doc.raw, `${skill} must require merging origin/main`).toMatch(
      /git fetch origin[^\n]*&&[^\n]*git merge origin\/main|git merge[^\n]*origin\/main/,
    );
    expect(doc.raw, `${skill} must forbid rebasing pushed Draft PRs`).toMatch(
      /never[^\n]*rebase/i,
    );
    // Mandatory contract reconciliation gate.
    expect(doc.raw, `${skill} must enforce the contract reconciliation gate`).toMatch(
      /reconciliation gate/i,
    );
    expect(doc.raw, `${skill} must reference contract mode`).toMatch(/\bcontract\b/);
    // User-only merges.
    expect(doc.raw, `${skill} must reserve merges to the human`).toMatch(
      /only the human merges|the human merges|never merge the PR yourself/i,
    );
  });

  it.each(EXPECTED_SKILLS)("encodes required workflow content in %s", (skill) => {
    const doc = readSkill(skill);
    for (const [label, pattern] of REQUIRED_CONTENT[skill]) {
      expect(doc.raw, `${skill} missing ${label}`).toMatch(pattern);
    }
  });

  it.each(EXPECTED_SKILLS)("keeps %s concise (~70-130 lines)", (skill) => {
    const lines = readSkill(skill).raw.trimEnd().split("\n").length;
    expect(lines).toBeGreaterThanOrEqual(70);
    expect(lines).toBeLessThanOrEqual(130);
  });
});
