import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { buildWorkspace, rangeFor, tierCounts } from "../src/generate/model.js";
import { SCOPE } from "../src/generate/names.js";
import { workspaceFiles } from "../src/generate/source.js";
import { hashFiles, writeWorkspace } from "../src/generate/write.js";
import { loadGraph } from "../src/graph.js";
import { Random } from "../src/random.js";
import { satisfies } from "../src/semver.js";
import { findCycles } from "../src/stats.js";
import { tempDir } from "./helpers.js";

describe("tierCounts", () => {
  it("splits 200 into 16 core, 34 ui, 50 wrappers and 100 apps", () => {
    expect(tierCounts(200)).toEqual({ core: 16, ui: 34, wrapper: 50, app: 100 });
  });

  it("keeps at least one of each", () => {
    expect(tierCounts(4)).toEqual({ core: 1, ui: 1, wrapper: 1, app: 1 });
  });

  it.each([3, 0, 10.5])("refuses size %s", (size) => {
    expect(() => tierCounts(size)).toThrow();
  });
});

describe("rangeFor", () => {
  it("mostly writes ranges the current version meets and some stale ones", () => {
    const rng = new Random(5);
    let met = 0;
    for (let i = 0; i < 1000; i++) if (satisfies("3.4.2", rangeFor(rng, "3.4.2"))) met++;
    expect(met).toBeGreaterThan(850);
    expect(met).toBeLessThan(950);
  });

  it("keeps 0.x carets on the same minor", () => {
    const rng = new Random(8);
    for (let i = 0; i < 200; i++) {
      const range = rangeFor(rng, "0.6.1");
      if (range.startsWith("^0.6")) expect(satisfies("0.6.1", range)).toBe(true);
    }
  });
});

describe("buildWorkspace", () => {
  const ws = buildWorkspace();
  const byName = new Map(ws.packages.map((p) => [p.name, p]));

  it("makes 200 packages with unique names and folders", () => {
    expect(ws.packages).toHaveLength(200);
    expect(byName.size).toBe(200);
    expect(new Set(ws.packages.map((p) => p.dir)).size).toBe(200);
  });

  it("scopes every library and keeps apps private", () => {
    for (const p of ws.packages) {
      if (p.tier === "app") {
        expect(p.private).toBe(true);
        expect(p.name).toMatch(/^[a-z]+-[a-z]+(-\d+)?$/);
      } else {
        expect(p.name.startsWith(`${SCOPE}/`)).toBe(true);
      }
    }
  });

  it("only imports names a dependency really exports", () => {
    for (const p of ws.packages) {
      for (const d of p.deps.filter((d) => !d.external)) {
        const target = byName.get(d.name);
        expect(target, `${p.name} -> ${d.name}`).toBeDefined();
        const names = new Set(target!.exports.map((e) => e.name));
        for (const used of d.uses) expect(names.has(used), `${p.name} uses ${used}`).toBe(true);
      }
    }
  });

  it("never depends on an app, or twice on one package", () => {
    for (const p of ws.packages) {
      expect(new Set(p.deps.map((d) => d.name)).size).toBe(p.deps.length);
      for (const d of p.deps) expect(byName.get(d.name)?.tier).not.toBe("app");
    }
  });

  it("gives other seeds and sizes other workspaces", () => {
    const other = buildWorkspace({ seed: 14 });
    expect(other.packages.map((p) => p.name)).not.toEqual(ws.packages.map((p) => p.name));
    expect(buildWorkspace({ size: 40 }).packages).toHaveLength(40);
    expect(buildWorkspace({ size: 600 }).packages).toHaveLength(600);
  });
});

describe("workspaceFiles", () => {
  it("is the same for the same seed, file for file", () => {
    const a = workspaceFiles(buildWorkspace({ seed: 21 }));
    const b = workspaceFiles(buildWorkspace({ seed: 21 }));
    expect([...a.keys()]).toEqual([...b.keys()]);
    expect(hashFiles(a)).toBe(hashFiles(b));
    expect(hashFiles(workspaceFiles(buildWorkspace({ seed: 22 })))).not.toBe(hashFiles(a));
  });

  it("has a package.json and one source file per package", () => {
    const files = workspaceFiles(buildWorkspace());
    expect(files.size).toBe(3 + 200 * 2);
    expect(files.has("libs/dates/package.json") || files.has("libs/tokens/package.json")).toBe(true);
  });
});

describe("writeWorkspace", () => {
  it("writes a workspace that reads back as the same graph", () => {
    const root = join(tempDir(), "ws");
    const result = writeWorkspace(root);
    const graph = loadGraph(root);
    expect(graph.nodes.size).toBe(200);
    expect(findCycles(graph)).toEqual([]);
    const internal = result.workspace.packages.flatMap((p) => p.deps.filter((d) => !d.external));
    expect(graph.edges.filter((e) => e.status !== "external")).toHaveLength(internal.length);
    expect(graph.edges.filter((e) => e.status === "bad-range")).toEqual([]);
  });

  it("replaces an earlier generated workspace but not another folder", () => {
    const root = join(tempDir(), "ws");
    const first = writeWorkspace(root, { size: 20, seed: 1 });
    const second = writeWorkspace(root, { size: 20, seed: 1 });
    expect(second.hash).toBe(first.hash);

    const other = tempDir();
    writeWorkspace(join(other, "x"), { size: 8 });
    expect(() => writeWorkspace(other, { size: 8 })).toThrow(/not empty/);
    expect(writeWorkspace(other, { size: 8, force: true }).workspace.packages).toHaveLength(8);
  });

  it("writes sources that type check together", () => {
    const root = join(tempDir(), "ws");
    writeWorkspace(root);
    const configPath = join(root, "tsconfig.json");
    const config = ts.parseJsonConfigFileContent(JSON.parse(readFileSync(configPath, "utf8")), ts.sys, root);
    const program = ts.createProgram(config.fileNames, config.options);
    const problems = ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    expect(config.fileNames).toHaveLength(200);
    expect(problems).toEqual([]);
  });
});
