// Who depends on a package, directly and through other packages.

import type { DepType } from "./manifest.js";
import { DEP_TYPES } from "./manifest.js";
import type { DependencyGraph, Edge, NodeKind } from "./graph.js";

export interface DirectDependent {
  name: string;
  kind: NodeKind;
  /** The dependent's own entry for the target. */
  edge: Edge;
}

export interface TransitiveDependent {
  name: string;
  kind: NodeKind;
  /** 2 for a dependent of a direct dependent and so on. Shortest chain wins. */
  depth: number;
  /** The shortest chain, from this dependent down to the target. */
  via: string[];
}

export interface WhoDependsResult {
  target: { name: string; version: string; kind: NodeKind };
  direct: DirectDependent[];
  transitive: TransitiveDependent[];
  /** Apps reached directly or through others. */
  apps: string[];
}

export interface WhoDependsOptions {
  /** Which dependency fields count. All three by default. */
  types?: readonly DepType[];
}

/**
 * Walks the graph backwards from the target, breadth first, so each dependent is
 * reported once at its shortest distance. Cycles are safe: a package is visited once.
 */
export function whoDepends(graph: DependencyGraph, name: string, options: WhoDependsOptions = {}): WhoDependsResult {
  const types = options.types ?? DEP_TYPES;
  const target = graph.get(name);

  // next[x] is the package x depends on, one step closer to the target.
  const next = new Map<string, string>();
  const depth = new Map<string, number>([[name, 0]]);
  let frontier = [name];
  while (frontier.length) {
    const following: string[] = [];
    for (const current of frontier) {
      const edges = [...graph.dependentsOf(current, types)].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
      for (const e of edges) {
        if (depth.has(e.from)) continue;
        depth.set(e.from, depth.get(current)! + 1);
        next.set(e.from, current);
        following.push(e.from);
      }
    }
    frontier = following;
  }

  const direct: DirectDependent[] = graph
    .dependentsOf(name, types)
    .filter((e) => e.from !== name)
    .map((edge) => ({ name: edge.from, kind: graph.get(edge.from).kind, edge }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.edge.type < b.edge.type ? -1 : 1));

  const transitive: TransitiveDependent[] = [];
  for (const [dependent, d] of depth) {
    if (d < 2) continue;
    const via = [dependent];
    let cursor = dependent;
    while (cursor !== name) {
      cursor = next.get(cursor)!;
      via.push(cursor);
    }
    transitive.push({ name: dependent, kind: graph.get(dependent).kind, depth: d, via });
  }
  transitive.sort((a, b) => a.depth - b.depth || (a.name < b.name ? -1 : 1));

  const apps = [...depth.keys()].filter((n) => n !== name && graph.get(n).kind === "app").sort();
  return { target: { name: target.name, version: target.version, kind: target.kind }, direct, transitive, apps };
}

/** Workspace package names close to a name that wasn't found, for the error message. */
export function suggestNames(graph: DependencyGraph, name: string, limit = 5): string[] {
  const bare = name.replace(/^@[^/]+\//, "").toLowerCase();
  if (!bare) return [];
  return [...graph.nodes.keys()]
    .filter((n) => {
      const other = n.replace(/^@[^/]+\//, "").toLowerCase();
      return other.includes(bare) || bare.includes(other);
    })
    .sort()
    .slice(0, limit);
}
