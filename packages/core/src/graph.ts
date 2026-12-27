import type {
  ChangeId,
  DependencyGraphResult,
  GraphInputNode,
  ResolvedEdge,
  ResolvedGraphNode,
  ResolveGraphInput,
  SatisfactionReason,
  SdoDiagnostic,
} from "./types.js";

function canonicalizeCycle(cycle: readonly ChangeId[]): ChangeId[] {
  // cycle is [v0, v1, ..., vk-1] without the closing v0; rotate so lexicographically smallest node is first
  if (cycle.length === 0) {
    return [];
  }
  let minIdx = 0;
  for (let i = 1; i < cycle.length; i++) {
    const current = cycle[i]!;
    const minVal = cycle[minIdx]!;
    if (current < minVal) {
      minIdx = i;
    }
  }
  const rotated = [...cycle.slice(minIdx), ...cycle.slice(0, minIdx)];
  rotated.push(rotated[0]!);
  return rotated;
}

function findCycles(
  nodeIds: readonly ChangeId[],
  adjacency: ReadonlyMap<ChangeId, readonly ChangeId[]>,
): ChangeId[][] {
  const sortedNodes = [...nodeIds].sort();
  const seenKeys = new Set<string>();
  const cycles: ChangeId[][] = [];

  for (const start of sortedNodes) {
    const path: ChangeId[] = [start];
    const inPath = new Set<ChangeId>([start]);

    const dfs = (current: ChangeId): void => {
      const neighbors = [...(adjacency.get(current) ?? [])].sort();
      for (const next of neighbors) {
        if (next < start) {
          // Any cycle containing a node < start is discovered when iterating from that smaller start node
          continue;
        }
        if (next === start) {
          const canonical = canonicalizeCycle(path);
          const key = canonical.join("->");
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            cycles.push(canonical);
          }
          continue;
        }
        if (!inPath.has(next)) {
          inPath.add(next);
          path.push(next);
          dfs(next);
          path.pop();
          inPath.delete(next);
        }
      }
    };

    dfs(start);
  }

  cycles.sort((a, b) => a.join("->").localeCompare(b.join("->")));
  return cycles;
}

export function resolveDependencyGraph(input: ResolveGraphInput): DependencyGraphResult {
  const diagnostics: SdoDiagnostic[] = [];
  const activeById = new Map<ChangeId, GraphInputNode>();
  const archivedSet = new Set<ChangeId>(input.archivedChanges);

  for (const node of input.activeNodes) {
    if (activeById.has(node.change)) {
      diagnostics.push({
        code: "DUPLICATE_CHANGE_ID",
        severity: "error",
        message: `Duplicate active change '${node.change}' in graph input`,
        change: node.change,
      });
      continue;
    }
    activeById.set(node.change, node);
  }

  const uniqueNodes = [...activeById.values()].sort((a, b) =>
    a.change.localeCompare(b.change),
  );

  const allEdges: ResolvedEdge[] = [];
  const edgesByFrom = new Map<ChangeId, ResolvedEdge[]>();
  const activeDepAdjacency = new Map<ChangeId, ChangeId[]>();
  let hasSelfDependency = false;

  for (const node of uniqueNodes) {
    const nodeEdges: ResolvedEdge[] = [];
    const activeDeps: ChangeId[] = [];

    for (const dep of node.manifest.depends_on) {
      let satisfied = false;
      let satisfactionReason: SatisfactionReason = "missing-upstream";

      if (dep.change === node.change) {
        hasSelfDependency = true;
        diagnostics.push({
          code: "SELF_DEPENDENCY",
          severity: "error",
          message: `Change '${node.change}' cannot depend on itself`,
          change: node.change,
          path: "depends_on",
        });
        satisfactionReason = "missing-upstream";
      } else if (archivedSet.has(dep.change)) {
        satisfied = true;
        satisfactionReason = "archived-on-main";
      } else {
        const upstream = activeById.get(dep.change);
        if (!upstream) {
          satisfactionReason = "missing-upstream";
          diagnostics.push({
            code: "DANGLING_DEPENDENCY",
            severity: "error",
            message: `Change '${node.change}' depends on unknown change '${dep.change}' (not active or archived)`,
            change: node.change,
            path: "depends_on",
          });
        } else {
          activeDeps.push(dep.change);
          if (upstream.provenance.source === "open-spec-pr") {
            satisfied = false;
            satisfactionReason = "unmerged-spec-pr";
          } else if (dep.mode === "hard") {
            satisfied = false;
            satisfactionReason = "upstream-not-archived";
          } else if (upstream.hasInterfaceContracts) {
            satisfied = true;
            satisfactionReason = "spec-merged-on-main";
          } else {
            satisfied = false;
            satisfactionReason = "missing-interface-contracts";
            diagnostics.push({
              code: "MISSING_INTERFACE_CONTRACTS",
              severity: "error",
              message: `Change '${node.change}' has a contract dependency on '${dep.change}', but '${dep.change}' lacks a non-empty '## Interface Contracts' section in design.md`,
              change: node.change,
              path: "depends_on",
            });
          }
        }
      }

      const resolvedEdge: ResolvedEdge = {
        from: node.change,
        to: dep.change,
        mode: dep.mode,
        reason: dep.reason,
        satisfied,
        satisfactionReason,
      };
      nodeEdges.push(resolvedEdge);
      allEdges.push(resolvedEdge);
    }

    edgesByFrom.set(node.change, nodeEdges);
    activeDepAdjacency.set(node.change, activeDeps);
  }

  const cycles = findCycles(
    uniqueNodes.map((n) => n.change),
    activeDepAdjacency,
  );

  for (const cycle of cycles) {
    diagnostics.push({
      code: "DEPENDENCY_CYCLE",
      severity: "error",
      message: `Dependency cycle detected: ${cycle.join(" -> ")}`,
    });
  }

  const isCyclic = cycles.length > 0 || hasSelfDependency;
  const waveByChange = new Map<ChangeId, number | null>();
  const waves: ChangeId[][] = [];

  if (isCyclic) {
    for (const node of uniqueNodes) {
      waveByChange.set(node.change, null);
    }
  } else {
    const memo = new Map<ChangeId, number>();
    const computeWave = (changeId: ChangeId): number => {
      const cached = memo.get(changeId);
      if (cached !== undefined) {
        return cached;
      }
      const deps = activeDepAdjacency.get(changeId) ?? [];
      let wave = 0;
      for (const dep of deps) {
        wave = Math.max(wave, computeWave(dep) + 1);
      }
      memo.set(changeId, wave);
      return wave;
    };

    for (const node of uniqueNodes) {
      const wave = computeWave(node.change);
      waveByChange.set(node.change, wave);
      while (waves.length <= wave) {
        waves.push([]);
      }
      waves[wave]!.push(node.change);
    }

    for (const waveList of waves) {
      waveList.sort();
    }
  }

  const resolvedNodes: ResolvedGraphNode[] = uniqueNodes.map((node) => {
    const dependencies = edgesByFrom.get(node.change) ?? [];
    return {
      change: node.change,
      manifest: node.manifest,
      provenance: node.provenance,
      hasInterfaceContracts: node.hasInterfaceContracts,
      dependencies,
      allDependenciesSatisfied: dependencies.every((edge) => edge.satisfied),
      wave: waveByChange.get(node.change) ?? null,
    };
  });

  resolvedNodes.sort((a, b) => {
    const waveA = a.wave ?? Number.MAX_SAFE_INTEGER;
    const waveB = b.wave ?? Number.MAX_SAFE_INTEGER;
    if (waveA !== waveB) {
      return waveA - waveB;
    }
    return a.change.localeCompare(b.change);
  });

  return {
    nodes: resolvedNodes,
    edges: allEdges,
    waves,
    cycles,
    diagnostics,
    valid: diagnostics.every((d) => d.severity !== "error"),
  };
}

function toMermaidId(changeId: ChangeId): string {
  return `n_${changeId.replace(/[^a-zA-Z0-9_]/g, "_")}`;
}

function formatProvenanceTag(node: ResolvedGraphNode): string {
  const { source, prNumber } = node.provenance;
  if (source === "main") {
    return "main";
  }
  if (prNumber !== undefined) {
    return `${source} #${prNumber}`;
  }
  return source;
}

export function renderGraphMermaid(graph: DependencyGraphResult): string {
  const lines: string[] = ["flowchart TD"];
  const declared = new Set<ChangeId>();

  const sortedNodes = [...graph.nodes].sort((a, b) =>
    a.change.localeCompare(b.change),
  );

  for (const node of sortedNodes) {
    declared.add(node.change);
    const label = `${node.change} (${formatProvenanceTag(node)})`;
    lines.push(`  ${toMermaidId(node.change)}["${label}"]`);
  }

  const externalTargets = new Map<ChangeId, "archived" | "missing">();
  for (const edge of graph.edges) {
    if (!declared.has(edge.to) && !externalTargets.has(edge.to)) {
      externalTargets.set(
        edge.to,
        edge.satisfactionReason === "archived-on-main" ? "archived" : "missing",
      );
    }
  }

  for (const [target, status] of [...externalTargets.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    lines.push(`  ${toMermaidId(target)}["${target} (${status})"]`);
  }

  const sortedEdges = [...graph.edges].sort((a, b) => {
    const toCmp = a.to.localeCompare(b.to);
    if (toCmp !== 0) {
      return toCmp;
    }
    return a.from.localeCompare(b.from);
  });

  for (const edge of sortedEdges) {
    const arrow = edge.mode === "contract" ? "-.->" : "-->";
    lines.push(
      `  ${toMermaidId(edge.to)} ${arrow}|${edge.mode}| ${toMermaidId(edge.from)}`,
    );
  }

  return `${lines.join("\n")}\n`;
}
