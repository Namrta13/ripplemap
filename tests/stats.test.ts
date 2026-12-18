import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildGraph, loadGraph } from "../src/graph.js";
import type { PackageManifest } from "../src/manifest.js";
import { findCycles, graphStats, longestChain } from "../src/stats.js";
import { FIXTURES } from "./helpers.js";

const small = loadGraph(join(FIXTURES, "small"));
const cycle = loadGraph(join(FIXTURES, "cycle"));

function chainOf(length: number): PackageManifest[] {
  return Array.from({ length }, (_, i) => ({
    name: `p${String(i).padStart(5, "0")}`,
    version: "1.0.0",
    private: false,
    dir: `p${i}`,
    dependencies: i > 0 ? { [`p${String(i - 1).padStart(5, "0")}`]: "^1.0.0" } : {},
    peerDependencies: {},
    devDependencies: {},
  }));
}

describe("graphStats", () => {
  const stats = graphStats(small);

  it("counts packages and edges", () => {
    expect(stats).toMatchObject({ packages: 8, apps: 2, libraries: 6, edges: 13 });
    expect(stats.edgesByType).toEqual({ dependencies: 10, peerDependencies: 2, devDependencies: 1 });
    expect(stats.edgesByStatus).toEqual({ ok: 9, "not-met": 1, "bad-range": 1, external: 2 });
    expect(stats.externals).toEqual([{ name: "react", usedBy: 2 }]);
  });

  it("ranks libraries by everything that depends on them", () => {
    expect(stats.mostDependedOn[0]).toEqual({ name: "@fernhill/tokens", dependents: 6, apps: 2 });
    expect(stats.mostDependedOn.map((r) => r.name)).not.toContain("@fernhill/unused");
    expect(graphStats(small, 2).mostDependedOn).toHaveLength(2);
  });

  it("lists unused libraries and the longest chain", () => {
    expect(stats.unusedLibraries).toEqual(["@fernhill/unused"]);
    expect(stats.longestChain).toEqual(["bakery-admin", "@fernhill/bakery-table", "@fernhill/ui-table", "@fernhill/dates", "@fernhill/tokens"]);
    expect(stats.cycles).toEqual([]);
  });
});

describe("cycles", () => {
  it("finds loops of several packages and a package that names itself", () => {
    expect(findCycles(cycle)).toEqual([["loop-a", "loop-b", "loop-c"], ["self-ref"]]);
  });

  it("counts a loop as one step in the longest chain", () => {
    expect(longestChain(cycle)).toHaveLength(2);
    expect(longestChain(cycle)[0]).toBe("loop-app");
  });

  it("handles a chain far longer than the call stack would allow", () => {
    const graph = buildGraph(chainOf(20_000));
    expect(findCycles(graph)).toEqual([]);
    expect(longestChain(graph)).toHaveLength(20_000);
  });
});
