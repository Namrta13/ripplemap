import { describe, expect, it } from "vitest";
import { compareVersions, isValidRange, parseRange, parseVersion, satisfies, SemverError } from "../src/semver.js";

describe("parseVersion", () => {
  it("reads major, minor, patch and prerelease", () => {
    expect(parseVersion("1.2.3")).toMatchObject({ major: 1, minor: 2, patch: 3, prerelease: [] });
    expect(parseVersion("v2.0.0-beta.4")).toMatchObject({ major: 2, prerelease: ["beta", 4] });
    expect(parseVersion(" 3.1.0+build.7 ")).toMatchObject({ major: 3, minor: 1, patch: 0 });
  });

  it.each(["1.2", "1.2.3.4", "01.2.3", "a.b.c", "", "1.2.x"])("refuses %j", (text) => {
    expect(() => parseVersion(text)).toThrow(SemverError);
  });
});

describe("compareVersions", () => {
  it.each([
    ["1.0.0", "2.0.0", -1],
    ["1.10.0", "1.9.0", 1],
    ["1.2.3", "1.2.3", 0],
    ["1.0.0-alpha", "1.0.0", -1],
    ["1.0.0-alpha", "1.0.0-alpha.1", -1],
    ["1.0.0-alpha.1", "1.0.0-alpha.beta", -1],
    ["1.0.0-beta.2", "1.0.0-beta.11", -1],
    ["1.0.0-rc.1", "1.0.0-beta.11", 1],
    ["1.0.0+a", "1.0.0+b", 0],
  ])("%s against %s", (a, b, sign) => {
    expect(Math.sign(compareVersions(a, b))).toBe(sign);
  });
});

describe("satisfies", () => {
  it.each([
    // caret
    ["1.2.3", "^1.2.0", true],
    ["1.9.9", "^1.2.0", true],
    ["2.0.0", "^1.2.0", false],
    ["1.1.9", "^1.2.0", false],
    ["0.4.5", "^0.4.0", true],
    ["0.5.0", "^0.4.0", false],
    ["0.0.3", "^0.0.3", true],
    ["0.0.4", "^0.0.3", false],
    ["1.4.0", "^1", true],
    ["0.9.0", "^0.x", true],
    // tilde
    ["1.4.9", "~1.4.0", true],
    ["1.5.0", "~1.4.0", false],
    ["1.9.0", "~1", true],
    ["2.0.0", "~1", false],
    // exact and x-ranges
    ["3.1.4", "3.1.4", true],
    ["3.1.5", "3.1.4", false],
    ["3.1.5", "=3.1.5", true],
    ["2.7.0", "2.x", true],
    ["3.0.0", "2.x", false],
    ["2.7.9", "2.7.*", true],
    ["9.9.9", "*", true],
    ["9.9.9", "", true],
    ["1.0.0", "1", true],
    // comparators
    ["2.0.0", ">=2.0.0 <3.0.0", true],
    ["3.0.0", ">=2.0.0 <3.0.0", false],
    ["1.3.0", ">1.2", true],
    ["1.2.9", ">1.2", false],
    ["1.2.9", "<=1.2", true],
    ["1.3.0", "<=1.2", false],
    ["1.2.0", "< 1.2", false],
    ["0.1.0", ">=*", true],
    // or and hyphen
    ["1.4.2", "^1.2.0 || 2.x", true],
    ["2.9.0", "^1.2.0 || 2.x", true],
    ["3.0.0", "^1.2.0 || 2.x", false],
    ["1.5.0", "1.2.0 - 1.5.0", true],
    ["1.5.1", "1.2.0 - 1.5.0", false],
    ["1.5.9", "1.2 - 1.5", true],
    ["1.6.0", "1.2 - 1.5", false],
    // prereleases compare by order only (npm's stricter rule is planned)
    ["2.0.0-beta.1", "^2.0.0-beta.0", true],
    ["2.0.0-beta.1", "^2.0.0", false],
  ])("%s in %j is %s", (version, range, expected) => {
    expect(satisfies(version, range)).toBe(expected);
  });

  it("parses a range once and reuses it", () => {
    const range = parseRange("^4.1.0");
    expect(["4.1.0", "4.9.2", "5.0.0"].map((v) => satisfies(v, range))).toEqual([true, true, false]);
  });

  it.each(["workspace:*", "npm:other@1.0.0", "file:../x", "^1.2.3.4", "abc", ">=1.2.3-"])("refuses %j", (range) => {
    expect(isValidRange(range)).toBe(false);
    expect(() => satisfies("1.0.0", range)).toThrow(SemverError);
  });
});
