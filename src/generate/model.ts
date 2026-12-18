// Builds the made-up workspace as plain data: packages, versions, exports, dependencies
// and which exports each package imports from each dependency. Nothing touches the disk
// here; write.ts turns the result into folders.
//
// Four tiers, each leaning only on tiers above it (and on earlier packages of its own
// tier), so the graph has no cycles:
//
//   core     base libraries (tokens, dates, http ...)
//   ui       shared UI pieces (ui-button, ui-table ...), peer of react
//   wrapper  an area's take on a UI piece (orders-table wraps ui-table)
//   app      private apps (orders-admin, ferry-planner ...)

import { Random } from "../random.js";
import {
  APP_PAGES, AREAS, CONST_SUFFIXES, CORE_NAMES, EXTERNALS, FUNCTION_VERBS, INTERFACE_SUFFIXES,
  OPTIONAL_FIELDS, SCOPE, UI_NAMES, pascal, upperSnake,
} from "./names.js";

export type Tier = "core" | "ui" | "wrapper" | "app";
export type DepType = "dependencies" | "peerDependencies" | "devDependencies";

export interface FieldSpec {
  name: string;
  type: string;
  optional: boolean;
  /** A literal of the right type, used when a consumer fills the field in. */
  sample: string;
}

export type ExportSpec =
  | { kind: "function"; name: string; optionsType: string | null }
  | { kind: "interface"; name: string; fields: FieldSpec[] }
  | { kind: "const"; name: string; value: string };

export interface DepSpec {
  name: string;
  range: string;
  type: DepType;
  external: boolean;
  /** Names imported from this dependency in the package's source. */
  uses: string[];
}

export interface PackageSpec {
  name: string;
  /** The folder name: the name without the scope. */
  short: string;
  tier: Tier;
  version: string;
  /** Folder relative to the workspace root: libs/<short> or apps/<short>. */
  dir: string;
  private: boolean;
  area: string | null;
  exports: ExportSpec[];
  deps: DepSpec[];
}

export interface WorkspaceSpec {
  seed: number;
  size: number;
  packages: PackageSpec[];
}

export interface GenerateOptions {
  seed?: number;
  /** How many packages and apps in all. At least 4. */
  size?: number;
}

export const DEFAULT_SEED = 13;
export const DEFAULT_SIZE = 200;

/** How many packages each tier gets: about 8% core, 17% ui, 25% wrappers, the rest apps. */
export function tierCounts(size: number): Record<Tier, number> {
  if (!Number.isInteger(size) || size < 4) throw new Error(`size must be a whole number of at least 4, got ${size}`);
  const core = Math.max(1, Math.round(size * 0.08));
  const ui = Math.max(1, Math.round(size * 0.17));
  const wrapper = Math.max(1, Math.round(size * 0.25));
  const app = size - core - ui - wrapper;
  if (app < 1) throw new Error(`size ${size} leaves no room for apps`);
  return { core, ui, wrapper, app };
}

/** Takes `count` names from the candidates in a random order, adding -2, -3 ... if it runs out. */
function uniqueNames(rng: Random, candidates: readonly string[], count: number): string[] {
  const shuffled = rng.shuffle([...candidates]);
  const out: string[] = [];
  for (let round = 1; out.length < count; round++) {
    for (const c of shuffled) {
      if (out.length >= count) break;
      out.push(round === 1 ? c : `${c}-${round}`);
    }
  }
  return out;
}

function randomVersion(rng: Random, tier: Tier): string {
  const majors: Record<Tier, [number, number]> = { core: [2, 6], ui: [1, 4], wrapper: [0, 3], app: [0, 2] };
  const [lo, hi] = majors[tier];
  return `${rng.int(lo, hi)}.${rng.int(0, 12)}.${rng.int(0, 9)}`;
}

/**
 * A range a consumer might write for a dependency at `version`. Most are met by the
 * current version; "stale" ones point at an older major (or 0.x minor) and are not.
 */
export function rangeFor(rng: Random, version: string): string {
  const [M, m, p] = version.split(".").map(Number) as [number, number, number];
  const style = rng.weighted({ caret: 55, tilde: 15, exact: 8, x: 7, bounded: 5, stale: 10 });
  switch (style) {
    case "caret":
      return M === 0 ? `^0.${m}.0` : `^${M}.${rng.int(0, m)}.0`;
    case "tilde":
      return `~${M}.${m}.0`;
    case "exact":
      return `${M}.${m}.${p}`;
    case "x":
      return M === 0 ? `0.${m}.x` : `${M}.x`;
    case "bounded":
      return `>=${M}.0.0 <${M + 1}.0.0`;
    case "stale":
      if (M >= 1) return `^${M - 1}.${rng.int(0, 9)}.0`;
      if (m >= 1) return `^0.${m - 1}.0`;
      return `^${M}.${m}.0`;
  }
}

function makeExports(rng: Random, short: string): ExportSpec[] {
  const base = pascal(short);
  const exports: ExportSpec[] = [];

  const interfaces = rng.sample(INTERFACE_SUFFIXES, rng.int(1, 2)).map((suffix): ExportSpec => {
    const fields: FieldSpec[] = [
      { name: "id", type: "string", optional: false, sample: "input" },
      { name: "label", type: "string", optional: false, sample: JSON.stringify(short) },
    ];
    if (rng.chance(0.3)) fields.push({ name: "count", type: "number", optional: false, sample: "1" });
    for (const name of rng.sample(OPTIONAL_FIELDS, rng.int(0, 2))) {
      const type = name === "size" || name === "order" ? "number" : name === "tone" ? '"plain" | "bold"' : "string";
      fields.push({ name, type, optional: true, sample: type === "number" ? "2" : type === "string" ? '"x"' : '"plain"' });
    }
    return { kind: "interface", name: `${base}${suffix}`, fields };
  });

  const verbs = rng.sample(FUNCTION_VERBS, rng.int(1, 3));
  verbs.forEach((verb, i) => {
    // The first function takes the first interface as its options.
    const optionsType = i === 0 && interfaces[0] ? interfaces[0].name : null;
    exports.push({ kind: "function", name: `${verb}${base}`, optionsType });
  });
  exports.push(...interfaces);
  for (const suffix of rng.sample(CONST_SUFFIXES, rng.int(0, 2))) {
    exports.push({ kind: "const", name: `${upperSnake(short)}_${suffix}`, value: `${short}:${suffix.toLowerCase()}` });
  }
  return exports;
}

function internalDep(rng: Random, target: PackageSpec, type: DepType): DepSpec {
  const uses =
    type === "devDependencies"
      ? []
      : rng.sample(target.exports.map((e) => e.name), rng.int(1, Math.min(3, target.exports.length)));
  return { name: target.name, range: rangeFor(rng, target.version), type, external: false, uses: uses.sort() };
}

function externalDep(name: keyof typeof EXTERNALS, type: DepType): DepSpec {
  return { name, range: EXTERNALS[name], type, external: true, uses: [] };
}

function addDep(pkg: PackageSpec, dep: DepSpec): void {
  if (pkg.deps.some((d) => d.name === dep.name)) return;
  pkg.deps.push(dep);
}

export function buildWorkspace(options: GenerateOptions = {}): WorkspaceSpec {
  const seed = options.seed ?? DEFAULT_SEED;
  const size = options.size ?? DEFAULT_SIZE;
  const counts = tierCounts(size);
  const rng = new Random(seed);

  const lib = (short: string, tier: Tier, area: string | null): PackageSpec => ({
    name: `${SCOPE}/${short}`,
    short,
    tier,
    version: randomVersion(rng, tier),
    dir: `libs/${short}`,
    private: false,
    area,
    exports: makeExports(rng, short),
    deps: [],
  });

  // Names first, so every later pick is against a known set.
  const core = uniqueNames(rng, CORE_NAMES, counts.core).map((n) => lib(n, "core", null));
  const uiNouns = uniqueNames(rng, UI_NAMES, counts.ui);
  const ui = uiNouns.map((n) => lib(`ui-${n}`, "ui", null));
  const wrapperPairs = uniqueNames(
    rng,
    AREAS.flatMap((a) => uiNouns.map((n) => `${a}|${n}`)),
    counts.wrapper,
  );
  const wrappers = wrapperPairs.map((pair) => {
    const [area, rest] = pair.split("|") as [string, string];
    // When names run out, uniqueNames adds -2, -3 ... to the pair; find the ui noun under it.
    let noun = rest;
    while (!uiNouns.includes(noun) && /-\d+$/.test(noun)) noun = noun.replace(/-\d+$/, "");
    return { spec: lib(`${area}-${rest}`, "wrapper", area), noun };
  });
  const apps = uniqueNames(rng, AREAS.flatMap((a) => APP_PAGES.map((p) => `${a}-${p}`)), counts.app).map(
    (short): PackageSpec => ({
      name: short,
      short,
      tier: "app",
      version: randomVersion(rng, "app"),
      dir: `apps/${short}`,
      private: true,
      area: short.split("-")[0]!,
      exports: [],
      deps: [],
    }),
  );

  // core: a few earlier core libraries.
  core.forEach((pkg, i) => {
    for (const target of rng.sample(core.slice(0, i), rng.int(0, 2))) addDep(pkg, internalDep(rng, target, "dependencies"));
  });

  // ui: core libraries, sometimes an earlier ui piece, always react as a peer.
  ui.forEach((pkg, i) => {
    for (const target of rng.sample(core, rng.int(1, 3))) addDep(pkg, internalDep(rng, target, "dependencies"));
    if (i > 0 && rng.chance(0.3)) addDep(pkg, internalDep(rng, rng.pick(ui.slice(0, i)), "dependencies"));
    addDep(pkg, externalDep("react", "peerDependencies"));
  });

  // wrappers: the ui piece they wrap (as a peer 40% of the time), core, maybe an earlier wrapper.
  const uiByNoun = new Map(uiNouns.map((n, i) => [n, ui[i]!]));
  wrappers.forEach(({ spec, noun }, i) => {
    const wrapped = uiByNoun.get(noun)!;
    addDep(spec, internalDep(rng, wrapped, rng.chance(0.4) ? "peerDependencies" : "dependencies"));
    for (const target of rng.sample(core, rng.int(1, 2))) addDep(spec, internalDep(rng, target, "dependencies"));
    const earlier = wrappers.slice(0, i).map((w) => w.spec);
    const sameArea = earlier.filter((w) => w.area === spec.area);
    if (earlier.length && rng.chance(0.35)) {
      addDep(spec, internalDep(rng, rng.pick(sameArea.length ? sameArea : earlier), "dependencies"));
    }
    if (rng.chance(0.3)) addDep(spec, externalDep("rxjs", "dependencies"));
  });

  // apps: wrappers from their own area and a few others, then ui and core. A wrapper's
  // peer usually gets added; sometimes it's forgotten, as in real workspaces.
  const wrapperSpecs = wrappers.map((w) => w.spec);
  for (const app of apps) {
    const own = wrapperSpecs.filter((w) => w.area === app.area && rng.chance(0.7));
    const others = rng.sample(wrapperSpecs.filter((w) => w.area !== app.area), rng.int(1, 3));
    for (const target of [...own, ...others]) {
      addDep(app, internalDep(rng, target, "dependencies"));
      for (const peer of target.deps.filter((d) => d.type === "peerDependencies" && !d.external)) {
        if (rng.chance(0.9)) addDep(app, internalDep(rng, ui.find((u) => u.name === peer.name)!, "dependencies"));
      }
    }
    for (const target of rng.sample(ui, rng.int(1, 3))) addDep(app, internalDep(rng, target, "dependencies"));
    for (const target of rng.sample(core, rng.int(1, 3))) addDep(app, internalDep(rng, target, "dependencies"));
    addDep(app, externalDep("react", "dependencies"));
    if (rng.chance(0.3)) addDep(app, internalDep(rng, rng.pick(core), "devDependencies"));
  }

  return { seed, size, packages: [...core, ...ui, ...wrapperSpecs, ...apps] };
}
