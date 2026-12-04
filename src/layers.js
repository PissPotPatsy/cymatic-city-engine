// Underground layers (Phase 7c): a registry of everything under the plan, each element with a plan shape and a
// depth band, and one rule over every pair of layers. Where two layers share plan position, the vertical gap
// between them is at least the larger of their two clearances (`layer-clearance`).
//
// Street utilities sit in a standard street cross-section, not all on the centreline (see
// docs/research-notes/street-section.md): the sewer on the centreline, the water main 3 m to one side, power
// cables under the far verge. Where streets meet (a node of three or more edges) every utility crosses every
// other, so their bands are compared at the junction. Along a street each keeps its slot, round bends too.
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
    foundation: 4.5,   // piles over a tunnel: TRANSIT.clearance (Singapore case histories 4.5–9 m)
    catacomb: 1,       // a gallery's crown 1 m below the deepest utility above it (decision 15)
  },
  duct: { power: { width: 0.6, height: 0.3 }, transmission: { width: 0.6, height: 0.3 } }, // direct-buried cable bank
  waterOffset: 3,       // m from the centreline sewer (Ten States 8.6.1: 10 ft horizontal separation)
  powerVerge: 1.5,      // m in from the street's edge, on the side away from the water main
  transmissionVerge: 0.75,
  junctionDegree: 3,    // a node where three or more streets meet
  // catacombs (decisions 15 and 16): galleries 2 m wide and 2.4 m high under the streets within `reach` metres
  // (along streets) of a seed, with an entrance within `egress` metres (along galleries) of every point
  catacomb: { width: 2, height: 2.4, reach: 150, egress: 250 },
};

// Piles roughly a tenth of the height plus a basement; capped near the deepest built piles.
export function foundationDepth(b) {
  return Math.min(60, 2 + 0.1 * b.h);
}

// Lateral position of a utility in a street of width w: metres to the right of the edge's own a → b.
// `size` is the element's width.
export function streetSlot(layer, w, size = 0) {
  const h = w / 2;
  if (layer === 'water') return Math.max(0, Math.min(LAYER_RULES.waterOffset, h - size / 2));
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
    utilidors: infra.utilidors, tunnels: infra.transit.tunnels,
  });
  layers.push(foundationLayer(layout));
  for (const x of extra) layers.push(x);
  return layers;
}

// A street element of `layer` on an edge, from node a to node b, in its slot of the street's cross-section.
export const streetElement = (graph, layer, edge, a, b, width, top, bottom) => ({ edge, a, b, offset: streetSlot(layer, graph.edges[edge].w, width), width, top, bottom });
const layerOf = (name, elements, kind = 'street') => ({ name, kind, clearance: LAYER_RULES.clearance[name], elements });

// The network layers from whichever networks are given (the builder asks before all of them exist). Utilities on a
// street with a utility tunnel are carried in it and are not listed.
export function networkLayers(graph, { pipes, mains, feeders, transmission, utilidors, tunnels }) {
  const tunnelEdge = new Set((utilidors ?? []).map((u) => u.edge));
  const free = (list) => (list ?? []).filter((x) => !tunnelEdge.has(x.edge));
  const level = (d, h) => [[d, d], [d + h, d + h]];
  const out = [];
  if (pipes) out.push(layerOf('sewer', free(pipes).map((p) => streetElement(graph, 'sewer', p.edge, p.up, p.down, p.diameter, [p.upDepth, p.downDepth], [p.upDepth + p.diameter, p.downDepth + p.diameter]))));
  if (mains) out.push(layerOf('water', free(mains).map((m) => streetElement(graph, 'water', m.edge, m.a, m.b, (m.barrels ?? 1) * m.diameter, ...level(m.depth, m.diameter)))));
  const duct = (name) => (f) => streetElement(graph, name, f.edge, f.a, f.b, LAYER_RULES.duct[name].width, ...level(f.depth, LAYER_RULES.duct[name].height));
  if (feeders) out.push(layerOf('power', free(feeders).map(duct('power'))));
  if (transmission) out.push(layerOf('transmission', free(transmission).map(duct('transmission'))));
  if (utilidors) out.push(layerOf('utilidor', utilidors.map((u) => streetElement(graph, 'utilidor', u.edge, u.a, u.b, u.width, ...level(u.depth, u.height)))));
  if (tunnels) out.push(layerOf('metro', tunnels.map((t) => streetElement(graph, 'metro', t.edge, t.a, t.b, t.diameter, ...level(t.depth - t.diameter / 2, t.diameter)))));
  return out;
}
export const foundationLayer = (layout) => layerOf('foundation', layout.buildings.map((b, i) => ({ building: i, top: 0, bottom: foundationDepth(b) })), 'footprint');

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
  const plan = (P) => (sphere ? P : [P[0], 0, P[2]]);
  const upAt = (P) => (sphere ? unit(P) : [0, 1, 0]);
  return layers.map((L) => L.elements.map((el) => {
    if (L.kind === 'footprint') {
      const b = layout.buildings[el.building], up = upAt(b.pos), f = unit(sub(b.fwd, scale(up, dot(b.fwd, up))));
      return { box: { C: plan(b.pos), f, r: unit(cross(f, up)), hf: b.w / 2, hr: b.d / 2 } }; // w along fwd, d along its right
    }
    if (L.kind === 'segment') return { P: plan(el.from), Q: plan(el.to), half: el.width / 2 };
    const E = G.edges[el.edge], A = plan(G.nodes[el.a].pos), B = plan(G.nodes[el.b].pos);
    if (!el.offset) return { P: A, Q: B, half: el.width / 2 };
    // the slot is measured to the right of the edge's own a → b, whichever way the element runs
    const ea = plan(G.nodes[E.a].pos), eb = plan(G.nodes[E.b].pos), right = unit(cross(sub(eb, ea), upAt(ea)));
    const o = scale(right, el.offset);
    return { P: add3(A, o), Q: add3(B, o), half: el.width / 2 };
  }));
}

// The depth band of an element at a fraction u of its length (footprints are level).
const bandAt = (el, u) => (Array.isArray(el.top) ? [el.top[0] + (el.top[1] - el.top[0]) * u, el.bottom[0] + (el.bottom[1] - el.bottom[0]) * u] : [el.top, el.bottom]);
// vertical gap between two bands (negative: they overlap by that much)
export const bandGap = ([t1, b1], [t2, b2]) => Math.max(t2 - b1, t1 - b2);

// Every place two layers share plan position, once each: visit(li, ei, lj, ej, [[uA, uB], …], where), with the
// fractions along each element at which their bands are compared. Along one street the comparison is at both
// ends (bands are linear between); at a junction, at the junction; elsewhere, at the closest approach.
// A utility that meets a utility tunnel enters it there (the tunnel carries it): that is not visited.
// grid cells as integers: plates span a few kilometres, so ±1024 cells of 60 m on each axis is ample
const CELLS = 2048, HALF = 1024;
const cellKey = (x, y, z) => ((x + HALF) * CELLS + (y + HALF)) * CELLS + (z + HALF);
export function overlaps(layout, graph, layers, visit) {
  const shapes = planShapes(layout, graph, layers);
  const cell = 60, grid = new Map(), K = 4194304;
  const boundsOf = (s) => {
    if (s.box) { const r = Math.sqrt(s.box.hf * s.box.hf + s.box.hr * s.box.hr); return [sub(s.box.C, [r, r, r]), add3(s.box.C, [r, r, r])]; }
    const h = s.half;
    return [[Math.min(s.P[0], s.Q[0]) - h, Math.min(s.P[1], s.Q[1]) - h, Math.min(s.P[2], s.Q[2]) - h], [Math.max(s.P[0], s.Q[0]) + h, Math.max(s.P[1], s.Q[1]) + h, Math.max(s.P[2], s.Q[2]) + h]];
  };
  // each element's cell range; a pair is visited once, in the first cell both cover (no set of pairs seen)
  const range = new Map();
  shapes.forEach((list, li) => list.forEach((s, ei) => {
    const [lo, hi] = boundsOf(s), r = [Math.floor(lo[0] / cell), Math.floor(lo[1] / cell), Math.floor(lo[2] / cell), Math.floor(hi[0] / cell), Math.floor(hi[1] / cell), Math.floor(hi[2] / cell), lo, hi];
    range.set(li * K + ei, r);
    for (let x = r[0]; x <= r[3]; x++) for (let y = r[1]; y <= r[4]; y++) for (let z = r[2]; z <= r[5]; z++) {
      const k = cellKey(x, y, z); (grid.get(k) ?? grid.set(k, []).get(k)).push(li * K + ei);
    }
  }));
  const junction = (n) => graph.nodes[n].deg >= LAYER_RULES.junctionDegree;
  const enters = (a, b) => (a === 'utilidor' && CARRIED.has(b)) || (b === 'utilidor' && CARRIED.has(a));
  for (const k of [...grid.keys()].sort((a, b) => a - b)) { // order never depends on insertion
    const list = grid.get(k), cz = (k % CELLS) - HALF, cy = (Math.floor(k / CELLS) % CELLS) - HALF, cx = Math.floor(k / (CELLS * CELLS)) - HALF;
    for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
      const i = Math.min(list[x], list[y]), j = Math.max(list[x], list[y]);
      const li = Math.floor(i / K), lj = Math.floor(j / K);
      if (li === lj) continue; // a network meets itself at its own joints
      const ra = range.get(i), rb = range.get(j);
      if (cx !== Math.max(ra[0], rb[0]) || cy !== Math.max(ra[1], rb[1]) || cz !== Math.max(ra[2], rb[2])) continue; // not their first shared cell
      const [la, ha] = [ra[6], ra[7]], [lb, hb] = [rb[6], rb[7]];
      if (la[0] > hb[0] || lb[0] > ha[0] || la[1] > hb[1] || lb[1] > ha[1] || la[2] > hb[2] || lb[2] > ha[2]) continue; // bounds apart
      const LA = layers[li], LB = layers[lj];
      if (enters(LA.name, LB.name)) continue;
      const ei = i - li * K, ej = j - lj * K, A = LA.elements[ei], B = LB.elements[ej], sA = shapes[li][ei], sB = shapes[lj][ej];
      if (sA.box && sB.box) continue;
      if (!sA.box && !sB.box) {
        const streets = LA.kind === 'street' && LB.kind === 'street';
        // streets that meet at a node: junctions are visited node by node below; round a bend each keeps its slot
        if (streets && A.edge !== B.edge && (A.a === B.a || A.a === B.b || A.b === B.a || A.b === B.b)) continue;
        const [d, s, t] = segSeg(sA.P, sA.Q, sB.P, sB.Q);
        if (d >= sA.half + sB.half - 1e-9) continue;
        if (streets && A.edge === B.edge) { const same = A.a === B.a; visit(li, ei, lj, ej, [[0, same ? 0 : 1], [1, same ? 1 : 0]], { edge: A.edge }); }
        else visit(li, ei, lj, ej, [...overlapSpan(sA, sB, s), ...overlapSpan(sB, sA, t).map(([v, u]) => [u, v])], { at: add3(sA.P, scale(sub(sA.Q, sA.P), s)).map((v) => Math.round(v * 100) / 100) });
      } else {
        const boxFirst = !!sA.box, S = boxFirst ? sB : sA, Bx = boxFirst ? sA : sB;
        const [d, u] = segBox(S.P, S.Q, Bx.box);
        if (d >= S.half - 1e-9) continue;
        visit(li, ei, lj, ej, [boxFirst ? [0, u] : [u, 0]], { building: (boxFirst ? A : B).building });
      }
    }
  }
  // where streets meet, every street layer crosses every other: each pair of elements on different streets that
  // end at the same junction node, compared at that node (node order, then element order)
  const at = new Map();
  layers.forEach((Ly, li) => { if (Ly.kind !== 'street') return; Ly.elements.forEach((el, ei) => { for (const n of el.a === el.b ? [el.a] : [el.a, el.b]) (at.get(n) ?? at.set(n, []).get(n)).push([li, ei]); }); });
  for (const n of [...at.keys()].sort((a, b) => a - b)) {
    if (!junction(n)) continue;
    const list = at.get(n);
    for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
      const [li, ei] = list[x], [lj, ej] = list[y];
      if (li === lj) continue;
      const LA = layers[li], LB = layers[lj], A = LA.elements[ei], B = LB.elements[ej];
      if (A.edge === B.edge || enters(LA.name, LB.name)) continue;
      visit(li, ei, lj, ej, [[n === A.a ? 0 : 1, n === B.a ? 0 : 1]], { node: n });
    }
  }
}

// Where two segments overlap in plan (within the sum of their half-widths), the fractions at which their bands
// must be compared, seen from A: the overlap's two ends along A, the closest approach, and where A's projection
// on B reaches either end of B (the caller asks from both sides). Both bands are linear along their elements and B's fraction is piecewise linear in A's, so
// the least gap over the overlap is at one of these.
function overlapSpan(sA, sB, sStar) {
  const dB = sub(sB.Q, sB.P), LB2 = dot(dB, dB), reach = sA.half + sB.half;
  const tOf = (s) => { const X = add3(sA.P, scale(sub(sA.Q, sA.P), s)); return LB2 > 1e-12 ? dot(sub(X, sB.P), dB) / LB2 : 0; };
  const distAt = (s) => { const X = add3(sA.P, scale(sub(sA.Q, sA.P), s)), Y = add3(sB.P, scale(dB, clamp01(tOf(s)))), D = sub(X, Y); return Math.sqrt(dot(D, D)); };
  // the boundary of the overlap between a point outside and a point inside it (distance is convex along A)
  const boundary = (outside, inside) => { for (let k = 0; k < 40; k++) { const m = (outside + inside) / 2; if (distAt(m) < reach) inside = m; else outside = m; } return inside; };
  const s0 = distAt(0) < reach ? 0 : boundary(0, sStar), s1 = distAt(1) < reach ? 1 : boundary(1, sStar);
  const ss = [s0, sStar, s1];
  const ta = tOf(0), tb = tOf(1);
  if (Math.abs(tb - ta) > 1e-12) for (const target of [0, 1]) { const x = (target - ta) / (tb - ta); if (x > s0 && x < s1) ss.push(x); }
  return ss.map((x) => [x, clamp01(tOf(x))]);
}

// The least gap between two elements over their shared positions.
const leastGap = (A, B, at) => Math.min(...at.map(([u, v]) => bandGap(bandAt(A, u), bandAt(B, v))));

// The rule over every pair of layers. Returns { layers, pairs, conflicts (the worst `keep`), conflictCount, byPair, worst }.
export function layerClearance(layout, graph, layers, { keep = 50 } = {}) {
  const byPair = {}, found = [];
  let pairs = 0;
  overlaps(layout, graph, layers, (li, ei, lj, ej, at, where) => {
    const LA = layers[li], LB = layers[lj], need = Math.max(LA.clearance, LB.clearance);
    const gap = leastGap(LA.elements[ei], LB.elements[ej], at);
    pairs++;
    if (gap >= need - 1e-6) return;
    const pk = [LA.name, LB.name].sort().join('/');
    const rec = byPair[pk] ?? (byPair[pk] = { conflicts: 0, worstGap: Infinity, need });
    rec.conflicts++; rec.worstGap = Math.min(rec.worstGap, gap);
    found.push({ layers: [LA.name, LB.name], elements: [ei, ej], gap: Math.round(gap * 1000) / 1000, need, ...where });
  });
  found.sort((a, b) => (a.gap - a.need) - (b.gap - b.need) || a.layers.join().localeCompare(b.layers.join()) || a.elements[0] - b.elements[0] || a.elements[1] - b.elements[1]);
  return {
    layers: layers.map((L) => ({ name: L.name, kind: L.kind, clearance: L.clearance, elements: L.elements.length })),
    pairs, conflicts: found.slice(0, keep), conflictCount: found.length, byPair, worst: found[0] ?? null,
  };
}

// For each element of layer `target` (whose depth is still to be set), the depth its crown must reach at each end
// to pass under every element of the other layers it shares plan position with: their bottom + the larger
// clearance. Element ends: [[at a, at b], …]. Crossings away from a junction bind both ends.
export function crownNeeds(layout, graph, layers, target) {
  const need = layers[target].elements.map(() => [0, 0]);
  overlaps(layout, graph, layers, (li, ei, lj, ej, at, where) => {
    if (li !== target && lj !== target) return;
    const [ti, oi, oL, flip] = li === target ? [ei, ej, layers[lj], false] : [ej, ei, layers[li], true];
    const clear = Math.max(layers[target].clearance, oL.clearance), O = oL.elements[oi];
    for (const pair of at) {
      const [u, v] = flip ? [pair[1], pair[0]] : pair;
      const req = bandAt(O, v)[1] + clear;
      if (where.node !== undefined && u <= 1e-9) need[ti][0] = Math.max(need[ti][0], req); // a junction binds its own end
      else if (where.node !== undefined) need[ti][1] = Math.max(need[ti][1], req);
      else { need[ti][0] = Math.max(need[ti][0], req); need[ti][1] = Math.max(need[ti][1], req); }
    }
  });
  return need;
}

// The `layer-clearance` check from a clearance result.
export function layerCheck(r) {
  const n = r.conflictCount, w = r.worst;
  return {
    id: 'layer-clearance', label: 'Clearance between underground layers',
    value: n ? `${n.toLocaleString('en-US')} conflict${n === 1 ? '' : 's'} in ${r.pairs.toLocaleString('en-US')} shared positions; worst ${w.layers.join(' / ')}: ${w.gap.toFixed(2)} m where ${w.need} m is needed` : `${r.pairs.toLocaleString('en-US')} shared positions across ${r.layers.length} layers, every one clear`,
    status: n ? 'fail' : 'pass',
    basis: 'Every pair of layers, wherever they share plan position: the vertical gap is at least the larger of their two clearances (sewer 0.45 m, other utilities 0.3, utility tunnels 0.5, metro 2, foundations 4.5, catacombs 1)',
  };
}
