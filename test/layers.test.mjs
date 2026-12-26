// Phase 7c: the layer registry, the clearance rule over every pair of layers, and the catacombs.
// The proof table of docs/PHASE7-SPEC.md stage 7c: the rule holds for every pair (by a brute force that does not
// use the builder's geometry), the rule can fail, the existing layers of every stock preset pass it, catacombs fit
// under the utilities and over the metro, every gallery point is within reach of an entrance, and off is nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCity, groundOf, toJSON } from '../src/cymatic-engine.js';
import { buildInfrastructure, inletEnds, SEWER, sewerMinSlope, WATER, TRANSIT, UTILIDOR, dijkstra } from '../src/infrastructure.js';
import { LAYER_RULES, layerRegistry, layerClearance, overlaps, crownNeeds, foundationDepth, streetSlot, networkLayers, foundationLayer, waterSewerPairs, separationCheck, liftWells, liftInlets } from '../src/layers.js';
import { survey } from './clearance-by-height.mjs';
import { buildCatacombs, catacombLayer, egressCheck } from '../src/underworld.js';

const CAT = { underworld: { catacombs: true } };
const cache = new Map();
const built = (p) => { const k = JSON.stringify(p); if (!cache.has(k)) { const L = generateCity(p); cache.set(k, { L, I: buildInfrastructure(L) }); } return cache.get(k); };
const check = (I, id) => I.checks.find((c) => c.id === id);

// ---------------------------------------------------------------- an independent brute force
// Every element becomes a plan rectangle (street elements: their slot's strip; footprints: their box), sampled on a
// 0.25 m grid; two elements share plan position where a sample of one lies inside the other. The bands are read
// at that sample by projecting it on the element's own axis. Nothing of the street model is assumed: elements of
// two streets that meet are compared where their strips really overlap, like any others (1.7.9; before, the brute
// force copied the rule's shortcut at shared nodes and agreed with it by construction). The only exemptions are
// connections: a utility meeting a utility tunnel enters it, a station is its line's box, a sewer that starts or
// ends at a lift station enters its well. Returns the worst gap, the count and set of pairs that share position.
function bruteForce(L, I, layers) {
  const G = I.graph, sphere = L.meta.plate === 'sphere';
  assert.ok(!sphere, 'the brute force works in the plane');
  const rects = layers.map((Ly) => Ly.elements.map((el) => {
    if (Ly.kind === 'box') { // a station box: centre, axis, length along it, width across
      const f = [el.axis[0], el.axis[2]], fl = Math.sqrt(f[0] * f[0] + f[1] * f[1]), u = [f[0] / fl, f[1] / fl];
      return { c: [el.pos[0], el.pos[2]], u, v: [-u[1], u[0]], hu: el.length / 2, hv: el.width / 2, t0: 0, flat: [el.top, el.bottom] };
    }
    if (Ly.kind === 'footprint') {
      const b = L.buildings[el.building], f = [b.fwd[0], b.fwd[2]], fl = Math.sqrt(f[0] * f[0] + f[1] * f[1]), u = [f[0] / fl, f[1] / fl];
      return { c: [b.pos[0], b.pos[2]], u, v: [-u[1], u[0]], hu: b.w / 2, hv: b.d / 2, t0: 0, flat: [el.top, el.bottom] };
    }
    const E = G.edges[el.edge], ea = G.nodes[E.a].pos, eb = G.nodes[E.b].pos;
    const dx = eb[0] - ea[0], dz = eb[2] - ea[2], len = Math.sqrt(dx * dx + dz * dz);
    const right = [-dz / len, dx / len]; // (dx, 0, dz) × (0, 1, 0) = (−dz, 0, dx)
    const A = G.nodes[el.a].pos, B = G.nodes[el.b].pos;
    const a = [A[0] + right[0] * el.offset, A[2] + right[1] * el.offset], b = [B[0] + right[0] * el.offset, B[2] + right[1] * el.offset];
    const ax = [b[0] - a[0], b[1] - a[1]], l = Math.sqrt(ax[0] * ax[0] + ax[1] * ax[1]), u = [ax[0] / l, ax[1] / l];
    return { c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], u, v: [-u[1], u[0]], hu: l / 2, hv: el.width / 2, el };
  }));
  const inside = (R, p) => { const d = [p[0] - R.c[0], p[1] - R.c[1]], s = d[0] * R.u[0] + d[1] * R.u[1], t = d[0] * R.v[0] + d[1] * R.v[1]; return Math.abs(s) < R.hu - 1e-9 && Math.abs(t) < R.hv - 1e-9 ? s : null; };
  const band = (R, s) => { if (R.flat) return R.flat; const f = (s + R.hu) / (2 * R.hu); return [R.el.top[0] + (R.el.top[1] - R.el.top[0]) * f, R.el.bottom[0] + (R.el.bottom[1] - R.el.bottom[0]) * f]; };
  const gap = ([t1, b1], [t2, b2]) => Math.max(t2 - b1, t1 - b2);
  const ext = (R) => Math.abs(R.u[0]) * R.hu + Math.abs(R.v[0]) * R.hv; // half-extent in x
  const extZ = (R) => Math.abs(R.u[1]) * R.hu + Math.abs(R.v[1]) * R.hv;
  const carried = new Set(['sewer', 'water', 'power', 'transmission']);
  let worst = Infinity, shared = 0, at = null;
  const pairs = new Set();
  const flat = []; layers.forEach((Ly, li) => rects[li].forEach((R, ei) => flat.push([li, ei, R])));
  flat.sort((x, y) => (x[2].c[0] - ext(x[2])) - (y[2].c[0] - ext(y[2])));
  for (let x = 0; x < flat.length; x++) {
    const [li, ei, R] = flat[x], xmax = R.c[0] + ext(R);
    for (let y = x + 1; y < flat.length && flat[y][2].c[0] - ext(flat[y][2]) <= xmax; y++) {
      const [lj, ej, S] = flat[y];
      if (li === lj || Math.abs(R.c[1] - S.c[1]) > extZ(R) + extZ(S)) continue;
      const LA = layers[li], LB = layers[lj];
      if (LA.kind === 'footprint' && LB.kind === 'footprint') continue;
      if ((LA.name === 'utilidor' && carried.has(LB.name)) || (LB.name === 'utilidor' && carried.has(LA.name))) continue;
      if ([LA.name, LB.name].sort().join() === 'metro,station') continue; // a station is its own line's box
      const need = Math.max(LA.clearance, LB.clearance);
      const A = LA.elements[ei], B = LB.elements[ej];
      const well = LA.name === 'lift' ? [A, B, LB] : LB.name === 'lift' ? [B, A, LA] : null;
      if (well && well[2].name === 'sewer' && (well[1].a === well[0].node || well[1].b === well[0].node)) continue; // it enters the well
      // sample the smaller rectangle and test against the other
      const [P, Q, flip] = R.hu * R.hv <= S.hu * S.hv ? [R, S, false] : [S, R, true];
      let hit = false;
      for (let s = -P.hu + 0.125; s < P.hu; s += 0.25) for (let t = -P.hv + 0.125; t < P.hv; t += 0.25) {
        const p = [P.c[0] + P.u[0] * s + P.v[0] * t, P.c[1] + P.u[1] * s + P.v[1] * t], q = inside(Q, p);
        if (q === null) continue;
        hit = true;
        const g = flip ? gap(band(Q, q), band(P, s)) : gap(band(P, s), band(Q, q));
        if (g - need < worst) { worst = g - need; at = { layers: [LA.name, LB.name], elements: [ei, ej], point: p.map((v) => +v.toFixed(2)), gap: g }; }
      }
      if (hit) { shared++; pairs.add(`${li}:${ei}|${lj}:${ej}`); }
    }
  }
  return { worst, shared, at, pairs };
}

test('the existing layers of every stock city clear each other (7c, run on the presets first)', () => {
  for (const p of [{ frequency: 300, preset: 'town' }, { frequency: 432 }, { frequency: 432, preset: 'megastructure' }, { frequency: 432, preset: 'alien' }, { frequency: 540, plate: 'square' }, { frequency: 432, terrain: 'relief' }, { frequency: 432, plate: 'sphere' }, { chord: [432, 540] }]) {
    const { L, I } = built(p), r = layerClearance(L, I.graph, layerRegistry(L, I));
    assert.equal(r.conflictCount, 0, `${JSON.stringify(p)}: ${JSON.stringify(r.worst)}`);
    assert.ok(r.pairs > 1000, `${JSON.stringify(p)} shares positions: ${r.pairs}`);
  }
});

// Phase 8 review, findings 8 to 10. In 1.7.9 the first had 89 conflicts, the second 413, the third 6; the fourth had 32
// that the rule did not see, because streets on a sphere are chords that sag by different amounts.
test('stray street pieces are joined clear of the buildings, and a sphere\'s crossings are seen', () => {
  for (const p of [{ frequency: 562.2, seed: 225, preset: 'town' }, { chord: [432, 540, 648], preset: 'town' }, { frequency: 432, plate: 'sphere', preset: 'town' }, { chord: [532.7, 665.9], seed: 827, plate: 'sphere' }]) {
    const { I } = built(p), c = check(I, 'layer-clearance');
    assert.equal(c.status, 'pass', `${JSON.stringify(p)}: ${c.value}`);
    // joined into one piece all the same
    const seen = new Set([0]), stack = [0];
    while (stack.length) for (const ei of I.graph.adj[stack.pop()]) for (const v of [I.graph.edges[ei].a, I.graph.edges[ei].b]) if (!seen.has(v)) { seen.add(v); stack.push(v); }
    assert.equal(seen.size, I.graph.nodes.length, `${JSON.stringify(p)}: the street graph is in pieces`);
  }
});
// 1.8.0 reports the rule in every city, which showed lift stations whose pit went through other pipes, and long corridors
// of a spherical megastructure laid through foundations.
test('lift stations stand clear: a pump chamber where the sewer runs in a tunnel, else a pit slid along its sewers', () => {
  const chambers = built({ frequency: 432, preset: 'megastructure', shellChord: [648], gravity: 0.38 }), G = chambers.I.graph, tunnel = new Map(chambers.I.utilidors.map((u) => [u.edge, u]));
  assert.equal(check(chambers.I, 'layer-clearance').status, 'pass', check(chambers.I, 'layer-clearance').value);
  assert.ok(chambers.I.sewer.liftStations.length > 5);
  chambers.I.sewer.liftStations.forEach((ls, i) => {
    const own = chambers.I.sewer.pipes.filter((p) => p.up === ls.node || p.down === ls.node), w = liftWells(G, chambers.I.sewer.pipes, chambers.I.sewer.liftStations)[i];
    if (own.every((p) => tunnel.has(p.edge))) assert.equal(w.top, Math.min(...own.map((p) => tunnel.get(p.edge).depth)), 'a chamber starts at its tunnel\'s crown');
    else assert.equal(w.top, 0);
    assert.ok(w.bottom > w.top + 2);
  });
  const far = built({ preset: 'town', plate: 'square', chord: [300, 360, 432, 520, 624, 750] }).I;
  assert.equal(check(far, 'layer-clearance').status, 'pass', check(far, 'layer-clearance').value);
  const slid = far.sewer.liftStations.filter((l) => l.well.along);
  assert.ok(slid.length, 'no station had to go beyond its own pipes');
  for (const l of slid) { // its path is a chain of sewers from its node, and it stands over the last of them
    let at = new Set([l.node]);
    for (const e of l.well.along) { const E = far.graph.edges[e]; assert.ok(far.sewer.pipes.some((p) => p.edge === e)); assert.ok(at.has(E.a) || at.has(E.b), 'the chain breaks'); at = new Set([E.a, E.b]); }
    const E = far.graph.edges[l.well.along.at(-1)], A = far.graph.nodes[E.a].pos, B = far.graph.nodes[E.b].pos, L = Math.hypot(B[0] - A[0], B[2] - A[2]), P = l.well.pos;
    assert.ok(Math.abs((P[0] - A[0]) * (B[2] - A[2]) - (P[2] - A[2]) * (B[0] - A[0])) / L <= 1.501, 'it stands off its sewer');
    assert.ok(l.well.shift <= 90);
  }
  const round = built({ preset: 'megastructure', plate: 'sphere', seed: 693, chord: [668.4, 206.7] }).I; // 557 conflicts with the ground taken at the chord
  assert.equal(check(round, 'layer-clearance').status, 'pass', check(round, 'layer-clearance').value);
});
// Phase 9 review: a tunnel can run deeper than the sewer it carries was sized at. The chamber's box then had its floor over
// its roof (6 m and 3.78 m here), and a pipe through such a box counts as clear of it.
test('a pump chamber reaches below its tunnel\'s crown, however shallow its sewer was sized', () => {
  const { I } = built({ chord: [432, 540], preset: 'megastructure', gravity: 0.38, seed: 5, terrain: { mode: 'valleys', canals: true, rivers: true } }), wells = liftWells(I.graph, I.sewer.pipes, I.sewer.liftStations);
  const chambers = wells.filter((w) => w.chamber); assert.ok(chambers.length > 5);
  assert.ok(chambers.some((w) => I.sewer.liftStations[w.lift].fromDepth < w.top - 1), 'no tunnel here is deeper than its sewer');
  for (const w of wells) assert.ok(w.bottom >= w.top + LAYER_RULES.lift.sump, `well ${w.lift}: from ${w.top} m down to ${w.bottom} m`);
  assert.equal(check(I, 'layer-clearance').status, 'pass', check(I, 'layer-clearance').value);
});
// Phase 9 review: the banks were tried one whole side after the other, so a clear place 9 m off lost to one 12 m off.
test('a wet well beside its sewer stands at the nearest clear place on either bank', () => {
  const { L, I } = built({ chord: [404.7, 674.8, 315], preset: 'town', plate: 'square', gravity: 0.38, terrain: { mode: 'relief', rivers: true } }), ground = groundOf(L), G = I.graph, S = I.sewer;
  const others = layerRegistry(L, I).filter((x) => !['lift', 'metro', 'station'].includes(x.name)), beside = S.liftStations.filter((s) => s.well.aside); assert.ok(beside.length);
  for (const s of beside) {
    const P = G.nodes[s.node].pos, tried = [];
    for (const p of S.pipes) if (p.up === s.node || p.down === s.node) {
      const Q = G.nodes[p.up === s.node ? p.down : p.up].pos, v = Q.map((x, k) => x - P[k]), l = Math.hypot(...v);
      for (const k of [3, 6, 9, 12]) if (k < s.well.shift) for (const side of [k, -k]) tried.push({ ...s, k, well: { ...s.well, pos: ground([P[0] - (v[2] / l) * side, 0, P[2] + (v[0] / l) * side]), axis: v.map((x) => x / l) } });
    }
    const wells = networkLayers(G, { pipes: S.pipes, liftStations: tried }).find((x) => x.name === 'lift'), hit = new Set(layerClearance(L, G, [wells, ...others], { keep: Infinity, focus: new Set([0]) }).conflicts.map((c) => c.elements[c.layers.indexOf('lift')]));
    const nearer = tried.find((_, i) => !hit.has(i));
    assert.equal(nearer?.k, undefined, `the well of node ${s.node} stands ${s.well.shift} m off, ${nearer?.k} m is clear`);
  }
});
// A spoke that climbs onto a long crest steps from side to side of it and lies folded over itself, up to 540 times 31 m
// (`traceSpokes`): kilometres of street a few metres wide of one another. Ninety metres along such a sewer is a few metres
// of ground, so a station slid along it finds only more pipes (15 and 160 conflicts in the first and last of these in 1.8.1).
// A hub of many streets does the same (city, 575.1 Hz: 2 conflicts).
const FOLDED = [{ preset: 'town', frequency: 299, gravity: 0.38 }, { preset: 'town', frequency: 299, gravity: 0.38, terrain: 'relief' }, { preset: 'town', frequency: 376.8, gravity: 0.16, terrain: 'relief' }, { frequency: 575.1 }, { preset: 'alien', chord: [383.3, 172.7] }];
test('where a lift station has no clear place over its sewers, it stands off its node at the end of an inlet', () => {
  for (const p of FOLDED) {
    const { L, I } = built(p), S = I.sewer, c = check(I, 'layer-clearance'), beside = S.liftStations.filter((s) => s.well.inlet), what = JSON.stringify(p);
    assert.equal(c.status, 'pass', `${what}: ${c.value}`);
    assert.ok(beside.length && beside.length <= 0.05 * S.liftStations.length, `${what}: ${beside.length} of ${S.liftStations.length} stations beside their sewers`);
    assert.deepEqual(survey(L, I).short, {}, `${what}: by the check that shares no code with the rule`);
    const inlets = layerRegistry(L, I).find((x) => x.name === 'inlet'), wells = liftWells(I.graph, S.pipes, S.liftStations), ground = groundOf(L);
    assert.equal(inlets.elements.length, beside.length);
    assert.ok(beside.every((s) => s.well.shift <= 60), `${what}: ${beside.map((s) => s.well.shift)} m off, and nearer places are clear`);
    // (the metro is laid under the inlets, not they under it)
    const met = layerRegistry(L, I).filter((x) => !['inlet', 'metro', 'station'].includes(x.name)), needs = crownNeeds(L, I.graph, [inlets, ...met], 0);
    inlets.elements.forEach((el, k) => assert.ok(el.top[0] >= needs[k][0] - 1e-6 && el.top[1] >= needs[k][1] - 1e-6, `${what}: inlet ${k} at ${el.top}, needs ${needs[k]}`));
    for (const el of inlets.elements) {
      const ls = S.liftStations[el.lift], w = wells[el.lift], P = I.graph.nodes[ls.node].pos, Q = ls.well.pos, run = Math.hypot(Q[0] - P[0], Q[2] - P[2]);
      assert.deepEqual([el.from, el.to], [P, Q], 'it runs from the station\'s node to its well');
      assert.ok(Math.abs(Q[1] - ground(Q)[1]) < 1e-9, 'the well stands on the ground');
      assert.ok(el.top[0] >= ls.fromDepth - 1e-9, 'it takes the sewer in from above');
      const fall = (P[1] - el.top[0]) - (Q[1] - el.top[1]);
      assert.ok(fall >= sewerMinSlope(el.width, L.meta.gravity) * run - 1e-9, `${what}: an inlet of ${run.toFixed(0)} m falls ${fall.toFixed(2)} m`);
      assert.ok(el.top[1] >= SEWER.minCover, 'it keeps the cover of a sewer');
      const sump = w.bottom - el.bottom[1];
      assert.ok(sump >= LAYER_RULES.lift.sump - 1e-9 && sump < LAYER_RULES.lift.sump + 0.011, `${what}: ${sump.toFixed(3)} m of sump below the inlet`);
    }
  }
});
// (0.16 g laid two wells over each other, each clear of every other layer, until wells were compared with wells)
test('an inlet\'s two depths: under what it meets at each end, and falling over ground that rises or drops', () => {
  const ends = (needs, rise) => inletEnds(7, needs, 0.1, rise).map((x) => Math.round(x * 100) / 100);
  assert.deepEqual(ends([0, 0], 0), [7, 7.1], 'in with the sewer, down by the fall');
  assert.deepEqual(ends([8, 8], 0), [8, 8.1], 'under what it meets');
  assert.deepEqual(ends([0, 0], 0.5), [7, 7.6], 'deeper where the well stands on higher ground');
  assert.deepEqual(ends([8, 8], -0.5), [8, 8], 'and still under it where the well stands lower');
  assert.deepEqual(ends([0, 0], -6.5), [7, SEWER.minCover], 'never above a sewer\'s cover');
});
test('no two wells share ground, and no inlet meets another or another station\'s well', () => {
  for (const p of [...FOLDED, { preset: 'town', frequency: 299, gravity: 0.16 }]) {
    const { L, I } = built(p), reg = layerRegistry(L, I), boxes = reg.find((x) => x.name === 'lift').elements, inlets = reg.find((x) => x.name === 'inlet').elements;
    assert.equal(check(I, 'layer-clearance').status, 'pass', `${JSON.stringify(p)}: ${check(I, 'layer-clearance').value}`);
    // by samples of each well and inlet, every 25 cm
    const axes = (w) => { const l = Math.hypot(w.axis[0], w.axis[2]); return [w.axis[0] / l, w.axis[2] / l]; };
    const inside = (w, x, z) => { const [a, b] = axes(w), dx = x - w.pos[0], dz = z - w.pos[2]; return Math.abs(dx * a + dz * b) < 1.5 && Math.abs(dz * a - dx * b) < 1.5; };
    const far = (w, x, z) => Math.abs(w.pos[0] - x) > 5 || Math.abs(w.pos[2] - z) > 5;
    for (const w of boxes) { const [a, b] = axes(w); for (let s = -1.45; s <= 1.46; s += 0.29) for (let t = -1.45; t <= 1.46; t += 0.29) { const x = w.pos[0] + a * s - b * t, z = w.pos[2] + b * s + a * t; for (const o of boxes) assert.ok(o === w || far(o, x, z) || !inside(o, x, z), `wells ${w.lift} and ${o.lift}`); } }
    for (const el of inlets) for (let k = 0; k <= 400; k++) {
      const u = k / 400, x = el.from[0] + (el.to[0] - el.from[0]) * u, z = el.from[2] + (el.to[2] - el.from[2]) * u, crown = el.from[1] + (el.to[1] - el.from[1]) * u - (el.top[0] + (el.top[1] - el.top[0]) * u);
      for (const o of boxes) assert.ok(o.lift === el.lift || far(o, x, z) || !inside(o, x, z) || crown <= o.pos[1] - o.bottom - LAYER_RULES.clearance.lift + 1e-6, `inlet ${el.lift} and well ${o.lift}`);
    }
  }
});
test('the rule compares wells with wells and inlets with inlets', () => {
  const { L, I } = built(FOLDED[0]), G = I.graph, P = G.nodes[0].pos, at = (x) => [P[0] + x, P[1], P[2]];
  const wells = (...xs) => ({ name: 'lift', kind: 'box', clearance: LAYER_RULES.clearance.lift, elements: xs.map((x, lift) => ({ lift, node: -1 - lift, pos: at(x), axis: [1, 0, 0], length: 3, width: 3, top: 0, bottom: 9 })) });
  const inlet = (lift, x, depth) => ({ lift, node: -1 - lift, from: at(x), to: at(x + 6), width: 0.2, top: [depth, depth], bottom: [depth + 0.2, depth + 0.2] }), inlets = (...elements) => ({ name: 'inlet', kind: 'segment', clearance: LAYER_RULES.clearance.inlet, elements });
  const n = (...layers) => layerClearance(L, G, layers).conflictCount;
  assert.deepEqual([n(wells(0, 2)), n(wells(0, 3.1)), n(inlets(inlet(0, 0, 8), inlet(1, 2, 8.1))), n(inlets(inlet(0, 0, 8), inlet(1, 2, 8.7)))], [1, 0, 1, 0]);
  assert.equal(n(wells(6, 40), inlets(inlet(0, 0, 8))), 0, 'an inlet enters its own well');
  assert.equal(n(wells(40, 6), inlets(inlet(0, 0, 8))), 1, 'and passes through any other');
});
test('an inlet is a layer: one laid at the depth of the mains, or through another station\'s sewer, is a conflict', () => {
  const { L, I } = built(FOLDED[0]), S = I.sewer;
  const raised = S.liftStations.map((s) => (s.well.inlet ? { ...s, well: { ...s.well, inlet: [2.2, 2.2] } } : s)), G = I.graph;
  const r = layerClearance(L, G, layerRegistry(L, { ...I, sewer: { ...S, liftStations: raised } }));
  assert.ok(r.byPair['inlet/water']?.conflicts > 0, JSON.stringify(r.byPair));
  assert.ok(!r.byPair['inlet/lift'], 'an inlet enters its own well');
  // its own sewers lead into it, any other passes through it
  const [el] = liftInlets(G, S.pipes, S.liftStations), over = (node) => ({ name: 'inlet', kind: 'segment', clearance: LAYER_RULES.clearance.inlet, elements: [{ ...el, node, top: [el.top[0], el.top[0]], bottom: [el.bottom[0], el.bottom[0]] }] });
  const e = G.edges[S.pipes[S.byUp[el.node]].edge], sewer = { name: 'sewer', kind: 'street', clearance: LAYER_RULES.clearance.sewer, elements: [{ edge: G.edges.indexOf(e), a: e.a, b: e.b, offset: 0, width: 0.5, top: [el.top[0], el.top[0]], bottom: [el.bottom[0], el.bottom[0]] }] };
  assert.equal(layerClearance(L, G, [sewer, over(el.node)]).conflictCount, 0);
  assert.equal(layerClearance(L, G, [sewer, over(-1)]).conflictCount, 1);
});
test('two streets that cross on a sphere are compared, however differently they sag', () => {
  // two chords 40 m and 200 m long, crossing at the pole of a 500 m sphere: the long one hangs 10 m lower
  const R = 500, on = (x, z) => [x, Math.sqrt(R * R - x * x - z * z), z];
  const graph = { nodes: [on(-20, 0), on(20, 0), on(0, -100), on(0, 100)].map((pos) => ({ pos })), edges: [{ a: 0, b: 1, w: 6 }, { a: 2, b: 3, w: 6 }] };
  const el = (edge, a, b) => ({ edge, a, b, offset: 0, width: 0.4, top: [2, 2], bottom: [2.4, 2.4] });
  const layers = [{ name: 'x', kind: 'street', clearance: 0.3, elements: [el(0, 0, 1)] }, { name: 'y', kind: 'street', clearance: 0.3, elements: [el(1, 2, 3)] }];
  const r = layerClearance({ meta: { plate: 'sphere', world: { sphereRadius: R } } }, graph, layers);
  assert.equal(r.conflictCount, 1, 'the crossing is missed');
});

test('the rule holds for every pair, by a brute force that shares none of the builder\'s geometry', () => {
  for (const p of [{ frequency: 300, preset: 'town', magic: CAT }, { frequency: 432, preset: 'megastructure', magic: CAT }]) {
    const { L, I } = built(p), layers = [...layerRegistry(L, I), catacombLayer(I.graph, I.underworld.catacombs.galleries)];
    const bf = bruteForce(L, I, layers);
    assert.ok(bf.worst >= -1e-6, `${JSON.stringify(p)}: a pair is ${(-bf.worst).toFixed(3)} m short of its clearance: ${JSON.stringify(bf.at)}`);
    assert.ok(bf.shared > 1000, `${JSON.stringify(p)}: ${bf.shared} shared positions`);
    assert.equal(check(I, 'layer-clearance').status, 'pass');
    // the rule visits every pair that shares plan position (it may visit more: it compares strips as capsules)
    const seen = new Set();
    overlaps(L, I.graph, layers, (li, ei, lj, ej) => { seen.add(`${li}:${ei}|${lj}:${ej}`); seen.add(`${lj}:${ej}|${li}:${ei}`); });
    const missed = [...bf.pairs].filter((k) => !seen.has(k));
    assert.equal(missed.length, 0, `${JSON.stringify(p)}: the rule never compares ${missed.slice(0, 5).join(', ')}`);
  }
});

test('the rule at its margins: the larger clearance, a band passing through another mid-street, two streets meeting at a bend', () => {
  const { L, I } = built({ frequency: 300, preset: 'town' }), G = I.graph;
  const el = (edge, a, b, offset, width, top, bottom) => ({ edge, a, b, offset, width, top, bottom });
  const E = G.edges.findIndex((e) => e.len > 40 && !e.bridge), e = G.edges[E];
  const sewer = (els) => ({ name: 'sewer', kind: 'street', clearance: LAYER_RULES.clearance.sewer, elements: els });
  const water = (els) => ({ name: 'water', kind: 'street', clearance: LAYER_RULES.clearance.water, elements: els });
  // 0.40 m between a sewer and a main: enough for the main's 0.30 m, not for the sewer's 0.45 m
  const m = layerClearance(L, G, [sewer([el(E, e.a, e.b, 0, 0.5, [2.6, 2.6], [3.1, 3.1])]), water([el(E, e.a, e.b, 0, 0.5, [2, 2], [2.2, 2.2])])]);
  assert.equal(m.conflictCount, 1, 'the larger of the two clearances');
  assert.ok(Math.abs(m.worst.gap - 0.4) < 1e-6 && m.worst.need === 0.45);
  // a sewer whose crown falls from 1 m to 5 m along the street passes through a level main at 3–3.2 m mid-street:
  // the gap at both ends is ample, so only the place where the bands cross shows it
  const x = layerClearance(L, G, [sewer([el(E, e.a, e.b, 0, 0.5, [1, 5], [1.3, 5.3])]), water([el(E, e.a, e.b, 0, 0.5, [3, 3], [3.2, 3.2])])]);
  assert.equal(x.conflictCount, 1, 'a band passing through another between the compared points');
  assert.ok(x.worst.gap < 0, JSON.stringify(x.worst));
  // two pipes falling the same way along one street, one written from a to b and one from b to a: 0.6 m apart all along
  const down = layerClearance(L, G, [sewer([el(E, e.a, e.b, 0, 0.5, [2, 4], [2.4, 4.4])]), water([el(E, e.b, e.a, 0, 0.5, [5, 3], [5.4, 3.4])])]);
  assert.equal(down.conflictCount, 0, `each end is compared with the same end: ${JSON.stringify(down.worst)}`);
  // round a bend (a node of two streets), a gallery on one street meets the sewer of the next where their strips
  // overlap; neither is on the other's street, and the rule still compares them
  const n = G.nodes.findIndex((v, i) => v.deg === 2 && G.edges.filter((q) => q.a === i || q.b === i).length === 2);
  const [E1, E2] = G.edges.map((q, i) => [q, i]).filter(([q]) => q.a === n || q.b === n).map(([, i]) => i);
  const g1 = G.edges[E1], g2 = G.edges[E2];
  const gallery = { name: 'catacomb', kind: 'street', clearance: LAYER_RULES.clearance.catacomb, elements: [el(E2, g2.a, g2.b, 0, 2, [5, 5], [7.4, 7.4])] };
  const bend = layerClearance(L, G, [sewer([el(E1, g1.a, g1.b, 0, 1.2, [3.5, 3.5], [4.7, 4.7])]), gallery]);
  assert.equal(bend.conflictCount, 1, `round a bend: ${JSON.stringify(bend)}`);
  assert.ok(Math.abs(bend.worst.gap - 0.3) < 1e-6);
  // a square box turned 45° reaches 7.07 m from its centre along the plan's axes, past its half-side: a segment that
  // meets only its corner is still compared (the bounds take the box's half-diagonal)
  const well = { name: 'lift', kind: 'box', clearance: LAYER_RULES.clearance.lift, elements: [{ pos: [30, 0, 30], axis: [1, 0, 1], length: 10, width: 10, top: 0, bottom: 5 }] };
  const pipe = { name: 'deep', kind: 'segment', clearance: 0.3, elements: [{ from: [36.6, 0, 27], to: [36.6, 0, 33], width: 0.2, top: 1, bottom: 2 }] };
  const corner = layerClearance(L, G, [well, pipe]);
  assert.equal(corner.conflictCount, 1, `a box met at its corner: ${JSON.stringify(corner)}`);
  // a sloping segment under a level box: clear where it enters, 1 m short of the box's 2 m where it leaves
  const box = { name: 'station', kind: 'box', clearance: LAYER_RULES.clearance.station, elements: [{ pos: [0, 0, 0], axis: [1, 0, 0], length: 20, width: 20, top: 0, bottom: 10 }] };
  const slope = { name: 'deep', kind: 'segment', clearance: 0.3, elements: [{ from: [-30, 0, 0], to: [30, 0, 0], width: 1, top: [19, 7], bottom: [20, 8] }] };
  const under = layerClearance(L, G, [box, slope]);
  assert.equal(under.conflictCount, 1, `a sloping segment under a box: ${JSON.stringify(under)}`);
  assert.ok(under.worst.gap > 0.5 && under.worst.gap < 1.1, JSON.stringify(under.worst));
});

test('the rule can fail: a raised gallery, galleries laid without the metro test, the old water cover, every utility on the centreline', () => {
  // raise one gallery 2 m: it meets the utilities above it
  const { L, I } = built({ frequency: 432, magic: { ley: true, ...CAT } }), cat = I.underworld.catacombs;
  const raised = cat.galleries.map((g, i) => (i === 0 ? { ...g, crown: g.crown - 2, floor: g.floor - 2 } : g));
  const base = layerRegistry(L, I);
  assert.equal(layerClearance(L, I.graph, [...base, catacombLayer(I.graph, cat.galleries)]).conflictCount, 0);
  const r = layerClearance(L, I.graph, [...base, catacombLayer(I.graph, raised)]);
  assert.ok(r.conflictCount > 0 && r.worst.layers.includes('catacomb'), JSON.stringify(r.worst));
  // the megastructure's metro meets a gallery; laid without the metro test, that gallery fails
  const M = built({ frequency: 432, preset: 'megastructure', magic: CAT }), mc = M.I.underworld.catacombs;
  assert.ok(mc.skipped.metro >= 1, 'a gallery is left out over the megastructure\'s metro');
  const above = [...networkLayers(M.I.graph, { pipes: M.I.sewer.pipes, mains: M.I.water.mains, feeders: M.I.power.feeders, transmission: M.I.power.transmission, utilidors: M.I.utilidors }), foundationLayer(M.L)];
  const metro = networkLayers(M.I.graph, { tunnels: M.I.transit.tunnels })[0];
  const nearestNode = (P) => { let b = -1, bd = Infinity; M.I.graph.nodes.forEach((n, i) => { const d = (n.pos[0] - P[0]) ** 2 + (n.pos[2] - P[2]) ** 2; if (d < bd) { bd = d; b = i; } }); return b; };
  const blind = buildCatacombs(M.L, mc, { graph: M.I.graph, nearestNode, dijkstra, above, metro: null });
  assert.equal(blind.galleries.length, mc.galleries.length + mc.skipped.metro);
  const rb = layerClearance(M.L, M.I.graph, [...above, metro, catacombLayer(M.I.graph, blind.galleries)]);
  assert.ok(rb.conflictCount > 0 && rb.byPair['catacomb/metro'], JSON.stringify(rb.byPair));
  // the old water cover (1.5 m) puts water mains level with the 110 kV cables where streets meet
  const was = WATER.cover;
  try {
    WATER.cover = 1.5;
    const L2 = generateCity({ frequency: 432 }), I2 = buildInfrastructure(L2), r2 = layerClearance(L2, I2.graph, layerRegistry(L2, I2));
    assert.ok(r2.byPair['transmission/water']?.conflicts > 0, JSON.stringify(r2.byPair));
  } finally { WATER.cover = was; }
  // on the centreline (no street cross-section) every street with a sewer and a water main fails
  const { L: T, I: TI } = built({ frequency: 300, preset: 'town' });
  const centre = layerRegistry(T, TI).map((Ly) => (Ly.kind === 'street' ? { ...Ly, elements: Ly.elements.map((e) => ({ ...e, offset: 0 })) } : Ly));
  const rc = layerClearance(T, TI.graph, centre);
  assert.ok(rc.byPair['sewer/water']?.conflicts > 1000, JSON.stringify(rc.byPair));
});

test('sewers pass under the mains and cables they cross; the street section keeps them apart along a street', () => {
  const { L, I } = built({ frequency: 432 }), G = I.graph;
  // every water main sits at the new cover, every cable bank above it with the cable clearance
  assert.ok(I.water.mains.every((m) => m.depth === WATER.cover));
  assert.ok(WATER.cover >= 1.5 + LAYER_RULES.duct.transmission.height + LAYER_RULES.clearance.transmission - 1e-9);
  // at every junction a sewer reaches, its crown is at least 0.45 m under the deepest main of the other streets
  // there (its own street's main runs beside it, not across it)
  const mainsAt = new Map();
  for (const m of I.water.mains) for (const n of [m.a, m.b]) (mainsAt.get(n) ?? mainsAt.set(n, []).get(n)).push(m);
  let junctions = 0;
  for (const p of I.sewer.pipes) for (const [n, d] of [[p.up, p.upDepth], [p.down, p.downDepth]]) {
    if (G.nodes[n].deg < 3) continue;
    junctions++;
    const deepest = Math.max(0, ...(mainsAt.get(n) ?? []).filter((m) => m.edge !== p.edge).map((m) => m.depth + m.diameter));
    assert.ok(d >= deepest + 0.45 - 1e-6, `pipe at node ${n}: crown ${d} under a main reaching ${deepest}`);
  }
  assert.ok(junctions > 1000);
  // slots: the water main is 3 m from the centreline sewer wherever the street is wide enough
  for (const e of G.edges) if (e.w / 2 >= 3.05 + 1.5 + 0.6) assert.equal(streetSlot('water', e.w, 1.5, 0.6), 3.05 + 0.75 + 0.3, 'the main 10 ft from the sewer, edge to edge');
  assert.ok(streetSlot('power', 14, 0.6) < 0 && streetSlot('transmission', 14, 0.6) < streetSlot('power', 14, 0.6));
  // the old 26 lift stations become more, never fewer: deeper starts reach the 8 m limit sooner
  assert.ok(I.stats.liftStations >= 26, `${I.stats.liftStations}`);
});

test('in the megastructure, utility tunnels run under the foundations they pass and the metro under the tunnels', () => {
  const { L, I } = built({ frequency: 432, preset: 'megastructure' });
  const deeper = I.utilidors.filter((u) => u.depth > UTILIDOR.depth);
  assert.ok(deeper.length > 0, 'some tunnels are lowered');
  assert.ok(deeper.every((u) => L.roads && I.graph.edges[u.edge].kind === 'corridor'), 'only the long corridors that cross terraces');
  const r = layerClearance(L, I.graph, layerRegistry(L, I));
  assert.equal(r.conflictCount, 0, JSON.stringify(r.worst));
  const deepest = Math.max(...I.utilidors.map((u) => u.depth + u.height));
  assert.ok(I.transit.depth - TRANSIT.diameter / 2 >= deepest + LAYER_RULES.clearance.metro - 1e-6 || I.transit.tunnels.length === 0, `metro crown ${I.transit.depth - TRANSIT.diameter / 2} vs tunnels to ${deepest}`);
});

test('catacombs fit: under every utility on their street by 1 m, over the metro by 2 m, around the nexuses or landmarks', () => {
  const { L, I } = built({ frequency: 432, magic: { ley: true, ...CAT } }), c = I.underworld.catacombs, G = I.graph;
  assert.equal(c.seeds, 'nexus');
  assert.equal(c.seedNodes.length, L.meta.magic.ley.nexuses.length);
  assert.ok(c.km > 40 && c.km < 50, `${c.km} km (the spec measured 44 km at 150 m)`);
  // within reach, by an independent search: both ends of every gallery within 150 m of a seed along streets
  const { d } = dijkstra(G, c.seedNodes);
  for (const g of c.galleries) assert.ok(d[g.a] <= 150 + 1e-9 && d[g.b] <= 150 + 1e-9);
  const within = G.edges.filter((e) => d[e.a] <= 150 && d[e.b] <= 150 && !e.bridge).length;
  assert.equal(c.galleries.length + c.skipped.metro, within, 'every street within reach is a gallery or counted as skipped');
  // under every utility on its own street, whatever its slot
  const bottom = new Map(), put = (e, b) => bottom.set(e, Math.max(bottom.get(e) ?? 0, b));
  for (const p of I.sewer.pipes) put(p.edge, Math.max(p.upDepth, p.downDepth) + p.diameter);
  for (const m of I.water.mains) put(m.edge, m.depth + m.diameter);
  for (const f of [...I.power.feeders, ...I.power.transmission]) put(f.edge, f.depth + 0.3);
  for (const g of c.galleries) {
    assert.ok(g.crown >= (bottom.get(g.edge) ?? 0) + 1 - 1e-6, `gallery on edge ${g.edge}: crown ${g.crown} under utilities to ${bottom.get(g.edge)}`);
    assert.ok(Math.abs(g.floor - g.crown - 2.4) < 0.011);
  }
  // over the metro: where a tunnel runs under a gallery's street, 2 m between the floor and the crown
  const tunnel = new Map(I.transit.tunnels.map((t) => [t.edge, t]));
  let over = 0;
  for (const g of c.galleries) { const t = tunnel.get(g.edge); if (!t) continue; over++; assert.ok(t.depth - t.diameter / 2 - g.floor >= 2 - 1e-6); }
  // landmarks without the ley, and each district's strongest building where there are no landmarks
  assert.equal(built({ frequency: 432, magic: CAT }).I.underworld.catacombs.seeds, 'landmark');
  assert.equal(built({ frequency: 432, preset: 'megastructure', magic: CAT }).I.underworld.catacombs.seeds, 'district');
  assert.equal(check(I, 'layer-clearance').status, 'pass');
});

// Phase 9 review (1.7.9 too): a corridor over 500 m long has a middle that no entrance at a street corner is near enough
// to, and the build stopped with "entrance placement did not converge".
test('egress: a street too long for any entrance to reach its middle has no gallery, and the city is built', () => {
  const p = { chord: [432, 540, 648], preset: 'megastructure', magic: { ley: true, ...CAT } }, { I } = built(p), c = I.underworld.catacombs;
  assert.ok(I.graph.edges.some((e) => e.len > 2 * c.egress), 'no street here is that long');
  assert.ok(c.galleries.length > 500 && c.galleries.every((g) => g.length <= 2 * c.egress));
  assert.ok(c.skipped.long > 0 && I.stats.catacombs.skipped === c.skipped.metro + c.skipped.bridge + c.skipped.long, JSON.stringify(c.skipped));
  assert.equal(check(I, 'catacomb-egress').status, 'pass', check(I, 'catacomb-egress').value);
  assert.equal(check(I, 'layer-clearance').status, 'pass', check(I, 'layer-clearance').value);
});
test('egress: no gallery point is farther than 250 m from an entrance, by a separate search; removing an entrance can break it', () => {
  for (const p of [{ frequency: 432, magic: { ley: true, ...CAT } }, { frequency: 432, terrain: 'relief', magic: { ley: true, ...CAT } }]) {
    const { I } = built(p), c = I.underworld.catacombs;
    // a separate search: Bellman-Ford over gallery nodes, then every gallery sampled each metre
    const far = (entrances) => {
      const dist = new Map(entrances.map((n) => [n, 0]));
      for (let changed = true; changed;) {
        changed = false;
        for (const g of c.galleries) for (const [x, y] of [[g.a, g.b], [g.b, g.a]]) {
          const dx = dist.get(x); if (dx === undefined) continue;
          if (!(dist.get(y) <= dx + g.length)) { dist.set(y, dx + g.length); changed = true; }
        }
      }
      let worst = 0;
      for (const g of c.galleries) for (let s = 0; s <= g.length; s += 1) worst = Math.max(worst, Math.min((dist.get(g.a) ?? Infinity) + s, (dist.get(g.b) ?? Infinity) + g.length - s));
      return worst;
    };
    const nodes = c.entrances.map((e) => e.node), w = far(nodes);
    assert.ok(w <= c.egress + 1, `${JSON.stringify(p)}: a point ${w.toFixed(0)} m from an entrance`);
    assert.ok(Math.abs(w - c.farthestM) < 1.01, `the builder says ${c.farthestM}, the search ${w}`);
    assert.equal(egressCheck(c).status, 'pass');
    // some entrance cannot be removed without leaving a point out of reach, and the check then fails
    const critical = nodes.find((n) => far(nodes.filter((x) => x !== n)) > c.egress + 1);
    assert.ok(critical !== undefined, 'every entrance is redundant?');
    const less = nodes.filter((x) => x !== critical);
    assert.equal(egressCheck({ ...c, entrances: c.entrances.filter((e) => e.node !== critical), farthestM: far(less) }).status, 'fail');
  }
});

test('off is nothing: no underworld gives the same networks and no layers; {} and catacombs: false are off', () => {
  const plain = built({ frequency: 300, preset: 'town' });
  assert.equal(plain.I.underworld, undefined); assert.equal(plain.I.layers, undefined);
  assert.ok(!plain.I.checks.some((c) => c.id === 'catacomb-egress'));
  assert.equal(check(plain.I, 'layer-clearance').status, 'pass', 'the rule is reported in every city');
  const strip = (I) => JSON.stringify({ ...I, stats: { ...I.stats }, graph: undefined });
  for (const magic of [{ underworld: {} }, { underworld: { catacombs: false } }, { underworld: false }, { underworld: { catacombs: false, deeps: false } }]) {
    const { L, I } = built({ frequency: 300, preset: 'town', magic });
    assert.equal(toJSON(L), toJSON(plain.L), JSON.stringify(magic));
    assert.equal(strip(I), strip(plain.I), JSON.stringify(magic));
  }
  // with catacombs, the networks above are the same ones
  const withC = built({ frequency: 300, preset: 'town', magic: CAT }).I;
  for (const k of ['sewer', 'water', 'power', 'transit', 'utilidors']) assert.equal(JSON.stringify(withC[k]), JSON.stringify(plain.I[k]), k);
  assert.deepEqual(withC.layers.map((x) => x.name), ['sewer', 'water', 'power', 'transmission', 'utilidor', 'lift', 'foundation', 'metro', 'station', 'catacomb']);
});

test('refusals: unknown layers and keys and bad distances are named', () => {
  const refuse = (underworld, re) => assert.throws(() => generateCity({ frequency: 300, preset: 'town', magic: { underworld } }), re);
  refuse({ deeps: 'yes' }, /deeps is true or \{ access \}/);
  refuse({ crypts: true }, /unknown layer "crypts"/);
  refuse({ catacombs: { depth: 3 } }, /unknown key "depth"/);
  refuse({ catacombs: { reach: -1 } }, /reach must be between/);
  refuse({ catacombs: 'yes' }, /catacombs is true or/);
  refuse(true, /names its layers/);
  const L = generateCity({ frequency: 300, preset: 'town', magic: { underworld: { catacombs: { reach: 300, egress: 400 } } } });
  assert.deepEqual(L.meta.magic.underworld, { catacombs: { reach: 300, egress: 400 } });
  assert.equal(foundationDepth({ h: 100 }), 12);
  assert.ok(LAYER_RULES.clearance.foundation === TRANSIT.clearance, 'the foundation clearance is the metro rule\'s');
});

// ---------------------------------------------------------------- the gaps closed in 1.7.5
test('water mains and sewers: 10 ft apart edge to edge, or the sewer 18 in below the main where the street is narrow', () => {
  for (const p of [{ frequency: 300, preset: 'town' }, { frequency: 432 }, { frequency: 432, preset: 'alien' }, { frequency: 432, terrain: 'relief' }]) {
    const { L, I } = built(p), G = I.graph;
    assert.equal(check(I, 'water-sewer-separation').status, 'pass', JSON.stringify(p));
    // independently, from the registry's own geometry: the water element's slot and the sewer on the centreline
    const reg = layerRegistry(L, I), W = reg.find((x) => x.name === 'water'), S = reg.find((x) => x.name === 'sewer');
    const sewerOn = new Map(S.elements.map((e) => [e.edge, e]));
    let streets = 0, narrow = 0;
    for (const w of W.elements) {
      const sw = sewerOn.get(w.edge); if (!sw) continue;
      streets++;
      const apart = Math.abs(w.offset - sw.offset) - w.width / 2 - sw.width / 2;
      if (apart >= 3.05 - 1e-6) continue;
      narrow++;
      const mainBottom = w.bottom[0];
      assert.ok(Math.min(sw.top[0], sw.top[1]) >= mainBottom + 0.45 - 1e-6, `${JSON.stringify(p)} street ${w.edge}: ${apart.toFixed(2)} m apart and the sewer ${(Math.min(...sw.top) - mainBottom).toFixed(2)} m under the main`);
    }
    assert.ok(streets > 1000 && narrow < streets / 100, `${streets} streets, ${narrow} narrow`);
  }
  // the rule can fail: a narrow street's sewer raised to the main's depth
  const { L, I } = built({ frequency: 300, preset: 'town' });
  const pairs = waterSewerPairs(I.graph, I.sewer.pipes, I.water.mains);
  const narrowEdge = pairs.find((x) => x.how === 'below')?.edge;
  assert.ok(narrowEdge != null, 'the town has a narrow street');
  const raised = I.sewer.pipes.map((p) => (p.edge === narrowEdge ? { ...p, upDepth: 1.5, downDepth: 1.5 } : p));
  assert.equal(separationCheck(waterSewerPairs(I.graph, raised, I.water.mains)).status, 'fail');
  // one end raised is enough: the main must clear the sewer's shallower crown
  const tilted = I.sewer.pipes.map((p) => (p.edge === narrowEdge ? { ...p, upDepth: 1.5 } : p));
  assert.equal(separationCheck(waterSewerPairs(I.graph, tilted, I.water.mains)).status, 'fail');
});

test('metro stations are boxes in the registry, along their line, slid clear of foundations; the rule sees them', () => {
  for (const p of [{ frequency: 432 }, { frequency: 540, plate: 'square' }, { frequency: 432, preset: 'megastructure' }]) {
    const { L, I } = built(p), G = I.graph, reg = layerRegistry(L, I), st = reg.find((x) => x.name === 'station');
    assert.equal(st.elements.length, I.transit.stations.length, 'one box per station');
    for (const [i, s] of I.transit.stations.entries()) {
      const b = s.box;
      assert.ok(Math.abs(b.offset) <= 60 + 1e-9 && Math.abs(b.top - (I.transit.depth - 3.15 - 6)) < 1e-9 && Math.abs(b.bottom - (I.transit.depth + 3.15)) < 1e-9, `station ${i}`);
      // the axis runs along a tunnel at the station's node
      const t = I.transit.tunnels.find((x) => x.a === s.node || x.b === s.node), o = G.nodes[t.a === s.node ? t.b : t.a].pos, P = G.nodes[s.node].pos;
      const v = [o[0] - P[0], o[2] - P[2]], l = Math.hypot(...v), cos = Math.abs((v[0] * b.axis[0] + v[1] * b.axis[2]) / l);
      assert.ok(cos > 0.7, `station ${i}'s box lies along its line (cos ${cos.toFixed(2)})`);
    }
    const r = layerClearance(L, G, reg);
    assert.equal(r.conflictCount, 0, `${JSON.stringify(p)}: ${JSON.stringify(r.worst)}`);
  }
  // the square city's first station stands by a 425 m tower: centred on its node, its box would reach under the
  // tower's piles; slid along the line it clears them, and the metro keeps a shallow depth
  const { L, I } = built({ frequency: 540, plate: 'square' }), reg = layerRegistry(L, I);
  assert.ok(I.transit.depth < 25, `metro at ${I.transit.depth} m`);
  const moved = I.transit.stations.findIndex((s) => s.box.offset !== 0);
  assert.ok(moved >= 0, 'some station box is slid along its line');
  const centred = reg.map((Ly) => (Ly.name === 'station' ? { ...Ly, elements: Ly.elements.map((e, i) => (i === moved ? { ...e, pos: I.transit.stations[moved].pos } : e)) } : Ly));
  const rc = layerClearance(L, I.graph, centred);
  assert.ok(rc.byPair['foundation/station']?.conflicts > 0, `centred on its node, the box meets a foundation: ${JSON.stringify(rc.byPair)}`);
});

test('a lift station\'s well: from the street to its sump, entered by its own sewers only (Phase 8 review)', () => {
  const { L, I } = built({ frequency: 300, preset: 'town' }), G = I.graph, lift = layerRegistry(L, I).find((x) => x.name === 'lift');
  assert.ok(lift.elements.length > 0 && lift.elements.length === I.sewer.liftStations.length);
  lift.elements.forEach((w, i) => {
    const ls = I.sewer.liftStations[i], out = I.sewer.pipes.find((p) => p.up === ls.node);
    assert.equal(w.top, 0); assert.deepEqual([w.length, w.width], [3, 3]);
    assert.ok(Math.abs(w.bottom - (ls.fromDepth + out.diameter + 1.5)) <= 0.0051, `the well reaches 1.5 m below its sewer's invert: ${w.bottom}, sewer in at ${ls.fromDepth}`);
  });
  // a well over a sewer: its own enters it, any other runs through it
  const E = G.edges.findIndex((e) => e.len > 40 && !e.bridge), e = G.edges[E], A = G.nodes[e.a].pos, B = G.nodes[e.b].pos;
  const sewer = { name: 'sewer', kind: 'street', clearance: LAYER_RULES.clearance.sewer, elements: [{ edge: E, a: e.a, b: e.b, offset: 0, width: 0.5, top: [3, 3], bottom: [3.5, 3.5] }] };
  const well = (node) => ({ name: 'lift', kind: 'box', clearance: LAYER_RULES.clearance.lift, elements: [{ node, pos: A.map((x, k) => (x + B[k]) / 2), axis: B.map((x, k) => x - A[k]), length: 3, width: 3, top: 0, bottom: 6 }] });
  const other = G.nodes.findIndex((_, n) => n !== e.a && n !== e.b);
  assert.equal(layerClearance(L, G, [sewer, well(e.a)]).conflictCount, 0);
  assert.equal(layerClearance(L, G, [sewer, well(other)]).conflictCount, 1);
  // one that slid along its sewers is entered by those and by no other (Phase 9 review: every sewer passed)
  const slid = (along) => { const w = well(other); w.elements[0].along = along; return w; }, elsewhere = G.edges.findIndex((x, i) => i !== E);
  assert.equal(layerClearance(L, G, [sewer, slid([elsewhere, E])]).conflictCount, 0);
  assert.equal(layerClearance(L, G, [sewer, slid([elsewhere])]).conflictCount, 1);
  // and a pump chamber opens off the tunnels at its node only
  const tunnel = { name: 'utilidor', kind: 'street', clearance: LAYER_RULES.clearance.utilidor, elements: [{ edge: E, a: e.a, b: e.b, offset: 0, width: 4, top: [6, 6], bottom: [9, 9] }] };
  const chamber = (node) => { const w = well(node); Object.assign(w.elements[0], { top: 6, bottom: 9, chamber: true }); return w; };
  assert.equal(layerClearance(L, G, [tunnel, chamber(e.a)]).conflictCount, 0);
  assert.equal(layerClearance(L, G, [tunnel, chamber(other)]).conflictCount, 1);
});
