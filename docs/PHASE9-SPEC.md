# Phase 9 — Optional extensions, and the levels view: spec

Status: **in build, 2026-12-25.** Drafted 2026-12-04 against 1.7.9 (the draft was shown to sleeves in chat with seven
calls, which were left open). On 2026-12-25 sleeves asked for the engine to be updated "across every single part" with
an option "to see a drop down of each individual level and layer at once". The seven calls are therefore **taken as
recommended, not ruled one by one**; any of them can be reversed, because every stage is off by default.

**The rule for every stage (ROADMAP):** off by default; a profile key (and a page control and a CLI flag) turns it on;
with it off, every existing profile gives the same bytes as before, apart from the version string. The golden hashes in
`test/time.test.mjs` and `test/baseline-179.test.mjs` prove the "off" half.

## Profile keys (one shape, read by `generateCity`, kept in `meta` only when given)

```js
{
  terrain: { mode, rivers: true | { share, minLakeDepth }, earthworks: true | { wallAt } },   // 9a, 9b
  traffic: { signals: true | { cycleMin, cycleMax }, parking: true | { … }, trips: 'commute' | 'all' },   // 9d, 9e, 9c
  growth: { valueFeedback: true | 0..1 },                                                     // 9f (true = 0.5)
  chord: [ …1 to 6 voices ],                                                                   // 9g
  shellChord: [ …1 to 6 voices ],                                                              // 9h, megastructures
}
```

Unknown keys and values of the wrong type are refused with a message that names the key, like `magic`'s.
`people(layout, infra, { trips })` still accepts the option directly; without it, `meta.traffic` decides.

## Measured on 1.7.9 (default city, 432 Hz, unless named)

| Area | Today |
|---|---|
| Terrain, `relief` | 14.1 m of relief; 38 sinks on a 256² grid; filling them raises 45 % of the plate; 753 bridges; steepest street 7.4 % |
| Terrain, `valleys` | 6.6 m; 354 sinks; filling raises 14 %; no bridges without canals; steepest street 9.7 % |
| Water that would drain | cells draining over 0.2 % of the plate: 3.6 % (relief), 5.0 % (valleys); 715 and 990 street pieces cross them with no bridge |
| Commute | 152,583 commuters, 2.4 km and 14 min a trip; walk 21 %, metro 10 %, car 69 %; 20,116 cars at the peak |
| Congestion | busiest street at v/c 0.36; 0 km congested |
| Growth | densifies where the wave's amplitude is high; land value does not feed back |
| Chords | 1, 2, 3 voices take 1.1, 1.9, 2.4 s; a fourth is refused |
| `ask` | 16 templates; "how many buildings are there", "count the buildings", "what is the number of buildings", "buildings: how many?" all refused |

## Stages

### 9a Rivers — `terrain.rivers`
- Priority flood from the rim. A basin deeper than `minLakeDepth` (1 m) becomes a **lake** that spills at its lowest rim;
  shallower sinks are filled into the slope. D8 flow on the filled surface, accumulated; cells draining more than
  `share` (0.2 %) of the plate are a **river**, widening with the square root of what drains through it.
- Rivers reach the rim or standing water. Streets that cross one are **bridges** (the existing bridge model); no building
  stands in one. Sewers and mains treat the bed as an obstacle and pass under; `layer-clearance` gains the bed.
- Checks `river-drainage`, `river-crossings`. glTF group `rivers`, GeoJSON kinds `river`, `lake`; query collection `rivers`.
- **Proof:** every river cell's path ends at the rim or standing water and never rises; every crossing is a bridge; off = same bytes.

### 9b Earthworks — `terrain.earthworks`
- Approach ramps at the grade limit for embanked shore streets and bridge ends; cut and fill where a street's grade is
  over its limit (6 % arterials, 10 % local: design choices, see `research-notes/rivers_walls_traffic_checked.md`); a **retaining wall** where cut or fill is over `wallAt` (1.5 m).
- A wall is checked for overturning and sliding against Rankine earth pressure. Cut and fill volumes reported and balanced.
- **Proof:** no street over its limit; every bridge has ramps; every wall stands; off = same bytes.

### 9c All trips — `traffic.trips: 'all'`
- School, shopping, leisure and other trips by hour beside the commute, at published US NHTS 2022 rates by purpose.
- **Proof:** trips conserve per origin; with only the commute, today's numbers come back exactly.

### 9d Signals and turns — `traffic.signals`
- Signals where arterial meets arterial, or four or more ways on a street over v/c 0.3 at the peak. Delay by Webster's
  formula with a cycle from the junction's flows; turning penalties in the assignment.
- **Proof:** on a test grid the delay equals Webster's formula by hand; off = same bytes.

### 9e Parking — `traffic.parking`
- Spaces per lot by zone; demand from car trips that end there; the **search time** a short supply adds, which moves
  trips to walking and the metro.
- **Proof:** spaces counted per zone; the car share falls where supply is short; off = same bytes.

### 9f Value feeds growth — `growth.valueFeedback`
- Densification follows a blend (half and half by default) of the wave's amplitude and the commute model's land value.
- **Proof:** growth changes only when on; the densest districts move towards the most accessible (measured); the plan at the horizon is unchanged.

### 9g More voices — chords of 4 to 6
- **Proof:** 1 to 3 voice profiles keep their bytes; every voice has streets; eras run in voice order.

### 9h Shell and interior — `shellChord` (megastructures)
- The outer shell follows one chord and the interior another; their networks join at gates in the shell.
- **Proof:** shell and interior street networks are one connected graph through the gates; off = same bytes.

### 9i Looser English — `ask(city, text, { paraphrase: true })`
- Synonyms and word order round the same templates, no language model; the answer shows the query it understood, and
  unknown questions are still refused.
- **Proof:** a paraphrase suite (the four refusals above among them) maps to the same queries as the plain forms; a refusal suite stays refused.

### 9j Chord search and joins — `search({ vary: { chord: true } })`, `any` and `join` in `query`
- The inverse search over chords of two and three voices; "or" groups and joins across collections by index field.
- **Proof:** every result is regenerated and re-checked; a join equals the same join done by hand.

### 9l Levels — the page's Levels menu
- `cityLevels(layout, infra)` (`src/levels.js`): every level of a city from the sky to the deeps, each with its layers,
  counts and measured depth or height band, read from the city itself.
- The page: a Levels dropdown listing every level and every layer with its depth band and count. Tick any mix, show one
  alone, or **all at once, pulled apart** into a stack with one labelled plate per level.
- **Proof:** the bands equal the extremes of the elements themselves; every element belongs to exactly one layer and every
  layer to one level; the page shows what the ticks say; the profile and every exported byte are unchanged by the view.

## Calls, taken as recommended
| | Question | Taken |
|---|---|---|
| **O** | Order | All at once, in parallel branches (the draft: terrain, traffic, growth, chords, queries) |
| **R** | Rivers: lakes or carved channels? | Lakes deeper than 1 m, filled slope elsewhere; rivers drain 0.2 % of the plate or more |
| **E** | When does a slope need a wall? | Over 1.5 m of cut or fill |
| **T** | Trip rates | US NHTS 2022 by purpose |
| **S** | Which junctions get signals | Arterial meets arterial, or four or more ways over v/c 0.3 |
| **F** | Growth blend | Half amplitude, half land value |
| **P** | Pictures before each merge | Yes: shown to sleeves before anything is merged |

## As built

All ten stages and 9l, merged from four parallel branches into 1.8.0 (2026-12-25). Measured on the default 432 Hz city
unless said otherwise.

- **9a, 9b.** Relief: 66 rivers (12.2 km), 16 lakes, 5,987 → 4,402 buildings; both stages: 1.15 million m³ of fill, 22.5 km
  of walls up to 3.0 m, no street over 6 % (arterial) or 10 % (local). Shallow hollows are filled, so the ground rises by up to
  `minLakeDepth`. Islets reachable only over deep water stay unbuilt. Tests came after the code here; the mutations stand in.
- **9c to 9e.** 794,064 trips a day; 22 signals (63 junctions with every trip on), 118,860 open spaces, 48 % full (60 % with every
  trip on); mean commute 13.96 → 17.84 min with all three. Parking fails in the 540 Hz square, the 300 Hz alien sphere,
  the 432 Hz relief city and a three-voice chord; signal delay fails in the megastructure. Reported, not hidden.
- **9f.** A small effect: buildings move 0.8 years on average, and the five densest districts stay the same. The spec's proof
  ("the densest districts move toward the most accessible") holds as a tendency, not as a new ranking.
- **9g.** Six voices cost 5.3 s to build; every voice lays street unless `voice-streets` names it.
- **9h.** The wall stands at 0.7 of the plate, gates 150 to 400 m apart: design choices, unsourced. Not on the sphere.
- **9i.** 77 paraphrases read, 47 questions still refused, 6 refused as ambiguous.
- **9j.** 12 towns searched by chord in 20 s.
- **9l.** Ten levels, 30 layers with those of the other stages.
- **After 1.8.0** (1.8.1): clearance is measured by height on slopes, and sewers go round deep water; the 9a figures for sewers
  above are 1.8.0's.
- **Off is off** for every plan (`test/baseline-179.test.mjs`). Networks also moved where 1.7.9 had pipes in conflict: 19 of 23
  random profiles in the review. The two cities that moved did so for bug fixes (its header says which).
- **Call P** (pictures before each merge): the stages were merged into one local branch first and shown together; nothing was
  published or pushed before that.
