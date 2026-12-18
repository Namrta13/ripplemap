// Counts and rankings for a whole graph.

import { DEP_TYPES, type DepType } from "./manifest.js";
import type { DependencyGraph, EdgeStatus } from "./graph.js";
import { whoDepends } from "./query.js";

export interface Ranked {
  name: string;
  /** Packages that depend on it directly or through others. */
  dependents: number;
  /** Apps among them. */
  apps: number;
}

export interface GraphStats {
  packages: number;
  apps: number;
  libraries: number;
  edges: number;
  edgesByType: Record<DepType, number>;
  edgesByStatus: Record<EdgeStatus, number>;
  externals: { name: string; usedBy: number }[];
  /** Libraries nothing in the workspace depends on. */
  unusedLibraries: string[];
  /** The most packages in one chain of dependencies, from an app down to a base library. */
  longestChain: string[];
  /** Groups of packages that depend on each other in a loop. */
  cycles: string[][];
  mostDependedOn: Ranked[];
}

/** Tarjan's algorithm: strongly connected components, each a list of names. */
export function stronglyConnected(graph: DependencyGraph): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const out: string[][] = [];

  // Iterative, so a long chain can't overflow the call stack.
  for (const start of graph.sortedNodes().map((n) => n.name)) {
    if (indices.has(start)) continue;
    const work: { name: string; next: number; targets: string[] }[] = [];
    const visit = (name: string): void => {
      indices.set(name, index);
      low.set(name, index);
      index++;
      stack.push(name);
      onStack.add(name);
      const targets = graph.dependenciesOf(name).filter((e) => e.status !== "external").map((e) => e.to);
      work.push({ name, next: 0, targets });
    };
    visit(start);
    while (work.length) {
      const frame = work[work.length - 1]!;
      if (frame.next < frame.targets.length) {
        const to = frame.targets[frame.next++]!;
        if (!indices.has(to)) visit(to);
        else if (onStack.has(to)) low.set(frame.name, Math.min(low.get(frame.name)!, indices.get(to)!));
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low.set(parent.name, Math.min(low.get(parent.name)!, low.get(frame.name)!));
      if (low.get(frame.name) === indices.get(frame.name)) {
        const component: string[] = [];
        let member: string;
        do {
          member = stack.pop()!;
          onStack.delete(member);
          component.push(member);
        } while (member !== frame.name);
        out.push(component.sort());
      }
    }
  }
  return out;
}

export function findCycles(graph: DependencyGraph): string[][] {
  return stronglyConnected(graph)
    .filter((c) => c.length > 1 || graph.dependenciesOf(c[0]!).some((e) => e.to === c[0]))
    .sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
}

/**
 * The longest chain of dependencies. A cycle counts as one step (its first name stands
 * for it), so the answer is finite in any graph.
 */
export function longestChain(graph: DependencyGraph): string[] {
  const components = stronglyConnected(graph);
  const componentOf = new Map<string, number>();
  components.forEach((c, i) => c.forEach((n) => componentOf.set(n, i)));
  const best = new Map<number, string[]>();

  // Tarjan emits components with dependencies first, so one pass in order is enough.
  components.forEach((members, i) => {
    let longest: string[] = [];
    for (const member of members) {
      for (const e of graph.dependenciesOf(member)) {
        if (e.status === "external") continue;
        const c = componentOf.get(e.to)!;
        if (c === i) continue;
        const chain = best.get(c)!;
        if (chain.length > longest.length || (chain.length === longest.length && chain.join() < longest.join())) {
          longest = chain;
        }
      }
    }
    best.set(i, [members[0]!, ...longest]);
  });

  let answer: string[] = [];
  for (const chain of best.values()) {
    if (chain.length > answer.length || (chain.length === answer.length && chain.join() < answer.join())) answer = chain;
  }
  return answer;
}

export function graphStats(graph: DependencyGraph, top = 10): GraphStats {
  const nodes = graph.sortedNodes();
  const edgesByType = Object.fromEntries(DEP_TYPES.map((t) => [t, 0])) as Record<DepType, number>;
  const edgesByStatus: Record<EdgeStatus, number> = { ok: 0, "not-met": 0, "bad-range": 0, external: 0 };
  for (const e of graph.edges) {
    edgesByType[e.type]++;
    edgesByStatus[e.status]++;
  }

  const ranked: Ranked[] = nodes
    .filter((n) => n.kind === "library")
    .map((n) => {
      const result = whoDepends(graph, n.name);
      const reached = new Set([...result.direct.map((d) => d.name), ...result.transitive.map((t) => t.name)]);
      return { name: n.name, dependents: reached.size, apps: result.apps.length };
    })
    .sort((a, b) => b.dependents - a.dependents || b.apps - a.apps || (a.name < b.name ? -1 : 1));

  return {
    packages: nodes.length,
    apps: nodes.filter((n) => n.kind === "app").length,
    libraries: nodes.filter((n) => n.kind === "library").length,
    edges: graph.edges.length,
    edgesByType,
    edgesByStatus,
    externals: [...graph.externals()].map(([name, edges]) => ({ name, usedBy: new Set(edges.map((e) => e.from)).size })),
    unusedLibraries: ranked.filter((r) => r.dependents === 0).map((r) => r.name).sort(),
    longestChain: longestChain(graph),
    cycles: findCycles(graph),
    mostDependedOn: ranked.filter((r) => r.dependents > 0).slice(0, top),
  };
}
