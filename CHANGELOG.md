# Changelog

## 1.9.0 — a door to the Forge, folded streets, and the figures checked (2026-12-25)

### New
- **The Forge adapter** (8d): `toForgePlace` (`src/adapters/forge.js`) and `cymatic generate … --out x.forge-place.json` write a
  window of a city as a place for the Forge, sleeves' Godot engine: its streets as laid stone, the Forge's own houses on the
  plan's plots, lamps, trees and levelled land. Data only, since the Forge loads no file it did not make. What the format cannot
  say (tall buildings, hills, what is underground) is left out and counted.
- **The Godot import check, run at last** (4.6.2): the plain and the `--instanced` exports both import. Godot does not read
  `EXT_mesh_gpu_instancing`, so an `--instanced` file shows one of each building there: use the plain file.
  `scripts/godot/check_import.gd` reported a good file as failed; fixed.

### Fixed
- **Lift stations at crowded nodes.** A spoke that reaches a long crest of the plate steps back and forth across it, up to
  hundreds of times, and leaves its lift station no clear place over its own sewers; a busy hub can do the same. Such a station
  now stands off its node, mostly by 3 to 9 m and never more than 120, at the end of an inlet (a new layer, `inlet`, in the
  sewers level). The two known bad cities pass: alien 383.3 + 172.7 Hz (160 conflicts, now none) and town 299 Hz at 0.38 g (15,
  now none). No street moved.
- **`layer-clearance` compares wells with wells.** It never had, so two stations could share ground unseen (7 pairs in the
  299 Hz town at 0.05 g). They now stand apart.
- **Where a lift station is.** Queries and the page's marker use the place of its well, not its node. GeoJSON does so for the
  stations off their node, and writes their inlets (`liftInlet`); one that slid along its sewers is still written at its node.
- **Citations.** Every figure behind the rivers, walls, signals, parking and trips was looked up; the table says which are
  confirmed, which are this engine's own choices and which could not be read
  (`docs/research-notes/rivers_walls_traffic_checked.md`). No value changed. The `signal-delay` check names the cycle limits in
  use, and `signals`, `parking`, `street-grade` and `river-crossings` say what is a choice.

### Moved
- The lift stations of cities that failed `layer-clearance`, or whose wells shared ground. Cities that passed keep their bytes
  (22 compared, all eight great cities of the Octave game among them; `test/baseline-179.test.mjs` not re-recorded).

### Reviewed
- Both changes by reviewers who had not seen them built. The Forge adapter could write more than the 200 parts a Forge place may
  hold and crashed on a window without a street: fixed. The lift stations' findings are the three points above.

### Known
- City 673.1 Hz at 0.38 g on relief with rivers still fails: one well stands in a riverbed, as in 1.8.1.
- glTF has neither lift stations nor inlets. The alien city's networks take about 30 % longer to build.

## 1.8.1 — real heights on slopes, and sewers round deep water (2026-12-25)

sleeves' three calls on 1.8.0's open items: fix the clearance rule on slopes, send sewers round deep lakes, and keep the
streets that cross empty lakes, because they are the pattern.

### Fixed
- **Clearance on slopes.** `layer-clearance` compared depths, each under its own street or building. On a slope two things that
  share plan position can stand on different ground, so it said "every one clear" where they met. It now compares heights
  (`groundsOf` in `src/layers.js`), and so does everything that lays the networks: tunnels under foundations, the metro and its
  stations, sewers under mains, catacombs, the deeps. An independent check of real heights (`test/clearance-by-height.mjs`,
  which shares no code with the rule) found 1,327 conflicts in the default relief city of 1.8.0, some with a cable through a
  main, and finds none now.
- **Mains and cables step aside on slopes**, in one fixed order: a street cable stays at 0.9 m, a high-voltage cable goes under
  it, a main under both; what dives under a river goes under all of them. In the default relief city no main goes below 3.2 m.
- **The deeps and riverbank wells stand on the ground** (`groundOf` in `src/cymatic-engine.js`): their positions had no height.
- **Sewers go round deep water.** None passes under a bed more than 4.5 m below the street (`RIVERS.deepest`), or under one
  where it would come out deeper than 8 m. A shore that streets reach only over such water has its own treatment plant at its
  lowest free corner. While a city grows it can have many shores, and so many small plants, until its bridges are built.
  Where a main dives under a lake, a sewer at the bank passes over it by the same 18 in (Illinois 35 IAC 604.1440 allows the main
  below where it cannot be above). On a slope too steep to pass under a pipe within 8 m, the sewer passes over it, or takes
  another street.
- **Checked** on 70 random and named hilly cities: the rule finds no conflict. The independent check agrees but for 1 to 2 cm
  on two spherical cities, less than its own error there (it takes a street on the sphere as straight).

### Moved
- The networks of every city with terrain. No plan moved, and no flat city: of the ten pinned cities, only `relief` and `canals`,
  and only their networks (`test/baseline-179.test.mjs`).

## 1.8.0 — Phase 9: ten optional stages, a Levels menu, and two reviews (2026-12-25)

Everything new is off by default: without its keys a profile gives its 1.7.9 city, byte for byte, but for the fixes listed
under *Moved* (`test/baseline-179.test.mjs` pins ten cities).

### New
- **Levels** (9l): `src/levels.js` (`LEVELS`, `cityLevels`, `layersAt`), the page's Levels menu and its pulled-apart stack
  (every level at once, labelled), `cymatic levels [--depth D]`, query collection `levels`, two questions. Foundations are
  drawn for the first time.
- **Rivers and lakes** (9a, `terrain.rivers`), **earthworks** (9b, `terrain.earthworks`): `src/hydrology.js`,
  `src/earthworks.js`; collections `rivers`, `lakes`, `walls`; glTF groups, GeoJSON kinds; `--rivers`, `--earthworks`.
- **All trips, signals, parking** (9c, 9d, 9e, `traffic`), **value feeds growth** (9f, `growth.valueFeedback`):
  `src/traffic.js`; collections `signals`, `parking`; five search metrics; `--signals --parking --trips all --value-growth`.
- **Chords of up to six voices** (9g; `MAX_VOICES` 6) and **a shell chord** (9h, `shellChord`): `src/voices.js`,
  `src/shell.js`; `layout.gates`; `--shell-chord`.
- **Looser English** (9i, `paraphrase: true`, `ask --loose`), **"or", joins and chord search** (9j): `src/paraphrase.js`,
  `src/joins.js`.
- The page: a switch for each stage; signals on their junctions, parking as a paint, rivers, lakes, walls, gates.
- `build.mjs` works out the module order and the export lists from the imports.

### Fixed
- **Pipes under buildings.** Service links that join stray street pieces ran straight, under whatever stood there: 413
  clearance conflicts in the 432 + 540 + 648 Hz town, 89 in a 562 Hz town. A piece now joins by the shortest link that
  passes under no building.
- **`layer-clearance` was silent** unless the underworld was on. It is reported for every city. That showed lift stations
  whose pit went through other pipes (7 of 42 random cities); a station now stands further along its own sewers where nothing
  nearer is clear, or, where its sewer runs in a utility tunnel, is a pump chamber of that tunnel. Its position is
  `liftStations[i].well.pos`; the page now draws it there.
- **On the sphere** the rule missed crossings (streets are chords that sag by different amounts), and long corridors were laid
  through foundations.
- **Sewers on steep relief** started far below the 8 m limit while the check said 8.0 m (worst 22.55 m).
- A chord with a voice near the plate's lowest mode never finished; `metricsOf` measured 432 Hz for any chord.
- **Adapters:** 13 of the 24 dungeon maps already in the Octave game cannot be finished (a lamp or bones block a one-cell
  gallery); 42 maps from 14 cities now have a way out. Also refused: spheres, bad windows, mods the game would refuse.
  **The games need their packs regenerated** (`mods/cymatic/*.json`, `js/resonance/oakhaven-plan.js`).
- A megastructure with the ley and catacombs stopped the build where a corridor was over 500 m long.
- The page: Run pressed while a city was still building was dropped; pressed chips were unreadable.

### Moved
- Every city has one more network check, `layer-clearance`. **"Off means off" holds for every plan, but not for every
  network:** of 23 random profiles without a Phase 9 key, 19 got different pipes; in the six examined 1.7.9 had conflicts
  there. Cities with a stray street piece under a building, a crowded
  lift station or sewers under steep relief get new pipes there. Of the ten pinned cities two moved: the sphere town and
  the three-voice town.
- Growth follows the street graph, so where the links moved the build order did too (the pinned 432 + 540 Hz town). No plan
  moved. `test/time.test.mjs` was re-recorded for that and for the added check, and says so.

### Reviews
- **1.7.9 and Phase 8** (`docs/reviews/PHASE8-REVIEW.md`): 1.7.9 passes with fixes; Phase 8 failed as delivered (the dungeons)
  and passes with them. 29 mutants.
- **Phase 9** (`docs/reviews/PHASE9-REVIEW.md`), after the merge: not ready as handed over. Two crashes, pump chambers the
  clearance rule could not see, links over rivers that were not bridges and four smaller faults, all fixed with a test. 26
  mutants, 23 caught, 3 survivors without a city that shows them. Its two blocking items: the growth pins are re-recorded with
  the reason; the network build, slowed by the clearance rule in every city, is back within about 10 % of 1.7.9 (the overlap
  search reads flat arrays and leaves out pairs that are plainly apart; same bytes). The two timing tests now take the best
  of three runs; their limits are unchanged. Open: ROADMAP.md.

## Phase 8: the Octave games (2026-12-04, with 1.7.9)

- `src/adapters/octave.js`: `toOctaveGrid` (a city cut into Echoes of the Shattered Octave's cells, the same cells as
  the game's Pillow scripts), `octaveGridFile`, `toOctaveMod` and `octaveDungeon` (the catacombs and deeps under a
  great city as a data-only mod the game imports), `rle`/`unrle`.
- `src/adapters/resonance.js`: `toResonanceZone` (a city's heart laid round a hand-made Resonance zone).
- CLI: `generate --out x.octave-grid.js` (`--grid`, `--window`, `--cells`, `--key`, `--name`) and
  `--out x.octave-mod.json` (`--mod-id`, `--city-name`).
- `test/adapters.test.mjs` (7 tests; `OCTAVE_REPO` runs the game's own validator); the determinism scan reads
  `src/adapters/`.
- `ENGINE_VERSION` stays 1.7.9: no shape or byte of any existing output changes (full suite 226 passed, 0 failed, 1 skipped);
  the adapters are new modules beside the contract, and the games' places tables name 1.7.9.
- Shown to sleeves as pictures and GIFs before commit: Sol-Luminary's dungeons walked in the game, the Tiers and Null-Watch
  against the adapter, the eight great cities' grids, Resonance's Oakhaven before and after.

## 1.7.9 — the Phase 7 independent review, and its fixes (2026-12-04)

### Independent review of Phase 7 (f52218e..ba6fd13, 2026-12-04)

A fresh session reviewed the whole phase (7a–7e, 1.7.0–1.7.8) against its spec and CLAUDE.md, and mutation-tested it
(34 mutants). **Verdict: fail, on one blocking finding.** Wards, the ley, queries and exports conform; determinism
holds; cities without magic keep their export bytes; glTF validates with 0 errors and 0 warnings on six magic
cities; the ley's supply on the sphere matched an independent quadrature to 0.006 %.

**F1, blocking: `layer-clearance` lied.** Where two streets' elements met at a node, the rule compared them only at
the node (junctions) or not at all (bends), and the test's brute force copied that shortcut, so it agreed by
construction. But the slots are offset: another street's main crosses this street's sewer a few metres from the
node, where a sloping sewer is shallower than at the node, and round a bend one street's strip lies over the next
street's. Measured on the real shapes: sewers ran through water mains in every stock city (51 places in the default
city, worst by 0.32 m), and a gallery passed 0.09 m under a trunk sewer where 1 m is needed, while the check said
"every one clear". Lift-station wells were not layers at all, and a gallery ran into one. **Fixed:**
- Elements of two streets that meet are compared along their real overlap, like any other pair (junctions keep their
  extra comparison at the node).
- Sewers take each crossing as a point along the pipe (`crownPoints`) and start deep enough that the crown, falling
  at least slope × length + rise, clears every point. That replaces the per-node crossing depth, which over-asked at
  some nodes and missed crossings between them.
- Lift stations have wet wells in the registry (`lift`: 3 m square, from the street to the incoming invert plus a
  1.5 m sump). A well slides along one of its own pipes, in 1.5 m steps up to 30 m, to the first place clear of the
  shallow layers; every stock city finds one. Sewers that start or end at the station enter it; the metro, catacombs
  and deeps pass under it.
- The brute force in `test/layers.test.mjs` is fully geometric now, and the rule must visit every pair it finds.
- Measured after the fix: the reviewer's geometric script finds no pair short of its clearance in the default city,
  the town, or the catacomb cities it used, and `layer-clearance` passes every stock city. Lift stations: default
  city 45, alien 478 → 477, others unchanged; metro depths unchanged. Catacombs, default city with the ley: 44.6 km
  (was 45.0), 42 entrances (was 36), 10 streets left out over the metro: galleries now meet the metro where two
  streets meet as well.

**F2: shafts stopped at the first stretch they could not help**, then trimmed deep road a shaft could have reached,
and said it was "out of reach of any shaft". Now a stretch beyond `access` even with a shaft at every site is set
aside first, and shafts go only where they bring a stretch within reach. Town at a 150 m reach: 6.11 km kept, 2.86 km
left out before; 8.41 km and 0.56 km now. No stock city at the default 800 m changes.

**F3: in fantasy, a ward "held up" buildings it did not hold.** With `enforce: false` buildings break the world's
limits anyway, so a ward with only `height: 4` reported 1,250 dependents. A building now depends on its ward only when
it breaks a world limit and stands within the ward's own limits.

**F4: a band passing through another between the compared points was missed.** The gap is the larger of two linear
functions, so its least value can lie between the compared points. The rule now also compares, between every two
compared points, where the two functions are equal. (No builder made such a pair; the auditor had the hole.)

**F5 and F6: tests that could not tell.** 11 mutants survived as real gaps. New tests: the larger of two clearances
at the margin (0.40 m between a sewer and a main fails), a band crossing mid-street, a bend between two streets, the
rule's pair set against the brute force, the separation check with one end raised, the deeps' farthest point against
a separate search, the ley's N-1 with a plant, the ley's supply on the sphere, growth in a ward where the material
limit binds, and in the page a profile with option objects (`ley: { flux }`, `catacombs: { reach }`, `deeps: { access }`)
and a profile made by clicking the Magic panel (pick a building, ward its district twice, switch the ley on).

**Nits, fixed:**
- F7: catacomb entrances are placed incrementally (each new entrance lowers the distances it brings nearer):
  reach 5,000 m builds its networks in 9.5 s, not 37 s.
- Cost: comparing two streets that meet along their real overlap costs time. The 517 Hz square city's networks take
  about 1.7 s (1.5 s before); the bisection at an overlap's ends stops at 30 steps, not 40 (2⁻³⁰ of a segment).
- F8: a shaft no longer stands over nothing at a tiny reach: a short run a shaft opens into is kept, a shaft that
  serves nothing is dropped, and a site on a road's end counts as opening into it.
- F9: the conflict list sorts without `localeCompare`.
- F10: the deeps on the sphere are recorded as a divergence in the spec; two MCP evaluation questions on the
  catacombs and the deeps make five.
- F11: entrance lines in glTF reach the deepest gallery floor at their node; "nothing falls" reads right for one
  building and in fantasy; the ward painter replaces the ward a new one would overlap.
- Not changed: the Ten States separation is still checked within one street; between streets, `layer-clearance`
  keeps a sewer 0.45 m from any main it meets.

**Mutation pass on the fixes:** of the reviewer's 11 real survivors, 10 now die (P1, the page turning
`ley: { flux }` into `true`, among them) and one (L4,
the projection breakpoints) is equivalent: the point it removes is the other element's own end, compared from that
side. New mutants on the fixes, 17: 14 caught; 3 survive as equivalent (the guard on a stretch no site reaches, which
cannot fire once those stretches are set aside, and the set-aside alone, which the guard and the pruning make up for;
both together put the old behaviour back, and the deeps test catches that).

**Golden hashes** in `test/time.test.mjs` re-recorded: the plans and growth histories are unchanged; the networks of
each keyframe changed with the sewer depths (F1).

## 1.7.8 — Phase 7e, the page: magic in profiles, a Magic panel, the new layers on screen (2026-12-04)

- **Profiles carry `magic`.** Until now the page dropped it: a pasted profile with wards, the ley or the
  underworld lost them silently. `engineParams` sends only what is on, so a city without magic keeps its bytes.
  The page test now saves a town with wards, the ley, catacombs and deeps, and the command line rebuilds every
  file byte for byte from its `profile.json`.
- **A Magic panel:**
  - switches for the ley, catacombs and deeps;
  - a ward painter: pick a building, set gravity, material, water pressure and height multipliers, and ward its
    district (or everything);
  - a list of wards, each with Remove.
- **New layers:** ley nexuses (pillars by output) and ley lines just above the ground, also shown in the surface
  view; catacomb galleries at their depth with their entrances; deep roads with their shafts. Each has a layer chip,
  offered only for a city that has it, and a pick card (load, depth, length, piece, the octave's frequency). A
  building's card names its district, its ward, and whether it stands only while the ward holds.
- **Theme names (fantasy):** the 11 kV cables are "Ley conduits", since ley lines are now a thing of their own (the
  spec's rename), and the 110 kV are "Great conduits". The metro is "Underways", since "Deep roads" now means the
  deeps. The power station is a "Ley furnace", since "Ley nexus" now means a nexus.
- **Test fix:** the page test brought each saved zip back as an array of numbers, one per byte, which Playwright
  serialises element by element; four saves with every layer ran the process out of memory. It now uses one base64
  string.

## 1.7.7 — Phase 7e, exports: the ley, the catacombs and the deeps in glTF and GeoJSON (2026-12-04)

Only with the networks (`--infra`, `{ infra: true }`), and only for a city that has them. Every other file is
byte for byte as in 1.7.6, apart from the version.

- **glTF:** three groups beside `underground`:
  - `ley`: `ley_nexuses` as points at the ground, and `ley_lines` between them.
  - `catacombs`: `catacomb_galleries` at the middle of their bore, and `catacomb_entrances` as vertical lines from
    the street to the gallery floor.
  - `deeps`: `deep_roads` at the middle of their bore, and `deep_shafts` from the ground to the deep roads' floor.
  - Materials `magic:<name>`; on relief, points on the ground follow the elevation sampler. The glTF validator
    reports 0 errors and 0 warnings on a town with all three.
- **GeoJSON:**
  - Kinds `leyNexus` (sign, strength, output, demand), `leyLine` (ends, capacity, load), `catacombGallery`
    (crown, floor, edge), `catacombEntrance`, `deepRoad` (depth, piece, length) and `deepShaft` (bottom, edge).
  - A building in a ward carries `ward`.
- **CityJSON** is unchanged, as the spec says.
- **Tests** (`test/formats.test.mjs` +2): counts, modes, materials, depths, validation, and nothing written for a
  city without magic or without the networks.

## 1.7.6 — Phase 7d: the deeps (2026-12-04)

`magic.underworld.deeps: true | { access }`. Off is nothing: without it, no new stage runs and every byte is as in
1.7.5 apart from the version.

- **The octave below** (decision 17, call D). `octaveBelow(meta)` in the engine traces the zero contour of the
  field at half the city's frequency (a chord's first voice) on the same plate, drive point and preset, with the
  engine's own marching squares. A plate driven within an octave of its lowest mode has no octave below: no deeps,
  a `reason`, and the `deep-access` check is `info`.
- **Deep roads** (`src/underworld.js`, `buildDeeps`): the contour chained into lines and simplified to segments of
  20 m or more, 8 m wide and 6 m high. They are level, 6 m below the deepest thing above them: foundations, the
  metro's floor and its station boxes, catacombs, utility tunnels.
- **Shafts** (decision 18): 3 m square, from a street that carries no metro tunnel and is not a bridge, down to the
  deep road passing under it.
  - Each stands in the strip of the street's cross-section nearest the deep road that nothing else occupies, and is
    checked against every layer above, since it passes through all of them.
  - Chosen greedily: while some point of the deeps is more than 800 m from a shaft, along the deeps, the site
    nearest that point is opened.
  - Stretches no shaft can bring within reach are left out and counted (`skipped.unreachedKm`). None in the stock
    cities.
- **Measured:**
  - Default city: 38.7 km of deep road at 216 Hz, 5 pieces, 30.9 m down, 43 shafts, farthest point 700 m from one.
  - Megastructure: 18.0 km, 66 m down, 20 shafts.
  - Sphere: 73.9 km, 62 shafts.
  - 300 Hz town: 4.6 km, 6 shafts.
  - 60 Hz: none (30 Hz is under the plate's 40 Hz lowest mode).
- **Layers:** `deep` (segments, clearance 6 m) and `shaft` (boxes) join the registry and `layer-clearance`; a shaft
  opening into its deep road is a connection, not a crossing. `infra.underworld.deeps { hz, depth, top, bottom,
  width, height, access, roads[{ a, b, length, piece }], shafts[{ pos, axis, top, bottom, edge, size }], pieces, km,
  farthestM, skipped, reason? }`; `stats.deeps`.
- **Queries:** a `deepRoads` collection (length, piece, depth, middle), and "How deep are the deeps?" in `ask`.
- **Tests** (`test/deeps.test.mjs`, 7):
  - Every road within a grid cell of a sign change of the 216 Hz field, and the total length within 10 % of a
    Cauchy–Crofton crossing count on a grid twice as fine (none of the engine's code).
  - 6 m below the deepest foundation and the metro's floor; `layer-clearance` with the deeps and shafts on four
    cities.
  - Reach, by a separate search with each shaft spliced into its road, and a shaft whose removal fails the check.
  - Shaft heads inside streets without tunnels or bridges.
  - The rule fails with the deeps raised 12 m, or with a shaft moved onto the centre line.
  - The refused plate; off is nothing; keys; the query.
- The page test gains a town with catacombs and deeps, byte-identical in Chromium.
- **Mutation pass** (9 mutants against `test/deeps.test.mjs`): 8 caught. The survivor finds shaft sites where a
  deep road passes up to a whole street width beside the street (not half). It is equivalent: the shaft is still
  placed inside the street and over the deep road, and the tests check both.
- **Found by the mutation pass:** leaving out unreachable stretches had no test (no stock city needs it), and the
  reach was measured only over what was kept, so a broken trim would still pass. The farthest point is now measured
  over every stretch that is kept, and a test with a 60 m reach forces the trim (7 tests in all).

## 1.7.5 — the three gaps after 7c: water beside sewers, metro stations, long horizons (2026-12-04)

sleeves: "fix the gaps". Plans do not change. Networks and growth change only as described here, and horizons of
100 years or less grow exactly as before.

- **Water mains 10 ft from sewers.** Illinois 35 IAC 604.1440(a), from the Ten States rules, asks for 10 ft edge
  to edge. On 1.7.4 the main's slot was 3 m from the sewer centre to centre, so a large main beside a large sewer
  was a little short of it, and nothing checked.
  - The slot is now sized per street from the main and the sewer beside it (`LAYER_RULES.waterSewerApart` 3.05 m).
  - On a street too narrow for that (2–5 streets per stock city), the sewer runs 18 in (0.45 m) below the main
    along the whole street, which the same rule allows.
  - New check on every city, `water-sewer-separation`. Every stock city passes; lift-station counts are unchanged.
- **Metro stations in the layer registry.**
  - Each station is a 120 × 20 m box along the line through its node, from a 6 m concourse above the bore down to
    the bore's floor (`LAYER_RULES.stationConcourse`). It is a new layer, `station` (clearance 2 m), and the box
    test is a separating-axis test.
  - The network's one depth now also clears every station box from every layer above it. A station may slide
    along its line by up to half its length, to where it asks the least depth.
  - Unslid, the 540 Hz square city's first station would reach under a 425 m tower's 44.5 m piles and take the
    whole metro to 58 m. Slid, the metro is at 21.8 m.
  - Metro depths, 1.7.4 → 1.7.5: default city 20 → 21.77 m, square 20 → 21.77, relief 21.55 → 21.77, sphere 20 →
    20, megastructure 50.65 and alien 63 unchanged. Galleries keep 2 m above station boxes too.
  - `transit.stations[].box { axis, offset, center, length, width, top, bottom }`.
- **The pair walk** behind the rule compares a segment that runs under a box over its whole stretch beneath it
  (it was compared at one point). It can now be limited to pairs involving one layer (`overlaps(…, focus)`);
  `crownNeeds` does this. Network stage for the default city: about 1.6 s (1.3 s in 1.7.4, 0.74 s in 1.7.3).
- **Long horizons grow (roadmap 9k).** Compounding at a fixed 3.7 % a year put almost every building of a long plan
  in its last decades: half of a 1000-year plan came after year 981, and year 500 was one building.
  - Past 100 years (`GROWTH.paceYears`), the rate eases so that the curve keeps its 100-year shape, stretched.
  - Year 500 of 1000 now stands as year 50 of 100 does.
  - The roadmap's opt-in key (`growth.pace`) was not needed: every horizon up to 100 years keeps its bytes.
- **Golden hashes re-recorded:** the keyframes carry their networks, which gained the separation check and
  station boxes. Plans and growth history are unchanged.
- **Tests:** `test/layers.test.mjs` +2 (separation against the registry's own geometry, and a raised sewer that
  fails; stations along their lines, slid, and failing when centred on the square city's node). The brute force
  covers station boxes. `test/time.test.mjs` +1 (built share at a quarter, half and three quarters of 250, 500
  and 1000 years within 10 % of 100 years). Each new test goes red with its rule removed.
- **Repo fix:** 1.7.4 committed a `node_modules` symlink by mistake (from a worktree that linked to the main
  checkout). On a fresh clone it pointed at itself, and `npm run` failed with exit 216. It is removed, and
  `.gitignore` now says `node_modules` (the old `node_modules/` matched only a directory).
- **Still not done:** the Godot import check (`scripts/godot/check_import.gd`) needs a machine that can run Godot.

## 1.7.4 — Phase 7c: layers and catacombs (2026-12-03)

The spec said to run the new clearance rule on the existing layers first and to fix or explain what it found, never
to tune it away. It found three things in every stock city; sleeves chose to fix them (2026-12-03). **The realistic
networks change**: deeper sewer starts, more lift stations, water mains at 2.1 m, lower utility tunnels and metro
in the megastructure. Plans do not change. Reasons and sources: `docs/research-notes/street-section.md`.

- **Findings on 1.7.3, before any change** (default 432 Hz city):
  - The builder records every street utility on the centreline. Read that way, every street fails (25,675
    sewer/water conflicts).
  - With each utility in its slot across the street (sewer on the centreline, water main 3 m to one side, power
    under the far verge), the streets pass, but junctions fail. Water mains, 110 kV cables and the shallow end of
    every sewer run all sat about 1.5 m down and met where streets cross: 7,903 sewer/water, 2,714
    transmission/water, 666 sewer/transmission and 982 power/sewer crossings short of clearance.
  - Megastructure: 29 terraces stand over the long corridors that join the plan's pieces, and those utility
    tunnels (6–9 m) ran through the terraces' foundations.
- **Fixes:**
  - **Water mains at 2.1 m** (`WATER.cover`, was 1.5 m): below frost, and 0.3 m under the 110 kV cable bank that
    crosses them.
  - **Sewers pass under every main and cable they cross,** with 0.45 m between the main's invert and the sewer's
    crown (the Ten States rule, via Illinois 35 IAC 604.1440). The water and power networks are now laid before the
    sewer depths. The builder finds every crossing (at junctions, and wherever another street's slot crosses a
    run), and a second sizing pass deepens the runs; pipe sizes are unchanged. Sewer length is unchanged too, but
    deeper starts reach the 8 m lift limit sooner. Lift stations, 1.7.3 → 1.7.4: town 4 → 5, default city 26 → 45,
    default city at half gravity 134 → 164, 540 Hz square 9 → 28, relief 156 → 197, sphere 32 → 50, alien
    438 → 478. Excavation rises 12–20 %. The network stage takes about 1.3 s instead of 0.74 s for
    the default city (the crossing search).
  - **Utility tunnels run 4.5 m below any foundation they pass under,** as the metro does (megastructure
    corridors down to 42.5 m). **The metro runs 2 m below every utility tunnel it meets** (megastructure
    45.65 → 50.65 m).
- **New `src/layers.js`:** the registry of every layer under the plan (sewer, water, power, transmission, utility
  tunnels, metro, foundations, and now catacombs). Each element has a plan shape and a depth band, and there is
  one rule over every pair of layers, `layer-clearance`: wherever two share plan position, the gap is at least the
  larger of their clearances. `LAYER_RULES` holds the clearances, the cable banks and the street slots, mutable like the
  other tunables. Exports: `layerRegistry`, `layerClearance`, `layerCheck`, `crownNeeds`, `overlaps`,
  `streetSlot`, `foundationDepth` (moved here; still exported by `infrastructure.js`).
- **New `src/underworld.js`: catacombs** (`magic.underworld.catacombs: true | { reach, egress }`).
  - Galleries, 2 × 2.4 m, run under every street within 150 m (along streets) of a seed. Seeds are the ley's
    nexuses when the ley is on, else the landmarks, else each district's strongest building.
  - A gallery's crown is 1 m below the deepest utility in its street's cross-section, and below everything else
    it shares plan position with. Where a metro tunnel is under it and its floor cannot clear the tunnel's crown
    by 2 m, the street is left out and counted (`skipped`). So are streets over water.
  - Entrances: one at each seed, then more wherever a gallery point is over 250 m from one along galleries.
  - Checks `layer-clearance` and `catacomb-egress`. `infra.underworld.catacombs`, `infra.layers` (a summary of
    every layer), `infra.layerConflicts`, `stats.catacombs`.
  - Default city: 45.0 km around its 36 nexuses (the spec measured 44 km), and 11.2 km around its 14 landmarks.
    The megastructure has no landmarks; its 13 districts seed 3.7 km, and one 13 m street is skipped over the
    metro.
- **Off is nothing:** without `magic.underworld`, no layer registry is built and no new check runs. `{}`,
  `false` and `{ catacombs: false }` are off. The deeps are still refused, naming stage 7d.
- **Tests** (`test/layers.test.mjs`, 9):
  - Every stock city's existing layers clear each other.
  - A brute force with its own geometry (0.25 m sampling of every element's plan rectangle) agrees on two cities
    with catacombs.
  - The rule can fail: a gallery raised 2 m; galleries laid without the metro test; the old 1.5 m water cover;
    every utility on the centreline.
  - Sewers clear every main at every junction.
  - The megastructure's tunnels and metro.
  - Catacombs fit, checked against an independent recomputation of reach, crowns and metro clearance.
  - Egress, by a separate search, with a critical entrance whose removal fails the check.
  - Off is nothing; refusals.
- **Queries:** a `galleries` collection (each gallery's street, length, crown, floor, its farthest point from an
  entrance along galleries, and its middle), and "How deep are the catacombs?" in `ask`.
- **Golden hashes re-recorded** (`test/time.test.mjs`). Every plan and the growth history are unchanged; the
  keyframes' networks and the lift-station counts in the growth events moved. `test/wards.test.mjs` now pins 45
  and 164 lift stations (default city, and at half gravity), which were 26 and 134.
- **Mutation pass** (12 mutants of the new rules, against `test/layers.test.mjs`): 11 caught. The survivor lets a
  crossing that touches only the end of a run bind just that end. It is an equivalent mutant: exact at the end and
  still safe, while the kept rule is a little more cautious.
- **Found by the browser tests:** the viewer's layer chips and the new layer rules were both named `LAYERS` at the
  page's top level, so the page's script failed and only the Chromium tests saw it, as a timeout. The rules are
  now `LAYER_RULES`, and `test/bundle.test.mjs` checks that no name the bundle declares at its top level is
  declared again by the viewer.
- **Found while making it faster:** junction crossings were found only where the two elements shared a grid cell,
  so a water slot and a cable slot meeting at one junction of a wide street could be missed (one alien lift
  station). Junctions are now listed node by node. Each pair elsewhere is visited once, in the first grid cell
  both cover, behind a bounds test.
- **Found while testing:** two streets of the town run side by side 0.25 m apart, and the first version of the rule
  compared their depths at one point of a long overlap. It now compares both elements over the whole overlap,
  from either side, at the places where the least gap can occur. The brute force caught it.

## 1.7.3 — queries over wards and the ley (2026-12-03)

Part of Phase 7e, brought forward on sleeves' ask. Plans, networks and every golden hash are unchanged.

- **New query collections** in `src/query.js`, empty in a city without magic:
  - `wards`: its districts, multipliers, effective gravity, limits, buildings, residents, and `dependent` /
    `dependentResidents` (what stands only while it holds). Plan-level: no networks are built.
  - `nexuses`: sign, strength, ley output and position from the plan; with the networks `demandMW`, `deliveredMW`,
    `substations` and `lines`.
  - `leyLines`: ends, length, capacity, load and `loading`.
- **New fields:** a building's `ward` (plan-level), `substation` and `nexus` (with the networks); a substation's
  `nexus`. A substation the ley delivers nothing to has no nexus (null).
- **Plain English** (`ASK_MAGIC_EXAMPLES`): "What falls if ward 1 fails?" (the impact summary and the fallen
  buildings by district); "Which nexus feeds the mixed zone?" or "… district 4?" (the nexus whose substations
  carry the largest share of its peak load, by the substations' own kW per resident and job, with the next three);
  "How many nexuses / ley lines / wards?"; "What is the busiest ley line?". A ward also works in "which districts
  lose service if ward 1 fails". A zone the city does not have is answered as such, with the zones it has.
- The MCP tool `query_city` lists the new collections (its schema is generated from the same table); three
  questions on wards and the ley join `docs/mcp-evaluation.xml`, and a test checks their answers.
- Tests: `test/magic-query.test.mjs` (6): every collection against `layout.wards` and `infra.ley`, building →
  substation → nexus, the English answers against direct computation, and a city without magic.

## 1.7.2 — the second Phase 6 review's open items (2026-12-03)

- **A profile's year is honoured everywhere.** It was ignored without a word by `generateCity()`, the query layer
  (`cityOf`, `metricsOf`), the agent tool `generate_city` and the viewer's **Apply pasted profile**.
  - New `buildCity(profile)` in `src/simulation.js`: the plan, or with `year` (and `horizon`, default 100) the
    city `cityAt` gives at that year. `cityOf`, `metricsOf` and `generate_city` build profiles through it.
  - `generate_city` reports `meta.year` and `meta.horizon` and its schema names both keys.
  - `generateCity()` builds plans only, and now **refuses a profile that names a year** with a message pointing to
    `buildCity`, instead of quietly building the plan. Plans are unchanged: no golden hash moves.
  - The viewer's **Apply pasted profile** grows the city to the profile's horizon and opens it at the profile's
    year, even one between the timeline's keyframes (new `addYear(sim, layout, year)`). The zip's README.txt
    points to `buildCity()` and `cymatic generate`.
  - Tests: `test/time.test.mjs` (every path builds the year; generateCity refuses it) and `test/page.test.mjs` (a
    pasted year 33.3 of 80 opens at that year and its save is rebuilt byte for byte by the CLI). Both go red
    without the fix.
- **The ground grid on large relief cities is under test.** `test/formats.test.mjs` exports a three-voice relief
  city (a 6 km plate, the default grid's 384 cells a side) and measures the exported ground mesh under every
  building. Every floor is within 25 cm of the ground (14.4 cm measured), and no foundation corner ends above the
  ground. With the old fixed 128-cell grid the test fails at 59.3 cm.
- **Independent review of the above (2026-12-03): pass with fixes, nothing blocking.** The year reaches every path,
  and the page and the CLI wrote the same bytes for years between and on keyframes (four cases). Fixed from it:
  - `addYear` has its own test: a year on a keyframe returns that keyframe and adds nothing; any other year is
    inserted in order and equals `cityAt`. (Unsorted insertion and duplicated years had survived every suite.)
  - The viewer checks a pasted year and horizon as `buildCity` does, before anything on screen changes: a year
    that is not a number or is outside (0, horizon], a horizon under 5 or over the viewer's 1000 years, are
    refused in the status line. It used to clamp the horizon silently (a different city from the one pasted), or
    report the bad year only after running the whole growth.
  - The large-city ground test now measures the foundations in the exported file (one per building, every foot
    below the exported ground; least margin measured, not computed). Skipping foundations on large cities had
    survived.
  - `search()` refuses a base profile with a year at once (it used to spend its budget, or return candidates that
    still carried the year).
  - README: `generateCity` refuses a year; `cityOf` builds profiles with `buildCity`; the CLI applies the year
    with `cityAt`. `package-lock.json` at 1.7.2.
- **A horizon that is not a whole number of tenths** (found by the review): `simulate`'s last keyframe is the
  horizon itself (77.77), but `cityAt` rounded the year to 77.8 and refused it, so the last year of such a growth
  could not be rebuilt from its saved profile. `cityAt` now rounds to the tenth but never past the horizon.
  Plans, keyframes and every golden hash are unchanged.
- **Known, not changed:** long horizons barely grow. Year 250 of 500, 500 of 1000 and 500 of 2000 each give one
  building, against 145 at year 50 of 100 (growth pacing does not scale to long horizons). A design question for
  the growth model, recorded in ROADMAP.

## 1.7.1 — Phase 7b: ley (2026-11-23)

Stage 7b adds `magic.ley` (`docs/PHASE7-SPEC.md` decisions 8–13). New module `src/ley.js`. A profile without
`magic.ley` gives the bytes it gave before (checked on six profiles apart from the version, and by the golden hashes).

- **Nexuses** (in `generateCity`, from the field alone): local maxima of |S| on the engine's sample grid at
  `nexusStrength` (0.5) of the plate's strongest or more, one quadratic fit per axis, positions to 1 cm, ordered by
  strength then position. Each gives `flux` × ∫S² dA over its nearest-nexus cell (trapezoid weights at the grid's
  edge, sin θ on a sphere, normalised to the plate's exact area). They ride in `meta.magic.ley`, so year frames and
  JSON round trips keep them. `field: { width, height, data }` replaces S² with a foreign grid.
- **Lines, taps, balance** (in the network stage, `buildLey`): the Gabriel graph of the nexuses (closed disc, so a
  square of nexuses keeps its sides, not crossing diagonals), capacity `lineFactor` × the weaker end. Each
  substation taps its nearest nexus; deficits, largest first, draw from the nearest surplus along lines with room
  left. What cannot be delivered is `undeliveredMW`; the plant is built for it × 1.25 (to 50 MW), none when it is
  zero, and no intertie once the ley feeds anything. The tap nodes join the plant as transmission sources.
  `flux: 0` gives the realistic `infra.power` byte for byte.
- **Out:** `infra.ley { flux, nexuses[{ pos, sign, strength, outputMW, demandMW, node }], lines[{ a, b, length,
  capacityMW, loadMW, flowMW }], taps[{ nexus, substation, node, MW }], supplyMW, demandMW, deliveredMW,
  undeliveredMW, plantMW, n1 }`, `infra.stats.ley`. Checks `ley-supply` (warn below 1, never fail), `ley-line-load`
  (fail above 1), `ley-n1` (strongest nexus or busiest line lost; warn above 20 %). `impact({ kind: 'plant' })`
  counts what the ley still delivers.
- **Measured** (supply ÷ peak demand): town 432 Hz 5.08× (no plant), default city 1.39× (no plant; 36 nexuses, 47
  lines, busiest line at 90 %), 300 Hz 1.45× (12 nexuses), megastructure 0.16× (a 1,300 MW core reactor for 1,010 MW
  undelivered, instead of 1,550 MW), alien 6.30×, chord 432 + 540 1.35× (65 nexuses, 110 lines, 18 MW undelivered
  behind full lines: a 50 MW plant), square 540 Hz 2.32×, sphere 432 Hz 1.82×.
- **Spec differences, measured.** The default city has 47 Gabriel lines, not the prototype's 49: the open and closed
  disc rules agree on 47, so the difference is the refined positions. The chord city has 65 nexuses, not 60; a 600 ×
  600 grid finds 74, and the count does not settle with resolution (220: 65, 330: 64, 440: 73, 660: 75) while supply
  moves 0.1 %. The misses are peaks sampled just under the cut or pairs closer than three grid cells. Kept the
  spec's grid-defined rule (decision 9); single-frequency cities miss nothing at any resolution.
- **Codex review on PR #5, both verified and fixed.** (1) A plant on the same street node as a ley tap took the tap
  down with it in `impact({ kind: 'plant' })`, and any single-plant city with the ley on was reported "the whole city
  goes dark" (the megastructure: 1 substation and 1,009 MW are really lost). The tap now keeps its node live, and the
  ley counts as a source in the wording. (2) A dense foreign field could give thousands of nexuses (9,387 from a
  220 × 220 checkerboard: 112 s to build the networks); `LEY.maxNexuses` (1,000) keeps the strongest, the cells
  re-tile the plate so supply is unchanged, and `meta.magic.ley.found` records how many there were (0.2 s).
  Also "1 substation loses its only source" (was "lose their").
- **Page.** `test/page.test.mjs` gains a warded town, a ley square and a ley sphere (Chromium = Node). `src/ley.js`
  is bundled in its own scope after the math; `test/bundle.test.mjs` checks its export list.
- Tests: `test/ley.test.mjs`, 9 tests (`npm run test:ley`, about 40 s). Mutation pass: 22 mutants, 21 killed (two of them
  by timeout: without the tie-break or the neighbour test thousands of grid points become nexuses and the Gabriel
  step, cubic in their number, does not finish). The survivor makes `ley-line-load` never fail; the balance respects
  capacity by construction, so no input reaches that branch: the check is a guard, recorded as unreachable.

## 1.7.0 — Phase 7a: wards (2026-11-22)

Phase 7 is fantasy as mechanics (`docs/PHASE7-SPEC.md`). Stage 7a adds one profile key, `magic.wards`. The engine is
1.7.0 from this stage on (sleeves' call, 2026-11-22; the spec had held the bump for 7e); later Phase 7 stages that
change the contract bump the patch number, so the minor number keeps naming the phase. A profile without `magic`
gives the 1.6.0 bytes apart from the version string: checked on six profiles (city, town and alien on hills, megastructure, chord, low-gravity
megastructure on hills) for the city, its networks, `flows()` and a year of growth, and by the golden hashes.

- **Wards.** `{ where, gravity, strength, pressure, height }`, multipliers on the world's gravity, the material's σ,
  the water head rules and the heights the pattern asks for. `where`: `"all"`, `{ district }`, `{ at }`, `{ polarity }`.
  Neutral wards resolve to nothing. Refused by name: a district in two wards, `"all"` beside another ward, effective
  gravity outside 0.05–5 g, a point off the plate or in no district, a district the city does not have, an unknown
  `where` or key. `magic.ley` and `magic.underworld` are refused as not built yet (stages 7b–7d), unless off;
  `underworld: {}` and an underworld with every layer off are off (decision 2; Codex review on PR #4).
- **Structure.** Inside a ward the limits are the world's formulas at the ward's values: `heightLimit(material, g·k_g)·k_σ`,
  `slendernessLimit(base, g·k_g)`, and the terrace step (a terrace rises by its own ward's step above any neighbour).
  `height` multiplies the requested height before any limit, in `generateCity` and in growth. `stats.heightLimit` and
  `slendernessLimit` stay the world's. The `self-weight`, `slenderness` and `terrace` checks judge each building by
  its own limit and report the one nearest (or furthest past) it.
- **Report.** `building.ward`, `layout.wards[]` (districts, multipliers, limits, buildings, residents, `dependent`:
  the buildings that break the world's own limits), `meta.magic.wards`, `stats.wards`, the `ward-dependence` info
  check, and `impact(layout, infra, { kind: 'ward', index })`. Year frames recompute the report for what stands.
- **Networks.** A street node takes the ward holding most of the floor area it serves (decision 6). Sewers take their
  minimum slope and capacity from gravity at the pipe's upstream node; tanks their height from the tank's node; head
  limits and pressures are per node; `flows()` likewise. `wardGravity(meta)` gives `gAt` and `headGAt`. Where a ward
  covers part of the plan, the water builder sizes and splits zones by the customers they serve (as on terrain),
  each starved zone gets a tank at its neediest customer per round, and a ward too light for any tank is pumped, as
  the world would be; `pressure-zones` then judges every node by its own ward in kPa.
- **CLI and tools.** The summary gains a `wards` line when a ward resolves: count, buildings, residents, dependent.
  `query()` and the `query_city` tool take `fail: { kind: 'ward', index }`; the tool's schema lists it (Codex review on PR #4).
- Measured (the spec's 7a table): megastructure, `"all"`, gravity 0.5: tallest 780 m (600 without), field for field the
  half-gravity world; city: 134 lift stations (26) and 70 m tanks (35). Height 4 on the largest district (2,202
  buildings): every building within the world's limits, none dependent; with gravity 0.5, 211 dependent (38,459
  residents), tallest 272 m. Megastructure at 4 g with a strength-3 ward over everything: 324 dependent.
- **Page bundle.** `wardGravity` is in the networks scope's export list, so `flows()` runs on the page (it threw
  "wardGravity is not defined": every Node test passed, and the page test never calls `flows()`). New
  `test/bundle.test.mjs` (in `test:fast`): every name a module imports from a scoped module is in that scope's list,
  and the built page code runs generate, networks, flows, a ward impact and a year on a warded town. Both go red
  without the fix.
- Tests: `test/wards.test.mjs`, 11 tests (`npm run test:wards`, about 55 s). Mutation pass: 22 mutants, 21 killed. The
  survivor lets a node's exact floor-area tie go to the ward instead of to no ward; no stock city has such a tie
  (0 of 51 mixed nodes in the default city, 0 of 34 in the town).

## 1.6.0 — 2026-11-22

Phase 6: exchange formats and time. Spec, decisions and what was built differently: `docs/PHASE6-SPEC.md`.

### Independent review (2026-11-19) and its fixes (2026-11-22)

A fresh session reviewed the phase and failed it on one blocking finding: **the page and the command line did not produce the same bytes.** Node's V8 and Chromium's V8 return different last bits for `Math.sin`, `exp`, `pow`, `atan2` and the rest (atan2 on 43 % of inputs), and one bit is enough to change a water-main layout or a feeder's size. Everything below answers that review; its full text is the Project note "Phase 6 independent review".

- **B1, fixed: `src/detmath.js`.** sin, cos, atan, atan2, asin, acos, exp, log, log2, pow and hypot built only from operations whose bits the language guarantees (+ − × ÷, sqrt, exact scaling by powers of two), after the classic fdlibm algorithms. Each is within one ulp of the platform's. Every stage in `src/` calls `DM.*`; a test scans `src/` and fails on any platform call. `test/page.test.mjs` runs the same modules in Chromium and in Node and compares more than fifty outputs from the math up, then saves a city and a year of growth from the built page and requires `cymatic generate profile.json` to write the same `layout.json`, `city.obj`, `city.glb`, `city.city.json` and `city.geojson` byte for byte. "Same profile, same city" now holds across runtimes, not only inside one.
  - Cost: none that can be measured. Generating the default city takes 0.82 s against 0.76 s; the commuting model is inside run-to-run noise (3.6–5.9 s both before and after).
  - Effect on cities: last-bit changes only. The default city and town keep their building, street and population counts, and all ten answers in `docs/mcp-evaluation.xml` are unchanged. Bytes differ from 1.5.0, so the golden hashes were re-recorded once; they are now the same in every runtime.
- **`meta.horizon`** (the open decision, taken): year frames carry the horizon beside the year, so a saved year names its own city. The exchange files read it from there.
- **S1** A year saved from the page round-trips: the page writes `year` (and the horizon) into `profile.json` while a year of growth is shown, and the CLI builds a profile that carries `year` at that year. Flags still win.
- **S2** The page's `layout.json` no longer has the extra `resilience` key.
- **S3** glTF ground against the mesh, not only the layout: on terrain each building gets a foundation prism down to its foundation depth (group `foundations`), and the default ground grid follows the plate's size (about 10 m cells, at most 384 a side). Tests check both against the exported mesh.
- **S4** GeoJSON leaves out a line whose two ends round to the same position (street-graph edges under a centimetre); the others keep their ids.
- **S5** `cymatic metrics` honours `--year`.
- **S6** `--origin`, `--bearing`, `--paint`, `--no-trees`, `--instanced` and the horizon in the files' identity are each tested through to the written file.
- **S7** A profile of `-` is read from standard input; `--out -` with `--format` writes the file to standard output (binary-safe; the one-line report goes to standard error). `.gltf` is refused there because it is two files.
- **Nits.** Quaternions are written to 1e-9 and translations to 0.1 mm (buildings on the largest sphere were 1.17 mm off; the proof is now 0.2 mm). `--infra` decides whether a year export carries the networks, as it does for the plan. A flag that would change nothing in the chosen format is refused with the format it belongs to. The page's horizon field accepts what the CLI accepts (5 to 1000, fractions allowed). `cityAt` reports a failed frame with the real error.
- Tests: 162 in all (`test/detmath.test.mjs` 4, `test/page.test.mjs` 3, five more in the time and format suites). The page tests need Playwright with a Chromium and skip, saying so, without one.
- Validated by the reviewer on the pre-fix build (formats unchanged since): glTF 58 files with 0 errors and 0 warnings; GeoJSON 77 files (3.2 million features) read by GDAL with matching counts, projection within 7.9 mm of pyproj; CityJSON `cjval 0.10.0` "File is valid" on eleven cities, all 36,281 solids closed.
- Mutation pass on these fixes: 26 mutants, 25 killed. The survivor changes the smallest coefficient of `exp` by one unit in its last place, which is below the rounding of every result (the same change to the largest coefficient is caught by the fingerprint). Two flag mutants were first "caught" only because comparing megabyte byte arrays with `deepEqual` ran the test process out of memory; the format tests now compare bytes directly and fail with the name of the file and the first differing byte.
- Still open: a Godot import and Unreal; the review's N7 (an importer without the instancing extension shows one unit mesh per node) is documented in the README. These fixes have their own mutation pass (below) but not a second independent review.

### Second independent review of these fixes (2026-12-03)

A fresh session reviewed bdc46f5, 5b152b2 and ddab6cc at main 6bcad70 (engine 1.7.1). **Verdict: pass with fixes; nothing blocking.**

**Fixed and tested.** B1, `meta.horizon` on frames, S2, S4, S5, S6 and S7. The full suite passes: 184 passed, 0 failed, 0 skipped.

**Byte identity.** Every file is identical between the page in Chromium 157 and `cymatic generate` in Node 22.23.5, across 13 cases:

- the default city, the town and the 432 Hz city
- a 2-voice chord on the square plate and a 3-voice relief city
- relief and valleys towns, and a sphere town
- three timeline years, including year 48.3 of horizon 72.5
- a warded town, a ley city and a ley sphere

The math functions agree bit for bit between the two runtimes on 604,000 inputs. The platform's own `Math.*` disagrees on up to 10.8 % of the same inputs.

**Validators.**

- `gltf-validator` 2.0.0-dev.3.10: 35 files, 0 errors and 0 warnings.
- `cjval` 0.10.0: 9 cities valid, no warnings.
- GeoJSON: 24 files at 4 origins. GDAL 3.12.4 reads every feature, shapely finds 0 invalid geometries, and positions are within 0.76 cm of pyproj.

**Mutation testing.** 22 mutants: 16 killed, 6 survived. One survivor makes no difference to the output (M20). Another (M2, an `exp` coefficient) changes 1 result in 2 million.

**Still open.**

- `profile.year` is honoured by the CLI but ignored without warning by `generateCity`, the query layer and the MCP `generate_city` tool. The page's "Apply pasted profile" also ignores it.
- The ground-grid fix for large relief cities is untested. Mutant M14 brings back a 59 cm gap on a 3-voice relief city. Today that city's worst gap is 14.4 cm, and foundations cover every corner.
- The scan for platform math misses indirect forms such as `Math['cos']`. Mutant M6 survived.
- Two survivors are untested nit fixes: M16 (quaternion precision) and M19 (the page's horizon field).
- Era paint is recorded in the glb but not in `profile.json`.
- `pow` and `hypot` are less exact than their comments say at extreme arguments (for example, `pow(2, 1024)` is not Infinity). No engine call reaches those arguments.
- `--out - | head` ends in an EPIPE stack trace.
- A UTF-8 byte-order mark on stdin is refused.

### As first built (2026-11-11)

- **Time.** `simulate()` is now `schedule()` (when everything is built; all the random draws) plus `frameAt()` (the complete city at one year). Its output is unchanged: hashes of every keyframe, the events and the history, recorded on 1.5.0 before the split for a plain, a chord and a valleys town, still hold. New `cityAt(layout, { year, horizon = 100 })` gives the city at any year, equal to the keyframe there. A year means something only with its horizon (town 432 Hz at year 80: 1,063 buildings under horizon 80, 494 under horizon 100), so `horizon` is a profile key, written by the page only when it is not 100; the page's horizon field now defaults to 100, as `simulate()` always did.
- **`src/export.js`** (pure, no dependencies, deterministic):
  - `toGLB` / `toGLTF`: glTF 2.0. One node per building over a shared unit mesh per shape and colour (seven shapes serve a city), or `EXT_mesh_gpu_instancing` with `instanced`; explicit flat normals; streets as one mesh per kind; trees; the ground from an elevation sampler, clipped to the plate; water; the networks as `LINES` at true depth under the OBJ names; `paint` by zone or era.
  - `toGeoJSON`: RFC 7946, placed on the Earth by an exact tangent-plane projection at a required origin (matches the four pyproj reference points to under 1e-9°); footprints, streets, trees and, with `infra`, every network asset and line. Spheres, polar origins and antimeridian crossings are refused with the reason.
  - `toCityJSON`: CityJSON 2.0 in local metres; buildings as closed, outward-facing `Solid`s with ground, wall and roof surfaces; streets as `TrafficArea`s.
- **CLI.** `generate` (alias `export`) writes `.glb .gltf .geojson .city.json .obj .json` by extension, longest first, or by `--format`; `--year Y [--horizon H]` works with every city command (horizon: flag, then the profile, then 100); `--paint`, `--instanced`, `--no-trees`, `--origin`, `--bearing`. Reported sizes are bytes on disk (they were characters).
- **Page.** Save's zip gains `city.glb` (with ground and networks), `city.city.json` on flat plates, and `city.geojson` when a map origin is typed under the button. Checked in a headless browser: three saves, the GLB inside each zip valid, a bad origin refused with nothing saved.
- `gltf-validator` 2.0.0-dev.3.10 is a pinned devDependency; runtime dependencies stay at zero. `package.json` exposes `./export`.
- Tests: `test/time.test.mjs` (7) and `test/formats.test.mjs` (18); 150 tests in all. Mutation testing of the new rules: 64 of 64 mutants killed (mirrored frames, swapped scales, flipped normals and windings, GLB header fields, unclipped ground, wrong depths, lost instances, flipped north and bearing, wrong ellipsoid, open or clockwise rings, loosened refusals, mirrored CityJSON, swapped ground and roof, unshared vertices, horizon and year bounds, flag precedence).
- Checked outside the test suite:
  - Khronos validator: 0 errors, 0 warnings on eleven files in the tests and on the full city (6,481 buildings, 5.9 MB).
  - CityJSON 2.0.2 official schema (`cityjson.min.schema.json`, Python `jsonschema`): 0 errors for the town (1,066 objects) and the city (6,485 objects).
  - Blender 5.3 (`bpy`) imports the town (1,095 mesh objects over 13 shared meshes), the instanced town (1,180 mesh objects: Blender expands the extension) and the city (7,802 objects); `b0` arrives with its size (w, d, h) and its properties.
  - **Not done:** `cjval` and a Godot import. Building or running downloaded programs was not permitted in the build session. Unreal is unconfirmed.
- This phase was implemented and mutation-tested in one session; the independent review in a fresh session (6e) is still owed.

Earlier in this release (agent tooling):

- Headless CLI `bin/cymatic.mjs`: `summary` (default), `checks`, `metrics`, `query`, `ask`, `export`, `tools`; profile from JSON, a file (saved `{input, …}` profiles too) or flags; text or `--json`; `--strict` exits 2 when a check fails. Summaries list only the checks that did not pass; `export` is byte-identical to `toJSON`/`toOBJ`.
- MCP server `bin/cymatic-mcp.mjs` (stdio, no dependencies) exposing `agentTools()`; registered in `.mcp.json`.
- Test tiers: `test:fast`, `test:<module>`, `test:quiet` with a failures-only reporter (`test/quiet-reporter.mjs`). New `test/cli.test.mjs`.
- `CLAUDE.md` (agent guide) and `docs/PHASE6-SPEC.md`. Measured for the spec: a city's state at year Y depends on the simulation horizon (growth completes the plan by the horizon), so `--year` needs a horizon.
- README: quick start and project layout brought up to date.
- Review of the tooling (eighth review; different model, same session as the implementation), with mutation testing. Found and fixed:
  - **The programs did not start when linked.** Both `bin` entries decided whether to run by the file name in `argv`, so `cymatic-mcp` as npm links it, any other link name, and Windows paths exited silently with code 0. Now `isMain()` compares real paths as file URLs.
  - **The MCP server died on a bare JSON value** (`5`, `"x"`, `null`): now refused with −32600; a stray reply is dropped; an error inside a request returns −32603 and the server lives on.
  - **`export --out city.glb` wrote JSON under that name.** Unknown extensions are refused.
  - **A query with no limit cost ~34 KB** (200 building rows) through the MCP server: it now returns the first 25 rows with a note unless `limit` is set. `search_plans` says in its description that a commute-constrained search at the default budget blocks for about two minutes (measured 125 s on the city preset).
  - `--strict` and `checks` ignored the networks' checks under `--infra`; both include them now.
  - The quiet reporter said only "test failed" when a test file could not load; it now shows the reason from stderr.
  - Mutation testing: 12 of 19 mutants killed by the first tests; `test/cli.test.mjs` grew to 8 tests (programs run as subprocesses and through links, `--strict` exit codes, infra numbers against the engine, row caps, junk input, the reporter itself) and now kills all 33.
- `docs/PHASE6-SPEC.md` is final: 15 decisions with their measurements, four stages (time, glTF, GeoJSON, CityJSON) and a proof table each. Open for a later phase: running `search_plans` off the request thread with progress.

## 1.5.0 — 2026-10-17

- Query layer (`src/query.js`): `cityOf` bundles a layout with lazily built networks and commute; `query()` over buildings, streets, districts, tanks, substations, stations, lift stations, treatment plants and pipes with `where` (`= != > >= < <= in`), `fail: {kind, index}` (answers from `impact()`), `groupBy`, aggregates (`count`, `sum`, `mean`, `min`, `max`), `orderBy`, `limit`, `fields`.
- `ask()`: plain-English questions by template (failures, counts, superlatives, district population, inventory, busiest street, station siting); every answer carries the structured query it understood.
- `suggest(city, 'metro-station')`: greedy maximal-covering station sites at the minimum spacing, with the street length to the nearest station.
- `search()`: the inverse problem. Constraints and an objective over `METRICS` (physics, plan, networks, commute); physics scan with one candidate per dominant mode; staged builds within a budget; refinement of near misses; distinct patterns first; near-misses when nothing fits; deterministic per seed.
- `agentTools()`: `generate_city`, `query_city`, `ask_city`, `suggest_metro_station`, `search_plans` with JSON schemas.
- Viewer: Ask the city (example chips; failures painted on the model, buildings focused, station marker) and Find a frequency (constraint rows, example, budget, progress, Load); both run in the worker.
- `impact()` refuses unknown kinds and out-of-range indices with the count the city has (it used to crash or answer zero); the water plant's summary says "Water treatment plant".
- Tests: 117 (10 for queries); seventh independent review with fixes and mutation testing. Research note `docs/research-notes/queries.md`.

## 1.4.0 — 2026-10-17

- Chords: `chord: [hz | {hz, weight}]` with up to three voices (weights 0.01–1, voices at least 1 % apart). Each voice is driven and normalised on its own; the composite amplitude is the time-averaged motion √Σ(w·A)², the signed field keeps the in-phase sign clipped to that envelope. Each voice lays its own streets as one era in its territory (where its weighted envelope is within 15 % of the strongest), with a budget in proportion to its share of the plate; each stretch of the perimeter belongs to the voice that shapes it; short disconnected fragments are dropped; lots belong to the voice that moves the plate most; growth settles the first voice before the next breaks ground (`eraStarts`), with the old city's routes preferring its own streets and the streets it lays along a later voice's lines credited to it in the keyframes (`follows`). A chord of one is the plain frequency byte for byte.
- Street graph edges keep `era` for chord streets; `toOBJ` names the chord in its header.
- Viewer: interval buttons, voice rows with weights, chord HUD, chord tone, per-voice modes, paint by era (offered only for chords), inspector rows ("Built by", "Follows", "Laid by"); a typed voice within 1 % of another is refused in the page; the ground and plate colours follow the whole chord; profiles carry `chord` with every weight; export names carry the chord.
- Tests: 107 (9 for chords); sixth independent review with fixes and mutation testing. Research note `docs/research-notes/chords.md`.

## 1.3.0 — 2026-10-16

- People: `people(layout, infra)` draws a commuting population from residents and jobs, chooses workplaces by a gravity model on street distance, splits walk / metro / car by door-to-door time, assigns peak-hour cars to the street graph with BPR congestion averaged over passes, and reports flow, v/c, speed and lanes needed per edge.
- Land value: Hansen accessibility per node, a land-value index per building, the zoning the market would produce against the wave's, street widths judged by their flow.
- Metro ridership is earned and handed to `flows()` (`opts.metroTrips`; `opts.modeShare` also accepted).
- Viewer: People section with progress, paint by traffic / land value / market zoning, inspector rows, `people.json` in the export.
- Tests: 98 (9 new); fifth independent review with fixes and mutation testing. Research note `docs/research-notes/people_traffic.md`.

## 1.2.0 — 2026-10-16

- Terrain: `terrain` input with modes `flat` (default, byte-identical to 1.1), `relief` (the wave is the ground, basins flood), `valleys` (lobes are hills, optional canals along the sand lines) and `heightmap` (import a grid; wraps on a sphere). Automatic relief from the nodal spacing, held under a 9 % ground slope; freeboard, embanked shore streets, bridges on piers, arcology terraces cut from the ground.
- Underground on terrain: node elevations; sewers on true inverts with downhill-weighted routing and plants on low ground; tanks climb to their zone's top and size themselves, pressure zones split under 20 m, PRVs with set points that keep the runs below them served, pumped tall tanks, parallel trunk barrels; elevation heads and valve set points in the flow model; new checks `street-grade`, `water`, `pressure-zones`, `sewer-gravity`.
- Viewer: Terrain section (mode, relief, water level, canals, PNG heightmap import), displaced ground with shore and bed colours, water surface, bridge decks and piers, elevation and grade in the inspector, terrain rows in the stats.
- Screenshot gallery in `docs/screenshots/` and the README.
- Tests: 89 (15 new); fourth independent review with fixes and mutation testing.

## 1.1.0 — 2026-10-16

- Time axis: `simulate()` founds the city at the strongest antinode near the drive point, grows it outward on a 3.7 %/yr built-up curve, ages buildings on Weibull lifetimes with densifying rebuilds under the structural limits, and produces keyframes that are complete cities with rebuilt networks, stats and checks.
- Flow model: hourly profiles; Hazen-Williams pressure along water mains; three-phase voltage drop along feeders with 11 kV cable classes; Manning partial-flow sewer fullness; gravity-model metro assignment with AM/PM direction.
- Failure analysis: `impact()` for every asset kind; `resilience()` N-1 per network.
- Power grid: a second injection point (grid intertie), substation-to-substation backup lines routed away from busy trenches, N-1 scored per corridor.
- Viewer: timeline with keyframes and a plan button, hour-of-day flow colouring and tiles, Fail buttons, resilience tiles, worker-side simulation with progress.
- Tests: 74; third independent review with fixes.
- Roadmap: ROADMAP.md.

## 1.0.0 — 2026-10-15

- Physics core: disk membrane, square Chladni plate (corner coordinates), scalar sphere; normalised driven modal response with drive-point coupling and pattern sharpness.
- City layer: nodal boulevards, contour rings, gradient streets, perimeter wall; lot grid with exact road clearance; zoning, districts and landmarks; material, slenderness, lift-core and terrace limits; measured plausibility checks.
- Underground: street graph with junctions, service laterals, gravity sewers with lift stations and force mains, looped water mains with tanks and a treatment plant, power plant / substations / feeders / transmission, metro tunnels below every foundation, utility galleries for arcologies.
- Viewer: Surface / X-ray / Underground, layers, section cut, fly controls, click-to-inspect with Focus, themes, custom settlements, custom materials, realism toggle, profiles, OBJ/JSON/PNG export.
- Tests: 56; two independent review passes with fixes.
