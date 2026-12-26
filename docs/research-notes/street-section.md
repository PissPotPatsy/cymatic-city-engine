# The street cross-section and the clearance between layers (Phase 7c)

Why the engine places each buried utility in its own slot across the street, why the shallow utilities sit at
the depths they do, and what the `layer-clearance` rule does and does not check.

## What was found

Phase 7's spec said to run the new clearance rule on the existing layers before adding catacombs. On engine
1.7.3, before any change:

- The builder records every street utility on the street's centreline. Read that way, every street fails: the
  sewer and the water main share a centreline and depths. In the default 432 Hz city that gave 25,675 sewer/water
  conflicts, plus 8,600 transmission/water and 7,471 power/sewer.
- With each utility in a slot across the street (below), the streets pass, but junctions fail. Where streets
  meet, utilities cross. Water mains (1.5 m cover), 110 kV cables (1.5 m) and the shallow end of every sewer run
  (crown at 1.5 m) were all at the same depth. The default city had 7,903 sewer/water, 2,714 transmission/water,
  666 sewer/transmission and 982 power/sewer crossings short of clearance.
- In the megastructure, the long straight corridors that join the pieces of the plan pass under 29 terraces.
  Their utility tunnels (6–9 m) ran through the terraces' foundations (down to 18 m and more).

sleeves chose on 2026-12-03 to fix all three, not to explain them away.

## The cross-section

| Utility | Slot | Depth (top of the element) | Size |
|---|---|---|---|
| Sewer | centreline | 1.5 m at the head of a run, deeper where it crosses (below) | its diameter |
| Water main | 3 m to the right of the edge's a → b direction, or as far as the street allows | 2.1 m | diameter × barrels wide, one diameter high |
| 11 kV power cables | under the far verge, 1.5 m in from the street's edge (at least 1 m from the centre) | 0.9 m | a 0.6 × 0.3 m cable bank |
| 110 kV transmission | 0.75 m in from the same edge (at least 1.75 m from the centre) | 1.5 m | 0.6 × 0.3 m |
| Utility tunnel (arcologies) | centreline | 6 m, or below a foundation it passes | 3 × 3 m |
| Metro | centreline | the network's depth | 6.3 m bore |
| Catacomb gallery | centreline | below everything above it | 2 × 2.4 m |

- **Sewer on the centreline, water main to one side, power on the other side.** This is the usual arrangement:
  the sewer, the deepest and least flexible pipe, runs down the middle where manholes are reachable. Water and
  power go to the sides.
- **Horizontal separation (1.7.5).** The water main's slot is 10 ft (3.05 m) from the sewer, edge to edge, sized
  per street from both pipes. Where the street is too narrow for that (2–5 streets per stock city), the main sits
  as far out as the street allows and the sewer runs 18 in below it along the whole street, as Illinois 35 IAC
  604.1440(a)(2) allows. The check is `water-sewer-separation`. (Until 1.7.5 the slot was 3 m centre to centre and
  unchecked.)
- **Water main at 2.1 m.** Frost needs at least 1.5 m of cover. The 110 kV cable bank (1.5–1.8 m) crosses the
  mains where streets meet and needs 0.3 m below it, which gives 2.1 m. Vaughan's municipal criteria ask for
  2.0 m of cover, and 2.1 m under the road centreline.
- **Sewers pass under the mains and cables they cross.** A water main's invert must be 18 in (0.45 m) above the
  crown of a sewer it crosses (Illinois 35 IAC 604.1440(b), from the Ten States rules). The builder lays the
  water mains and the power network first, then finds every place where a sewer run crosses them: at junctions,
  and wherever another street's slot crosses a run. It deepens the run so that its crown clears each crossing
  by the larger clearance. Pipe sizes do not depend on depth: a first pass sizes the pipes, the crossings are
  found with each pipe's own width, and a second pass sets the depths.
- **Utility tunnels below the foundations they pass under.** Their crown goes 4.5 m below the foundation, the
  metro's rule (Singapore case histories, 4.5–9 m). The metro, one depth for the whole network, then runs below
  every utility tunnel it meets, with 2 m between them.

## The clearance rule

Each layer has one clearance:

| Layer | Clearance |
|---|---|
| Sewer | 0.45 m (the water/sewer rule) |
| Water, power, transmission | 0.3 m (12 in, the common separation between other buried utilities) |
| Utility tunnel | 0.5 m |
| Metro | 2 m |
| Foundation | 4.5 m |
| Catacomb | 1 m |

Wherever two layers share plan position, the vertical gap between them must be at least the larger of their two
clearances (spec decision 14). The rule rests on the street model:

- **Along a street,** each utility keeps its slot. Elements share position only where their strips overlap.
- **Wherever strips overlap,** on one street or two, the elements are compared at both ends of the overlap, at the
  closest approach, where one's projection reaches the end of the other, and where one band passes through the
  other between those places (the gap is the larger of two linear functions, so it can be least there).
- **Where streets meet** (three or more edges), every utility also crosses every other, and their bands are
  compared at the junction.
- **Two streets that meet are not exempt (1.7.9).** Before, their elements were compared only at the junction node,
  and not at all round a bend. But the slots are offset, so another street's main crosses this street's sewer
  3–5 m from the node, where a sloping sewer is shallower than at the node; and round a bend one street's strip
  lies over the next street's. The independent review found sewers running through mains in every stock city that
  way (51 in the default city, worst by 0.32 m). Sewers now take every such crossing as a point along the pipe, and
  start deep enough that the falling crown clears each one.
- **Lift stations (1.7.9)** have wet wells in the registry: 3 m square, from the street to the incoming invert plus a
  1.5 m sump (typical package stations: 2.4–3.6 m wells). A well sits at its node or slides along one of its own
  pipes, in 1.5 m steps up to 30 m, to the first place clear of the shallow layers. Every stock city finds one.
- **A station off its node.** A spoke that climbs onto a long crest of the plate steps from side to side of it
  (`traceSpokes`) and lies folded over itself, up to 540 times: 90 m along such a sewer is a few metres of ground, and
  every place over it is over other pipes too. A hub where many streets meet can do the same (city, 575.1 Hz). There,
  and where the only place left is another station's, the well stands at the nearest clear place within 120 m of its
  node, eight ways round: 3 to 9 m off in most cases, in the carriageway beside its sewers. An **inlet** (a sewer in
  the registry, clearance 0.45 m) leads to it: under everything it meets, falling at the self-cleansing slope, with the
  whole 1.5 m sump below its end. Wells are compared with wells, and inlets with inlets.
- **A utility that meets a utility tunnel enters it.** The tunnel carries it, so that is a connection, not a
  crossing. On a street with a utility tunnel, the utilities are carried in it and are not listed separately.
- **Metro stations (1.7.5)** are boxes, 120 × 20 m along the line through their node, from a 6 m concourse above the
  bore to its floor. A box may slide along its line by up to half its length to where it asks the least depth. The
  network's one depth clears every box, as it clears every tunnel.

## Costs, measured (1.7.3 → 1.7.4)

| City | Lift stations | Excavation (M m³) |
|---|---|---|
| Town 300 Hz | 4 → 5 | 0.134 → 0.156 |
| Default city 432 Hz | 26 → 45 | 2.40 → 2.81 |
| Default city at half gravity | 134 → 164 | 2.49 → 2.86 |
| 540 Hz square | 9 → 28 | 2.34 → 2.75 |
| Relief | 156 → 197 | 2.23 → 2.61 |
| Sphere | 32 → 50 | 2.13 → 2.55 |
| Alien | 438 → 478 | 3.50 → 3.96 |
| Megastructure | 0 → 0 | 1.01 → 1.05; corridor tunnels down to 42.5 m, metro 45.65 → 50.65 m |

Deeper starts reach the 8 m lift limit sooner, so there are more lift stations; the sewer length is unchanged.

## Sources

- [Illinois 35 IAC 604.1440, Sanitary separation for finished water mains](https://www.ilga.gov/ftp/JCAR/AdminCode/035/035006040N14400R.html): 10 ft horizontal, edge to edge; at a crossing the main's invert 18 in above the sewer crown, kept for 10 ft either side.
- Vaughan design criteria (in `utility_networks.md`): water main cover 2.0 m, 2.1 m under the road centreline.
- Singapore tunnel case histories (in `utility_networks.md`): 4.5–9 m between piles and tunnels.
