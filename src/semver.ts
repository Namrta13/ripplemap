// Plain semver: parse versions, compare them and check a version against a range.
//
// This covers the ranges the made-up workspace uses and most hand-written ones:
// exact versions, comparators (>, >=, <, <=, =), caret (^), tilde (~), x-ranges
// (1.x, 1.2.*, *), hyphen ranges (1.2.0 - 1.4.0), spaces for "and" and || for "or".
//
// Not covered on purpose (see README, "What's next"): npm's rule that a range only
// matches a prerelease when one of its comparators names the same major.minor.patch,
// workspace: and npm: protocols, dist-tags and anything that picks versions.
// Choosing versions is the solver's job, not this file's.

export interface Version {
  major: number;
  minor: number;
  patch: number;
  prerelease: (string | number)[];
  raw: string;
}

export type Operator = "<" | "<=" | ">" | ">=" | "=";

export interface Comparator {
  op: Operator;
  version: Version;
}

/** A range is a list of alternatives (||); each alternative is a list of comparators that must all hold. */
export interface Range {
  raw: string;
  sets: Comparator[][];
}

export class SemverError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SemverError";
  }
}

const VERSION_RE =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function parseVersion(text: string): Version {
  const raw = text.trim();
  const m = VERSION_RE.exec(raw);
  if (!m) throw new SemverError(`not a version: "${text}"`);
  const prerelease = m[4] ? m[4].split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : [];
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), prerelease, raw };
}

export function isVersion(text: string): boolean {
  return VERSION_RE.test(text.trim());
}

export function formatVersion(v: Pick<Version, "major" | "minor" | "patch" | "prerelease">): string {
  const base = `${v.major}.${v.minor}.${v.patch}`;
  return v.prerelease.length ? `${base}-${v.prerelease.join(".")}` : base;
}

/** Negative when a < b, 0 when equal, positive when a > b. Build metadata is ignored. */
export function compareVersions(a: Version | string, b: Version | string): number {
  const x = typeof a === "string" ? parseVersion(a) : a;
  const y = typeof b === "string" ? parseVersion(b) : b;
  if (x.major !== y.major) return x.major - y.major;
  if (x.minor !== y.minor) return x.minor - y.minor;
  if (x.patch !== y.patch) return x.patch - y.patch;
  return comparePrerelease(x.prerelease, y.prerelease);
}

function comparePrerelease(a: (string | number)[], b: (string | number)[]): number {
  // A version without a prerelease is greater than the same version with one.
  if (!a.length && !b.length) return 0;
  if (!a.length) return 1;
  if (!b.length) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const p = a[i];
    const q = b[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    if (typeof p === "number" && typeof q === "number") return p - q;
    // Numeric parts sort before text parts.
    if (typeof p === "number") return -1;
    if (typeof q === "number") return 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

// A partial version as written inside a range: "1", "1.2", "1.x", "1.2.*", "*".
interface Partial {
  major: number | null;
  minor: number | null;
  patch: number | null;
  prerelease: (string | number)[];
}

const PARTIAL_RE =
  /^v?(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*])(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?)?)?(?:\+[0-9A-Za-z.-]+)?$/;

function parsePartial(text: string, range: string): Partial {
  if (text === "" || text === "*" || text === "x" || text === "X") {
    return { major: null, minor: null, patch: null, prerelease: [] };
  }
  const m = PARTIAL_RE.exec(text);
  if (!m) throw new SemverError(`bad version "${text}" in range "${range}"`);
  const num = (s: string | undefined): number | null =>
    s === undefined || s === "x" || s === "X" || s === "*" ? null : Number(s);
  const major = num(m[1]);
  let minor = num(m[2]);
  let patch = num(m[3]);
  // Once a part is a wildcard, the parts after it are too ("1.x.3" means "1.x").
  if (major === null) minor = null;
  if (minor === null) patch = null;
  const prerelease = m[4] ? m[4].split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : [];
  return { major, minor, patch, prerelease };
}

function v(major: number, minor: number, patch: number, prerelease: (string | number)[] = []): Version {
  const version = { major, minor, patch, prerelease, raw: "" };
  version.raw = formatVersion(version);
  return version;
}

function cmp(op: Operator, version: Version): Comparator {
  return { op, version };
}

/** The comparators for a single term such as "^1.2.0", ">=2", "1.x" or "3.1.4". */
function expandTerm(term: string, range: string): Comparator[] {
  const m = /^(\^|~>?|>=|<=|>|<|=)?\s*(.*)$/.exec(term);
  const op = m?.[1] ?? "";
  const p = parsePartial(m?.[2] ?? "", range);
  const pre = p.prerelease;

  if (op === "^") {
    if (p.major === null) return [];
    const lower = v(p.major, p.minor ?? 0, p.patch ?? 0, pre);
    let upper: Version;
    if (p.major > 0 || p.minor === null) upper = v(p.major + 1, 0, 0);
    else if (p.minor > 0 || p.patch === null) upper = v(0, p.minor + 1, 0);
    else upper = v(0, 0, p.patch + 1);
    return [cmp(">=", lower), cmp("<", upper)];
  }

  if (op === "~" || op === "~>") {
    if (p.major === null) return [];
    const lower = v(p.major, p.minor ?? 0, p.patch ?? 0, pre);
    const upper = p.minor === null ? v(p.major + 1, 0, 0) : v(p.major, p.minor + 1, 0);
    return [cmp(">=", lower), cmp("<", upper)];
  }

  if (op === "" || op === "=") {
    if (p.major === null) return [];
    if (p.minor === null) return [cmp(">=", v(p.major, 0, 0)), cmp("<", v(p.major + 1, 0, 0))];
    if (p.patch === null) {
      return [cmp(">=", v(p.major, p.minor, 0)), cmp("<", v(p.major, p.minor + 1, 0))];
    }
    return [cmp("=", v(p.major, p.minor, p.patch, pre))];
  }

  // >, >=, <, <= with a partial version: fill the missing parts the way npm does.
  if (p.major === null) {
    // ">=*" matches anything, "<*" and ">*" match nothing.
    return op === ">=" || op === "<=" ? [] : [cmp("<", v(0, 0, 0, [0]))];
  }
  if (op === ">") {
    if (p.minor === null) return [cmp(">=", v(p.major + 1, 0, 0))];
    if (p.patch === null) return [cmp(">=", v(p.major, p.minor + 1, 0))];
    return [cmp(">", v(p.major, p.minor, p.patch, pre))];
  }
  if (op === "<=") {
    if (p.minor === null) return [cmp("<", v(p.major + 1, 0, 0))];
    if (p.patch === null) return [cmp("<", v(p.major, p.minor + 1, 0))];
    return [cmp("<=", v(p.major, p.minor, p.patch, pre))];
  }
  // ">=" and "<" only need the missing parts set to 0.
  return [cmp(op as Operator, v(p.major, p.minor ?? 0, p.patch ?? 0, pre))];
}

/** "1.2 - 2.3.4" means ">=1.2.0 <=2.3.4"; a partial upper end is exclusive of the next step. */
function expandHyphen(from: string, to: string, range: string): Comparator[] {
  const lower = expandTerm(`>=${from}`, range);
  const p = parsePartial(to, range);
  if (p.major === null) return lower;
  const upper = p.minor === null || p.patch === null ? expandTerm(`<=${to}`, range) : [cmp("<=", v(p.major, p.minor, p.patch, p.prerelease))];
  return [...lower, ...upper];
}

export function parseRange(text: string): Range {
  const raw = text.trim();
  if (/^(workspace|npm|file|link|git\+?\w*|https?):/.test(raw)) {
    throw new SemverError(`range "${text}" uses a protocol ripplemap doesn't read yet`);
  }
  const sets = raw.split("||").map((alt) => {
    const part = alt.trim();
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(part);
    if (hyphen) return expandHyphen(hyphen[1]!, hyphen[2]!, raw);
    // Join an operator to its version ("> = 1.2" is not allowed, "> 1.2" is).
    const terms = part.replace(/(\^|~>?|>=|<=|>|<|=)\s+/g, "$1").split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];
    return terms.flatMap((t) => expandTerm(t, raw));
  });
  return { raw, sets };
}

export function isValidRange(text: string): boolean {
  try {
    parseRange(text);
    return true;
  } catch {
    return false;
  }
}

function test(c: Comparator, version: Version): boolean {
  const d = compareVersions(version, c.version);
  switch (c.op) {
    case "<":
      return d < 0;
    case "<=":
      return d <= 0;
    case ">":
      return d > 0;
    case ">=":
      return d >= 0;
    case "=":
      return d === 0;
  }
}

/** True when the version is inside the range. Throws SemverError on a bad version or range. */
export function satisfies(version: Version | string, range: Range | string): boolean {
  const ver = typeof version === "string" ? parseVersion(version) : version;
  const r = typeof range === "string" ? parseRange(range) : range;
  return r.sets.some((set) => set.every((c) => test(c, ver)));
}

