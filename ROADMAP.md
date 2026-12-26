# Roadmap

Where the Cymatic City Engine goes from a generator (one frequency in, one consistent city out) to a living model that runs, responds, fails and answers questions — and how it stays a clean part for a larger master engine.

Each phase lists what ships, what proves it, and the seam it opens for other engines. Phases are ordered by leverage; later phases build on earlier ones. Status: ✅ shipped · 🔨 in progress · ⏳ planned.

| # | Phase | Status |
|---|---|---|
| 0 | Generator: physics → plan → buildings → structure → underground | ✅ 1.0.0 |
| 1 | Time axis, flow model, failure analysis | ✅ 1.1.0 |
| 2 | Terrain and water | ✅ 1.2.0 |
| 3 | People, traffic, land value | ✅ 1.3.0 |
| 4 | Multi-frequency chords | ✅ 1.4.0 |
| 5 | Query layer and the inverse problem | ✅ 1.5.0 |
| 6 | Export and headless CLI | ✅ 1.6.0 (Godot 4.6.2 import checked in 1.9.0) |
| 7 | Fantasy as mechanics | 🔨 7a wards 1.7.0 · 7b ley 1.7.1 · 7e queries for wards and ley 1.7.3 · 7c layers and catacombs 1.7.4 · 7d deeps 1.7.6 · 7e exports 1.7.7 and page 1.7.8 · independent review failed on one finding, fixed in 1.7.9 |
| 8 | Master-engine integration | ✅ the Octave games' adapters shipped with 1.7.9, reviewed and fixed in 1.8.0 · 8d the Forge's adapter 1.9.0, its look waiting for sleeves |
| 9 | Optional extensions: terrain, traffic, chords, queries, levels | ✅ 1.8.0 (each off by default) |

---

## Phase 1 — Time axis, flow, failure (1.1)

**Time axis.** `simulate(layout, { years, keyframes })` turns the static plan into a growth history. The founding nucleus is the strongest antinode nearest the drive point; growth spreads outward along the street graph with higher-amplitude lobes settling first. Every building gets a build year; buildings age on a Weibull lifetime by type and are replaced, denser where amplitude is high. Each keyframe is a complete city (buildings existing at that year, networks rebuilt for them) with its own stats and checks.

**Flow.** `flows(layout, infra, hour)` runs the networks under load for an hour of the day:
- hourly demand profiles for water, wastewater, residential and commercial power, and rail boardings;
- water: Hazen-Williams head loss along the distribution forest from each tank, pressure at every node, low-pressure flags (below 140 kPa residual);
- power: three-phase voltage drop along feeders with cable R/X by class, loading per cable and substation, under-voltage flags (below 95 %);
- sewers: Manning partial-flow depth ratio per pipe, surcharge flags;
- metro: gravity-model trip distribution between station catchments, link loads on the tunnel tree against line capacity, crowding flags.

**Failure analysis.** `impact(layout, infra, asset)` removes any asset (tank, plant, substation, feeder, trunk main, tunnel, station) and reports the buildings and people cut off or degraded, with alternate paths where loops exist. An N-1 resilience score per network: the worst single failure's share of demand lost.

**Viewer.** A year slider over the keyframes; an hour slider that recolours every network by utilisation and animates flow direction; a Fail button on every inspected asset with the impact shown in red on the model and in numbers in the panel.

**Proof.** Tests: growth is monotone and deterministic; keyframes keep every invariant of 1.0 (clearance, overlap, structure, utilities); hydraulic and electrical formulas against hand-worked cases; conservation of flow; the profiles' means; impact sets are supersets of the removed asset's direct customers; resilience scores in [0, 1]. Independent review before merge.

**Seam.** Keyframes are plain layouts, so anything that consumes a layout consumes a year of history. Hourly results are arrays indexed by the graph's node and edge ids.

## Phase 2 — Terrain and water (1.2)

**Shipped.** `terrain: 'relief' | 'valleys' | { mode, relief, waterLevel, canals, heightmap }`. The signed wave (relief) or its amplitude (valleys) becomes the ground; basins flood into lakes or the sand lines into canals; a heightmap from another engine plugs in as a grid. Automatic relief keeps the ground under a 9 % slope; shore streets are embanked to the freeboard and water is crossed by bridges on piers. Sewers run on true inverts with plants on the low ground; tanks climb to the top of their zones, zones split by static head, pressure-reducing valves cap the basins with set points that keep the runs below them served; the flow model uses elevation heads. Arcologies span their basins and are terraced from the ground.

**Proof (shipped):** sewer inverts fall on the heightfield (every gravity run, checked); static head within 20–56 m at every customer with valves exercised on 40 m of relief; buildings exactly on the ground and never within the freeboard; bridges only where streets cross water; the reported grade matches a recompute; arcology faces to open ground within the limit by brute force; flat mode byte-identical to 1.1.

**Not done (honest gaps):** rivers that flow to the perimeter (water is a level, not a drainage solution); retaining walls, cut-and-fill and approach ramps; metro depth is below the local ground rather than a level alignment; explicit relief far beyond automatic leaves pressure zones the zoning loop cannot finish (checks fail and say so).

## Phase 3 — People, traffic, land value (1.3)

**Shipped.** `people(layout, infra)`: residents and jobs per street node; sampled origins carrying their cells; gravity destination choice on street distance; walk by distance, metro vs. car by door-to-door time; peak-hour cars assigned with BPR delay and averaged over passes; Hansen accessibility and a land-value index per lot; the zoning the market would produce reported against the wave's; street widths judged by the flow they carry; metro ridership earned and carried by `flows()`.

**Proof (shipped):** trips conserved; vehicle-kilometres equal car trips times their paths; flow only on shortest-path trees; BPR and capacity by hand; congestion raises times and moves people to the metro; averaging verified against a last-pass-only mutant; land value monotone in its inputs and rank-correlated with access (ρ ≈ 0.93–0.99); zoning as value bands; determinism.

**Not done (honest gaps):** non-commute trips; signal and turning delay; parking supply; value feedback on growth (densification is still amplitude-led); route choice between equal paths; the emergent zoning is reported, not built.

## Phase 4 — Multi-frequency chords (1.4)

**Shipped.** Two or three drive frequencies. Each voice is driven on its own; the composite amplitude is the plate's time-averaged motion and the signed field the clipped in-phase snapshot. Each voice lays its own streets as an era in the territory it shapes (budget by share of the plate, perimeter from the first voice), lots belong to the voice that moves the plate most under them, and growth settles the voices in order. Intervals one click away in the page; the tone plays the chord.

**Proof (shipped):** a chord of one is byte-identical to the plain frequency; the composite equals the superposition of the single-voice previews point by point on every plate; each voice's boulevards lie on its own nodal set and its streets in its own territory; a faint voice converges to the single-voice city; brute-force clearance and overlap hold on chord cities; lot eras recomputed from the voices; era-0 lots all precede era-1 lots in the history; keyframe networks never fail their checks.

**Not done (honest gaps):** a megastructure whose shell and interior follow different harmonics (voices share one lot grid); scales beyond three voices; a literal two-tone sand figure (the intersections of the nodal sets) is not offered as a plan, by design — see `docs/research-notes/chords.md`.

## Phase 5 — Query layer and the inverse problem (1.5)

**Shipped.** Structured queries over every collection of a city (buildings, streets, districts, tanks, substations, stations, lift stations, treatment, pipes) with filters, failure scenarios, grouping, aggregates and ordering; models built only when a query needs them. A plain-English template front end that shows the query it understood. Station suggestions by greedy maximal covering. The inverse problem: constraints on physics, plan, network and commute metrics; a physics scan over hundreds of frequencies with one candidate per mode; staged builds within a budget; refinement of the closest misses; distinct patterns first and near-misses when nothing fits. Five agent tools with JSON schemas. In the page: Ask the city (answers painted on the model) and Find a frequency (constraint rows, progress, Load).

**Proof (shipped):** query answers equal direct computation from the layout, networks and commute; failure queries equal `impact()`; the English examples map to the queries they should; suggestion gains recomputed; every search candidate regenerated from its profile meets every constraint; the search is deterministic for a seed and stays within its budget; physics-only searches build nothing; agent-tool schemas match the engine's tables. Seventh independent review: two blocking defects (accessibility read as zero, refinement outside the given frequency range) and eight more fixed; every fix mutation-tested (11 of 11 mutants caught, plus the reviewer's 7).

**Not done (honest gaps):** chords are not searched; the English parser covers templates, not paraphrase; no joins or disjunction in queries; suggestions only for metro stations; one candidate per mode can still miss a frequency of the same mode that a plan-level threshold needs (refinement recovers some); near-misses are ranked by the stages they reached; a 16-city search on the full city preset takes about a minute.

## Phase 6 — Export and headless CLI ✅ (1.6.0)

Shipped: `src/export.js` (glTF 2.0 with shared meshes and optional `EXT_mesh_gpu_instancing`, GeoJSON with an exact tangent-plane projection, CityJSON 2.0), `cityAt()` for any year of a growth, and `cymatic generate <profile> --year 80 --out city.glb`. Decisions and proofs: `docs/PHASE6-SPEC.md`. Checked beyond the tests: the official CityJSON 2.0.2 schema and a Blender 5.3 import. The independent review (2026-11-19) and its fixes, including deterministic math so the page and the CLI write the same bytes, and `cjval` 0.10.0 on eleven cities, are recorded in CHANGELOG 1.6.0; a second independent review of those fixes (2026-12-03) passed them with fixes and nothing blocking; its two open items (a profile's year honoured only by the CLI, and the large-city ground grid untested) are closed in 1.7.2. Still open: a Godot import (`scripts/godot/check_import.gd` does it in one command where Godot 4.3+ can run; the cloud sessions could not run it) and Unreal, which is unconfirmed.

The original brief: glTF with instancing (Blender, Unreal, Godot), GeoJSON with a chosen origin for GIS, CityJSON, and `cymatic generate profile.json --year 80 --out city.gltf` so other engines call it without the page.

Proof: exported files validate in their reference validators; round-trip of a profile through the CLI reproduces the viewer's city byte for byte.

## Phase 7 — Fantasy as mechanics

Spec with measurements and decisions: `docs/PHASE7-SPEC.md` (stages 7a wards, 7b ley, 7c layers and catacombs, 7d deeps, 7e wiring and review). sleeves approved its five calls as recommended on 2026-11-22. **7a (wards) built** on branch `claude/phase7a-wards`: `magic.wards`, per-ward limits and networks, `layout.wards[].dependent`, `impact({ kind: 'ward' })` (CHANGELOG 1.7.0). **7b (ley) built** on `claude/phase7b-ley`: `magic.ley`, nexuses, Gabriel lines with capacity, taps, a plant only for the shortfall (CHANGELOG 1.7.1). **7e's queries for wards and the ley** came early on sleeves' ask (CHANGELOG 1.7.3): collections `wards`, `nexuses`, `leyLines`, a building's `ward`, `substation` and `nexus`, and English questions about them; `galleries` and `deepRoads` follow with 7c and 7d. **7c (layers and catacombs) built** (CHANGELOG 1.7.4): the layer registry and `layer-clearance` over every layer, run on the stock cities first. It found utilities meeting at one depth where streets cross, and the megastructure's corridor tunnels running through foundations; both are fixed (water mains at 2.1 m, sewers under every crossing, tunnels below foundations, `docs/research-notes/street-section.md`). Catacombs around nexuses or landmarks, with entrances within 250 m. **7d (the deeps) built** (CHANGELOG 1.7.6): deep roads on the octave below, 6 m under everything, and shafts from streets without a metro so that every point is within 800 m of one. **7e built** (CHANGELOG 1.7.7–1.7.8): the ley, catacombs and deeps in glTF and GeoJSON, and in the page with a Magic panel and a ward painter; profiles carry `magic`. **The independent review** (2026-12-04) failed the phase on one blocking finding: `layer-clearance` compared two streets that meet only at their node, and sewers ran through mains there. Fixed with every other finding in 1.7.9 (CHANGELOG). Next: a second review of the 1.7.9 fixes in a fresh session, as Phase 6 had.

Themes currently rename and recolour. Next: ley lines as a real network with capacity and nodes; per-district physics overrides (gravity, material strength, pressure) as wards; underworld layers below the utilities (catacombs, deeps) with their own access rules; magical power sources as plants with different siting rules. Same engine, different constants and extra layers, all reported honestly by the checks.

Proof: a fantasy profile with Earth constants reproduces the realistic city; every extra layer obeys the clearance and overlap rules of the layers above it.

## Phase 8 — Master-engine integration

Kept open from the start rather than done at the end:

- **Pure functions, plain data.** Every stage is JSON in, JSON out, deterministic from a profile. No DOM, no globals, worker-safe.
- **Stable contracts.** `layout`, `infra`, `keyframes[]`, `flows`, `impact` are documented shapes (README → Data contract); changes bump `meta.engine`.
- **Pluggable fields.** Terrain, climate or magic fields from other engines enter as scalar fields with gradients.
- **Shared graph.** `infra.graph` is an ordinary weighted graph other engines can route agents, trade or traffic over.
- **Profiles as identity.** Other engines reference a settlement by profile (plus year) and regenerate on demand instead of storing geometry.
- **Events out.** The simulation emits a plain event log (built, replaced, lift station added, substation split, failure impact) that a narrative or RPG engine can consume.

When the other engines are known, this phase adds adapters in both directions and a shared profile schema.

**How many adapters.** There is no fixed number: an adapter is a thin translator over one contract (a profile plus a year in; a layout, its networks and its events out), so each engine that wants cities gets one, and they do not interfere. Seven doors are already open without any adapter:

| Door | Who can use it today |
|---|---|
| glTF 2.0 | Godot, Blender, Unreal, Unity, three.js, Babylon: the 3D city with its networks |
| GeoJSON | QGIS, Mapbox, Leaflet, deck.gl, a globe: footprints, streets, networks and facilities in longitude and latitude |
| CityJSON 2.0 | city-model tools (cjio, 3DCityDB, ninja): buildings as solids with semantics |
| OBJ and layout JSON | anything that reads a mesh, or wants every record |
| `cymatic` CLI | any engine that can run a command: `generate`, `ask`, `query`, `search` |
| MCP server (`cymatic`) | any agent: `generate_city`, `query_city`, `ask_city`, `suggest_metro_station`, `search_plans` |
| ES modules | any JavaScript engine, in a page, a Worker or Node |

What an adapter adds on top is the target's own vocabulary, in both directions: for a game engine, scenes and prefabs per building kind, navigation meshes from the street graph, spawn and quest points from the event log; for an RPG, towns as places with districts, factions from wards, and the failure model as story hooks; for a map or tabletop tool, printable plans at a chosen scale; and back into this engine, terrain, climate or magic fields from the other engine as scalar fields.

## Phase 9 — Optional extensions

The gaps each phase recorded, built as additions you turn on. **Rule for every item: off by default, one profile key (and a page toggle and CLI flag) turns it on, and with it off every existing profile gives the same bytes as before** (the golden hashes and `test/page.test.mjs` prove it). Each is its own stage with a spec and an independent review, built only when asked for.

**Shipped in 1.8.0**, all of it, with 9l Levels. As built: `docs/PHASE9-SPEC.md`.

**Left over.** Clearance on slopes and sewers under deep lakes were settled in 1.8.1. Local streets cross lakes that nothing stands on (about 138 km of bridges in the default relief city): they are the pattern, and stay (sleeves, 25 Dec 2026). Parking and signal delay fail in some cities with those stages on. Catacomb entrances are not in the layer registry: 33 of the default city's 42 stand where a sewer passes. Gallery depths under a lift station are rounded, not rounded up (5 mm). Spokes that zigzag along a crest of the plate are still in the plans; since 1.9.0 their lift stations stand off their nodes, clear of everything (straightening the spokes would redraw streets, and is sleeves' call). The figures cited in the river, wall and traffic code were checked in 1.9.0 (`docs/research-notes/rivers_walls_traffic_checked.md`): none was changed, and the rivers are wider than measured streams, also his call.

| Stage | Turned on by | What it adds | Proof |
|---|---|---|---|
| 9a Rivers | `terrain.rivers: true` | Water that drains: flow accumulation on the ground, rivers from the basins to the plate's rim, bridges where streets cross them, sewers kept clear | Every river cell flows downhill to the rim; every crossing is a bridge; off = same bytes |
| 9b Earthworks | `terrain.earthworks: true` | Retaining walls, cut and fill, and approach ramps for embanked shore streets and bridges | No street over the grade limit; every bridge has ramps; walls stand by the structural check; off = same bytes |
| 9c All trips | `people({ trips: 'all' })` | School, shopping and leisure trips by time of day, beside the commute | Trips conserve per origin; the commute alone reproduces today's numbers |
| 9d Signals and turns | `traffic.signals: true` | Intersection delay (Webster's formula) and turning penalties in the assignment | On a known test grid the delay matches Webster's formula; off = same bytes |
| 9e Parking | `traffic.parking: true` | Parking supply per lot against demand; search time added to car trips | Spaces counted per zone; car share falls where supply is short |
| 9f Value feeds growth | `growth.valueFeedback: true` | Land value from the commute model steers where the city densifies (today the wave's amplitude does) | Growth differs only when on; the densest districts move toward the most accessible |
| 9g More voices | `chord` with 4–6 voices | Larger chords; each voice still lays its streets in its own territory | 1–3 voice profiles give the same bytes; every voice has streets |
| 9h Shell and interior | `shellChord` (megastructures) | The outer shell follows one chord, the interior another | Shell and interior networks connect; off = same bytes |
| 9i Looser English | `ask(…, { paraphrase: true })` | Synonyms and word order around the same templates (still no language model; it shows the query it understood) | A paraphrase suite maps to the same queries; unknown questions still refused |
| 9j Chord search and joins | `search({ vary: { chord: true } })`, `or` and joins in `query` | The inverse search over chords; queries that combine collections | Every result regenerated and re-checked, as for single frequencies |
| 9l Levels | the page's Levels menu, `cityLevels()` | Every level from the skyline to the deeps with its layers, counts and heights; one alone, any mix, or all at once pulled apart | Bands equal the extremes of the pieces; every piece in one layer; looking changes no byte |
| 9k Long horizons ✅ 1.7.5 (no key needed: horizons up to 100 years keep their bytes) | `growth.pace: 'scaled'` | Growth paced so a 500- or 1000-year horizon fills the plan as a 100-year one does (today year 500 of 1000 is a single building) | Built share at half the horizon within 10 % of the 100-year figure; 100-year profiles keep their bytes |
