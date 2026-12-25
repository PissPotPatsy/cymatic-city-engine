// Rivers and lakes (Phase 9a, `terrain.rivers`). Every geometric claim is measured here with this file's own
// arithmetic on the published polylines, polygons and streets, never by asking the module that built them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateCity, fieldPreview, toJSON, resolveTerrain } from '../src/cymatic-engine.js';
import { buildInfrastructure } from '../src/infrastructure.js';
import { simulate } from '../src/simulation.js';
import { drain, RIVERS, ringTriangles, buildWaters } from '../src/hydrology.js';
import { layerRegistry, layerClearance } from '../src/layers.js';
import { cityOf, query, ask, COLLECTIONS } from '../src/query.js';
import { toGLB, toGeoJSON } from '../src/export.js';
import { run } from '../bin/cymatic.mjs';

const TOWN = { frequency: 300, preset: 'town' }, CITY = { frequency: 432 };
const rough = (() => { // a tilted, rolling heightmap with a few hollows
  const width = 48, height = 48, data = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.push(0.5 + 0.25 * Math.sin(x / 5) * Math.cos(y / 6) + 0.2 * (x / width - 0.5));
  return { mode: 'heightmap', heightmap: { width, height, data } };
})();
const PLANS = {
  'town, relief': { ...TOWN, terrain: { mode: 'relief', rivers: true } },
  'town, steep relief with lakes': { ...TOWN, terrain: { mode: 'relief', relief: 15, rivers: true } },
  'square town, valleys': { ...TOWN, plate: 'square', frequency: 620, terrain: { mode: 'valleys', rivers: true } },
  'town, heightmap': { ...TOWN, terrain: { ...rough, rivers: true } },
  'city, valleys': { ...CITY, terrain: { mode: 'valleys', rivers: true } },
  'city, relief': { ...CITY, terrain: { mode: 'relief', rivers: true } },
};
const cache = new Map();
const city = (p) => { const k = JSON.stringify(p); if (!cache.has(k)) { const L = generateCity(p); cache.set(k, L); } return cache.get(k); };
const withNets = (p) => { const L = city(p); if (!L.infra) L.infra = buildInfrastructure(L); return L; };
const groundOf = (p) => { const F = fieldPreview(p); return { F, z: (x, z) => F.terrain.z(...F.toNorm([x, 0, z])) }; };

// ---- this file's own plane geometry
const d2 = (ax, az, bx, bz) => Math.sqrt((ax - bx) ** 2 + (az - bz) ** 2);
const toSegment = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[2] - a[2], L2 = dx * dx + dz * dz, t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / L2)) : 0; return [d2(x, z, a[0] + dx * t, a[2] + dz * t), t]; };
const inside = (ring, x, z) => { let turns = 0; for (let i = 0; i < ring.length; i++) { const [ax, , az] = ring[i], [bx, , bz] = ring[(i + 1) % ring.length]; const side = (bx - ax) * (z - az) - (x - ax) * (bz - az); if (az <= z && bz > z && side > 0) turns++; else if (az > z && bz <= z && side < 0) turns--; } return turns !== 0; }; // winding number
const boxes = new WeakMap(), boxOf = (l) => { if (!boxes.has(l)) { const xs = l.outline.map((q) => q[0]), zs = l.outline.map((q) => q[2]); boxes.set(l, [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]); } return boxes.get(l); };
const inLake = (l, x, z) => { const [a, b, c, d] = boxOf(l); return x >= a && x <= b && z >= c && z <= d && within(l, x, z); };
const within = (l, x, z) => inside(l.outline, x, z) && !l.holes.some((h) => inside(h, x, z));
const reachesOf = (L) => L.rivers.flatMap((r, river) => r.points.slice(1).map((b, k) => ({ river, a: r.points[k], b, half: r.widths[k + 1] / 2, da: r.depths[k], db: r.depths[k + 1] })));
// a coarse index so the brute force stays quick
const indexed = (items, box, cell = 100) => { const m = new Map(); items.forEach((it) => { const [x0, z0, x1, z1] = box(it); for (let x = Math.floor(x0 / cell); x <= Math.floor(x1 / cell); x++) for (let z = Math.floor(z0 / cell); z <= Math.floor(z1 / cell); z++) { const k = `${x},${z}`; (m.get(k) ?? m.set(k, []).get(k)).push(it); } }); return (x, z) => m.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`) ?? []; };
const nearReaches = (L, pad = 0) => indexed(reachesOf(L), (s) => { const h = s.half + pad; return [Math.min(s.a[0], s.b[0]) - h, Math.min(s.a[2], s.b[2]) - h, Math.max(s.a[0], s.b[0]) + h, Math.max(s.a[2], s.b[2]) + h]; });
// the water over a point: { level, gap (m to the water's edge, negative inside) } or null
const waterOver = (L, near, x, z) => { let top = null; for (const s of near(x, z)) { const [d, t] = toSegment(x, z, s.a, s.b); if (d < s.half - 1e-6) top = Math.max(top ?? -Infinity, s.a[1] + (s.b[1] - s.a[1]) * t); } for (const l of L.lakes) if (inLake(l, x, z)) top = Math.max(top ?? -Infinity, l.level); return top; };

test('the key: off by default and off when false; bad values, flat ground and the sphere are refused by name', () => {
  const plain = toJSON(city({ ...TOWN, terrain: 'relief' }));
  for (const rivers of [false, null, undefined]) assert.equal(toJSON(generateCity({ ...TOWN, terrain: { mode: 'relief', rivers } })), plain);
  assert.ok(!('rivers' in JSON.parse(plain)) && !('rivers' in JSON.parse(plain).meta.terrain));
  assert.deepEqual(resolveTerrain({ mode: 'relief', rivers: true }).rivers, { share: 0.002, minLakeDepth: 1 });
  assert.deepEqual(resolveTerrain({ mode: 'relief', rivers: { share: 0.01 } }).rivers, { share: 0.01, minLakeDepth: 1 });
  for (const [rivers, says] of [['yes', /terrain\.rivers must be true or/], [1, /terrain\.rivers/], [[], /terrain\.rivers/], [{ width: 3 }, /no key "width"/], [{ share: '0.1' }, /rivers\.share/], [{ share: 0 }, /rivers\.share/], [{ minLakeDepth: -1 }, /rivers\.minLakeDepth/]])
    assert.throws(() => resolveTerrain({ mode: 'relief', rivers }), says);
  for (const terrain of [{ rivers: true }, { mode: 'flat', rivers: true }]) assert.throws(() => generateCity({ ...TOWN, terrain }), /terrain\.rivers needs ground that falls/);
  assert.throws(() => generateCity({ ...TOWN, plate: 'sphere', terrain: { mode: 'relief', rivers: true } }), /terrain\.rivers works on the circle and square plates/);
});

test('the flood by itself: levels equal a slow relaxation, water never climbs, every cell drains, flats drain straight out', () => {
  const N = 24; let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const sea of [-Infinity, 0.25]) {
    const z = Float64Array.from({ length: N * N }, () => Math.round(rnd() * 20) / 20), valid = Uint8Array.from({ length: N * N }, (_, c) => (((c % N) - 11.5) ** 2 + (Math.floor(c / N) - 11.5) ** 2 <= 130 ? 1 : 0)); // many exact ties
    const around = (c) => { const out = []; for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const i = Math.floor(c / N) + di, j = (c % N) + dj; if (di || dj) out.push(i >= 0 && j >= 0 && i < N && j < N && valid[i * N + j] ? i * N + j : -1); } return out; };
    const want = z.map((v, c) => (!valid[c] ? 0 : v < sea ? sea : around(c).includes(-1) ? v : Infinity));
    for (let moved = true; moved;) { moved = false; for (let c = 0; c < N * N; c++) if (valid[c] && !(z[c] < sea) && !around(c).includes(-1)) { const v = Math.max(z[c], Math.min(...around(c).map((m) => want[m]))); if (v < want[c]) { want[c] = v; moved = true; } } }
    const { level, to, through, order } = drain(N, z, valid, sea);
    let out = 0;
    for (let c = 0; c < N * N; c++) {
      if (!valid[c]) continue;
      assert.equal(level[c], want[c], `cell ${c}`);
      if (to[c] < 0) { out += through[c]; assert.ok(z[c] < sea || around(c).includes(-1), 'water leaves only at the rim or into standing water'); continue; }
      assert.ok(around(c).includes(to[c]) && level[to[c]] <= level[c]);
      let u = c, hops = 0; while (to[u] >= 0) { u = to[u]; assert.ok(++hops <= N * N, 'a loop'); }
    }
    assert.equal(out, order.length, 'all the rain comes out');
  }
  // a table: every cell drains by a shortest way to the rim (ties by distance, then index), whatever order cells were pushed in
  const flat = drain(9, new Float64Array(81), new Uint8Array(81).fill(1));
  for (let c = 0; c < 81; c++) { let u = c, hops = 0; while (flat.to[u] >= 0) { u = flat.to[u]; hops++; } assert.equal(hops, Math.min(Math.floor(c / 9), c % 9, 8 - Math.floor(c / 9), 8 - (c % 9))); }
  assert.equal(flat.to[10], 0, 'the lowest index wins a tie');
  // two passes of one height either side of a hollow: the far one (18) is found first, from the lower rim cell, and the near one (6) still takes the hollow
  const pass = new Float64Array(25).fill(9); pass[24] = 1; pass[0] = 2; pass[18] = 5; pass[6] = 5; pass[12] = 0;
  assert.equal(drain(5, pass, new Uint8Array(25).fill(1)).to[12], 6, 'a tie goes to the lower cell, not to the one pushed first');
});

for (const [name, p] of Object.entries(PLANS)) test(`${name}: every river falls all its way to the rim, a lake or the standing water`, () => {
  const L = city(p), { F, z } = groundOf(p), E = L.meta.world.extent, cell = (2 * E) / RIVERS.grid, T = L.meta.terrain;
  assert.ok(L.rivers.length > 5, `${L.rivers.length} rivers`);
  L.rivers.forEach((r, i) => {
    for (let k = 1; k < r.points.length; k++) { assert.ok(r.points[k][1] <= r.points[k - 1][1] + 1e-9, `river ${i} rises at ${k}`); assert.ok(r.widths[k] >= r.widths[k - 1] - 1e-9, 'a river never narrows'); }
    assert.equal(r.widths.length, r.points.length); assert.equal(r.depths.length, r.points.length);
    // where it says it goes
    const [x, y, zz] = r.points[r.points.length - 1];
    if (r.to.kind === 'rim') assert.ok(Math.abs((L.meta.world.shape === 'circle' ? Math.hypot(x, zz) : Math.max(Math.abs(x), Math.abs(zz))) - E) < 1e-6, 'at the rim');
    else if (r.to.kind === 'water') { assert.ok(z(x, zz) < T.waterLevel, 'in the standing water'); assert.equal(y, T.waterLevel); }
    else if (r.to.kind === 'lake') { const l = L.lakes[r.to.index]; assert.equal(y, l.level); assert.ok(inLake(l, x, zz), 'inside its lake'); }
    else { const into = L.rivers[r.to.index]; assert.ok(into.points.some((q) => q[0] === x && q[1] === y && q[2] === zz), 'on a point of the river it joins'); }
    // and following on from there leaves the plate or meets standing water, never a loop
    let t = r.to, hops = 0; while (t.kind === 'river') { t = L.rivers[t.index].to; assert.ok(++hops <= L.rivers.length, 'a loop'); }
    // width: the square root of what drains through the end, or the least width
    const area = r.drains * L.meta.world.area; assert.ok(r.drains >= T.rivers.share * 0.999, 'a river drains its share');
    assert.ok(Math.abs(r.widths[r.widths.length - 1] - Math.max(RIVERS.minWidth, RIVERS.widthPerRootKm2 * Math.sqrt(area / 1e6))) < 0.02 * r.widths[r.widths.length - 1]);
    // it lies on the ground, not over or under it
    for (const q of r.points.slice(0, -1)) assert.ok(Math.abs(z(q[0], q[2]) - q[1]) < 0.12 * cell, `the water at ${q[1].toFixed(2)} on ground at ${z(q[0], q[2]).toFixed(2)}`);
  });
  assert.equal(L.checks.find((c) => c.id === 'river-drainage').status, 'pass');
});

test('lakes: a hollow of known shape fills to its lip; the shore is where the ground meets the water', () => {
  // a table with a 10 m deep conical pit, 400 m across, and a notch 2 m deep from the pit to the rim
  const W = 201, E = generateCity({ ...TOWN, plate: 'square', terrain: 'relief' }).meta.world.extent, data = [], relief = 10;
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const x = -E + (2 * E * i) / (W - 1), z = -E + (2 * E * j) / (W - 1), r = Math.hypot(x, z); let h = 10 - Math.max(0, 10 * (1 - r / 200)) + 0.0005 * Math.abs(z); if (x > 0 && Math.abs(z) < 12) h = Math.min(h, 8 - 0.001 * x); data.push(h / 20); }
  const p = { ...TOWN, plate: 'square', terrain: { mode: 'heightmap', heightmap: { width: W, height: W, data }, relief, waterLevel: -100, rivers: true } };
  const L = city(p); assert.equal(L.lakes.length, 1);
  const l = L.lakes[0], spill = 8 - 0.001 * 160 - 10; // the notch's own floor where it leaves the cone at 160 m, as elevation (height − relief)
  assert.ok(Math.abs(l.level - spill) < 0.15, `level ${l.level} for a lip at ${spill}`);
  assert.ok(Math.abs(l.depth - 7.84) < 0.4, `depth ${l.depth}`);
  const R = 200 * (l.level + 10) / 10; assert.ok(Math.abs(l.areaM2 - Math.PI * R * R) < 0.03 * Math.PI * R * R, `area ${l.areaM2} for ${Math.PI * R * R}`);
  for (const [x, , z] of l.outline) if (!(x > 0 && Math.abs(z) < 25)) assert.ok(Math.abs(Math.hypot(x, z) - R) < 2, `shore at ${Math.hypot(x, z)} for ${R}`);
  assert.ok(l.out !== null && L.rivers[l.out].from.kind === 'lake' && L.rivers[l.out].to.kind === 'rim', 'it drains to the rim by the notch');
  assert.ok(L.rivers[l.out].points.every((q) => q[0] > 0 && Math.abs(q[2]) < 25), 'along the notch');
});

for (const name of ['town, steep relief with lakes', 'city, valleys', 'city, relief']) test(`${name}: only sinks deeper than the limit are lakes; the shallower ones are filled ground`, () => {
  const p = PLANS[name], L = city(p), { z } = groundOf(p), bare = groundOf({ ...p, terrain: { ...p.terrain, rivers: false } }), E = L.meta.world.extent, limit = L.meta.terrain.rivers.minLakeDepth;
  assert.ok(L.lakes.length > 0);
  for (const l of L.lakes) {
    assert.ok(l.depth > limit);
    let deep = 0, n = 0; const xs = l.outline.map((q) => q[0]), zs = l.outline.map((q) => q[2]), step = (2 * E) / RIVERS.grid / 2;
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) for (let q = Math.min(...zs); q <= Math.max(...zs); q += step) if (inLake(l, x, q)) { n++; deep = Math.max(deep, l.level - z(x, q)); }
    assert.ok(Math.abs(deep - l.depth) < 0.1 * l.depth + 0.05, `depth ${l.depth} measured ${deep}`);
    assert.ok(Math.abs(n * step * step - l.areaM2) < 0.12 * l.areaM2 + 4 * step * step, `area ${l.areaM2} measured ${n * step * step}`);
    // the floor the networks pass under: strips that cover the lake, none over the ground it stands for
    let covered = 0; for (const b of l.bed) { const long = d2(b.from[0], b.from[2], b.to[0], b.to[2]); covered += long * b.width; for (let u = 0; u <= long; u += 3) for (const v of [-0.45, 0, 0.45]) { const x = b.from[0] + u, q = b.from[2] + v * b.width; if (inLake(l, x, q)) assert.ok(b.from[1] <= z(x, q) + 0.02, `a floor at ${b.from[1].toFixed(2)} over ground at ${z(x, q).toFixed(2)}`); } }
    assert.ok(covered >= l.areaM2 && covered < 1.5 * l.areaM2 + 20 * step * step);
    const { points, triangles } = ringTriangles(l.outline, l.holes); let a = 0; for (const [i, j, k] of triangles) { const [A, B, C] = [points[i], points[j], points[k]], t = ((B[0] - A[0]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[0] - A[0])) / 2; assert.ok(t > 0); a += t; }
    assert.ok(Math.abs(a - l.areaM2) < 1e-6 * l.areaM2, 'its triangles cover it once');
  }
  let raised = 0; for (let i = 0; i < 8000; i++) { const x = E * 0.95 * Math.sqrt((i + 0.5) / 8000) * Math.cos(i * 2.399963), q = E * 0.95 * Math.sqrt((i + 0.5) / 8000) * Math.sin(i * 2.399963), up = z(x, q) - bare.z(x, q); assert.ok(up >= -1e-9 && up <= limit + 1e-9, `filled by ${up}`); if (up > 0.01) raised++; }
  if (name === 'city, valleys') assert.ok(raised > 50, 'some hollows were filled');
});

for (const [name, p] of Object.entries(PLANS)) test(`${name}: nothing is built or planted in the water, and buildings stand on the filled ground`, () => {
  const L = city(p), near = nearReaches(L, 30), { z } = groundOf(p);
  assert.ok(L.buildings.length > 0.4 * city({ ...p, terrain: { ...p.terrain, rivers: false } }).buildings.length);
  for (const b of L.buildings) {
    const f = b.fwd, r = [-f[2], 0, f[0]], n = Math.ceil(b.w / 2), m = Math.ceil(b.d / 2);
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
      const u = -b.w / 2 + (b.w * i) / n, v = -b.d / 2 + (b.d * j) / m, x = b.pos[0] + f[0] * u + r[0] * v, q = b.pos[2] + f[2] * u + r[2] * v;
      assert.equal(waterOver(L, near, x, q), null, `a building in the water at ${x}, ${q}`);
    }
    assert.ok(Math.abs(b.pos[1] - z(b.pos[0], b.pos[2])) < 1e-9);
  }
  for (const t of L.trees) assert.equal(waterOver(L, near, t.pos[0], t.pos[2]), null, 'a tree in the water');
});

for (const [name, p] of Object.entries(PLANS)) test(`${name}: every street over a river or lake is a bridge, its deck clear by the freeboard`, () => {
  const L = city(p), near = nearReaches(L, 30), { z } = groundOf(p), T = L.meta.terrain, need = T.freeboard, sea = T.waterLevel ?? -Infinity;
  let crossings = 0, low = Infinity;
  for (const r of L.roads) {
    const len = d2(r.a[0], r.a[2], r.b[0], r.b[2]), n = Math.ceil(len), sx = -(r.b[2] - r.a[2]) / len, sz = (r.b[0] - r.a[0]) / len; let over = false, seaUnder = false;
    for (let k = 0; k <= n; k++) for (const s of [-0.5, 0, 0.5]) {
      const t = k / n, x = r.a[0] + (r.b[0] - r.a[0]) * t + sx * s * r.w * 0.999, q = r.a[2] + (r.b[2] - r.a[2]) * t + sz * s * r.w * 0.999, w = waterOver(L, near, x, q);
      if (s === 0 && z(x, q) < sea) seaUnder = true;
      if (w === null) continue;
      over = true; if (s === 0) low = Math.min(low, r.a[1] + (r.b[1] - r.a[1]) * t - w);
    }
    if (over) { crossings++; assert.ok(r.bridge, 'a street over water with no bridge'); }
    if (r.bridge && !over && !seaUnder) { // the samples miss a clipped corner: the water is then within the street's width of it
      const m = [(r.a[0] + r.b[0]) / 2, (r.a[2] + r.b[2]) / 2], close = near(...m).some((s) => toSegment(...m, s.a, s.b)[0] < s.half + r.w / 2 + len) || L.lakes.some((l) => l.outline.some((q) => d2(q[0], q[2], ...m) < r.w / 2 + len + 25));
      assert.ok(close, 'a bridge over dry ground');
    }
  }
  assert.ok(crossings > 10); assert.ok(low >= need - 1e-6, `lowest deck ${low} m over the water, freeboard ${need}`);
  const c = L.checks.find((x) => x.id === 'river-crossings'); assert.equal(c.status, 'pass'); assert.ok(L.stats.terrain.rivers.crossings >= crossings);
});

// the networks under the beds, in absolute elevations: street height along the run less its depth, against bed height
function bedGaps(L) {
  const I = L.infra, N = I.graph.nodes, near = nearReaches(L, 5), worst = {};
  const along = (kind, a, b, da, db) => {
    const A = N[a].pos, B = N[b].pos, len = d2(A[0], A[2], B[0], B[2]), n = Math.max(1, Math.ceil(len / 2));
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = A[0] + (B[0] - A[0]) * t, q = A[2] + (B[2] - A[2]) * t, crown = A[1] + (B[1] - A[1]) * t - (da + (db - da) * t);
      for (const s of near(x, q)) { const [d, u] = toSegment(x, q, s.a, s.b); if (d >= s.half) continue; const gap = s.a[1] - s.da + (s.b[1] - s.db - s.a[1] + s.da) * u - crown; worst[kind] = Math.min(worst[kind] ?? Infinity, gap); }
      for (const l of L.lakes) if (inLake(l, x, q)) { const g = L.groundAt(x, q); worst[kind] = Math.min(worst[kind] ?? Infinity, g - crown); }
    }
  };
  for (const m of I.sewer.pipes) along('sewer', m.up, m.down, m.upDepth, m.downDepth);
  for (const m of I.transit.tunnels) along('metro', m.a, m.b, m.depth - m.diameter / 2, m.depth - m.diameter / 2);
  return worst;
}
const EVIL = { underworld: { catacombs: true, deeps: true } };
for (const name of ['town, relief', 'town, steep relief with lakes', 'square town, valleys', 'town, heightmap', 'city, valleys', 'city, relief']) for (const magic of [undefined, EVIL]) {
  if (name === 'city, valleys' ? magic : name === 'city, relief' ? !magic : false) continue; // the two cities, one with the underworld and one without
  test(`${name}${magic ? ' over catacombs and deeps' : ''}: everything underground clears the beds and every other layer`, () => {
    const p = { ...PLANS[name], ...(magic ? { magic } : {}) }, L = withNets(p), I = L.infra; L.groundAt = groundOf(p).z;
    const check = (id) => I.checks.find((c) => c.id === id);
    assert.equal(check('layer-clearance').status, 'pass', check('layer-clearance').value);
    for (const c of I.checks) assert.notEqual(c.status, 'fail', `${c.id}: ${c.value}`);
    assert.ok(I.layers.some((l) => l.name === 'riverbed' && l.elements > 0));
    // the registry anyone can build has the beds in it, and it is that layer the networks give way to
    const reg = layerRegistry(L, I); assert.ok(reg.some((l) => l.name === 'riverbed'));
    assert.equal(layerClearance(L, I.graph, reg).conflictCount, 0);
    const gaps = bedGaps(L);
    assert.ok(gaps.sewer >= 0.9 - 0.02, `a sewer ${gaps.sewer} m under a bed`);
    if (gaps.metro !== undefined) assert.ok(gaps.metro >= 2 - 0.02);
    delete L.groundAt;
  });
}

test('the alien city: long lakes are crossed by pumped sewers, and no lift station stands in the water', () => {
  const p = { frequency: 432, preset: 'alien', terrain: { mode: 'relief', rivers: true } }, L = withNets(p), I = L.infra; L.groundAt = groundOf(p).z;
  for (const c of I.checks) assert.notEqual(c.status, 'fail', `${c.id}: ${c.value}`);
  const near = nearReaches(L, 5); let pumped = 0;
  for (const s of I.sewer.liftStations) assert.equal(waterOver(L, near, s.well.pos[0], s.well.pos[2]), null, 'a wet well in the water');
  for (const q of I.sewer.pipes) if (q.forceMain && I.graph.edges[q.edge].bedUnder) pumped++;
  assert.ok(pumped > 0); assert.ok(bedGaps(L).sewer >= 0.9 - 0.02); delete L.groundAt;
});

test('an island behind a deep moat stays unbuilt: no sewer could be dug to it', () => {
  // a hill 90 m in radius inside a moat about 12 m deep, on a square town
  const W = 161, E = generateCity({ ...TOWN, plate: 'square', terrain: 'relief' }).meta.world.extent, data = [], s = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const x = -E + (2 * E * i) / (W - 1), z = -E + (2 * E * j) / (W - 1), r = Math.hypot(x, z); data.push((14 + 0.004 * x - 12 * s(90, 130, r) * (1 - s(200, 260, r))) / 20); }
  const p = { ...TOWN, plate: 'square', terrain: { mode: 'heightmap', heightmap: { width: W, height: W, data }, relief: 10, waterLevel: -100, rivers: true } };
  const L = withNets(p), dry = city({ ...p, terrain: { ...p.terrain, rivers: false } }), isle = (b) => Math.hypot(b.pos[0], b.pos[2]) < 95;
  assert.equal(L.lakes.length, 1); assert.equal(L.lakes[0].holes.length, 1);
  assert.ok(dry.buildings.filter(isle).length > 10); assert.equal(L.buildings.filter(isle).length, 0); assert.ok(L.buildings.length > 0.5 * dry.buildings.length);
  assert.ok(L.stats.terrain.rivers.islandLots > 0);
  // the island is a hole in the lake's polygon, wound the other way (RFC 7946)
  const [ring, hole] = JSON.parse(toGeoJSON(L, { origin: [45, 7] })).features.find((f) => f.properties.kind === 'lake').geometry.coordinates, turn = (r) => r.slice(1).reduce((a, q, k) => a + r[k][0] * q[1] - q[0] * r[k][1], 0);
  assert.ok(turn(ring) > 0 && turn(hole) < 0, 'the outline counter-clockwise, its island clockwise');
  for (const c of [...L.checks, ...L.infra.checks]) assert.notEqual(c.status, 'fail', `${c.id}: ${c.value}`);
});

// Phase 9 review: the field was spread with a queue whose keys changed under it, so some cells were settled too low and
// the approach beside them fell up to 2 m in one 6 m cell.
test('under deep lakes: utility tunnels dive below the bed, the water works and power stations stand on the side most streets are on, and every shore treats its own sewage', () => {
  const deep = withNets({ frequency: 432, preset: 'megastructure', terrain: { mode: 'relief', relief: 30, rivers: true } }).infra, c = deep.checks.find((x) => x.id === 'layer-clearance');
  assert.equal(c.status, 'pass', c.value); assert.ok(deep.utilidors.some((u) => deep.graph.edges[u.edge].bedUnder > 5.5), 'no tunnel passes under a deep bed');
  const { graph: G, sewer, water, power, laterals } = withNets({ ...TOWN, terrain: { mode: 'relief', relief: 30, rivers: true } }).infra, part = new Int32Array(G.nodes.length).fill(-1), size = [];
  G.nodes.forEach((_, s) => { if (part[s] >= 0) return; const st = [s]; part[s] = size.length; let n = 0; while (st.length) { const u = st.pop(); n++; for (const k of G.adj[u]) { const e = G.edges[k], v = e.a === u ? e.b : e.a; if (!(e.bedUnder > RIVERS.deepest) && part[v] < 0) { part[v] = size.length; st.push(v); } } } size.push(n); });
  const main = size.indexOf(Math.max(...size)); assert.ok(size.length > 1);
  for (const [what, list] of [['water works', [water.plant]], ['power station', power.plants]]) for (const x of list) assert.equal(part[x.node], main, `a ${what} stands beyond deep water`);
  // sewers do not cross deep water (1.8.1): each shore with buildings has its own sewage works
  const works = sewer.plants.map((x) => part[x.node]), shores = new Set(laterals.map((l) => part[l.node]));
  assert.equal(works[0], main); assert.deepEqual([...new Set(works)].sort((x, y) => x - y), [...shores].sort((x, y) => x - y), 'a shore without works, or works without a shore');
});

test('an approach never comes down faster than the ramp grade, wherever bridges stand', () => {
  const E = 800, z = (x, y) => 9 * Math.sin(x / 130) * Math.cos(y / 110) + 0.01 * x, rim = (x, y) => { const k = E / Math.hypot(x, y); return [x * k, y * k]; };
  const W = buildWaters({ extent: E, waterLevel: -1e9, shore: 2, inside: (x, y) => Math.hypot(x, y) <= E, z, toRim: rim }, { share: 0.002, minLakeDepth: 1 }), tops = new Map();
  let r = 155; const next = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 400; k++) { const x = 1000 * (next() - 0.5), y = 1000 * (next() - 0.5); tops.set({ a: [x, 0, y], b: [x + 8, 0, y] }, 20 * next() - 5); }
  const deck = W.deckField(tops), c = W.cell, at = (i) => -E + (i + 0.5) * c; let steepest = 0;
  for (let j = 0; j + 1 < RIVERS.grid; j++) for (let i = 0; i + 1 < RIVERS.grid; i++) { const h = deck(at(i), at(j)); steepest = Math.max(steepest, Math.abs(h - deck(at(i + 1), at(j))) / c, Math.abs(h - deck(at(i), at(j + 1))) / c); }
  assert.ok(steepest <= RIVERS.ramp + 1e-9, `an approach falls at ${(100 * steepest).toFixed(1)} %`);
  for (const [road, h] of tops) for (const P of [road.a, road.b]) assert.ok(deck(P[0], P[2]) >= h + 2 - 1e-9, 'a deck under its freeboard');
});

// Phase 9 review: the links that join stray pieces are laid by the networks, after the plan has made its bridges.
test('a link that joins a stray piece over a river is a bridge, like any street', () => {
  const L = withNets({ preset: 'town', plate: 'square', seed: 554, chord: [404.7, 674.8, 315, 530.9, 588.8, 259.6], terrain: { mode: 'valleys', rivers: true } }), near = nearReaches(L, 5), N = L.infra.graph.nodes; let over = 0;
  for (const [i, e] of L.infra.graph.edges.entries()) {
    const A = N[e.a].pos, B = N[e.b].pos, steps = Math.ceil(e.len / 2); let wet = false;
    for (let k = 0; k <= steps && !wet; k++) wet = waterOver(L, near, A[0] + ((B[0] - A[0]) * k) / steps, A[2] + ((B[2] - A[2]) * k) / steps) !== null;
    if (!wet) continue;
    if (e.kind === 'service') over++;
    assert.ok(e.bridge, `street ${i} (${e.kind}, ${e.len.toFixed(0)} m) runs through water`);
  }
  assert.ok(over > 0, 'no link crosses water here');
});

test('the rule can fail: a main or a sewer lifted back to its old depth under a river is seen', () => {
  const L = withNets(PLANS['square town, valleys']), I = L.infra, reg = () => layerClearance(L, I.graph, layerRegistry(L, I));
  const main = I.water.mains.find((m) => m.depth > 2.2); assert.ok(main); const was = main.depth;
  main.depth = 1; assert.ok(reg().byPair['riverbed/water']?.conflicts > 0); main.depth = was;
  const pipe = I.sewer.pipes.find((q) => q.bridge && I.graph.edges[q.edge].bedUnder > 1); assert.ok(pipe); const [u, d] = [pipe.upDepth, pipe.downDepth];
  pipe.upDepth = pipe.downDepth = 0.5; assert.ok(reg().byPair['riverbed/sewer']?.conflicts > 0); pipe.upDepth = u; pipe.downDepth = d;
  assert.equal(reg().conflictCount, 0);
});

test('deterministic, plain data, and a megastructure leaves its waters open', () => {
  const p = PLANS['town, steep relief with lakes'];
  const a = toJSON(generateCity(p)); assert.equal(a, toJSON(generateCity(JSON.parse(JSON.stringify(p)))));
  assert.deepEqual(JSON.parse(a).rivers, JSON.parse(JSON.stringify(city(p).rivers)), 'nothing in it but data');
  const q = { frequency: 432, preset: 'megastructure', terrain: { mode: 'relief', rivers: true } }, L = withNets(q), near = nearReaches(L, 20);
  assert.ok(L.lakes.length > 0);
  for (const b of L.buildings) for (const [i, j] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) assert.equal(waterOver(L, near, b.pos[0] + (i * b.w) / 2, b.pos[2] + (j * b.d) / 2), null);
  for (const c of [...L.checks, ...L.infra.checks]) assert.notEqual(c.status, 'fail', `${c.id}: ${c.value}`);
});

test('no foundation of a megastructure stands in a bed, with a chord or with a shell of its own', () => {
  for (const p of [{ frequency: 432, shellChord: [648] }, { chord: [432, 648] }]) { // 11 and 19 conflicts with no margin at the shore
    const { infra } = withNets({ ...p, preset: 'megastructure', terrain: { mode: 'relief', rivers: true } }), c = infra.checks.find((x) => x.id === 'layer-clearance');
    assert.equal(c.status, 'pass', `${JSON.stringify(p)}: ${c.value}`);
  }
});

test('a plate whose rain all runs to its canals has no river, and is a whole city still', () => {
  const p = { preset: 'town', plate: 'square', frequency: 250, terrain: { mode: 'valleys', canals: true } }, bare = city(p), L = withNets({ ...p, terrain: { ...p.terrain, rivers: true } });
  assert.equal(L.rivers.length, 0); assert.equal(L.lakes.length, 0);
  for (const r of L.roads) assert.ok(Number.isFinite(r.a[1]) && Number.isFinite(r.b[1]));
  assert.equal(L.stats.terrain.maxGrade, bare.stats.terrain.maxGrade); assert.equal(L.stats.terrain.bridges, bare.stats.terrain.bridges);
  for (const c of [...L.checks, ...L.infra.checks]) assert.notEqual(c.status, 'fail', `${c.id}: ${c.value}`);
});

test('growth keeps its rivers: every year has the waters of the plan and passes its checks', () => {
  const L = city({ ...PLANS['town, steep relief with lakes'], terrain: { mode: 'relief', relief: 9, rivers: true } });
  for (const k of simulate(L, { years: 80, keyframes: 3 }).keyframes) {
    assert.equal(k.layout.rivers, L.rivers); assert.equal(k.layout.lakes, L.lakes);
    assert.ok(k.infra.layers.some((l) => l.name === 'riverbed'));
    for (const id of ['layer-clearance', 'sewer-gravity', 'pressure-zones', 'sewer-depth']) { const c = k.infra.checks.find((x) => x.id === id); assert.equal(c.status, 'pass', `year ${k.year}: ${id} ${c.value}`); }
  }
});

test('query and ask: rivers and lakes are collections, answered as counted here', () => {
  const p = PLANS['town, steep relief with lakes'], C = cityOf(city(p)), L = C.layout;
  assert.ok(COLLECTIONS.includes('rivers') && COLLECTIONS.includes('lakes'));
  const rows = query(C, { from: 'rivers' }).rows; assert.equal(rows.length, L.rivers.length);
  rows.forEach((r, i) => {
    let len = 0; const P = L.rivers[i].points; for (let k = 1; k < P.length; k++) len += d2(P[k][0], P[k][2], P[k - 1][0], P[k - 1][2]);
    assert.ok(Math.abs(r.length - len) < 0.01); assert.equal(r.to, L.rivers[i].to.kind); assert.ok(Math.abs(r.fall - (P[0][1] - P[P.length - 1][1])) < 0.001);
  });
  const longest = rows.reduce((m, r) => (r.length > m.length ? r : m));
  assert.ok(ask(C, 'What is the longest river?').answer.startsWith(`River ${longest.index + 1}: ${Math.round(longest.length).toLocaleString('en-US')} m long`));
  assert.match(ask(C, 'How many rivers are there?').answer, new RegExp(`^${L.rivers.length} rivers, `));
  assert.match(ask(C, 'how many lakes are there').answer, new RegExp(`^${L.lakes.length} lake`));
  const deep = L.lakes.reduce((m, l) => Math.max(m, l.depth), 0); assert.ok(ask(C, 'what is the deepest lake').answer.includes(`${deep.toFixed(1)} m deep`));
  const dry = cityOf(city({ ...TOWN, terrain: 'relief' }));
  assert.equal(query(dry, { from: 'rivers' }).rows.length, 0); assert.match(ask(dry, 'how many rivers are there').answer, /has no rivers: add "rivers": true/);
  assert.equal(query(cityOf(city(TOWN)), { from: 'lakes', aggregate: { n: 'count' } }).rows[0].n, 0);
});

let validator = null; try { validator = createRequire(import.meta.url)('gltf-validator'); } catch { /* optional */ }
test('files: glTF has a rivers group that validates, GeoJSON has river and lake features, the command line has --rivers', { skip: !validator && 'gltf-validator is not installed' }, async () => {
  const p = PLANS['town, steep relief with lakes'], L = city(p), { z } = groundOf(p), glb = toGLB(L, { elevation: z });
  const r = await validator.validateBytes(glb, { uri: 'city' }); assert.equal(r.issues.numErrors + r.issues.numWarnings, 0, JSON.stringify(r.issues.messages.slice(0, 3)));
  const doc = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true)))), names = (n) => doc.nodes.find((x) => x.name === n)?.children?.map((c) => doc.nodes[c].name);
  assert.deepEqual(names('rivers'), ['rivers', 'lakes']);
  const g = JSON.parse(toGeoJSON(L, { origin: [45, 7] })), of = (k) => g.features.filter((f) => f.properties.kind === k);
  assert.equal(of('river').length, L.rivers.length); assert.equal(of('lake').length, L.lakes.length);
  for (const f of of('lake')) f.geometry.coordinates.forEach((ring, i) => { let a = 0; for (let k = 1; k < ring.length; k++) a += ring[k - 1][0] * ring[k][1] - ring[k][0] * ring[k - 1][1]; assert.ok(i ? a < 0 : a > 0, 'the right-hand rule'); assert.deepEqual(ring[0], ring[ring.length - 1]); });
  const dir = mkdtempSync(join(tmpdir(), 'rivers-')), out = []; run(['generate', '-f', '300', '--preset', 'town', '--terrain', 'relief', '--rivers', '--out', join(dir, 'c.json')], { log: (s) => out.push(s) });
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'c.json'), 'utf8')).rivers, JSON.parse(JSON.stringify(city(PLANS['town, relief']).rivers)));
  out.length = 0; run(['summary', '-f', '300', '--preset', 'town', '--terrain', 'relief', '--rivers'], { log: (s) => out.push(s) }); assert.match(out.join('\n'), /water rivers \d+ · lakes \d+/);
  assert.throws(() => run(['summary', '-f', '300', '--rivers'], { log() {} }), /needs ground that falls/);
});
