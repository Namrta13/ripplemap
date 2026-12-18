// Turns one package spec into its package.json and its small TypeScript source.
// The source really uses what it imports (calls functions, fills in interfaces with
// their required fields, reads constants), so the whole workspace type checks and a
// later change to a library has real code to break.

import type { DepSpec, ExportSpec, PackageSpec, WorkspaceSpec } from "./model.js";
import { pascal } from "./names.js";

export interface Manifest {
  name: string;
  version: string;
  private?: boolean;
  description: string;
  type: "module";
  main?: string;
  types?: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

function depMap(deps: DepSpec[], type: DepSpec["type"]): Record<string, string> | undefined {
  const picked = deps.filter((d) => d.type === type).sort((a, b) => a.name.localeCompare(b.name));
  if (!picked.length) return undefined;
  return Object.fromEntries(picked.map((d) => [d.name, d.range]));
}

export function manifestFor(pkg: PackageSpec): Manifest {
  const describe: Record<PackageSpec["tier"], string> = {
    core: "Made-up base library",
    ui: "Made-up shared UI piece",
    wrapper: `Made-up ${pkg.area} wrapper`,
    app: `Made-up ${pkg.area} app`,
  };
  const manifest: Manifest = {
    name: pkg.name,
    version: pkg.version,
    ...(pkg.private ? { private: true } : {}),
    description: describe[pkg.tier],
    type: "module",
    ...(pkg.private ? {} : { main: "src/index.ts", types: "src/index.ts" }),
  };
  const deps = depMap(pkg.deps, "dependencies");
  const peers = depMap(pkg.deps, "peerDependencies");
  const devs = depMap(pkg.deps, "devDependencies");
  if (deps) manifest.dependencies = deps;
  if (peers) manifest.peerDependencies = peers;
  if (devs) manifest.devDependencies = devs;
  return manifest;
}

function camel(name: string): string {
  return name[0]!.toLowerCase() + name.slice(1);
}

/** The import lines and the statements that use each imported name. */
function usage(pkg: PackageSpec, byName: Map<string, PackageSpec>): { imports: string[]; lines: string[] } {
  const imports: string[] = [];
  const lines: string[] = [];
  const used = pkg.deps.filter((d) => !d.external && d.uses.length).sort((a, b) => a.name.localeCompare(b.name));
  for (const dep of used) {
    const target = byName.get(dep.name);
    if (!target) throw new Error(`${pkg.name} uses ${dep.name}, which is not in the workspace`);
    const exports = new Map(target.exports.map((e) => [e.name, e]));
    const names: string[] = [];
    for (const name of dep.uses) {
      const exp = exports.get(name);
      if (!exp) throw new Error(`${pkg.name} imports ${name}, which ${dep.name} doesn't export`);
      names.push(exp.kind === "interface" ? `type ${name}` : name);
      lines.push(...useOf(exp, pkg.short));
    }
    imports.push(`import { ${names.join(", ")} } from "${dep.name}";`);
  }
  return { imports, lines };
}

function useOf(exp: ExportSpec, owner: string): string[] {
  switch (exp.kind) {
    case "function":
      return [`out.push(${exp.name}(input));`];
    case "const":
      return [`out.push(${exp.name});`];
    case "interface": {
      const local = camel(exp.name);
      const fields = exp.fields.filter((f) => !f.optional).map((f) => `${f.name}: ${f.name === "label" ? JSON.stringify(owner) : f.sample}`);
      return [`const ${local}: ${exp.name} = { ${fields.join(", ")} };`, `out.push(${local}.label);`];
    }
  }
}

function header(pkg: PackageSpec, seed: number): string {
  return `// ${pkg.name} ${pkg.version}\n// Made-up package from the ripplemap generator (seed ${seed}). Not a real library.\n`;
}

export function librarySource(pkg: PackageSpec, byName: Map<string, PackageSpec>, seed: number): string {
  const { imports, lines } = usage(pkg, byName);
  const parts: string[] = [header(pkg, seed)];
  if (imports.length) parts.push(imports.join("\n") + "\n");

  for (const exp of pkg.exports) {
    if (exp.kind === "interface") {
      const fields = exp.fields.map((f) => `  ${f.name}${f.optional ? "?" : ""}: ${f.type};`);
      parts.push(`export interface ${exp.name} {\n${fields.join("\n")}\n}\n`);
    } else if (exp.kind === "const") {
      parts.push(`export const ${exp.name} = ${JSON.stringify(exp.value)};\n`);
    }
  }

  const functions = pkg.exports.filter((e) => e.kind === "function");
  functions.forEach((fn, i) => {
    const params = fn.optionsType ? `input: string, options?: ${fn.optionsType}` : "input: string";
    if (i === 0) {
      // The first function does the real work and holds every use of the dependencies.
      const start = fn.optionsType ? `[input, options?.label ?? ${JSON.stringify(pkg.short)}]` : `[input]`;
      const body = [`const out: string[] = ${start};`, ...lines, `return out.join(" ");`];
      parts.push(`export function ${fn.name}(${params}): string {\n${body.map((l) => `  ${l}`).join("\n")}\n}\n`);
    } else {
      parts.push(`export function ${fn.name}(${params}): string {\n  return ${functions[0]!.name}(input.trim());\n}\n`);
    }
  });
  return parts.join("\n");
}

export function appSource(pkg: PackageSpec, byName: Map<string, PackageSpec>, seed: number): string {
  const { imports, lines } = usage(pkg, byName);
  const parts: string[] = [header(pkg, seed)];
  if (imports.length) parts.push(imports.join("\n") + "\n");
  const body = [`const input = ${JSON.stringify(pkg.short)};`, `const out: string[] = [];`, ...lines, `return out;`];
  parts.push(`/** Builds the ${pascal(pkg.short)} start screen as lines of text. */`);
  parts.push(`export function start(): string[] {\n${body.map((l) => `  ${l}`).join("\n")}\n}\n`);
  return parts.join("\n");
}

/** Every file of the workspace, by path relative to its root, in a fixed order. */
export function workspaceFiles(ws: WorkspaceSpec): Map<string, string> {
  const byName = new Map(ws.packages.map((p) => [p.name, p]));
  const files = new Map<string, string>();
  const json = (value: unknown): string => JSON.stringify(value, null, 2) + "\n";

  files.set("package.json", json({ name: "quillmoor-frontends", private: true, workspaces: ["libs/*", "apps/*"] }));
  files.set(
    "tsconfig.json",
    json({
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        baseUrl: ".",
        paths: { "@quillmoor/*": ["libs/*/src/index.ts"] },
      },
      include: ["libs/*/src", "apps/*/src"],
    }),
  );
  files.set(
    "ripplemap.json",
    json({ generator: "ripplemap", seed: ws.seed, size: ws.size, note: "Every package here is made up." }),
  );

  for (const pkg of ws.packages) {
    files.set(`${pkg.dir}/package.json`, json(manifestFor(pkg)));
    if (pkg.tier === "app") files.set(`${pkg.dir}/src/main.ts`, appSource(pkg, byName, ws.seed));
    else files.set(`${pkg.dir}/src/index.ts`, librarySource(pkg, byName, ws.seed));
  }
  return files;
}
