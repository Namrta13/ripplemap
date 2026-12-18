import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildGraph, checkEdge, GraphError, loadGraph } from "../src/graph.js";
import { findManifests, ManifestError, readWorkspace } from "../src/manifest.js";
import { FIXTURES, tempWorkspace } from "./helpers.js";

const SMALL = join(FIXTURES, "small");

describe("reading manifests", () => {
  it("skips node_modules and the workspace root", () => {
    const files = findManifests(SMALL);
    expect(files.some((f) => f.includes("node_modules"))).toBe(false);
    const names = readWorkspace(SMALL).map((m) => m.name);
    expect(names).not.toContain("fernhill-frontends");
    expect(names).toHaveLength(8);
  });

  it("keeps a root package that doesn't list workspaces", () => {
    const root = tempWorkspace({ "package.json": { name: "solo", version: "1.0.0" } });
    expect(readWorkspace(root).map((m) => m.dir)).toEqual(["."]);
  });

  it.each([
    ["{ not json", /not valid JSON/],
    [[1, 2], /JSON object/],
    [{ version: "1.0.0" }, /"name" is missing/],
    [{ name: "x" }, /"version" is missing/],
    [{ name: "x", version: "latest" }, /not a version/],
    [{ name: "x", version: "1.0.0", dependencies: ["y"] }, /must be an object/],
    [{ name: "x", version: "1.0.0", peerDependencies: { y: 1 } }, /must be a string/],
  ])("names the file for a bad manifest: %j", (content, message) => {
    const root = tempWorkspace({ "libs/x/package.json": content });
    expect(() => readWorkspace(root)).toThrow(ManifestError);
    expect(() => readWorkspace(root)).toThrow(message);
    expect(() => readWorkspace(root)).toThrow(/libs\/x\/package\.json/);
  });
});

describe("buildGraph", () => {
  const graph = loadGraph(SMALL);

  it("has a node per package, private ones as apps", () => {
    expect(graph.sortedNodes().map((n) => `${n.name}:${n.kind}`)).toEqual([
      "@fernhill/bakery-table:library",
      "@fernhill/dates:library",
      "@fernhill/tokens:library",
      "@fernhill/ui-button:library",
      "@fernhill/ui-table:library",
      "@fernhill/unused:library",
      "bakery-admin:app",
      "ferry-board:app",
    ]);
  });

  it("checks each range against the local version", () => {
    const status = (from: string, to: string) => graph.edges.find((e) => e.from === from && e.to === to)?.status;
    expect(status("@fernhill/dates", "@fernhill/tokens")).toBe("ok");
    expect(status("@fernhill/ui-button", "@fernhill/tokens")).toBe("not-met");
    expect(status("@fernhill/bakery-table", "@fernhill/ui-table")).toBe("ok");
    expect(status("ferry-board", "@fernhill/dates")).toBe("bad-range");
    expect(status("bakery-admin", "react")).toBe("external");
  });

  it("keeps the dependency field of each edge", () => {
    expect(graph.dependenciesOf("bakery-admin").map((e) => `${e.to}:${e.type}`)).toEqual([
      "@fernhill/bakery-table:dependencies",
      "@fernhill/ui-table:dependencies",
      "react:dependencies",
      "@fernhill/tokens:devDependencies",
    ]);
    expect(graph.dependentsOf("@fernhill/tokens", ["devDependencies"]).map((e) => e.from)).toEqual(["bakery-admin"]);
  });

  it("lists packages from outside the workspace", () => {
    expect([...graph.externals()].map(([name, edges]) => [name, edges.map((e) => e.from)])).toEqual([
      ["react", ["@fernhill/ui-button", "bakery-admin"]],
    ]);
  });

  it("says why a range couldn't be read", () => {
    expect(checkEdge("workspace:*", "1.0.0")).toMatchObject({ status: "bad-range", problem: expect.stringMatching(/protocol/) });
  });

  it("refuses a package defined twice and names both folders", () => {
    const m = { name: "twice", version: "1.0.0", private: false, dependencies: {}, peerDependencies: {}, devDependencies: {} };
    expect(() => buildGraph([{ ...m, dir: "libs/a" }, { ...m, dir: "libs/b" }])).toThrow(GraphError);
    expect(() => buildGraph([{ ...m, dir: "libs/a" }, { ...m, dir: "libs/b" }])).toThrow(/libs\/a and in libs\/b/);
  });

  it("refuses an unknown name", () => {
    expect(() => graph.get("nope")).toThrow(/no package named "nope"/);
  });
});
