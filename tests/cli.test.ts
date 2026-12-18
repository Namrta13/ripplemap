import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../src/cli.js";
import { captureIo, FIXTURES, tempDir } from "./helpers.js";

const SMALL = join(FIXTURES, "small");

describe("cli", () => {
  it("prints usage with no command (exit 2) and with help (exit 0)", () => {
    const io = captureIo();
    expect(run([], io)).toBe(2);
    expect(io.stdout()).toMatch(/Usage:/);
    expect(run(["help"], captureIo())).toBe(0);
  });

  it("who-depends prints direct and transitive dependents", () => {
    const io = captureIo();
    expect(run(["who-depends", "@fernhill/tokens", "--dir", SMALL], io)).toBe(0);
    const text = io.stdout();
    expect(text).toMatch(/^@fernhill\/tokens 2\.3\.0 \(library\)/);
    expect(text).toMatch(/Direct dependents: 3/);
    expect(text).toMatch(/@fernhill\/ui-button\s+\^1\.5\.0\s+dependencies\s+range not met by 2\.3\.0/);
    expect(text).toMatch(/Through other packages: 3/);
    expect(text).toMatch(/ferry-board\s+depth 2\s+via @fernhill\/dates/);
    expect(text).toMatch(/Apps reached: 2/);
  });

  it("who-depends --json gives the raw result and --prod leaves dev out", () => {
    const io = captureIo();
    expect(run(["who-depends", "@fernhill/tokens", "--dir", SMALL, "--json", "--prod"], io)).toBe(0);
    const result = JSON.parse(io.stdout());
    expect(result.direct.map((d: { name: string }) => d.name)).toEqual(["@fernhill/dates", "@fernhill/ui-button"]);
  });

  it("who-depends cuts a long list with --limit", () => {
    const io = captureIo();
    run(["who-depends", "@fernhill/tokens", "--dir", SMALL, "--limit", "1"], io);
    expect(io.stdout()).toMatch(/\.\.\. and 2 more/);
  });

  it("who-depends suggests names for an unknown package (exit 1)", () => {
    const io = captureIo();
    expect(run(["who-depends", "table", "--dir", SMALL], io)).toBe(1);
    expect(io.stderr()).toMatch(/Did you mean: @fernhill\/bakery-table, @fernhill\/ui-table\?/);
  });

  it("graph stats prints the summary or JSON", () => {
    const io = captureIo();
    expect(run(["graph", "stats", "--dir", SMALL], io)).toBe(0);
    expect(io.stdout()).toMatch(/Packages: 8 \(6 libraries, 2 apps\)/);
    expect(io.stdout()).toMatch(/1 not met, 1 not readable/);
    expect(io.stdout()).toMatch(/Cycles: none/);

    const json = captureIo();
    run(["graph", "stats", "--dir", join(FIXTURES, "cycle"), "--json"], json);
    expect(JSON.parse(json.stdout()).cycles).toHaveLength(2);
  });

  it("range answers with the exit code", () => {
    const yes = captureIo();
    expect(run(["range", "1.4.2", "^1.2.0"], yes)).toBe(0);
    expect(yes.stdout()).toMatch(/is inside/);
    expect(run(["range", "2.0.0", "^1.2.0"], captureIo())).toBe(1);
    const bad = captureIo();
    expect(run(["range", "1.0.0", "workspace:*"], bad)).toBe(1);
    expect(bad.stderr()).toMatch(/protocol/);
  });

  it("generate writes the workspace and reports its hash", () => {
    const out = join(tempDir(), "ws");
    const io = captureIo();
    expect(run(["generate", "--out", out, "--size", "30", "--seed", "4"], io)).toBe(0);
    expect(io.stdout()).toMatch(/Wrote 30 packages \(63 files\)/);
    expect(existsSync(join(out, "ripplemap.json"))).toBe(true);
    const again = captureIo();
    run(["generate", "--out", out, "--size", "30", "--seed", "4"], again);
    expect(again.stdout().split("hash ")[1]).toBe(io.stdout().split("hash ")[1]);
  });

  it.each([
    [["nope"], /unknown command/],
    [["graph", "other"], /unknown graph command/],
    [["who-depends"], /one package name/],
    [["generate", "--size", "many"], /whole number/],
    [["range", "1.0.0"], /a version and a range/],
  ])("wrong usage %j exits 2", (argv, message) => {
    const io = captureIo();
    expect(run(argv, io)).toBe(2);
    expect(io.stderr()).toMatch(message);
  });

  it("reports a bad option as a failure", () => {
    const io = captureIo();
    expect(run(["graph", "stats", "--colour"], io)).toBe(1);
    expect(io.stderr()).toMatch(/colour/);
  });
});
