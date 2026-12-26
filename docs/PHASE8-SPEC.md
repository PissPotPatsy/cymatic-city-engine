# Phase 8 — Master-engine integration: spec

Status: **calls approved by sleeves on 2026-12-04** (A, B, C and E as recommended; D: only a region's largest city is laid out by its note, so Resonance's is Oakhaven). 8a, 8b, 8c and 8e built and committed after sleeves saw the pictures (2026-12-04). 8d built 2026-12-25, waiting for sleeves to see the frames. Written 2026-12-04 against engine 1.7.9. sleeves asked on 2026-12-04 to
connect the city engine to *Echoes of the Shattered Octave* (the browser RPG,
`PissPotPatsy/echoes-of-the-shattered-octave`), its standalone HD-2D game *Resonance*
(`PissPotPatsy/echoes-of-the-shattered-octave-resonance`), and the Forge (`idtech3-nextgen-forge`, to be copied to
PissPotPatsy first). The numbers below were measured on 1.7.9 with the scripts in `docs/phase8-measurements/`.

ROADMAP brief: adapters in both directions and a shared profile schema, once the other engines are known. Each
adapter is a thin translator over one contract: a profile plus a year in; a layout, its networks and its events out.

## What is there today (measured)

**The Octave game already runs on this engine, by hand.**

- Phase 89 of the game (approved 14 Nov) laid out each realm's great city with `generateCity` at the realm's note:
  fundamental 48 Hz, seed 1, the `city` or `town` preset. Eight notes, 174 to 852 Hz, plus the Organum.
- Two of those cities are playable places: the Umbral Tiers of Sol-Luminary (528 Hz, `js/heights92_grid.js`,
  160 × 226 cells) and Null-Watch (852 Hz, `js/rift100_grid.js`, 372 × 133 cells). Each was cut from the plan by a
  Python script (`tools/maps/tiers92.py`, `wall100.py`) that rasterises streets and buildings into the game's cells.
  A cell is a step and a half; the game shrinks a city to about 500 steps across (17.7 m of plan per cell at 528 Hz).
- **The plans those scripts read are in no repository.** They were compact JSON files (`/tmp/cy_<realm>.json`:
  roads `[ax, az, bx, bz, w, kind]`, buildings `[x, z, w, d, h, floors, rot]`) made by a script that was never
  committed. `docs/phase8-measurements/octave-compact-plan.mjs` rebuilds that format.
- **Rebuilt on 1.7.9, the 528 Hz plan gives the shipped grid back to within 4 of 36,160 cells** (0.011 %). Small
  plan changes since 14 Nov account for those cells. So the game can be regenerated, but only by someone who knows
  the recipe.
- The game's mods are data only: one JSON file, dungeon maps up to 40 × 40 cells (`schemas/map.v1.json`), enemies,
  items, NPCs and quests, imported from the Options menu. **Its validator (`js/mods.js`, `MODS.validate`) runs in
  plain Node**, so this repo can test what it writes against the game's own rules.

**Resonance** builds its six zones by hand in code (`js/resonance/world2d.js`: `house(zone, x, baseY, w, opts)`,
`tree(…)`, lights and colliders, in canvas pixels). It has no map format and no tie to this engine yet.

**The Forge** is not on PissPotPatsy yet. Its "Opus 5.5 roadmap" starts with *places as data*, which is where a city
would enter. The glTF door (Phase 6) already imports into Godot's format family; the Godot import check is still to
run.

**Underworld under Sol-Luminary** (528 Hz, ley, catacombs and deeps on): 57.4 km of galleries with 47 entrances,
34.1 km of deep roads with 37 shafts. Galleries are 2 × 2.4 m.

## The shape of it

One new module, `src/adapters/`, pure and deterministic like the rest of `src/`, plus a `cymatic generate` format for
each output. The games keep **generated files plus the profile that made them**; they never run this engine at play
time. A check in each game regenerates from the profile and compares.

| Adapter | Out | What the game gets |
|---|---|---|
| `toOctaveGrid(layout, { window, cell, key })` | a grid in the game's own format (`w`, `h`, `key`, run-length rows) | a walkable city place, as the Tiers and Null-Watch are, without a Python script |
| `toOctaveMod(city, { entrances, cell })` | a `mod.v1` JSON file | the catacombs and deeps as dungeons you enter from the game's Mod dungeons menu, today, with no game code change |
| `toResonanceZone(layout, { window, scale })` | a zone plan: houses, trees, lamps, streets in canvas pixels | a Resonance zone laid out by a note; Resonance gains one function that builds a zone from it |
| `toForgePlace(layout, { centre, size, scale })` | a place file, data only | a Forge place its own loader builds (no glTF beside it: see 8d as built) |
| `places.json` (each game) | the realm → profile table, with the engine version | one source for every city the game uses |

Events out (the growth log, ward failures) and fields in (terrain from another engine as a heightmap, already
supported) need no new code in this phase. They are listed under Later.

### 8a. Octave grid (`toOctaveGrid`)

- Same rule as the two Python scripts: a window of the city in city radii, a cell size in steps, and a key that
  says what each class becomes (gulf, street, ring, broad way, house, rock …). The class of each cell comes from the
  **exact area** of streets and buildings in it, not from a resampled picture, so Node and the browser agree
  bit for bit.
- Output is the same JavaScript object the game already loads (`{ w, h, key, rows }`, run-length rows), and
  `cymatic generate <profile> --out place.octave-grid.js --window x0,x1,y0,y1 --cell 1.5 --key '.,=#Hr'`.
- **Proof:** on the Tiers' and Null-Watch's windows, the grid matches the shipped one within 0.5 % of cells (it
  cannot be exact: the Python cut thresholds a box-filtered picture). Same profile → same bytes in Node and Chromium.

### 8b. Octave mod (`toOctaveMod`)

- Each chosen catacomb entrance becomes a 40 × 40 dungeon around it: galleries are open floor, the rock is wall
  (`t_catacomb`), the entrance stair is `S`, the nearest other entrance inside the window is `X` (or, if none, a
  second stair the gallery leads to, so the map always has its one reachable exit). Deep-road shafts can add a
  second map per mod (`t_stone`, music `root`).
- Up to 3 maps per mod (the game's limit), 12 mods per player. The mod's text names come from the realm
  (`places.json`).
- Entities: lamps (`prop: lamp`) where galleries meet, a few `bones`, `tomb`, `grave`; no enemies unless asked
  (the game's own balance is the owner's).
- **Proof:** every mod passes `MODS.validate` from the game's repo with 0 errors and 0 warnings; the exit is
  reachable (the validator checks it); same profile → same bytes.

### 8c. Resonance zone (`toResonanceZone`)

- A window of a town or city scaled to Resonance's canvas: each building becomes `{ x, baseY, w, style, roof }`,
  trees from the plan's trees, a lamp per street corner, streets as ground paint, colliders as Resonance makes them
  today.
- In Resonance, one new function, `zoneFromPlan(plan)`, calls the existing `house`, `tree` and `addLight`. The
  hand-made zones stay as they are.
- **Proof:** the plan's buildings and the zone's houses match one to one; no two houses overlap; the zone loads
  and walks in Resonance's own browser test.

### 8d. Forge (later in this phase)

Designed when `idtech3-nextgen-forge` is on PissPotPatsy: read its *places as data* format and translate into it,
with the glTF (`--infra` for the underworld) beside it. Until then the glTF and GeoJSON doors stand.

**Changed when built (2026-12-25): no glTF.** The Forge's rule is "no imported meshes, textures or sound files, ever",
so a place is data only.

### 8e. Places table

Each game gets `places.json`: realm → `{ profile, engine }`, from the Phase 89 record (fundamental 48 Hz, seed 1).
A small script in the game regenerates every generated file from it and fails if a byte changes. In this repo,
`test/adapters.test.mjs` pins each adapter's output with golden hashes.

## Calls for sleeves

| | Question | Recommended |
|---|---|---|
| **A** | Where does adapter code live? | **Here**, in `src/adapters/`, tested with this engine; the games keep generated files and `places.json`. (Alternative: each game imports the engine at play time: 290 KB more per game, and a city build of 2 s on load.) |
| **B** | Regenerate the Tiers and Null-Watch with the new grid cut? | **No: keep the shipped grids**, use the adapter for new places; regenerate only if a later plan change is wanted. (The two would change in up to 0.5 % of cells.) |
| **C** | Scale of the catacomb dungeons | **Real metres: one cell = 2 m**, so a gallery is a one-cell corridor and a 40 × 40 dungeon is 80 m around an entrance. (Walking scale, 17.7 m a cell, shrinks the galleries to nothing.) |
| **D** | Which Resonance zone first? | **A new zone**, not one of the six hand-made ones; sleeves names the place (for example a district of Oakhaven's 174 Hz master plan, which Phase 89 kept for later). |
| **E** | Order | **8e places table → 8b Octave mod → 8a Octave grid → 8c Resonance → 8d Forge.** The mod comes first because it works in the game today with no game code change. |

## Later (not in this phase)

- The growth log and ward failures as Octave quest triggers.
- Terrain or magic fields from the Forge into this engine.
- An ARMATURE (tabletop) adapter: printable plans at a chosen scale.

## As built (2026-12-04)

- **8e places tables.** `tools/cymatic/places.json` and `tools/cymatic/regen.mjs` in each game. The Octave table has
  the eight great cities (the Organum has no note); Resonance's has Oakhaven alone. `--check` regenerates and fails on
  any changed byte.
- **8b Octave mod** (`src/adapters/octave.js`, `toOctaveMod`, `octaveDungeon`; CLI `--out x.octave-mod.json --mod-id
  --city-name`). Two catacomb dungeons and one in the deeps under each great city, 40 × 40 cells of 2 m, stairs chosen
  by how much passage they open on, with windows that do not overlap. Rock all round, only what the stair reaches is
  open, the way out is the nearest other stair in the square or else the farthest cell, lamps where three ways meet,
  tombs and bones at dead ends. Catacombs take the game's `t_catacomb` walls and `t_stone` ceiling (its own
  ossuaries' pairing); the deeps `t_stone` and `c_rock`. All eight cities' mods pass `MODS.validate` with 0 errors and
  0 warnings, and Sol-Luminary's were walked in the game.
- **8a Octave grid** (`toOctaveGrid`, `octaveGridFile`; CLI `--out x.octave-grid.js --grid tiers92|wall100` or
  `--window --cells`). Pillow 13's drawing is ported step for step (truncated vertices, its float32 scan line and
  corner rule, its wide-line polygon, its Bresenham, its two-pass box filter), so on the same plan the adapter and the
  game's Python scripts agree on every cell (0 of 36,160 and 0 of 49,476), and 80 recorded Pillow shapes match pixel
  for pixel (`test/fixtures/pillow-shapes.json`). Against the shipped grids, 4 and 26 cells differ: the plans moved
  that much since 14 Nov. Call B stands: the shipped grids stay. A square plate's rim is square.
- **8c Resonance** (`src/adapters/resonance.js`, `toResonanceZone`). Resonance's houses are 150–320 px wide on a
  100 px collider, which fits between the plan's streets only at about 3.5 px a metre; there the 174 Hz figure's oval
  ring and spokes cross Oakhaven's edges, but its heart is the hand-made town. So the plan gives Oakhaven 134 street
  pieces, 3 houses that front its streets, and 2 lamps; everything named, the nine unnamed houses, the trees, the
  square, the gate and the mast are kept out. `world2d.js` uses the plan when `js/resonance/oakhaven-plan.js` is
  loaded and keeps the town's random draws unchanged. Shown to sleeves with the other option (let the plan replace the
  nine unnamed houses); he went ahead without choosing it, so the town keeps them.
- **Determinism scan** now reads `src/adapters/` too.

## 8d as built (2026-12-25)

`src/adapters/forge.js`, `toForgePlace(layout, { name, cityName, centre, size, scale, houses })` → `{ place, stats }`;
CLI `cymatic generate <profile> --out x.forge-place.json --name id --city-name "Name" [--size w,d] [--centre x,z]
[--scale s] [--houses a,b]`. Read against the Forge at 76c7dcb (`docs/PLACES.md`, `scripts/core/forge_place_file.gd`).

**What the format holds.** A place is one JSON file: a generated land (600 m at most), an anchor found on it, at most 8
levelled pads of 2 to 200 m a side, at most 200 placed parts (library recipes or inline ones, each at any `yaw`), and an
optional town of 24 m blocks. Its one place, Port Cantabile, places 36 parts and 9 blocks on a 74 × 76 m pad.

**The window.** 160 × 160 m by default, 40 to 200 m a side (one pad), in real metres or down to a scale of 0.35: below that
no plot of a city holds even the narrowest house (measured: 0 % of plots at 0.3, about 30 % at 0.35, 55 % at 0.4; a town's
smaller plots want 0.5, and the CLI says so when no house fits). Without a `centre`, the 16 windows centred on a street
with the most buildings round them are laid out and the best kept: a point a house, three a lit crossing (four at most, and
never more points than houses), one off for each piece of street heaped too deep. Oakhaven's is round (−844.82, 41.71) on
the plan. A window no street fits in whole is refused.

**200 parts.** Streets take at most 120, whole streets, the widest first and then the longest; houses fill the rest, nearest
the middle first; lamps and trees come last. What does not fit is in `leftOut.overLimitPieces` and `overLimitM`, and in
`plots.overLimit`.

| In the plan | In the place |
|---|---|
| Streets, at any angle and of the plan's width | inline recipes of one `paving` each (setts; flags for boulevards and walls), joined and straightened to within 0.6 m. Where two cross, one lies 5 cm over the other, so no two layers of stone share a height |
| Buildings | a row of the Forge's own six houses at real size along the side of the plot that faces the nearest street, all inside the plot |
| Crossings; trees | `lamp_post` off the paving; `tree` where one has room |
| Land | one level pad under the window. The land and light are Port Cantabile's, because the loader's only anchor is a quay and that shore is known to have one; the window stands 197 m east of it |

**Left out, and counted in `stats`:** storeys over three (the library has no taller house), hills (`reliefM`), rivers and
lakes, plots cut by the edge or too small for a house, streets whose full width does not fit inside, and pieces heaped
more than four deep at a hub. Left out without a count: kerbs, the networks, catacombs and deeps, and districts. The
`town` key is not used: it lays out the Forge's own blocks at random, not this plan.

**Oakhaven** (174 Hz, 48 Hz, seed 1, city): 45 parts (23 pieces of paving, 19 houses, 3 lamps) on 13 of 13 plots, 470 m of
the 637 m of street that touches the window, 80 storeys not shown, no tree in the window.

**Proof.** In a copy of the Forge under Godot 4.6.2, `ForgePlaceFile.check` finds nothing wrong, `ForgePlaceFile.build`
builds it with no ERROR line, the ground is within 5 cm of every part and there is paving underfoot at the eye.
`test_places` (11) and `test_place_looks` (7) pass with the file present; `test_place_files` passes 8 of 9, and its
ninth, Port Cantabile's 10 s build budget, misses at 11.6 s on this shared two-core machine and at 11.4 s without the
file. Oakhaven itself takes about twice Port Cantabile's time to build there (18 to 23 s against 11), some 40 % of it
the setts: laid in flags it takes 14 s. `test/forge-adapter.test.mjs` holds six windows to the loader's rules, ported.

**Godot import check** (open since Phase 6): both files import on 4.6.2. The check script had called them empty: run
without a project, Godot leaves its importer's own mesh nodes in the scene, which the script did not count. Godot does not
read `EXT_mesh_gpu_instancing`, so an `--instanced` file shows one unit mesh a group there: export without it for Godot.

**For sleeves:** the scale. At real metres Oakhaven's streets are 14 to 18 m wide (the Forge's own are 6) and its plots
stand far apart, so it reads as an open place, not the narrow street of the Oakhaven frames. At `--scale 0.45` the
streets are 6 to 8 m, one house fills a plot, and the same window holds 49 houses. Also: which district, setts or flags,
whether an inland anchor joins the loader, and whether a tall building should have a piece of its own.
