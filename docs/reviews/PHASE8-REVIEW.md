# Independent review: the 1.7.9 fixes and Phase 8 (the game adapters)

Reviewer: a session that built neither. Reviewed 2026-12-25 on branch `claude/9-review`, from d4f2bac.
Diffs: `ba6fd13..90c9ff7` (1.7.9) and `90c9ff7..origin/claude/phase8-spec` (Phase 8). Scripts: `docs/reviews/phase8-scripts/`.

## Verdict

- **1.7.9: pass with fixes.** Every finding of the Phase 7 review is fixed on flat plates, and stock cities clear by a
  check that shares no code with the rule. One regression was found and fixed here (finding 2). Three faults remain that
  cannot be fixed without moving the pinned 1.7.9 bytes (findings 8, 9, 10): they need a decision.
- **Phase 8: fail as delivered, pass with the fixes on this branch.** The catacomb dungeons, its main product, could not
  be walked in the game (finding 1). The grid is what it claims to be: 4 of 36,160 and 26 of 49,476 cells differ from
  the shipped grids, as stated.

## Afterwards (1.8.0)

The open findings 8 to 11 were taken up when this branch was merged: 8 and 9 with the reviewer's patches as proposed, 10 by
joining a stray piece through the shortest link that passes under no building (to the main piece or to one already joined
to it), 11 by reporting `layer-clearance` in every city. The reviewer's own check then finds nothing short in the failing
cases it lists, and the three-voice town 432 + 540 + 648 Hz went from 413 conflicts to none. 12 and 13 are in ROADMAP.md.

## Findings

| # | Severity | What | State |
|---|---|---|---|
| 1 | BLOCKING | Octave mod: solid props close one-cell galleries; the way out cannot be reached | fixed, f34b6b9 |
| 2 | SHOULD-FIX | Sewers on steep relief start up to 134 m deep, and `sewer-depth` says 8.0 m | fixed, 0429526 |
| 3 | SHOULD-FIX | Octave mod: writes mods the game refuses, and three dungeons with one name | fixed, c87c7c8 |
| 4 | SHOULD-FIX | Octave grid: `--key` relabels the file but not its rows; meaningless windows accepted | fixed, ff4078f |
| 5 | SHOULD-FIX | All three adapters accept a sphere and lay its halves over each other | fixed, 18bdb44 |
| 6 | SHOULD-FIX | Resonance: houses on streets, a street through a kept place, an endless loop at width 0 | fixed, 15e2f10 |
| 7 | SHOULD-FIX | Octave grid: a year of growth is cut at another scale than its plan | fixed, 47bf6be |
| 8 | SHOULD-FIX | `layer-clearance` misses crossings on the sphere | open: moves the sphere baseline |
| 9 | SHOULD-FIX | Lift-station wells with no clear place | open: moves the sphere baseline |
| 10 | SHOULD-FIX | Service links run under buildings | open: moves the sphere baseline |
| 11 | SHOULD-FIX | 9 and 10 are silent in a city without an underworld | open: changes the checks list |
| 12 | NIT | Catacomb entrances are not in the layer registry | open |
| 13 | NIT | Smaller points | open, listed below |

### 1. The catacomb dungeons could not be walked (src/adapters/octave.js, `octaveDungeon`)

The game builds every mod prop with `m.deco(e.sprite, x, y)` (its `js/mods.js:543`), which is solid with radius 0.35
(`js/maps.js:183`); the player adds 0.22 (`js/game.js` `solidAt`). In a gallery one cell wide a lamp or a pile of bones is
a wall. `MODS.validate` checks cells, not props, so it passed.
- Reproduction: `walk.mjs` walks a mod by that collision. In the eight mods committed to the game
  (branch `claude/cymatic-dungeons`), **13 of 24 maps** have an unreachable way out, all catacombs (16 of the 24 are).
- The way out is also a door that takes you out, so passages lying only behind it could not be entered.
- Fix: a prop stands only where every open cell and the way out stay reachable; what lies only behind the way out is rock.
  After it: 42 maps from 14 cities, 0 blocked, all valid with 0 warnings. Sol-Luminary's golden hash is re-recorded.
- **The game's `mods/cymatic/*.json` must be regenerated.** I judged the collision from the game's code; I did not play it.

### 2. Sewer depth on steep relief (src/infrastructure.js, `sizeSewers`)

1.7.9 takes each crossing as a point along the pipe. Where the ground falls faster than the pipe, a crossing at the low
end asked the high end for the whole drop. `sewer-depth` read only the low end.
- Reproduction: `{"frequency":432,"preset":"town","terrain":{"mode":"relief","relief":60}}`: 63 runs over 8 m, the worst
  22.55 m; at relief 400, 137 m; at 300 Hz, valleys, relief 150, 134 m. The check said "pass, 8.0 m" each time. It starts
  between relief 15 and 20. Automatic relief does not reach it.
- Fix: such a run goes to its deepest crossing at both ends; the check reads both ends. The baseline does not move.

### 3–7. Adapters

- **3.** `{catacombs: -1, deeps: 4}` made a mod of 4 maps; bad versions, empty names, `javascript:` and
  direction marks were written and then refused by the game. A 40-character city name cut off the stair's number, so all
  three dungeons had one name. A chord was called one note.
- **4.** `--key abcdef` wrote `key: "abcdef"` over rows still in `.,=#H`. The key now names the classes in order.
  Mirrored, empty or NaN windows, part cells and more than 1,000,000 cells are refused.
- **5.** The sphere is refused by name.
- **6.** Streets were tested at sample points up to 80 px apart. 90 Hz town at 4 px/m: 37 overlaps, up to 24 px. The
  distances are exact now. Oakhaven's plan loses one of 134 street pieces, `[771,2022]–[845,1984]`, which crossed the
  hand-made tree at (800, 1980); houses and lamps are the same. **Resonance's `oakhaven-plan.js` must be regenerated**, or
  its `--check` fails. The zone's bytes are now pinned, as spec 8e asks.
- **7.** The window is in city radii, read from the streets standing that year: year 10 of the 300 Hz town was 7.6 m a cell,
  its plan 34.5. `toOctaveGrid` takes `radius`; the command line passes the plan's.

### 8. `layer-clearance` misses crossings on the sphere (src/layers.js, `overlaps`) — open

Streets are straight chords, and two that cross sag by different amounts. The rule measures the distance between them in
space, so a radial gap of 0.2–0.3 m reads as "not over each other" when the strips are narrower than that.
- Failing case: `node clearance.mjs '{"chord":[532.7,665.9],"seed":827,"plate":"sphere"}'`: 32 sewer/water crossings short,
  the worst 0.19 m where 0.45 is needed; the rule reports none. The baseline's own sphere town has 4 (worst 0.34 m).
- Proposed fix: `sphere-flatpair.patch` lays each pair flat on the plane between them. With it the independent check
  finds none.

### 9. Lift-station wells with no clear place (src/infrastructure.js, the wet-well block) — open

The well tries places on its pipes' centre lines only. On a 6 m street the cable leaves no room there.
- Failing cases (`clearance.mjs`): 432 Hz sphere town, 5 of 5 wells short; 667.7 Hz town, seed 682, relief, 10 of 13.
- Proposed fix: `lift-well-offset.patch` also tries up to half a well to either side, taken only when strictly better.
  Wells short: 5 to 1, and 10 to 1.
- What is left stands in zigzag streets (617.3 Hz city, node 7709: some 80 spokes of 14 m width folded 1–2 m apart), a fault of the
  street plan, not of the well.
- With patches 8 and 9 together, nine of the ten baseline profiles keep their bytes; only `sphere` moves.

### 10. Service links run under buildings (src/infrastructure.js:288) — open

The 4 m `service` links that join separate pieces of the street graph ignore footprints, so sewers, mains and cables pass
through foundations. All foundation conflicts I traced are on these links.
- Failing cases: `{"frequency":562.2,"seed":225,"preset":"town"}`, 89 conflicts; the 432 Hz sphere town, 6.
- Proposed fix: choose, among the short candidate links, one that crosses no footprint (`footprintMeets` exists), or carry
  the utilities below the foundation as utility tunnels already do. Not prototyped.

### 11. The rule is silent without an underworld (src/infrastructure.js:975) — open

`layer-clearance` runs only when `magic.underworld` is on. In a sweep of 45 arbitrary profiles **13 had conflicts from 9 or
10; 7 of those reported nothing**. "Every stock city passes" is true for the cities the tests list; the 432 Hz sphere town is
not one of them. Reporting it always would add a check to every city and cost 0.1–1 s.

### 12. Catacomb entrances are not a layer — open

Each entrance is a stair from the street to the gallery at a street node, where the sewers meet: 33 of the default city's 42
stand on a node a sewer runs through. The registry does not hold them, so "every one clear" does not cover them.

### 13. Small points — open

- `liftWells` rounds the bottom to the nearest centimetre, not up (src/layers.js:110): galleries can sit 5 mm short of 1 m.
- `deep-access` says what is left out is "out of reach of any shaft", but whole stretches are trimmed: at a 60 m reach the
  432 Hz town leaves out 2.90 km, of which 0.48 km is within reach.
- The rule is vertical only: shafts stand flush against a sewer, 0 m apart sideways.
- Mid-slope runs are still started deeper than needed on relief when that stays under 8 m.
- `test/adapters.test.mjs`, "a red test of the reach rule", tests the test's own helper, and its assertion is conditional.

## The Phase 7 findings, checked

| | State |
|---|---|
| F1 rule skips meeting streets | fixed on flat plates (0 short on the stock profiles; the same script finds 1,302 sewer/water pairs at ba6fd13); **not on the sphere** (8) |
| F2 shafts stop early | fixed: the 432 Hz town at 150 m keeps 8.41 km, leaves 0.56 |
| F3 fantasy wards | fixed, plan and years |
| F4 bands crossing mid-street | fixed |
| F5, F6 tests | present; four further gaps found by mutation (A1, A2, A3, A12) |
| F7 incremental entrances | equal to a from-scratch placement: 147 and 406 entrances, same nodes and farthest point |
| F8, F9, F10, F11 | fixed; F11's deepest-floor rule had no test until now |

The independent check clips the real rectangles and solves for the least gap. Flat profiles clear to 5 mm: default, town,
megastructure, alien, 540 square, relief, chord 432+540, 211.7 square town, 391 relief town, 740 square with canals, 350
square megastructure. 617.3 Hz and 466.16 Hz at half gravity fail by finding 9, and the rule says so too.

## Mutation pass

Driver: `mutants.py`, on a scratch copy, whole test files, one mutant at a time. None repeats one listed in the CHANGELOG.
"Now" is after the tests this review added.

| | Mutation | Result | Now |
|---|---|---|---|
| A1 | a well without its sump | survived, gap | caught |
| A2 | any sewer may pass through any well | survived, gap | caught |
| A3 | bands along one street compared by position, not by end | survived, gap (latent: only sewers slope today) | caught |
| A4 | narrow street: the sewer held under the main at the low end only | survived, equivalent on the tested cities | |
| A5 | the well takes its first place, clear or not | caught (layers) | |
| A6 | a crossing asks the high end for its full depth | caught (layers) | |
| A7 | a short run under a shaft is dropped | caught (deeps) | |
| A8, A9 | fantasy wards ignore the ward's slenderness; its terrace limit | caught (wards), both | |
| A10 | the metro ignores wells | survived, equivalent: wells end above 12 m, the metro's crown is at 16.85 m or deeper | |
| A11 | an entrance line stops at the shallowest gallery | survived, gap | caught |
| A12 | shafts that serve nothing are kept | survived, gap (61 shafts for 55 at 100 m) | caught |
| B1, B2 | street threshold 110; street wins a tie with ring | caught (adapters), both | |
| B3 | a square plate gets a round rim | survived, gap | caught |
| B4 | the way out is the farthest stair | survived, gap | caught |
| B5 | dungeons may share ground | survived, gap | caught |
| B6, B7 | thinner passages; north and south swapped | caught (adapters), both | |
| B8 | cells the stair cannot reach stay open | survived, equivalent since finding 1's fix removes them again | |
| B9, B10 | houses without their gap; lamps 80 px apart | caught by the zone hash this review added | |
| B11, B12 | the command line drops the city's name; swaps w and h | caught by the CLI test this review added; there was none | |
| F1 | (fix 1) the way out counts as a passage | caught | |
| F2 | (fix 1) passages behind the way out stay open | survived, gap | caught |
| F3 | (fix 2) the low end is not deepened | caught (terrain) | |
| F4 | (fix 2) the check reads the low end only | survived, equivalent while no run starts below the limit | |
| F5 | (fix 6) corner distances ignored | caught | |

**29 mutants: 24 on the reviewed code, 5 on this review's fixes.** First run: 16 caught, 13 survived. Of the survivors, 4 are
equivalent (A4, A10, B8, F4) and 9 were gaps; all 9 are caught now.

## Fix constraints and tests

- `test/baseline-179.test.mjs` 10/10 and `test/time.test.mjs` 12/12 with the network change; nothing re-recorded in either.
- Also run: adapters 14/14, detmath 4/4, cli 9/9, terrain 16/16, infrastructure 16/17 (the "under 3 s" timing test took 9 s
  on the shared machine).
- `overlaps`, `ENGINE_VERSION`, the viewer, `build.mjs`, CHANGELOG, ROADMAP and README are untouched. The network fix changes
  cities on steep relief, so a version bump and a changelog entry are due.

## Not checked

- The game and Resonance running: collision was read from the code, not played.
- `test/page.test.mjs` (Chromium against Node), and the full suite as one run.
- Identity of the adapters' bytes in a browser: the spec claims it, and no test covers it.
- A real `gltf-validator` run (not installed here).
- The sphere's stations and utility tunnels beyond my flat-projection check.
