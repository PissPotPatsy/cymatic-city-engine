// Phase 7d: the deeps. The proof table of docs/PHASE7-SPEC.md stage 7d, each claim checked without the builder's
// own geometry: they are the octave below, they are below everything, every point is within reach of a shaft,
// shafts rise to streets without a metro tunnel and clear every layer, the rule can fail, and a plate with no
// octave below says so without failing anything.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCity, octaveBelow, toJSON } from '../src/cymatic-engine.js';
import { buildInfrastructure } from '../src/infrastructure.js';
import { layerRegistry, layerClearance, foundationDepth, LAYER_RULES } from '../src/layers.js';
import { catacombLayer, deepLayers, deepAccessCheck } from '../src/underworld.js';
import { cityOf, query, ask, COLLECTIONS } from '../src/query.js';

const DEEPS = { underworld: { deeps: true } };
const cache = new Map();
const built = (p) => { const k = JSON.stringify(p); if (!cache.has(k)) { const L = generateCity(p); cache.set(k, { L, I: buildInfrastructure(L) }); } return cache.get(k); };
const check = (I, id) => I.checks.find((c) => c.id === id);
const CITY = { frequency: 432, magic: { underworld: { catacombs: true, deeps: true } } };

test('the deeps are the octave below: every road within a grid cell of a sign change, and the length matches a separate estimate', () => {
  const { L, I } = built(CITY), dp = I.underworld.deeps, oct = octaveBelow(L.meta);
  assert.equal(dp.hz, 216);
  // within one grid cell of a sign change of the 216 Hz field: around every road's ends and middle, the field takes
  // both signs on a ring of one cell
  for (const r of dp.roads) for (const f of [0, 0.5, 1]) {
    const P = [r.a[0] + (r.b[0] - r.a[0]) * f, 0, r.a[2] + (r.b[2] - r.a[2]) * f];
    let pos = false, neg = false;
    for (let k = 0; k < 16; k++) { const a = (2 * Math.PI * k) / 16, v = oct.field([P[0] + oct.cell * Math.cos(a), 0, P[2] + oct.cell * Math.sin(a)]); if (v > 0) pos = true; if (v < 0) neg = true; }
    assert.ok(pos && neg, `a deep road at ${P.map((x) => x.toFixed(0))} is more than a cell (${oct.cell.toFixed(1)} m) from the nodal line`);
  }
  // the length against a grid-crossing estimate (Cauchy–Crofton: crossings of a square grid of spacing h by a curve
  // of length L average 4L/(πh)), on a grid twice as fine as the engine's and none of its code
  const E = L.meta.world.extent, n = 440, h = (2 * E) / n, S = [];
  for (let j = 0; j <= n; j++) { const row = []; for (let i = 0; i <= n; i++) { const x = -E + i * h, z = -E + j * h; row.push(x * x + z * z <= E * E ? oct.field([x, 0, z]) : NaN); } S.push(row); }
  let crossings = 0;
  for (let j = 0; j <= n; j++) for (let i = 0; i < n; i++) { const a = S[j][i], b = S[j][i + 1]; if (a * b < 0) crossings++; }
  for (let j = 0; j < n; j++) for (let i = 0; i <= n; i++) { const a = S[j][i], b = S[j + 1][i]; if (a * b < 0) crossings++; }
  const estimateKm = (Math.PI * h / 4) * crossings / 1000, roadsKm = dp.km + dp.skipped.unreachedKm;
  assert.ok(Math.abs(roadsKm - estimateKm) <= 0.1 * estimateKm, `deep roads ${roadsKm.toFixed(1)} km, estimate ${estimateKm.toFixed(1)} km`);
  assert.ok(estimateKm > 30 && estimateKm < 50, `about 38 km under the default city: ${estimateKm.toFixed(1)}`);
  // segments of 20 m or more
  assert.ok(dp.roads.every((r) => r.length >= LAYER_RULES.deep.minSegment - 1e-9));
  // a chord follows its first voice
  assert.equal(built({ chord: [432, 540], magic: DEEPS }).I.underworld.deeps.hz, 216);
});

test('below everything: 6 m under the deepest foundation and the metro\'s floor; every layer, shafts included, clears every other', () => {
  for (const p of [CITY, { frequency: 432, preset: 'megastructure', magic: DEEPS }, { frequency: 300, preset: 'town', magic: DEEPS }, { frequency: 432, plate: 'sphere', magic: DEEPS }]) {
    const { L, I } = built(p), dp = I.underworld.deeps;
    const foundation = Math.max(...L.buildings.map(foundationDepth));
    const metroFloor = I.transit.tunnels.length ? Math.max(I.transit.depth + 3.15, ...I.transit.stations.map((s) => s.box?.bottom ?? 0)) : 0;
    assert.ok(dp.top >= foundation + 6 - 1e-6 && dp.top >= metroFloor + 6 - 1e-6, `${JSON.stringify(p)}: deeps at ${dp.top}, foundations to ${foundation}, metro floor ${metroFloor}`);
    assert.equal(check(I, 'layer-clearance').status, 'pass', `${JSON.stringify(p)}: ${check(I, 'layer-clearance').value}`);
    assert.ok(I.layers.some((x) => x.name === 'deep' && x.elements > 0) && I.layers.some((x) => x.name === 'shaft' && x.elements > 0), JSON.stringify(I.layers));
  }
});

test('reachable: no point is farther than 800 m from a shaft along the deeps, by a separate search; every piece has a shaft; shafts rise to streets', () => {
  for (const p of [CITY, { frequency: 432, preset: 'megastructure', magic: DEEPS }, { frequency: 300, preset: 'town', magic: DEEPS }]) {
    const { I } = built(p), dp = I.underworld.deeps, G = I.graph;
    assert.equal(check(I, 'deep-access').status, 'pass', check(I, 'deep-access').value);
    // the deep road graph by its end points, each shaft spliced into the road it stands on
    const key = (P) => P.map((x) => Math.round(x * 1000)).join(',');
    const segs = dp.roads.map((r) => ({ a: key(r.a), b: key(r.b), len: r.length, A: r.a, B: r.b, cuts: [] }));
    const shaftKeys = [];
    dp.shafts.forEach((s, k) => {
      let best = null;
      segs.forEach((g, i) => { const ab = [g.B[0] - g.A[0], g.B[2] - g.A[2]], l2 = ab[0] ** 2 + ab[1] ** 2, t = Math.max(0, Math.min(1, ((s.pos[0] - g.A[0]) * ab[0] + (s.pos[2] - g.A[2]) * ab[1]) / l2)), d = Math.hypot(g.A[0] + ab[0] * t - s.pos[0], g.A[2] + ab[1] * t - s.pos[2]); if (!best || d < best.d) best = { i, t, d }; });
      assert.ok(best.d <= dp.width / 2 - s.size / 2 + 1e-6, `shaft ${k} stands over a deep road (${best.d.toFixed(2)} m from its centre line)`);
      segs[best.i].cuts.push([best.t, `shaft${k}`]); shaftKeys.push(`shaft${k}`);
    });
    const adj = new Map(), link = (u, v, w) => { (adj.get(u) ?? adj.set(u, []).get(u)).push([v, w]); (adj.get(v) ?? adj.set(v, []).get(v)).push([u, w]); };
    const parts = [];
    for (const g of segs) {
      const stops = [[0, g.a], ...g.cuts.sort((x, y) => x[0] - y[0]), [1, g.b]];
      for (let k = 0; k + 1 < stops.length; k++) { const w = (stops[k + 1][0] - stops[k][0]) * g.len; link(stops[k][1], stops[k + 1][1], w); parts.push([stops[k][1], stops[k + 1][1], w]); }
    }
    const far = (sources) => {
      const d = new Map(sources.map((x) => [x, 0]));
      for (let changed = true; changed;) { changed = false; for (const [u, v, w] of parts) for (const [x, y] of [[u, v], [v, u]]) { const dx = d.get(x); if (dx !== undefined && !(d.get(y) <= dx + w)) { d.set(y, dx + w); changed = true; } } }
      let worst = 0;
      for (const [u, v, w] of parts) { const a = d.get(u) ?? Infinity, b = d.get(v) ?? Infinity; worst = Math.max(worst, Math.abs(a - b) >= w ? Math.max(a, b) : (a + b + w) / 2); }
      return worst;
    };
    const w = far(shaftKeys);
    assert.ok(w <= dp.access + 1, `${JSON.stringify(p)}: a point ${w.toFixed(0)} m from a shaft`);
    assert.ok(Math.abs(w - dp.farthestM) < 1, `the builder says ${dp.farthestM}, the search ${w}`);
    // shafts on streets without a metro tunnel or a bridge, inside the street
    const tunnelEdge = new Set(I.transit.tunnels.map((t) => t.edge));
    for (const s of dp.shafts) {
      const e = G.edges[s.edge], A = G.nodes[e.a].pos, B = G.nodes[e.b].pos;
      assert.ok(!tunnelEdge.has(s.edge) && !e.bridge, `shaft on edge ${s.edge}`);
      const ab = [B[0] - A[0], B[2] - A[2]], t = ((s.pos[0] - A[0]) * ab[0] + (s.pos[2] - A[2]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2);
      const off = Math.hypot(A[0] + ab[0] * t - s.pos[0], A[2] + ab[1] * t - s.pos[2]);
      assert.ok(t > 0 && t < 1 && off <= e.w / 2 - s.size / 2 + 1e-6, `shaft head inside its street (t ${t.toFixed(2)}, ${off.toFixed(2)} m from the centre line of a ${e.w} m street)`);
    }
    // some shaft cannot be removed without leaving a point out of reach, and the check then fails
    const critical = shaftKeys.findIndex((k) => far(shaftKeys.filter((x) => x !== k)) > dp.access + 1);
    assert.ok(critical >= 0, 'every shaft is redundant?');
    assert.equal(deepAccessCheck({ ...dp, shafts: dp.shafts.filter((_, i) => i !== critical), farthestM: far(shaftKeys.filter((_, i) => i !== critical)) }).status, 'fail');
  }
});

test('the rule can fail: deeps raised into the metro, a shaft moved onto the sewer', () => {
  const { L, I } = built(CITY), dp = I.underworld.deeps;
  const base = [...layerRegistry(L, I), catacombLayer(I.graph, I.underworld.catacombs.galleries)];
  assert.equal(layerClearance(L, I.graph, [...base, ...deepLayers(dp)]).conflictCount, 0);
  const raised = layerClearance(L, I.graph, [...base, ...deepLayers({ ...dp, top: dp.top - 12, bottom: dp.bottom - 12 })]);
  assert.ok(raised.conflictCount > 0 && Object.keys(raised.byPair).some((k) => k.includes('deep')), JSON.stringify(raised.byPair));
  // a shaft on the street's centre line stands in the sewer (and the gallery, if any)
  const s0 = dp.shafts[0], e = I.graph.edges[s0.edge], A = I.graph.nodes[e.a].pos, B = I.graph.nodes[e.b].pos;
  const ab = [B[0] - A[0], B[2] - A[2]], t = ((s0.pos[0] - A[0]) * ab[0] + (s0.pos[2] - A[2]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2);
  const centred = { ...dp, shafts: [{ ...s0, pos: [A[0] + ab[0] * t, s0.pos[1], A[2] + ab[1] * t] }, ...dp.shafts.slice(1)] };
  const moved = layerClearance(L, I.graph, [...base, ...deepLayers(centred)]);
  assert.ok(Object.keys(moved.byPair).some((k) => k.includes('shaft')), JSON.stringify(moved.byPair));
});

test('refused honestly: a plate with no octave below has no deeps, says why, and fails nothing', () => {
  const { I } = built({ frequency: 60, magic: DEEPS }), dp = I.underworld.deeps;
  assert.match(dp.reason, /30 Hz, an octave below 60 Hz, is under this plate's lowest mode \(40 Hz\)/);
  assert.deepEqual([dp.roads.length, dp.shafts.length], [0, 0]);
  assert.equal(check(I, 'deep-access').status, 'info');
  assert.ok(!I.checks.some((c) => c.status === 'fail' && ['deep-access', 'layer-clearance'].includes(c.id)));
  assert.deepEqual(I.stats.deeps, { reason: dp.reason });
});

test('off is nothing; deeps alone work; the keys are checked; deepRoads answers', () => {
  const plain = built({ frequency: 300, preset: 'town' });
  const off = built({ frequency: 300, preset: 'town', magic: { underworld: { deeps: false } } });
  assert.equal(toJSON(off.L), toJSON(plain.L));
  assert.equal(off.I.underworld, undefined);
  const alone = built({ frequency: 300, preset: 'town', magic: DEEPS });
  assert.ok(alone.I.underworld.deeps && !alone.I.underworld.catacombs);
  for (const k of ['sewer', 'water', 'power', 'transit', 'utilidors']) assert.equal(JSON.stringify(alone.I[k]), JSON.stringify(plain.I[k]), `${k}: the deeps change nothing above them`);
  assert.deepEqual(generateCity({ frequency: 300, preset: 'town', magic: { underworld: { deeps: { access: 500 } } } }).meta.magic.underworld, { deeps: { access: 500 } });
  assert.throws(() => generateCity({ frequency: 300, preset: 'town', magic: { underworld: { deeps: { depth: 9 } } } }), /unknown key "depth"/);
  assert.throws(() => generateCity({ frequency: 300, preset: 'town', magic: { underworld: { deeps: { access: -1 } } } }), /access must be between/);
  // the query layer
  assert.ok(COLLECTIONS.includes('deepRoads'));
  const C = cityOf({ frequency: 300, preset: 'town', magic: DEEPS }), dp = C.infra.underworld.deeps;
  const rows = query(C, { from: 'deepRoads', fields: ['index', 'length', 'piece'] }).rows;
  assert.equal(rows.length, dp.roads.length);
  rows.forEach((r, i) => { assert.ok(Math.abs(r.length - dp.roads[i].length) < 1e-3); assert.equal(r.piece, dp.roads[i].piece); });
  assert.match(ask(C, 'How deep are the deeps?').answer, new RegExp(`^${dp.km.toFixed(1)} km of deep road on the octave below \\(150 Hz\\), in ${dp.pieces} pieces`));
});

test('what no shaft can reach is left out and counted, and what is kept is within reach', () => {
  const { I } = built({ frequency: 432, preset: 'town', magic: { underworld: { deeps: { access: 60 } } } }), dp = I.underworld.deeps;
  assert.ok(dp.skipped.unreachedKm > 0, `a 60 m reach leaves stretches out: ${JSON.stringify(dp.skipped)}`);
  assert.ok(dp.farthestM <= 60 + 1e-6, `kept roads within 60 m of a shaft: ${dp.farthestM}`);
  assert.equal(check(I, 'deep-access').status, 'pass', check(I, 'deep-access').value);
  assert.match(check(I, 'deep-access').value, /left out, out of reach of any shaft/);
  // kept stretches are 20 m or more, unless a shaft opens into them; every shaft stands over a kept road
  const dseg = (P, r) => { const ab = [r.b[0] - r.a[0], r.b[2] - r.a[2]], l2 = ab[0] ** 2 + ab[1] ** 2, t = Math.max(0, Math.min(1, ((P[0] - r.a[0]) * ab[0] + (P[2] - r.a[2]) * ab[1]) / l2)); return Math.hypot(r.a[0] + ab[0] * t - P[0], r.a[2] + ab[1] * t - P[2]); };
  const holds = (r) => dp.shafts.some((s) => dseg(s.pos, r) <= dp.width / 2);
  assert.ok(dp.roads.every((r) => r.length >= LAYER_RULES.deep.minSegment - 1e-9 || holds(r)), 'kept stretches are 20 m or more, or hold a shaft');
  const full = built({ frequency: 432, preset: 'town', magic: DEEPS }).I.underworld.deeps;
  assert.ok(Math.abs(dp.km + dp.skipped.unreachedKm - full.km) < 0.05, `kept + left out = the whole: ${dp.km} + ${dp.skipped.unreachedKm} vs ${full.km}`);
  // only what no shaft could reach is left out: the placement does not stop at the first stretch it cannot help
  // (review 1.7.9, F2: at a 150 m reach the town kept 6.11 km and left 2.86 km out; with a shaft at every site
  // only 0.56 km is beyond reach)
  const at150 = built({ frequency: 432, preset: 'town', magic: { underworld: { deeps: { access: 150 } } } }).I.underworld.deeps;
  assert.ok(at150.skipped.unreachedKm <= 0.6 && at150.km >= 8.3, `kept ${at150.km} km, left out ${at150.skipped.unreachedKm} km`);
  // a tiny reach: no shaft is left standing over nothing
  for (const access of [25, 60]) {
    const t = built({ frequency: 432, preset: 'town', magic: { underworld: { deeps: { access } } } }).I.underworld.deeps;
    for (const s of t.shafts) assert.ok(t.roads.some((r) => dseg(s.pos, r) <= t.width / 2), `access ${access}: a shaft with no deep road under it`);
    assert.ok(t.farthestM <= access + 1e-6);
  }
});

test('no shaft is there for nothing: take any one away and some kept road is out of reach (Phase 8 review)', () => {
  const { I } = built({ frequency: 432, preset: 'town', magic: { underworld: { deeps: { access: 100 } } } }), dp = I.underworld.deeps;
  const key = (P) => P.map((x) => Math.round(x * 100)).join(), flat = (A, B) => Math.hypot(A[0] - B[0], A[2] - B[2]);
  const cuts = dp.roads.map(() => []);
  dp.shafts.forEach((s, k) => {
    let best = null;
    dp.roads.forEach((r, i) => { const ab = [r.b[0] - r.a[0], r.b[2] - r.a[2]], t = Math.max(0, Math.min(1, ((s.pos[0] - r.a[0]) * ab[0] + (s.pos[2] - r.a[2]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2))), d = flat(s.pos, [r.a[0] + ab[0] * t, 0, r.a[2] + ab[1] * t]); if (!best || d < best.d - 1e-9) best = { d, i, t }; });
    cuts[best.i].push([best.t, `s${k}`]);
  });
  const parts = dp.roads.flatMap((r, i) => { const st = [[0, key(r.a)], ...cuts[i].sort((a, b) => a[0] - b[0]), [1, key(r.b)]]; return st.slice(1).map((x, k) => [st[k][1], x[1], (x[0] - st[k][0]) * r.length]); });
  const far = (from) => {
    const d = new Map(from.map((n) => [n, 0]));
    for (let go = true; go;) { go = false; for (const [u, v, w] of parts) for (const [x, y] of [[u, v], [v, u]]) { const dx = d.get(x); if (dx !== undefined && !(d.get(y) <= dx + w)) { d.set(y, dx + w); go = true; } } }
    return Math.max(...parts.map(([u, v, w]) => { const a = d.get(u) ?? Infinity, b = d.get(v) ?? Infinity; return Math.abs(a - b) >= w || a === b && a === Infinity ? Math.max(a, b) : (a + b + w) / 2; }));
  };
  const all = dp.shafts.map((_, k) => `s${k}`);
  assert.ok(far(all) <= 100 + 0.5, `${far(all)}`);
  const idle = all.filter((k) => far(all.filter((x) => x !== k)) <= 100 - 0.5);
  assert.deepEqual(idle, [], `${idle.length} of ${all.length} shafts serve nothing`);
});
