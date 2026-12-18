// Plain text output for the CLI. Every command also has --json for the raw result.

import type { Edge } from "./graph.js";
import type { WhoDependsResult } from "./query.js";
import type { GraphStats } from "./stats.js";

const STATUS_TEXT: Record<Edge["status"], string> = {
  ok: "ok",
  "not-met": "range not met",
  "bad-range": "range not readable",
  external: "outside the workspace",
};

function table(rows: string[][], indent = "  "): string[] {
  const widths: number[] = [];
  for (const row of rows) row.forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, cell.length)));
  return rows.map((row) => indent + row.map((cell, i) => (i === row.length - 1 ? cell : cell.padEnd(widths[i]!))).join("  "));
}

export function formatWhoDepends(result: WhoDependsResult, options: { limit?: number; version?: string } = {}): string {
  const { target, direct, transitive, apps } = result;
  const lines = [`${target.name} ${target.version} (${target.kind})`, ""];

  lines.push(`Direct dependents: ${direct.length}`);
  if (direct.length) {
    lines.push(
      ...table(direct.map((d) => [d.name, d.edge.range, d.edge.type, STATUS_TEXT[d.edge.status] + (d.edge.status === "not-met" ? ` by ${target.version}` : "")])),
    );
  }

  lines.push("", `Through other packages: ${transitive.length}`);
  if (transitive.length) {
    const byDepth = new Map<number, number>();
    for (const t of transitive) byDepth.set(t.depth, (byDepth.get(t.depth) ?? 0) + 1);
    lines.push("  " + [...byDepth].map(([d, n]) => `depth ${d}: ${n}`).join(", "));
    const limit = options.limit ?? transitive.length;
    lines.push(...table(transitive.slice(0, limit).map((t) => [t.name, `depth ${t.depth}`, `via ${t.via.slice(1, -1).join(" > ")}`])));
    if (transitive.length > limit) lines.push(`  ... and ${transitive.length - limit} more (--limit 0 shows all)`);
  }

  lines.push("", `Apps reached: ${apps.length}`);
  return lines.join("\n") + "\n";
}

export function formatStats(stats: GraphStats): string {
  const lines = [
    `Packages: ${stats.packages} (${stats.libraries} libraries, ${stats.apps} apps)`,
    `Dependency entries: ${stats.edges} (${stats.edgesByType.dependencies} dependencies, ${stats.edgesByType.peerDependencies} peer, ${stats.edgesByType.devDependencies} dev)`,
    `Ranges against the local version: ${stats.edgesByStatus.ok} ok, ${stats.edgesByStatus["not-met"]} not met, ${stats.edgesByStatus["bad-range"]} not readable`,
    `Outside the workspace: ${stats.externals.length ? stats.externals.map((e) => `${e.name} (${e.usedBy})`).join(", ") : "none"}`,
    `Longest chain: ${stats.longestChain.length} (${stats.longestChain.join(" > ")})`,
    `Cycles: ${stats.cycles.length ? stats.cycles.map((c) => c.join(" <> ")).join("; ") : "none"}`,
    `Libraries nothing depends on: ${stats.unusedLibraries.length}`,
    "",
    "Most depended on (all dependents, apps among them):",
    ...table(stats.mostDependedOn.map((r) => [r.name, String(r.dependents), `${r.apps} apps`])),
  ];
  return lines.join("\n") + "\n";
}
