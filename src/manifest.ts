// Finds and reads every package.json under a workspace folder.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { isVersion } from "./semver.js";

export const DEP_TYPES = ["dependencies", "peerDependencies", "devDependencies"] as const;
export type DepType = (typeof DEP_TYPES)[number];

export interface PackageManifest {
  name: string;
  version: string;
  private: boolean;
  /** Folder of the package.json, relative to the workspace root, with forward slashes. */
  dir: string;
  dependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  devDependencies: Record<string, string>;
}

export class ManifestError extends Error {
  constructor(
    message: string,
    readonly file: string,
  ) {
    super(`${file}: ${message}`);
    this.name = "ManifestError";
  }
}

/** Folders never searched for packages. */
const SKIP = new Set(["node_modules", "dist", "build", "coverage"]);

/** Paths of package.json files under root, sorted, skipping build folders and hidden ones. */
export function findManifests(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name) && !entry.name.startsWith(".")) walk(join(dir, entry.name));
      } else if (entry.name === "package.json") {
        found.push(join(dir, entry.name));
      }
    }
  };
  if (!statSync(root).isDirectory()) throw new Error(`${root} is not a folder`);
  walk(root);
  return found;
}

function depRecord(value: unknown, field: string, file: string): Record<string, string> {
  if (value === undefined) return {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ManifestError(`"${field}" must be an object`, file);
  }
  const out: Record<string, string> = {};
  for (const [name, range] of Object.entries(value)) {
    if (typeof range !== "string") throw new ManifestError(`"${field}.${name}" must be a string`, file);
    out[name] = range;
  }
  return out;
}

export function parseManifest(text: string, file: string, dir: string): PackageManifest {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new ManifestError(`not valid JSON (${(err as Error).message})`, file);
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new ManifestError("must hold a JSON object", file);
  }
  const obj = data as Record<string, unknown>;
  if (typeof obj.name !== "string" || obj.name === "") throw new ManifestError(`"name" is missing`, file);
  if (typeof obj.version !== "string") throw new ManifestError(`"version" is missing`, file);
  if (!isVersion(obj.version)) throw new ManifestError(`"version" is not a version: "${obj.version}"`, file);
  return {
    name: obj.name,
    version: obj.version,
    private: obj.private === true,
    dir,
    dependencies: depRecord(obj.dependencies, "dependencies", file),
    peerDependencies: depRecord(obj.peerDependencies, "peerDependencies", file),
    devDependencies: depRecord(obj.devDependencies, "devDependencies", file),
  };
}

/**
 * Reads every package in the workspace. The root package.json is skipped when it only
 * lists workspaces (it is the workspace, not a package).
 */
export function readWorkspace(root: string): PackageManifest[] {
  const manifests: PackageManifest[] = [];
  for (const file of findManifests(root)) {
    const dir = relative(root, file).split(sep).slice(0, -1).join("/") || ".";
    const text = readFileSync(file, "utf8");
    if (dir === "." && listsWorkspaces(text)) continue;
    manifests.push(parseManifest(text, relative(root, file) || file, dir));
  }
  return manifests;
}

function listsWorkspaces(text: string): boolean {
  try {
    const data: unknown = JSON.parse(text);
    return typeof data === "object" && data !== null && "workspaces" in data;
  } catch {
    return false; // parseManifest reports the bad JSON with the file name.
  }
}
