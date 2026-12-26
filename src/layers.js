// Underground layers (Phase 7c): a registry of everything under the plan, each element with a plan shape and a
// depth band, and one rule over every pair of layers. Where two layers share plan position, the vertical gap
// between them is at least the larger of their two clearances (`layer-clearance`).
//
// Street utilities sit in a standard street cross-section, not all on the centreline (see
// docs/research-notes/street-section.md): the sewer on the centreline, the water main 3 m to one side, power
// cables under the far verge. Where streets meet (a node of three or more edges) every utility crosses every
// other, so their bands are compared at the junction as well. Wherever two elements' strips overlap in plan they are
// compared along the overlap, whichever streets they belong to: another street's main crosses this street's sewer
// a few metres from the junction, and round a bend a strip of one street lies over the next street's.
// Utilities on a street with a utility tunnel are carried in it; where another street's utilities meet a
// utility tunnel they enter it, which is a connection, not a crossing.
//
// Pure: plain data in, plain data out. Depths are metres below the local ground, positive down.
// (Like every stage it takes its transcendental math from DM; the geometry here needs only exact operations.)
import { DM } from './detmath.js';
export const LAYER_RULES = {
  // vertical clearance each layer asks of any other layer (m)
  clearance: {
    sewer: 0.45,       // Ten States Standards 8.6.2: 18 in between a sewer and a water main at a crossing
    water: 0.3, power: 0.3, transmission: 0.3, // 12 in between other buried utilities (common practice)
    utilidor: 0.5,
    metro: 2,          // a gallery floor clears a tunnel crown by 2 m (Phase 7 decision 15)
    station: 2,        // a station box keeps the metro's clearance
    foundation: 4.5,   // piles over a tunnel: TRANSIT.clearance (Singapore case histories 4.5–9 m)
    catacomb: 1,       // a gallery's crown 1 m below the deepest utility above it (decision 15)
    deep: 6,           // the deeps run 6 m below the deepest foundation and the metro's floor (decision 17)
    shaft: 0.5,
    riverbed: 0.9,     // cover kept under a river or lake bed (Ten States Standards 36.1: 3 ft in earth)
    lift: 0.5,         // a lift station's wet well (a pit from the street down below the incoming sewer)
    inlet: 0.45,       // the short sewer from a lift station's node to a well that stands off it: a sewer's clearance
  },
  duct: { power: { width: 0.6, height: 0.3 }, transmission: { width: 0.6, height: 0.3 } }, // direct-buried cable bank
  waterSewerApart: 3.05, // m edge to edge between a water main and the sewer beside it (Illinois 35 IAC 604.1440(a): 10 ft)
  waterAboveSewer: 0.45, // m from a main's bottom down to a sewer's crown where a street is too narrow for 10 ft (18 in)
  powerVerge: 1.5,      // m in from the street's edge, on the side away from the water main
  transmissionVerge: 0.75,
  junctionDegree: 3,
  stationConcourse: 6,  // m of concourse above the bore in a station box (the box runs from there to the bore's floor)
  // a sewage lift station: a wet well `size` metres square from the street down to the incoming sewer's invert plus
  // a `sump` (typical package stations: 2.4–3.6 m wells, about 1.5 m of storage below the inlet)
  lift: { size: 3, sump: 1.5 },
  // catacombs (decisions 15 and 16): galleries 2 m wide and 2.4 m high under the streets within `reach` metres
  // (along streets) of a seed, with an entrance within `egress` metres (along galleries) of every point
  catacomb: { width: 2, height: 2.4, reach: 150, egress: 250 },
  // the deeps (decisions 17 and 18): roads on the octave below, segments of 20 m or more, 8 m wide and 6 m high;
  // shafts 3 m square from a street down to them, one within `access` metres (along the deeps) of every point
  deep: { width: 8, height: 6, minSegment: 20, access: 800, shaft: 3 },
};

// Piles roughly a tenth of the height plus a basement; capped near the deepest built piles.
export function foundationDepth(b) {
  return Math.min(60, 2 + 0.1 * b.h);
}

// Lateral position of a utility in a street of width w: metres to the right of the edge's own a → b.
// `size` is the element's width; for the water main, `sewer` is the width of the sewer on the centreline beside
// it: the main sits 10 ft from it edge to edge, or as far as the street allows.
export function streetSlot(layer, w, size = 0, sewer = 0) {
  const h = w / 2;
  if (layer === 'water') return Math.max(0, Math.min(LAYER_RULES.waterSewerApart + size / 2 + sewer / 2, h - size / 2));
  if (layer === 'power') return -Math.max(1, h - LAYER_RULES.powerVerge);
  if (layer === 'transmission') return -Math.max(1.75, h - LAYER_RULES.transmissionVerge);
  return 0; // sewer, utility tunnel, metro, catacomb: under the centreline
}

const CARRIED = new Set(['sewer', 'water', 'power', 'transmission']);

// The registry. Street elements: { edge, a, b, offset, width, top: [at a, at b], bottom: [at a, at b] } running
// from node a to node b; footprints: { building, top, bottom }. `extra` appends layers built later (catacombs).
export function layerRegistry(layout, infra, extra = []) {
  const layers = networkLayers(infra.graph, {
    pipes: infra.sewer.pipes, mains: infra.water.mains, feeders: infra.power.feeders, transmission: infra.power.transmission,
    utilidors: infra.utilidors, tunnels: infra.transit.tunnels, stations: infra.transit.stations, liftStations: infra.sewer.liftStations,
  });
  layers.push(foundationLayer(layout));
  if (infra.beds) layers.push(infra.beds);
  for (const x of extra) layers.push(x);
  return layers;
}

// A street element of `layer` on an edge, from node a to node b, in its slot of the street's cross-section.
export const streetElement = (graph, layer, edge, a, b, width, top, bottom, sewer = 0) => ({ edge, a, b, offset: streetSlot(layer, graph.edges[edge].w, width, sewer), width, top, bottom });
const layerOf = (name, elements, kind = 'street') => ({ name, kind, clearance: LAYER_RULES.clearance[name], elements });

// The network layers from whichever networks are given (the builder asks before all of them exist). Utilities on a
// street with a utility tunnel are carried in it and are not listed.
export function networkLayers(graph, { pipes, mains, feeders, transmission, utilidors, tunnels, stations, sewerSizes, liftStations }) {
  const tunnelEdge = new Set((utilidors ?? []).map((u) => u.edge));
  // the sewer on each street, for the water main's slot beside it
  const sewerOn = sewerSizes ?? new Map((pipes ?? []).map((p) => [p.edge, p.diameter]));
  const free = (list) => (list ?? []).filter((x) => !tunnelEdge.has(x.edge));
  const level = (d, h) => [[d, d], [d + h, d + h]];
  const out = [];
  if (pipes) out.push(layerOf('sewer', free(pipes).map((p) => streetElement(graph, 'sewer', p.edge, p.up, p.down, p.diameter, [p.upDepth, p.downDepth], [p.upDepth + p.diameter, p.downDepth + p.diameter]))));
  if (mains) out.push(layerOf('water', free(mains).map((m) => streetElement(graph, 'water', m.edge, m.a, m.b, (m.barrels ?? 1) * m.diameter, ...level(m.depth, m.diameter), sewerOn.get(m.edge) ?? 0))));
  const duct = (name) => (f) => streetElement(graph, name, f.edge, f.a, f.b, LAYER_RULES.duct[name].width, ...level(f.depth, LAYER_RULES.duct[name].height));
  if (feeders) out.push(layerOf('power', free(feeders).map(duct('power'))));
  if (transmission) out.push(layerOf('transmission', free(transmission).map(duct('transmission'))));
  if (utilidors) out.push(layerOf('utilidor', utilidors.map((u) => streetElement(graph, 'utilidor', u.edge, u.a, u.b, u.width, ...level(u.depth, u.height)))));
  if (tunnels) out.push(layerOf('metro', tunnels.map((t) => streetElement(graph, 'metro', t.edge, t.a, t.b, t.diameter, ...level(t.depth - t.diameter / 2, t.diameter)))));
  if (liftStations && pipes) {
    out.push(layerOf('lift', liftWells(graph, pipes, liftStations), 'box'));
    const inlets = liftInlets(graph, pipes, liftStations);
    if (inlets.length) out.push(layerOf('inlet', inlets, 'segment'));
  }
  if (stations) out.push(layerOf('station', stations.map((s, i) => (s.box ? { station: i, pos: s.box.center ?? s.pos, axis: s.box.axis, length: s.box.length, width: s.box.width, top: s.box.top, bottom: s.box.bottom } : null)).filter(Boolean), 'box'));
  return out;
}
// A lift station's wet well: a box at its node, along the pipe it pumps into, from the street down to the incoming
// invert plus the sump. The sewers that start or end at its node, and the ones it was slid along (`well.along`), enter
// it. Where its own sewer runs in a utility tunnel the station is a pump chamber of that tunnel (`well.chamber`, the
// tunnel's crown): it opens off the tunnels at its node instead of coming down from the street through them. The sewer lies
// in the tunnel there, so the chamber's floor is measured from the crown where that is deeper than the sewer was sized at.
// Where an inlet leads to it (`well.inlet`), the sump lies below the inlet's own end, which has fallen on the way.
export function liftWells(graph, pipes, liftStations) {
  const out = new Map(pipes.map((p) => [p.up, p]));
  return liftStations.map((ls, i) => {
    const p = out.get(ls.node), P = ls.well?.pos ?? graph.nodes[ls.node].pos, Q = p ? graph.nodes[p.down].pos : [P[0] + 1, P[1], P[2]];
    const D = p ? p.diameter : 0, inlet = ls.well?.inlet, floor = (inlet ? inlet[1] : Math.max(ls.fromDepth, ls.well?.chamber ?? 0)) + D + LAYER_RULES.lift.sump, axis = ls.well?.axis ?? [Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]];
    return { lift: i, node: ls.node, pos: P, axis, length: LAYER_RULES.lift.size, width: LAYER_RULES.lift.size, top: ls.well?.chamber ?? 0, ...(ls.well?.chamber === undefined ? null : { chamber: true }), ...(ls.well?.along ? { along: ls.well.along } : null), bottom: (inlet ? Math.ceil(floor * 100 - 1e-6) : Math.round(floor * 100)) / 100 };
  });
}
// The inlets of the wells that stand off their node (`well.inlet`, the depth of its crown at the node and at the
// well, each below its own ground): a straight sewer from the station's node to the well, as wide as the one it serves.
export function liftInlets(graph, pipes, liftStations) {
  const out = new Map(pipes.map((p) => [p.up, p]));
  return liftStations.flatMap((ls, i) => {
    if (!ls.well?.inlet) return [];
    const [t0, t1] = ls.well.inlet, D = out.get(ls.node)?.diameter ?? 0;
    return [{ lift: i, node: ls.node, from: graph.nodes[ls.node].pos, to: ls.well.pos, width: D, top: [t0, t1], bottom: [t0 + D, t1 + D] }];
  });
}
export const foundationLayer = (layout) => layerOf('foundation', layout.buildings.map((b, i) => ({ building: i, top: 0, bottom: foundationDepth(b) })), 'footprint');

// Water mains and sewers in one street (Illinois 35 IAC 604.1440(a), from the Ten States rules): 10 ft apart edge to
// edge, or, where the street is too narrow, the main's bottom 18 in above the sewer's crown. Per street that has
// both: { edge, apart (m, edge to edge), below (m, main bottom to the sewer's shallower crown), ok, how }.
export function waterSewerPairs(graph, pipes, mains, carried = () => false) {
  const pipeOn = new Map(pipes.map((p) => [p.edge, p]));
  const out = [];
  for (const m of mains) {
    const p = pipeOn.get(m.edge);
    if (!p || carried(graph.edges[m.edge])) continue;
    const wd = (m.barrels ?? 1) * m.diameter, off = streetSlot('water', graph.edges[m.edge].w, wd, p.diameter);
    const apart = off - wd / 2 - p.diameter / 2, below = Math.min(p.upDepth, p.downDepth) - (m.depth + m.diameter);
    const far = apart >= LAYER_RULES.waterSewerApart - 1e-9, under = below >= LAYER_RULES.waterAboveSewer - 1e-9;
    out.push({ edge: m.edge, apart, below, ok: far || under, how: far ? 'apart' : under ? 'below' : 'short' });
  }
  return out;
}
export function separationCheck(pairs) {
  const n = pairs.length, apart = pairs.filter((x) => x.how === 'apart').length, below = pairs.filter((x) => x.how === 'below').length, short = n - apart - below;
  const fmt = (x) => x.toLocaleString('en-US');
  return {
    id: 'water-sewer-separation', label: 'Water mains clear of sewers',
    value: `${fmt(n)} streets with both: ${fmt(apart)} 10 ft apart, ${fmt(below)} closer with the sewer 18 in below the main${short ? `, ${fmt(short)} short of both` : ''}`,
    status: short ? 'fail' : 'pass',
    basis: 'A water main 10 ft (3.05 m) from a sewer edge to edge, or where the street is too narrow its bottom 18 in (0.45 m) above the sewer crown (Illinois 35 IAC 604.1440, from the Ten States rules)',
  };
}

// ---------------------------------------------------------------- plan geometry
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.sqrt(dot(a, a)); return l > 0 ? scale(a, 1 / l) : [0, 1, 0]; };
const clamp01 = (x) => Math.max(0, Math.min(1, x));

// Closest points of segments PQ and RS: [distance, s along PQ, t along RS].
export function segSeg(P, Q, R, S) {
  const d1 = sub(Q, P), d2 = sub(S, R), r = sub(P, R), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t;
  if (a <= 1e-12 && e <= 1e-12) { s = 0; t = 0; }
  else if (a <= 1e-12) { s = 0; t = clamp01(f / e); }
  else {
    const c = dot(d1, r);
    if (e <= 1e-12) { t = 0; s = clamp01(-c / a); }
    else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den > 1e-12 ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp01(-c / a); } else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
    }
  }
  const D = sub(add3(P, scale(d1, s)), add3(R, scale(d2, t)));
  return [Math.sqrt(dot(D, D)), s, t];
}

// Distance from segment PQ to a footprint (centre C, unit axes f and r, half-sizes hf along f and hr along r),
// in the footprint's plane: [distance, u along PQ]. The distance to a box is convex along a segment.
export function segBox(P, Q, B) {
  const v0 = sub(P, B.C), v1 = sub(Q, B.C);
  const x0 = dot(v0, B.f), y0 = dot(v0, B.r), dx = dot(v1, B.f) - x0, dy = dot(v1, B.r) - y0;
  const at = (u) => { const ex = Math.max(0, Math.abs(x0 + dx * u) - B.hf), ey = Math.max(0, Math.abs(y0 + dy * u) - B.hr); return Math.sqrt(ex * ex + ey * ey); };
  let lo = 0, hi = 1;
  for (let k = 0; k < 48; k++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (at(m1) <= at(m2)) hi = m2; else lo = m1; }
  const u = (lo + hi) / 2;
  return [at(u), u];
}

// Plan shapes of a registry's elements: street elements as offset segments, footprints as boxes.
export function planShapes(layout, graph, layers) {
  const G = graph, sphere = layout.meta.plate === 'sphere';
  // (on a sphere with relief the plan is the sphere itself: every point goes straight up or down to it)
  const hilly = sphere && (layout.meta.terrain?.mode ?? 'flat') !== 'flat', Rs = layout.meta.world.Rs;
  const plan = (P) => (hilly ? scale(P, Rs / Math.sqrt(dot(P, P))) : sphere ? P : [P[0], 0, P[2]]);
  const upAt = (P) => (sphere ? unit(P) : [0, 1, 0]);
  const rights = new Map(); // each street's right, once
  const rightOf = (ei) => { let r = rights.get(ei); if (!r) { const E = G.edges[ei], ea = plan(G.nodes[E.a].pos); rights.set(ei, r = unit(cross(sub(plan(G.nodes[E.b].pos), ea), upAt(ea)))); } return r; };
  return layers.map((L) => L.elements.map((el) => {
    if (L.kind === 'box') { // { pos, axis, length, width }: a box along `axis`
      const up = upAt(el.pos), f = unit(sub(el.axis, scale(up, dot(el.axis, up))));
      return { box: { C: plan(el.pos), f, r: unit(cross(f, up)), hf: el.length / 2, hr: el.width / 2 } };
    }
    if (L.kind === 'footprint') {
      const b = layout.buildings[el.building], up = upAt(b.pos), f = unit(sub(b.fwd, scale(up, dot(b.fwd, up))));
      return { box: { C: plan(b.pos), f, r: unit(cross(f, up)), hf: b.w / 2, hr: b.d / 2 } }; // w along fwd, d along its right
    }
    if (L.kind === 'segment') return { P: plan(el.from), Q: plan(el.to), half: el.width / 2 };
    const A = plan(G.nodes[el.a].pos), B = plan(G.nodes[el.b].pos);
    if (!el.offset) return { P: A, Q: B, half: el.width / 2 };
    // the slot is measured to the right of the edge's own a → b, whichever way the element runs
    const o = scale(rightOf(el.edge), el.offset);
    return { P: add3(A, o), Q: add3(B, o), half: el.width / 2 };
  }));
}

// The depth band of an element at a fraction u of its length (footprints are level).
const bandAt = (el, u, z = null) => {
  const g = z ? z[0] + (z[1] - z[0]) * u : 0; // the ground over it there: with it the band is measured down from the plate's own level
  return Array.isArray(el.top) ? [el.top[0] + (el.top[1] - el.top[0]) * u - g, el.bottom[0] + (el.bottom[1] - el.bottom[0]) * u - g] : [el.top - g, el.bottom - g];
};

// Every depth in the registry is measured below the ground over its own element: a street's between its two nodes, a
// box's or a building's at its middle, a free segment's between its two ends (`ref` where it says otherwise). On a slope
// two elements that share plan position can stand on different ground, so they are compared by height: the ground of
// each element at its two ends, layer by layer, or null where the plate is flat (every ground is the same).
export function groundsOf(layout, graph, layers) {
  if ((layout.meta.terrain?.mode ?? 'flat') === 'flat') return null;
  const Rs = layout.meta.plate === 'sphere' ? layout.meta.world.Rs : 0, elev = (P) => (Rs ? Math.sqrt(dot(P, P)) - Rs : P[1]);
  const at = graph.nodes.map((n) => n.elev ?? elev(n.pos)), level = (e) => [e, e];
  return layers.map((L) => L.elements.map((el) => (el.ref ? el.ref
    : L.kind === 'box' ? level(elev(el.pos)) : L.kind === 'footprint' ? level(elev(layout.buildings[el.building].pos))
      : L.kind === 'segment' ? [elev(el.from), elev(el.to)] : [at[el.a], at[el.b]])));
}
export const groundAt = (z, u) => (z ? z[0] + (z[1] - z[0]) * u : 0);
// vertical gap between two bands (negative: they overlap by that much)
export const bandGap = ([t1, b1], [t2, b2]) => Math.max(t2 - b1, t1 - b2);

// Every place two layers share plan position, once each: visit(li, ei, lj, ej, [[uA, uB], …], where), with the
// fractions along each element at which their bands are compared. Along one street the comparison is at both
// ends (bands are linear between); at a junction, at the junction; elsewhere, at the closest approach.
// A utility that meets a utility tunnel enters it there (the tunnel carries it): that is not visited.
// grid cells as integers: plates span a few kilometres, so ±1024 cells of 60 m on each axis is ample
const CELLS = 2048, HALF = 1024, OVERLAP_CELL = 60;
const PITS = new Set(['lift', 'inlet']); // the layers compared with themselves
const cellKey = (x, y, z) => ((x + HALF) * CELLS + (y + HALF)) * CELLS + (z + HALF);
// `focus` (optional): only pairs that involve one of these layers are visited.
// A network meets itself at its own joints, so a layer is not compared with itself; but every wet well is a pit of its own,
// and so is every inlet: without a focus those two are (with one, their elements are alternatives for one station).
// `apart(li, ei, lj, ej)` (optional): true when the two are far enough apart in depth wherever they meet; such a pair is
// visited without its places (`null`), which take most of the time to work out.
export function overlaps(layout, graph, layers, visit, focus = null, apart = null) {
  const shapes = planShapes(layout, graph, layers);
  const cell = OVERLAP_CELL, grid = new Map(), sphere = layout.meta.plate === 'sphere';
  // every element has one number, layer after layer: its layer, its cells and its bounds are read by it
  const first = [0]; for (const l of shapes) first.push(first[first.length - 1] + l.length);
  const total = first[first.length - 1], layerAt = new Int32Array(total), cells = new Int32Array(6 * total), bounds = new Float64Array(6 * total);
  shapes.forEach((l, li) => layerAt.fill(li, first[li], first[li] + l.length));
  const setBounds = (s, g) => {
    const o = 6 * g;
    if (s.box) { const r = Math.sqrt(s.box.hf * s.box.hf + s.box.hr * s.box.hr); for (let k = 0; k < 3; k++) { bounds[o + k] = s.box.C[k] - r; bounds[o + 3 + k] = s.box.C[k] + r; } }
    else {
      // (on a sphere, by the chord's sag too: length² / 8r)
      const h = s.half + (sphere ? dot(sub(s.Q, s.P), sub(s.Q, s.P)) / (8 * Math.sqrt(dot(s.P, s.P))) : 0);
      for (let k = 0; k < 3; k++) { bounds[o + k] = Math.min(s.P[k], s.Q[k]) - h; bounds[o + 3 + k] = Math.max(s.P[k], s.Q[k]) + h; }
    }
    for (let k = 0; k < 6; k++) cells[o + k] = Math.floor(bounds[o + k] / cell);
  };
  // each element's cell range; a pair is visited once, in the first cell both cover (no set of pairs seen). With a
  // focus, the focus layers are indexed first and the rest only in the cells those already cover.
  const inFocus = (li) => !focus || focus.has(li);
  const order = [...layers.keys()].sort((a, b) => (inFocus(b) ? 1 : 0) - (inFocus(a) ? 1 : 0) || a - b);
  for (const li of order) shapes[li].forEach((s, ei) => {
    const g = first[li] + ei, o = 6 * g; setBounds(s, g);
    for (let x = cells[o]; x <= cells[o + 3]; x++) for (let y = cells[o + 1]; y <= cells[o + 4]; y++) for (let z = cells[o + 2]; z <= cells[o + 5]; z++) {
      const k = cellKey(x, y, z), list = grid.get(k);
      if (list) list.push(g); else if (inFocus(li)) grid.set(k, [g]);
    }
  });
  const junction = (n) => graph.nodes[n].deg >= LAYER_RULES.junctionDegree;
  // a utility that meets a utility tunnel enters it; a station is its own line's box
  const touches = (S, W) => S.a === W.node || S.b === W.node, intoWell = (S, W) => touches(S, W) || !!W.along?.includes(S.edge); // S: a street element, W: a wet well
  const enters = (a, b, A, B) => (a === 'utilidor' && CARRIED.has(b)) || (b === 'utilidor' && CARRIED.has(a)) || (a === 'metro' && b === 'station') || (a === 'station' && b === 'metro')
    || (a === 'deep' && b === 'shaft') || (a === 'shaft' && b === 'deep') // a shaft opens into its deep road
    || (a === 'sewer' && b === 'lift' && intoWell(A, B)) || (a === 'lift' && b === 'sewer' && intoWell(B, A)) // a sewer that starts or ends at a lift station enters its well
    || (a === 'utilidor' && b === 'lift' && !!B.chamber && touches(A, B)) || (a === 'lift' && b === 'utilidor' && !!A.chamber && touches(B, A)) // a pump chamber opens off its own tunnels
    || (a === 'sewer' && b === 'inlet' && touches(A, B)) || (a === 'inlet' && b === 'sewer' && touches(B, A)) // the sewers at a station's node lead into its inlet,
    || (((a === 'lift' && b === 'inlet') || (a === 'inlet' && b === 'lift')) && A.lift === B.lift); // and the inlet into its own well
  const focused = layers.map((_, li) => inFocus(li));
  for (const k of [...grid.keys()].sort((a, b) => a - b)) { // order never depends on insertion
    const list = grid.get(k), cz = (k % CELLS) - HALF, cy = (Math.floor(k / CELLS) % CELLS) - HALF, cx = Math.floor(k / (CELLS * CELLS)) - HALF;
    for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
      const p = list[x], q = list[y], i = p < q ? p : q, j = p < q ? q : p, li = layerAt[i], lj = layerAt[j];
      if (li === lj && (focus || !PITS.has(layers[li].name))) continue;
      if (!focused[li] && !focused[lj]) continue;
      const a = 6 * i, b = 6 * j;
      if (bounds[a] > bounds[b + 3] || bounds[b] > bounds[a + 3] || bounds[a + 1] > bounds[b + 4] || bounds[b + 1] > bounds[a + 4] || bounds[a + 2] > bounds[b + 5] || bounds[b + 2] > bounds[a + 5]) continue; // bounds apart
      if (cx !== Math.max(cells[a], cells[b]) || cy !== Math.max(cells[a + 1], cells[b + 1]) || cz !== Math.max(cells[a + 2], cells[b + 2])) continue; // not their first shared cell
      const LA = layers[li], LB = layers[lj];
      const ei = i - first[li], ej = j - first[lj], A = LA.elements[ei], B = LB.elements[ej], sA = shapes[li][ei], sB = shapes[lj][ej];
      if (enters(LA.name, LB.name, A, B)) continue;
      if (sA.box && sB.box) {
        if (LA.kind === 'footprint' && LB.kind === 'footprint') continue;
        if (boxesMeet(sA.box, sB.box)) visit(li, ei, lj, ej, [[0, 0]], { boxes: true });
        continue;
      }
      if (!sA.box && !sB.box) {
        const streets = LA.kind === 'street' && LB.kind === 'street';
        // streets that meet at a node are compared along their real overlap like any other pair (and at junctions
        // at the node as well, below)
        const [fA, fB] = sphere ? flatPair(sA, sB) : [sA, sB];
        const [d, s, t] = segSeg(fA.P, fA.Q, fB.P, fB.Q);
        if (d >= sA.half + sB.half - 1e-9) continue;
        if (apart?.(li, ei, lj, ej)) { visit(li, ei, lj, ej, null, null); continue; }
        if (streets && A.edge === B.edge) { const same = A.a === B.a; visit(li, ei, lj, ej, [[0, same ? 0 : 1], [1, same ? 1 : 0]], { edge: A.edge }); }
        else visit(li, ei, lj, ej, [...overlapSpan(fA, fB, s), ...overlapSpan(fB, fA, t).map(([v, u]) => [u, v])], { at: add3(sA.P, scale(sub(sA.Q, sA.P), s)).map((v) => Math.round(v * 100) / 100) });
      } else {
        const boxFirst = !!sA.box, S = boxFirst ? sB : sA, Bx = boxFirst ? sA : sB;
        const [d, u] = segBox(S.P, S.Q, Bx.box);
        if (d >= S.half - 1e-9) continue;
        if (apart?.(li, ei, lj, ej)) { visit(li, ei, lj, ej, null, null); continue; }
        // the box is level and the segment's band linear along it: compare at both ends of the stretch under the box
        const reachOf = (x) => segBox(pointOn(S, x), pointOn(S, x), Bx.box)[0];
        const edgeOf = (out, inn) => { for (let k = 0; k < 40; k++) { const m = (out + inn) / 2; if (reachOf(m) < S.half) inn = m; else out = m; } return inn; };
        const u0 = reachOf(0) < S.half ? 0 : edgeOf(0, u), u1 = reachOf(1) < S.half ? 1 : edgeOf(1, u);
        const where = (boxFirst ? A : B).building != null ? { building: (boxFirst ? A : B).building } : { box: boxFirst ? ei : ej };
        visit(li, ei, lj, ej, [u0, u, u1].map((x) => (boxFirst ? [0, x] : [x, 0])), where);
      }
    }
  }
  // where streets meet, every street layer crosses every other: each pair of elements on different streets that
  // end at the same junction node, compared at that node (node order, then element order)
  const at = new Map();
  for (const li of order) {
    const Ly = layers[li]; if (Ly.kind !== 'street') continue;
    Ly.elements.forEach((el, ei) => {
      for (const n of el.a === el.b ? [el.a] : [el.a, el.b]) {
        if (!junction(n)) continue;
        const list = at.get(n);
        if (list) list.push([li, ei]); else if (inFocus(li)) at.set(n, [[li, ei]]);
      }
    });
  }
  for (const n of [...at.keys()].sort((a, b) => a - b)) {
    const list = at.get(n).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
      const [li, ei] = list[x], [lj, ej] = list[y];
      if (li === lj || (!inFocus(li) && !inFocus(lj))) continue;
      const LA = layers[li], LB = layers[lj], A = LA.elements[ei], B = LB.elements[ej];
      if (A.edge === B.edge || enters(LA.name, LB.name, A, B)) continue;
      visit(li, ei, lj, ej, [[n === A.a ? 0 : 1, n === B.a ? 0 : 1]], { node: n });
    }
  }
}

// On a sphere, streets are chords that sag below the ground by different amounts, so two that cross in plan pass each
// other at a small radial distance: both are laid flat on the plane that touches the sphere between them.
function flatPair(A, B) {
  const n = unit(add3(add3(A.P, A.Q), add3(B.P, B.Q))), flat = (X) => sub(X, scale(n, dot(X, n)));
  return [{ P: flat(A.P), Q: flat(A.Q), half: A.half }, { P: flat(B.P), Q: flat(B.Q), half: B.half }];
}
const pointOn = (S, x) => add3(S.P, scale(sub(S.Q, S.P), x));
// Do two boxes in the plan overlap? Separating axes: each box's two axes.
function boxesMeet(A, B) {
  for (const ax of [A.f, A.r, B.f, B.r]) {
    const c = dot(sub(B.C, A.C), ax);
    const ra = A.hf * Math.abs(dot(A.f, ax)) + A.hr * Math.abs(dot(A.r, ax)), rb = B.hf * Math.abs(dot(B.f, ax)) + B.hr * Math.abs(dot(B.r, ax));
    if (Math.abs(c) >= ra + rb - 1e-9) return false;
  }
  return true;
}

// Where two segments overlap in plan (within the sum of their half-widths), the fractions at which their bands
// must be compared, seen from A: the overlap's two ends along A, the closest approach, and where A's projection
// on B reaches either end of B (the caller asks from both sides). Both bands are linear along their elements and B's fraction is piecewise linear in A's, so
// the least gap over the overlap is at one of these.
function overlapSpan(sA, sB, sStar) {
  const dB = sub(sB.Q, sB.P), LB2 = dot(dB, dB), reach = sA.half + sB.half;
  // (scalar forms of add3/scale/sub/dot, the same operations in the same order: the same bits, without the garbage)
  const [P0, P1, P2] = sA.P, d0 = sA.Q[0] - P0, d1 = sA.Q[1] - P1, d2 = sA.Q[2] - P2, [R0, R1, R2] = sB.P, [e0, e1, e2] = dB;
  const tOf = (s) => { const x0 = P0 + d0 * s, x1 = P1 + d1 * s, x2 = P2 + d2 * s; return LB2 > 1e-12 ? ((x0 - R0) * e0 + (x1 - R1) * e1 + (x2 - R2) * e2) / LB2 : 0; };
  const distAt = (s) => {
    const x0 = P0 + d0 * s, x1 = P1 + d1 * s, x2 = P2 + d2 * s, t = clamp01(tOf(s));
    const D0 = x0 - (R0 + e0 * t), D1 = x1 - (R1 + e1 * t), D2 = x2 - (R2 + e2 * t);
    return Math.sqrt(D0 * D0 + D1 * D1 + D2 * D2);
  };
  // the boundary of the overlap between a point outside and a point inside it (distance is convex along A)
  const boundary = (outside, inside) => { for (let k = 0; k < 30; k++) { const m = (outside + inside) / 2; if (distAt(m) < reach) inside = m; else outside = m; } return inside; };
  const s0 = distAt(0) < reach ? 0 : boundary(0, sStar), s1 = distAt(1) < reach ? 1 : boundary(1, sStar);
  const ss = [s0, sStar, s1];
  const ta = tOf(0), tb = tOf(1);
  if (Math.abs(tb - ta) > 1e-12) for (const target of [0, 1]) { const x = (target - ta) / (tb - ta); if (x > s0 && x < s1) ss.push(x); }
  return ss.map((x) => [x, clamp01(tOf(x))]);
}

// The least gap between two elements over their shared positions. The gap max(t2 − b1, t1 − b2) is the larger of
// two linear functions, so it can be least where one band passes through the other, between the compared points:
// between every two compared points (both shared positions, and the shared positions of two elements form a convex
// set in their own fractions) the place where the two functions are equal is compared too.
export function leastGap(A, B, at, za = null, zb = null) {
  const f = ([u, v]) => { const [t1, b1] = bandAt(A, u, za), [t2, b2] = bandAt(B, v, zb); return [t2 - b1, t1 - b2]; };
  const vals = at.map(f);
  let g = Math.min(...vals.map(([x, y]) => Math.max(x, y)));
  for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
    const di = vals[i][0] - vals[i][1], dj = vals[j][0] - vals[j][1];
    if (di * dj >= 0) continue;
    const w = di / (di - dj), u = at[i][0] + (at[j][0] - at[i][0]) * w, v = at[i][1] + (at[j][1] - at[i][1]) * w;
    const [x, y] = f([u, v]);
    g = Math.min(g, Math.max(x, y));
  }
  return g;
}

// How far A would have to go down to pass under B by `need` wherever they meet, and B under A.
const underBy = (A, B, at, za, zb, need) => at.reduce(([a, b], [u, v]) => { const [t1, b1] = bandAt(A, u, za), [t2, b2] = bandAt(B, v, zb); return [Math.max(a, b2 + need - t1), Math.max(b, b1 + need - t2)]; }, [-Infinity, -Infinity]);

// The rule over every pair of layers. Returns { layers, pairs, conflicts (the worst `keep`), conflictCount, byPair, worst }.
export function layerClearance(layout, graph, layers, { keep = 50, focus = null, index = false } = {}) {
  const byPair = {}, found = [];
  let pairs = 0;
  const Z = groundsOf(layout, graph, layers);
  // an element's highest and lowest points: where even those keep the clearance, so does every place between
  const span = layers.map((L, li) => { const m = new Float64Array(2 * L.elements.length); L.elements.forEach((el, i) => { const [ta, ba] = bandAt(el, 0, Z?.[li][i]), [tb, bb] = bandAt(el, 1, Z?.[li][i]); m[2 * i] = Math.min(ta, tb); m[2 * i + 1] = Math.max(ba, bb); }); return m; });
  const apart = (li, ei, lj, ej) => { const a = span[li], b = span[lj], need = Math.max(layers[li].clearance, layers[lj].clearance); return Math.max(b[2 * ej] - a[2 * ei + 1], a[2 * ei] - b[2 * ej + 1]) >= need; };
  overlaps(layout, graph, layers, (li, ei, lj, ej, at, where) => {
    if (!at) { pairs++; return; }
    const LA = layers[li], LB = layers[lj], need = Math.max(LA.clearance, LB.clearance);
    const A = LA.elements[ei], B = LB.elements[ej], za = Z?.[li][ei], zb = Z?.[lj][ej], gap = leastGap(A, B, at, za, zb);
    pairs++;
    if (gap >= need - 1e-6) return;
    const pk = [LA.name, LB.name].sort().join('/');
    const rec = byPair[pk] ?? (byPair[pk] = { conflicts: 0, worstGap: Infinity, need });
    rec.conflicts++; rec.worstGap = Math.min(rec.worstGap, gap);
    found.push({ layers: [LA.name, LB.name], ...(index ? { pair: [li, lj], lower: underBy(A, B, at, za, zb, need) } : null), elements: [ei, ej], gap: Math.round(gap * 1000) / 1000, need, ...where });
  }, focus, apart);
  found.sort((a, b) => (a.gap - a.need) - (b.gap - b.need) || (a.layers.join() < b.layers.join() ? -1 : a.layers.join() > b.layers.join() ? 1 : 0) || a.elements[0] - b.elements[0] || a.elements[1] - b.elements[1]);
  return {
    layers: layers.map((L) => ({ name: L.name, kind: L.kind, clearance: L.clearance, elements: L.elements.length })),
    pairs, conflicts: found.slice(0, keep), conflictCount: found.length, byPair, worst: found[0] ?? null,
  };
}

// For each element of layer `target`, every place it shares plan position with an element of another layer, as
// [u (fraction from its node a), the depth its crown must reach there: their bottom + the larger clearance, the depth its
// bottom must keep above to pass over it instead: their top − that clearance, the other layer, which of its elements].
// For an element whose depth varies along it (a sewer), which crowns `crownNeeds` would over-ask.
export function crownPoints(layout, graph, layers, target) {
  const pts = layers[target].elements.map(() => []), Z = groundsOf(layout, graph, layers);
  overlaps(layout, graph, layers, (li, ei, lj, ej, at) => {
    if (li !== target && lj !== target) return;
    const [ti, oi, oL, flip] = li === target ? [ei, ej, layers[lj], false] : [ej, ei, layers[li], true];
    const clear = Math.max(layers[target].clearance, oL.clearance), O = oL.elements[oi], zt = Z?.[target][ti], zo = Z?.[flip ? li : lj][oi];
    for (const pair of at) { const [u, v] = flip ? [pair[1], pair[0]] : pair; const [t, b] = bandAt(O, v, zo), g = groundAt(zt, u); pts[ti].push([u, b + g + clear, t + g - clear, oL.name, oi]); }
  }, new Set([target]));
  return pts;
}

// For each element of layer `target` (whose depth is still to be set), the depth its crown must reach at each end
// to pass under every element of the other layers it shares plan position with: their bottom + the larger
// clearance. Element ends: [[at a, at b], …]. Crossings away from a junction bind both ends.
export function crownNeeds(layout, graph, layers, target) {
  const need = layers[target].elements.map(() => [0, 0]), Z = groundsOf(layout, graph, layers);
  overlaps(layout, graph, layers, (li, ei, lj, ej, at, where) => {
    if (li !== target && lj !== target) return;
    const [ti, oi, oL, flip] = li === target ? [ei, ej, layers[lj], false] : [ej, ei, layers[li], true];
    const clear = Math.max(layers[target].clearance, oL.clearance), O = oL.elements[oi], zt = Z?.[target][ti], zo = Z?.[flip ? li : lj][oi];
    for (const pair of at) {
      const [u, v] = flip ? [pair[1], pair[0]] : pair;
      const req = bandAt(O, v, zo)[1] + groundAt(zt, u) + clear;
      if (where.node !== undefined && u <= 1e-9) need[ti][0] = Math.max(need[ti][0], req); // a junction binds its own end
      else if (where.node !== undefined) need[ti][1] = Math.max(need[ti][1], req);
      else { need[ti][0] = Math.max(need[ti][0], req); need[ti][1] = Math.max(need[ti][1], req); }
    }
  }, new Set([target]));
  return need;
}

// The `layer-clearance` check from a clearance result.
export function layerCheck(r) {
  const n = r.conflictCount, w = r.worst;
  return {
    id: 'layer-clearance', label: 'Clearance between underground layers',
    value: n ? `${n.toLocaleString('en-US')} conflict${n === 1 ? '' : 's'} in ${r.pairs.toLocaleString('en-US')} shared positions; worst ${w.layers.join(' / ')}: ${w.gap.toFixed(2)} m where ${w.need} m is needed` : `${r.pairs.toLocaleString('en-US')} shared positions across ${r.layers.length} layers, every one clear`,
    status: n ? 'fail' : 'pass',
    basis: 'Every pair of layers, wherever they share plan position: the vertical gap is at least the larger of their two clearances (sewer 0.45 m, other utilities 0.3, utility tunnels 0.5, metro 2, foundations 4.5, catacombs 1' + (r.layers.some((L) => L.name === 'riverbed') ? ', river beds 0.9)' : ')'),
  };
}
