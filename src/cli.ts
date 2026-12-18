#!/usr/bin/env node
// ripplemap command line.
//
//   ripplemap generate [--seed 13] [--size 200] [--out workspace] [--force]
//   ripplemap who-depends <package> [--dir workspace] [--prod] [--limit 20] [--json]
//   ripplemap graph stats [--dir workspace] [--top 10] [--json]
//   ripplemap range <version> <range>

import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { formatStats, formatWhoDepends } from "./format.js";
import { DEFAULT_SEED, DEFAULT_SIZE } from "./generate/model.js";
import { writeWorkspace } from "./generate/write.js";
import { loadGraph } from "./graph.js";
import { suggestNames, whoDepends } from "./query.js";
import { parseRange, parseVersion, satisfies } from "./semver.js";
import { graphStats } from "./stats.js";

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
}

const USAGE = `ripplemap: which apps a shared-library change reaches

Usage:
  ripplemap generate [--seed ${DEFAULT_SEED}] [--size ${DEFAULT_SIZE}] [--out workspace] [--force]
      Make the made-up workspace. The same seed always gives the same files.
  ripplemap who-depends <package> [--dir workspace] [--prod] [--limit 20] [--json]
      Who depends on a package, directly and through other packages.
      --prod leaves out devDependencies.
  ripplemap graph stats [--dir workspace] [--top 10] [--json]
      Counts, the longest chain, cycles and the most depended-on libraries.
  ripplemap range <version> <range>
      Whether a version is inside a range (plain semver).
`;

function whole(value: string | undefined, flag: string, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new UsageError(`${flag} needs a whole number, got "${value}"`);
  return n;
}

class UsageError extends Error {}

/** Runs one command. Returns the exit code: 0 done, 1 failed, 2 wrong usage. */
export function run(argv: string[], io: Io): number {
  try {
    return runCommand(argv, io);
  } catch (err) {
    if (err instanceof UsageError) {
      io.err(`${err.message}\n\n${USAGE}`);
      return 2;
    }
    io.err(`${(err as Error).message}\n`);
    return 1;
  }
}

function runCommand(argv: string[], io: Io): number {
  const [command, ...rest] = argv;
  if (!command || command === "help" || command === "--help" || command === "-h") {
    io.out(USAGE);
    return command ? 0 : 2;
  }

  if (command === "generate") {
    const { values } = parseArgs({
      args: rest,
      options: { seed: { type: "string" }, size: { type: "string" }, out: { type: "string" }, force: { type: "boolean" } },
      strict: true,
    });
    const out = resolve(values.out ?? "workspace");
    const result = writeWorkspace(out, {
      seed: whole(values.seed, "--seed", DEFAULT_SEED),
      size: whole(values.size, "--size", DEFAULT_SIZE),
      force: values.force ?? false,
    });
    io.out(`Wrote ${result.workspace.packages.length} packages (${result.files} files) to ${out}\nseed ${result.workspace.seed}, hash ${result.hash.slice(0, 16)}\n`);
    return 0;
  }

  if (command === "who-depends") {
    const { values, positionals } = parseArgs({
      args: rest,
      options: { dir: { type: "string" }, prod: { type: "boolean" }, limit: { type: "string" }, json: { type: "boolean" } },
      allowPositionals: true,
      strict: true,
    });
    const name = positionals[0];
    if (!name || positionals.length > 1) throw new UsageError("who-depends needs one package name");
    const graph = loadGraph(resolve(values.dir ?? "workspace"));
    if (!graph.has(name)) {
      const close = suggestNames(graph, name);
      io.err(`No package named "${name}" in the workspace.${close.length ? ` Did you mean: ${close.join(", ")}?` : ""}\n`);
      return 1;
    }
    const result = whoDepends(graph, name, values.prod ? { types: ["dependencies", "peerDependencies"] } : {});
    if (values.json) {
      io.out(JSON.stringify(result, null, 2) + "\n");
    } else {
      const limit = whole(values.limit, "--limit", 20);
      io.out(formatWhoDepends(result, { limit: limit === 0 ? undefined : limit }));
    }
    return 0;
  }

  if (command === "graph") {
    const [sub, ...args] = rest;
    if (sub !== "stats") throw new UsageError(`unknown graph command "${sub ?? ""}"`);
    const { values } = parseArgs({
      args,
      options: { dir: { type: "string" }, top: { type: "string" }, json: { type: "boolean" } },
      strict: true,
    });
    const stats = graphStats(loadGraph(resolve(values.dir ?? "workspace")), whole(values.top, "--top", 10));
    io.out(values.json ? JSON.stringify(stats, null, 2) + "\n" : formatStats(stats));
    return 0;
  }

  if (command === "range") {
    if (rest.length !== 2) throw new UsageError("range needs a version and a range");
    const [version, range] = rest as [string, string];
    const ok = satisfies(parseVersion(version), parseRange(range));
    io.out(`${version} ${ok ? "is" : "is not"} inside "${range}"\n`);
    return ok ? 0 : 1;
  }

  throw new UsageError(`unknown command "${command}"`);
}

// Run when called as a program, not when imported by the tests.
const isMain = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  process.exitCode = run(process.argv.slice(2), {
    out: (t) => process.stdout.write(t),
    err: (t) => process.stderr.write(t),
  });
}
