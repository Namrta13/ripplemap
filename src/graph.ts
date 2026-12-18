// The dependency graph: one node per package in the workspace, one edge per dependency
// entry in a package.json. Edges to packages outside the workspace (react, rxjs ...)
// are kept and marked external.
//
// Each internal edge records whether the target's local version is inside the range.
// That is a plain check against the one version in the workspace. Working out which
// versions a whole app would really get (peers, conflicts, several versions at once)
// is the solver, planned as milestone 1.

import { readWorkspace, DEP_TYPES, type DepType, type PackageManifest } from "./manifest.js";
import { parseRange, satisfies, SemverError } from "./semver.js";

export type NodeKind = "app" | "library";

export interface PackageNode {
  name: string;
  version: string;
  dir: string;
  private: boolean;
  /** Private packages are apps; everything else is a library. */
  kind: NodeKind;
}

/**
 * ok: the local version is inside the range. not-met: it isn't. bad-range: the range
 * couldn't be read. external: the target isn't in the workspace.
 */
export type EdgeStatus = "ok" | "not-met" | "bad-range" | "external";

export interface Edge {
  from: string;
  to: string;
  range: string;
  type: DepType;
  status: EdgeStatus;
  /** Why a range couldn't be read. */
  problem?: string;
}

export class GraphError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GraphError";
  }
}

const byName = (a: { name: string }, b: { name: string }): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

export class DependencyGraph {
  readonly nodes = new Map<string, PackageNode>();
  readonly edges: Edge[] = [];
  private readonly outgoing = new Map<string, Edge[]>();
  private readonly incoming = new Map<string, Edge[]>();

  addNode(node: PackageNode): void {
    const existing = this.nodes.get(node.name);
    if (existing) {
      throw new GraphError(`"${node.name}" is defined twice: in ${existing.dir} and in ${node.dir}`);
    }
    this.nodes.set(node.name, node);
    this.outgoing.set(node.name, []);
    this.incoming.set(node.name, []);
  }

  addEdge(edge: Edge): void {
    if (!this.nodes.has(edge.from)) throw new GraphError(`edge from unknown package "${edge.from}"`);
    this.edges.push(edge);
    this.outgoing.get(edge.from)!.push(edge);
    if (edge.status !== "external") this.incoming.get(edge.to)!.push(edge);
  }

  has(name: string): boolean {
    return this.nodes.has(name);
  }

  get(name: string): PackageNode {
    const node = this.nodes.get(name);
    if (!node) throw new GraphError(`no package named "${name}" in the workspace`);
    return node;
  }

  /** Edges out of a package (what it depends on), external ones included. */
  dependenciesOf(name: string, types: readonly DepType[] = DEP_TYPES): Edge[] {
    this.get(name);
    return this.outgoing.get(name)!.filter((e) => types.includes(e.type));
  }

  /** Edges into a package (who depends on it directly). */
  dependentsOf(name: string, types: readonly DepType[] = DEP_TYPES): Edge[] {
    this.get(name);
    return this.incoming.get(name)!.filter((e) => types.includes(e.type));
  }

  /** Packages named in manifests but not in the workspace, with the edges that name them. */
  externals(): Map<string, Edge[]> {
    const out = new Map<string, Edge[]>();
    for (const e of this.edges) {
      if (e.status !== "external") continue;
      if (!out.has(e.to)) out.set(e.to, []);
      out.get(e.to)!.push(e);
    }
    return new Map([...out].sort(([a], [b]) => (a < b ? -1 : 1)));
  }

  /** Nodes sorted by name. */
  sortedNodes(): PackageNode[] {
    return [...this.nodes.values()].sort(byName);
  }
}

export function checkEdge(range: string, version: string): { status: "ok" | "not-met" | "bad-range"; problem?: string } {
  try {
    return { status: satisfies(version, parseRange(range)) ? "ok" : "not-met" };
  } catch (err) {
    if (err instanceof SemverError) return { status: "bad-range", problem: err.message };
    throw err;
  }
}

export function buildGraph(manifests: PackageManifest[]): DependencyGraph {
  const graph = new DependencyGraph();
  for (const m of [...manifests].sort(byName)) {
    graph.addNode({ name: m.name, version: m.version, dir: m.dir, private: m.private, kind: m.private ? "app" : "library" });
  }
  for (const m of [...manifests].sort(byName)) {
    for (const type of DEP_TYPES) {
      for (const [to, range] of Object.entries(m[type]).sort(([a], [b]) => (a < b ? -1 : 1))) {
        const target = graph.nodes.get(to);
        if (!target) {
          graph.addEdge({ from: m.name, to, range, type, status: "external" });
          continue;
        }
        graph.addEdge({ from: m.name, to, range, type, ...checkEdge(range, target.version) });
      }
    }
  }
  return graph;
}

/** Reads every package.json under the folder and builds the graph. */
export function loadGraph(root: string): DependencyGraph {
  return buildGraph(readWorkspace(root));
}
