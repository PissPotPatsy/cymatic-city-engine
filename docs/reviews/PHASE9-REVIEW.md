# Independent review of Phase 9 (1.8.0), 2026-12-25

Reviewed: `9c4a73d..2dd0dc1`, by a session that had not seen it being built. Fixes are on `claude/9-final-review`.

## Verdict

**Not ready to release as handed over: two blocking findings are open or need the owner's hand.** The suite is red at
2dd0dc1 (golden hashes, B1), and the network build misses its own 3 s test (B2, timed on a machine that was not quiet).
Two profiles stopped the build with an error; both are fixed. The rest of the phase holds up: in 50 combined random cities
there was no NaN, no invalid glTF and no non-determinism, Node and Chromium agree on two cities with nearly every
extension on, and no threshold was found loosened to pass a city.

## Afterwards

B1: the growth pins are re-recorded, with the reason, in `test/time.test.mjs`. B2: on a quiet machine the build took about 4.5 s
against 2.5 s; the overlap search was rewritten with the same bytes and it takes about 2.8 s (3.0 s against 2.9 s from a cold
start). F9: the CHANGELOG and the spec say it. F7, F8 and N4 are open (ROADMAP.md, `memory/HANDOVER-2026-12-25.md`). The full suite
after that: 403 passed, 1 failed (the 3 s limit, with two suites sharing two cores; it passes alone).

## Findings

| # | Severity | Finding | State |
|---|---|---|---|
| B1 | BLOCKING | `test/time.test.mjs` "growth is pinned" fails at 2dd0dc1: all three golden cities | Open: needs re-recording by the owner |
| B2 | BLOCKING until timed on a quiet machine | "infrastructure for a city builds in under 3 s" fails | Open |
| F1 | SHOULD-FIX | Megastructure with a long corridor, the ley and catacombs stops: "entrance placement did not converge" (1.7.9 too) | Fixed c35421f |
| F2 | SHOULD-FIX | Alien city with earthworks stops: "Set maximum size exceeded" | Fixed 54d970f |
| F3 | SHOULD-FIX | Pump chambers with the floor above the roof; the clearance rule cannot see a conflict with one | Fixed 1faebe4 |
| F4 | SHOULD-FIX | Links over rivers and lakes are not bridges in the street graph, queries or catacombs | Fixed 5c2856a |
| F5 | SHOULD-FIX | The page gives a river bridge the wrong deck height | Fixed b36ebcd |
| F6 | SHOULD-FIX | A year of growth reports the finished plan's walls, gates, voices and crossings as that year's | Labelled 28b9789; figures still the plan's |
| F7 | SHOULD-FIX | `layer-clearance` compares depths below each element's own ground, not heights: on slopes it can pass a real conflict | Open: decision |
| F8 | SHOULD-FIX | Sewers across deep lakes go below the 8 m limit; one year frame also has a wet well in a lake bed | Open: decision |
| F9 | SHOULD-FIX | "Off means off" is narrower than the spec says: most plain towns have moved networks | Open: wording |
| N1 | NIT | A wet well beside its sewer took a farther clear bank over a nearer one | Fixed 6a8600d |
| N2 | NIT | Bridge approaches could fall faster than the ramp grade (synthetic case only) | Fixed 5c7b1f1 |
| N3 | NIT | Reset in the Levels menu leaves a sphere cut open | Fixed b36ebcd |
| N4 | NIT | Smaller page and model points, below | Open |

### Reproduction

- **B1.** `npm run test:time`. It fails the same way without my commits, and they do not change these frames. Plain and
  valleys: the frames equal 1.7.9 once the `layer-clearance` check, now reported in every city, is left out. Chord
  432 + 540 Hz: the plan is unchanged, but networks, events and growth history moved, because its stray links moved off the
  buildings (144 clearance conflicts in 1.7.9, 0 now). The change is justified; the hashes were not re-recorded.
- **B2.** `node --test --test-name-pattern="under 3 s" test/infrastructure.test.mjs`. 3,032 ms inside the suite, then three
  failures of three on its own, at a load of about 1.8 on 2 cores. In one script on the same machine, the 517 Hz square city
  took 2.6 to 3.5 s in 1.7.9, 4.8 to 8.2 s as handed over and 5.1 to 9.7 s now; load was rising, so the ratio is rough.
  The clearance rule now running in every city is a likely cause; I did not profile it.
- **F1.** `{ chord: [432, 540, 648], preset: 'megastructure', magic: { ley: true, underworld: { catacombs: true } } }`. No
  entrance at a street corner is within 250 m of the middle of a street over 500 m long. Such streets now get no gallery.
- **F2.** `{ frequency: 474.4, plate: 'square', seed: 880, preset: 'alien', terrain: { mode: 'valleys', rivers: true, earthworks: true } }`.
- **F3.** `{ chord: [432, 540], preset: 'megastructure', gravity: 0.38, seed: 5, terrain: { mode: 'valleys', canals: true, rivers: true } }`:
  12 of 22 wells, for example roof at 6 m and floor at 3.78 m.
- **F4.** Town, square, seed 554, chord 404.7, 674.8, 315, 530.9, 588.8, 259.6, valleys with rivers. Up to 33 such links in
  one city of the sweep. `river-crossings` still counts only the plan's streets. Links over standing water without
  `terrain.rivers` were left as in 1.7.9.
- **F5.** Town 300 Hz, relief 15 m, rivers: the page said -5.3 m for a deck at 1.9 m.
- **F6.** Town 432 Hz, relief 40 m, rivers and earthworks, year 20: the check said 5,846 wall sections, 124 stood. A shell not
  yet begun had "25 gates". The values now end in "(the finished plan)"; `stats` still holds the plan's numbers, and
  `street-grade` (without earthworks) and `water` are unlabelled, as in 1.7.9.
- **F7.** City 432 Hz, relief 40 m: measured in heights, a station passes 0.96 m under a foundation with earthworks and 4.15 m
  without, where 4.5 m is needed. Megastructure 432 Hz, relief 30 m, no earthworks: a utility tunnel overlaps a foundation by
  4.66 m. All report "every one clear". Older than Phase 9; earthworks widen it. Fixing it moves bytes on every slope.
- **F8.** City, square, 478.2 Hz, seed 232, valleys with rivers: 8.6 m, under a lake bed 6.1 to 6.2 m below the street, where
  cable, main and sewer stack on one bridge. F2's city: 12.2 m as a plan, 16.4 m at year 82. Alien, square, seed 653, chord 304.1,
  378.1, 393.1, 676, 354.2, valleys, rivers, earthworks, year 83: 10.7 m, and a wet well through a lake bed (-2.07 m where
  0.9 is needed); its plan passes. The checks report these honestly.
- **F9.** See the next section.
- **N4.** By reading: pressing Run twice draws the signals twice; a gate picked in a year frame can read "Gate 17 of 3"; the
  page draws a pump chamber slightly shorter than the rule's box; the side inlet of a well on the bank is in no layer (10
  inlets measured, none in conflict); places farther along the sewers are not searched strictly nearest first.

## The exemptions in the clearance rule

`along` exempts only the sewers a well slid along, and a chamber only the tunnels at its own node. No hidden conflict was found
through `along` in the sweep. The chamber did hide its own box (F3). Two mutants that widened the exemptions survived the
targeted tests; the well test now covers both.

## Off means off

Of 23 random plain profiles (no Phase 9 key; no alien cities), every plan equals 1.7.9 and 19 have different networks: 17
because links moved, 2 because wells moved. In six of the 19 I counted conflicts: 1.7.9 had 2 to 145, now 0. So the
exceptions are justified. `test/baseline-179.test.mjs` describes its own ten cities truthfully, but the spec's "every existing
profile gives the same bytes" is not true of the networks, nor of growth in chord cities whose links moved. The CHANGELOG has
no 1.8.0 entry yet: it should say this.

## Sweep

50 seeded profiles: town, city, megastructure, alien, sphere; 1 to 6 voices, shell chords, rivers, earthworks, canals, traffic,
magic, value growth, year frames; each with glTF (validated), GeoJSON, CityJSON, OBJ, every query collection and the ask
templates. 13 were built twice: all equal. Two stopped with an error (22: F2, 31: F1). Five failed a check:

| Profile | Failed check |
|---|---|
| 6, alien, year 83 | `sewer-depth` 10.7 m; `layer-clearance`, 1 conflict (F8) |
| 17, sphere town, 3 voices | `signal-delay` 102 s a car, one junction over capacity |
| 25, city, 305.3 Hz | parking: 10.0 min to find a space, 2 of 162 cells over capacity |
| 36, city, 478.2 Hz | `sewer-depth` 8.6 m (F8) |
| 46, sphere town, valleys | `street-grade` 15.6 % |

16 were repeated after the fixes: all build, no new failure; 22 now builds and fails `sewer-depth` (16.4 m). Slowest run 94 s,
an alien city, on a loaded machine. Commits landed during the sweep, so not every profile ran on the same code.

Node and Chromium: 16 outputs of two combined cities compared. 14 were equal at once; the two year frames differed only in the
`infraMs` timing field, found by comparing 125 parts.

## Mutants

26 new mutants, run against the tests aimed at them, not the whole suite. **23 killed, 3 survived
(C4, C14, C24).** Seven of the 23 (C5, C6, C17, C18, C21, C22, C25) had survived first and are killed by tests added here.

| Mutant | Result |
|---|---|
| C1 stray link takes the first candidate | killed, layers |
| C2 a piece joined late cannot be joined to | killed, layers |
| C3 wells never leave their own pipes | killed, layers |
| C4 one sewer in a tunnel makes a chamber | **survived**: no station with mixed sewers among 80 in three cities; no difference seen |
| C5 a slid well is entered by every sewer | real gap, test added, killed |
| C6 a chamber opens off any tunnel | real gap, test added, killed |
| C7 sphere pairs not laid flat | killed, layers |
| C8 sphere bounds without the sag | killed, layers |
| C9 a far crossing starts the run too deep | killed, terrain |
| C10 no pumped crossings | killed, rivers |
| C11 no lift ahead of a bed | killed, rivers |
| C12 spherical tunnel tested at the chord | killed, layers |
| C13 the final rule does not see the beds | killed, rivers |
| C14 wells placed blind to the beds | **survived**: no difference in the clearance of seven cities tried |
| C15 a year keeps every wall | killed, earthworks |
| C16 value growth without the horizon cap | killed, value-growth |
| C17 a cut wall stands up in the levels | real gap, test added, killed |
| C18 CityJSON roads lose their part | real gap, test added, killed |
| C19 the main network is the largest | killed, shell |
| C20 strays join across the wall | killed, shell |
| C21 plants beyond deep water | real gap, test added, killed |
| C22 utility tunnels ignore the beds | real gap, test added, killed |
| C23 the page drops an early Run | killed, page |
| C24 deepest sewer ignores the upper end | **survived**: no difference in the cities searched |
| C25 GeoJSON lake holes wound as outlines | real gap, test added, killed |
| C26 the chamber floor before F3 | killed by F3's test |

## Tests run

62 passed, 0 failed: layers, shell, deeps, value-growth, voices, levels. 97 passed, 1 failed (B1): baseline-179, time, rivers,
earthworks, detmath, bundle. 49 passed, 1 failed (B2): infrastructure, terrain, simulation. 6 passed, 0 failed: page, with
Chromium. Each fix had a test seen red before it.

## Not checked

- The whole suite on the final commit; and city, people, query, chord, joins, paraphrase, signals, parking, trips, wards, ley,
  cli, export, formats and adapters suites, which I did not run.
- B2 on a quiet machine, and where the time goes.
- C4, C14 and C24 against the whole suite.
- Chord search, loose English and joins beyond reading and the ask templates in the sweep; the pulled-apart stack, parking paint
  and signals by eye; the page on a phone-sized screen.
- 13 of the 19 plain profiles whose networks moved: their conflicts were not counted.
- The formulas behind signals, parking, trips and retaining walls against their sources.
