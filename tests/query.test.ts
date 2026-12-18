import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadGraph } from "../src/graph.js";
import { suggestNames, whoDepends } from "../src/query.js";
import { FIXTURES } from "./helpers.js";

const small = loadGraph(join(FIXTURES, "small"));
const cycle = loadGraph(join(FIXTURES, "cycle"));

describe("whoDepends", () => {
  it("lists direct dependents with their range, field and status", () => {
    const result = whoDepends(small, "@fernhill/tokens");
    expect(result.target).toEqual({ name: "@fernhill/tokens", version: "2.3.0", kind: "library" });
    expect(result.direct.map((d) => [d.name, d.edge.range, d.edge.type, d.edge.status])).toEqual([
      ["@fernhill/dates", "^2.0.0", "dependencies", "ok"],
      ["@fernhill/ui-button", "^1.5.0", "dependencies", "not-met"],
      ["bakery-admin", "^2.3.0", "devDependencies", "ok"],
    ]);
  });

  it("finds dependents through others, each once at its shortest distance", () => {
    const result = whoDepends(small, "@fernhill/tokens");
    expect(result.transitive.map((t) => [t.name, t.depth, t.via.join(" > ")])).toEqual([
      ["@fernhill/bakery-table", 2, "@fernhill/bakery-table > @fernhill/dates > @fernhill/tokens"],
      ["@fernhill/ui-table", 2, "@fernhill/ui-table > @fernhill/dates > @fernhill/tokens"],
      ["ferry-board", 2, "ferry-board > @fernhill/dates > @fernhill/tokens"],
    ]);
    expect(result.apps).toEqual(["bakery-admin", "ferry-board"]);
  });

  it("can leave devDependencies out, which moves an app further away", () => {
    const result = whoDepends(small, "@fernhill/tokens", { types: ["dependencies", "peerDependencies"] });
    expect(result.direct.map((d) => d.name)).toEqual(["@fernhill/dates", "@fernhill/ui-button"]);
    const admin = result.transitive.find((t) => t.name === "bakery-admin");
    expect(admin).toMatchObject({ depth: 3, via: ["bakery-admin", "@fernhill/bakery-table", "@fernhill/dates", "@fernhill/tokens"] });
  });

  it("follows peer dependencies", () => {
    const result = whoDepends(small, "@fernhill/ui-table");
    expect(result.direct.map((d) => `${d.name}:${d.edge.type}`)).toEqual([
      "@fernhill/bakery-table:peerDependencies",
      "bakery-admin:dependencies",
    ]);
  });

  it("gives an empty answer for a package nothing uses", () => {
    expect(whoDepends(small, "@fernhill/unused")).toMatchObject({ direct: [], transitive: [], apps: [] });
    expect(whoDepends(small, "bakery-admin").apps).toEqual([]);
  });

  it("stops in a cycle and doesn't list the target as its own dependent", () => {
    const result = whoDepends(cycle, "loop-a");
    expect(result.direct.map((d) => d.name)).toEqual(["loop-app", "loop-c"]);
    expect(result.transitive.map((t) => `${t.name}@${t.depth}`)).toEqual(["loop-b@2"]);
    expect(whoDepends(cycle, "self-ref").direct).toEqual([]);
  });

  it("refuses a package that isn't there", () => {
    expect(() => whoDepends(small, "@fernhill/nope")).toThrow(/no package named/);
  });
});

describe("suggestNames", () => {
  it("offers names that contain the one asked for", () => {
    expect(suggestNames(small, "table")).toEqual(["@fernhill/bakery-table", "@fernhill/ui-table"]);
    expect(suggestNames(small, "@other/ui-button")).toEqual(["@fernhill/ui-button"]);
    expect(suggestNames(small, "zzz")).toEqual([]);
  });
});
