# ripplemap

Shows which front-end apps a change to a shared library reaches. It's for teams with many apps
and many shared libraries (design system pieces, wrappers, base utilities) in one workspace, who
want to know, before they publish a library change, which apps will break, why and in what
order to upgrade them.

Started in December 2026.

## The problem

In a workspace with a hundred apps, a base library like `dates` is reached by almost every app,
through one chain or another. "Who depends on it" is easy and nearly useless: the answer is
"everyone". The useful questions are harder:

- Which of those apps really use the part that changed?
- Which of them will fail to build and on which line?
- In what order should the libraries in between be upgraded, so that every step still builds?

ripplemap is being built to answer those. Today it does the ground work: a made-up workspace to
test against, the dependency graph and plain version range checks.

## Done bar

On 30 planted library changes in the made-up workspace, ripplemap names every app that fails to
build with no false ones and its upgrade order builds cleanly at every step.

Today: none of this is measured yet. The workspace, the graph and the `who-depends` answer it
gives are in place.

## Run it

Needs Node 22 or later. Nothing else: no network, no database, no browser.

```bash
npm install
npm test
npm run generate          # writes the made-up workspace to workspace/
```

Who depends on a package, directly and through other packages:

```bash
npm run ripplemap -- who-depends @quillmoor/dates --limit 4
```

```
@quillmoor/dates 2.3.8 (library)

Direct dependents: 24
  @quillmoor/cache          ^1.6.0          dependencies     range not met by 2.3.8
  @quillmoor/hostel-button  ^2.1.0          dependencies     ok
  ...
  pantry-planner            ^2.3.0          devDependencies  ok

Through other packages: 140
  depth 2: 79, depth 3: 55, depth 4: 6
  @quillmoor/bakery-banner      depth 2  via @quillmoor/ui-banner
  ...
  ... and 136 more (--limit 0 shows all)

Apps reached: 100
```

Every app is reached, but only 14 list `dates` themselves and 13 import it in their code. The
rest reach it through wrappers, which may or may not pass the changed part on. Telling those
apart is the ripple engine's job (milestone 3).

A summary of the whole graph:

```bash
npm run ripplemap -- graph stats
```

```
Packages: 200 (100 libraries, 100 apps)
Dependency entries: 1254 (1177 dependencies, 55 peer, 22 dev)
Ranges against the local version: 982 ok, 122 not met, 0 not readable
Outside the workspace: react (134), rxjs (16)
Longest chain: 11 (aquarium-catalog > @quillmoor/market-drawer > ... > @quillmoor/events)
Cycles: none
...
```

Other commands and options:

| Command | What it does |
|---|---|
| `generate [--seed 13] [--size 200] [--out workspace] [--force]` | Makes the made-up workspace. Same seed, same files, byte for byte. |
| `who-depends <pkg> [--dir workspace] [--prod] [--limit 20] [--json]` | Direct and transitive dependents. `--prod` leaves out devDependencies. |
| `graph stats [--dir workspace] [--top 10] [--json]` | Counts, ranges not met, longest chain, cycles, most depended on. |
| `range <version> <range>` | Whether a version is inside a range. Exit code 0 yes, 1 no. |

`--dir` can point at any folder of `package.json` files, not only the generated one.

## What works now

**The made-up workspace** (`src/generate/`). A seeded generator writes 200 packages in four
tiers, each leaning only on the tiers above it:

| Tier | How many | Examples | Depends on |
|---|---|---|---|
| core | 16 | `@quillmoor/dates`, `@quillmoor/http` | earlier core libraries |
| ui | 34 | `@quillmoor/ui-table`, `@quillmoor/ui-tabs` | core, sometimes another ui piece; `react` as a peer |
| wrapper | 50 | `@quillmoor/orders-table` | the ui piece it wraps (as a peer 40% of the time), core, sometimes another wrapper |
| app | 100 | `ferry-planner`, `bakery-admin` | wrappers of its own area and a few others, ui, core |

Each package has a `package.json` and a small TypeScript file. Libraries export functions,
interfaces and constants; every package really uses what it imports (it calls the functions,
fills in the interfaces' required fields and reads the constants). The whole workspace type
checks with the `tsconfig.json` the generator writes next to it and a test proves it.

Version ranges are written the way people write them: mostly `^`, some `~`, exact pins, `2.x`,
`>=2.0.0 <3.0.0` and about one in ten "stale" ranges that point at an older major, so the local
version doesn't meet them. A few apps forget to add a wrapper's peer. `react` and `rxjs` are
named but not generated, as packages from outside the workspace.

Every name is made up from the word lists in `src/generate/names.ts`. The random source is a
small seeded generator (`src/random.ts`), never `Math.random()`.

**The graph** (`src/manifest.ts`, `src/graph.ts`). Reads every `package.json` under a folder
(skipping `node_modules`, build folders and a root that only lists workspaces), one node per
package and one edge per entry in `dependencies`, `peerDependencies` and `devDependencies`.
Private packages are apps; the rest are libraries. Each edge to a workspace package gets a
status: `ok`, `not-met` (the local version is outside the range), `bad-range` (the range can't
be read, like `workspace:*`) or `external`. A package defined twice is an error naming both
folders.

**Plain range checks** (`src/semver.ts`). Versions with prereleases and ranges with `^`, `~`,
`=`, `<`, `<=`, `>`, `>=`, x-ranges, hyphen ranges, spaces for "and" and `||` for "or".

**Queries** (`src/query.ts`, `src/stats.ts`). `who-depends` walks the graph backwards, breadth
first, so each dependent appears once with its shortest chain. Stats include strongly connected
components (Tarjan's algorithm, written without recursion) for cycles and the longest chain.

## What it doesn't do yet

Said plainly, so nobody reads more into the output than is there:

- The range check compares a range with **the one version in the workspace**. It doesn't pick
  versions, doesn't know what versions exist outside the workspace, doesn't check peers and
  doesn't apply npm's rule that only some ranges match prereleases.
- `who-depends` is about **declared** dependencies. A dependent that never imports the changed
  export is still listed.
- Nothing builds anything. Nothing compares two versions of a library.
- There is no web page.

Each of these is a milestone below.

## What's next

Planned milestones, in order:

1. **Graph and version solver.** Several published versions per library, a resolver that picks
   one version per package per app (or explains why it can't), peer dependencies and peer
   conflicts in full, npm's prerelease rule and a clear report when two ranges can't both be
   met.
2. **Breaking-change finder.** Compare the TypeScript types of two versions of a library and list
   what breaks: removed or renamed exports, a required field added to an interface, a parameter
   type narrowed, a union losing a member. Each finding names the export and why it breaks.
3. **Ripple engine.** For each breaking change, follow it through the graph and through each
   package's source: which apps really use the changed export (directly or through a wrapper that
   passes it on), which only depend on the library and are safe and which need retesting.
4. **Upgrade-order planner, proven by builds.** Work out an order to upgrade the libraries in
   between and the apps, then prove it: type check the workspace after every step and stop at the
   first step that fails. The done bar above is checked here, on 30 planted changes.
5. **Live map.** A local web page with the graph, the apps that break, the ones to retest and the
   upgrade order, updated as you try a change.

## Tests

`npm test` runs everything (about 2 seconds):

- `semver`: version parsing, ordering and about 40 range cases, plus ranges it refuses.
- `random`: same seed same numbers, ranges, sampling and weights.
- `generate`: tier sizes, unique names, imports that really exist, same seed same files (by
  hash), other seeds other files and a full type check of a generated workspace.
- `graph`, `query`, `stats`: the hand-written workspaces in `fixtures/small` (8 packages, every
  edge status, a `node_modules` folder that must be skipped) and `fixtures/cycle` (a loop of three
  and a package that names itself), plus a chain of 20,000 packages.
- `cli`: every command, `--json`, exit codes and wrong usage.

`npm run typecheck` checks the source and the tests. `npm run build` writes `dist/`.

## Licence

MIT. See `LICENSE`.
