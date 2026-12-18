// Writes the made-up workspace to a folder.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildWorkspace, type GenerateOptions, type WorkspaceSpec } from "./model.js";
import { workspaceFiles } from "./source.js";

export interface WriteResult {
  root: string;
  workspace: WorkspaceSpec;
  files: number;
  /** sha256 over every path and its content, in order. Same seed, same hash. */
  hash: string;
}

export function hashFiles(files: Map<string, string>): string {
  const h = createHash("sha256");
  for (const path of [...files.keys()].sort()) {
    h.update(path).update("\0").update(files.get(path)!).update("\0");
  }
  return h.digest("hex");
}

/**
 * Generates the workspace into `root`. A folder that isn't empty is only replaced when
 * it holds an earlier generated workspace (it has ripplemap.json) or `force` is set.
 */
export function writeWorkspace(root: string, options: GenerateOptions & { force?: boolean } = {}): WriteResult {
  if (existsSync(root) && readdirSync(root).length > 0) {
    const generatedBefore = existsSync(join(root, "ripplemap.json"));
    if (!generatedBefore && !options.force) {
      throw new Error(`${root} is not empty and wasn't made by ripplemap; pass --force to replace it`);
    }
    rmSync(root, { recursive: true, force: true });
  }
  const workspace = buildWorkspace(options);
  const files = workspaceFiles(workspace);
  for (const [path, content] of files) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return { root, workspace, files: files.size, hash: hashFiles(files) };
}
