// Earthworks (Phase 9b, `terrain.earthworks`). Grades, ground, walls and volumes are measured here from the finished
// streets and the natural ground, with this file's own arithmetic; the wall's statics are worked by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { generateCity, fieldPreview, toJSON, resolveTerrain } from '../src/cymatic-engine.js';
import { buildInfrastructure } from '../src/infrastructure.js';
import { simulate, cityAt } from '../src/simulation.js';
import { designWall, wallForces, gradeLimit, gradedGround, wallMesh, piecesOf } from '../src/earthworks.js';
import { cityOf, query, ask } from '../src/query.js';
import { toGLB, toGeoJSON } from '../src/export.js';
import { run } from '../bin/cymatic.mjs';

const TOWN = { frequency: 300, preset: 'town' };
const PLANS = {
  'town, relief': { ...TOWN, terrain: { mode: 'relief', earthworks: true } },
  'town, 15 m of relief': { ...TOWN, terrain: { mode: 'relief', relief: 15, earthworks: true } },
  'town, 15 m of relief with rivers and lakes': { ...TOWN, terrain: { mode: 'relief', relief: 15, rivers: true, earthworks: true } },
  'square town, canals': { ...TOWN, plate: 'square', frequency: 620, terrain: { mode: 'valleys', canals: true, earthworks: true } },
  'city, valleys with rivers': { frequency: 432, terrain: { mode: 'valleys', rivers: true, earthworks: true } },
  'city, relief': { frequency: 432, terrain: { mode: 'relief', earthworks: true } },
};
const cache = new Map();
const city = (p) => { const k = JSON.stringify(p); if (!cache.has(k)) cache.set(k, generateCity(p)); return cache.get(k); };
const groundOf = (p) => { const F = fieldPreview(p); return (x, z) => F.terrain.z(...F.toNorm([x, 0, z])); };
const plan = (r) => Math.sqrt((r.b[0] - r.a[0]) ** 2 + (r.b[2] - r.a[2]) ** 2);
const grade = (r) => Math.abs(r.b[1] - r.a[1]) / plan(r);
const limit = (kind) => (kind === 'boulevard' || kind === 'wall' ? 0.06 : 0.1);
const key = (P) => `${P[0].toFixed(4)},${P[2].toFixed(4)}`;
const check = (L, id) => L.checks.find((c) => c.id === id);

test('the key: off by default and off when false; bad values, flat ground and the sphere are refused by name', () => {
  const plain = toJSON(city({ ...TOWN, terrain: 'relief' }));
  for (const earthworks of [false, null]) assert.equal(toJSON(generateCity({ ...TOWN, terrain: { mode: 'relief', earthworks } })), plain);
  assert.ok(!('earthworks' in JSON.parse(plain)));
  assert.deepEqual(resolveTerrain({ mode: 'relief', earthworks: true }).earthworks, { wallAt: 1.5 });
  for (const [earthworks, says] of [['on', /terrain\.earthworks must be true or/], [{ wall: 2 }, /no key "wall"/], [{ wallAt: '2' }, /earthworks\.wallAt/], [{ wallAt: 0 }, /earthworks\.wallAt/]]) assert.throws(() => resolveTerrain({ mode: 'relief', earthworks }), says);
  assert.throws(() => generateCity({ ...TOWN, terrain: { mode: 'flat', earthworks: true } }), /terrain\.earthworks needs ground with slopes/);
  assert.throws(() => generateCity({ ...TOWN, plate: 'sphere', terrain: { mode: 'relief', earthworks: true } }), /terrain\.earthworks works on the circle and square plates/);
});

for (const [name, p] of Object.entries(PLANS)) test(`${name}: no street over its limit, and every corner has one height`, () => {
  const L = city(p), at = new Map(), G = buildInfrastructure(L).graph; let steep = 0;
  for (const r of L.roads) {
    assert.ok(grade(r) <= limit(r.kind) + 1e-6, `${r.kind} at ${(100 * grade(r)).toFixed(2)} %`); assert.equal(gradeLimit(r.kind), limit(r.kind)); steep = Math.max(steep, grade(r));
    for (const P of [r.a, r.b]) { const k = key(P); if (at.has(k)) assert.equal(at.get(k), P[1]); else at.set(k, P[1]); }
  }
  assert.ok(Math.abs(steep - L.stats.terrain.maxGrade) < 1e-9);
  // the street graph the networks and the commute use is the same streets: no crossing it finds is left ungraded
  for (const e of G.edges) if (e.kind !== 'service' && e.kind !== 'corridor') { const A = G.nodes[e.a].pos, B = G.nodes[e.b].pos; assert.ok(Math.abs(B[1] - A[1]) <= limit(e.kind) * Math.sqrt((A[0] - B[0]) ** 2 + (A[2] - B[2]) ** 2) + 1e-6, `a graph edge at ${Math.abs(B[1] - A[1])} m`); }
  assert.equal(check(L, 'street-grade').status, 'pass');
  // the same plan in plan: the streets are only cut at their joints
  const bare = city({ ...p, terrain: { ...p.terrain, earthworks: false } }), sum = (l) => l.roads.reduce((s, r) => s + plan(r), 0);
  assert.ok(Math.abs(sum(L) - sum(bare)) < 0.002 * sum(bare)); assert.equal(L.buildings.length, bare.buildings.length);
});

test('it has work to do: on 15 m of relief the ungraded town has streets far over the limit', () => {
  const bare = city({ ...TOWN, terrain: { mode: 'relief', relief: 15 } }), L = city(PLANS['town, 15 m of relief']);
  assert.ok(bare.roads.some((r) => grade(r) > 0.25)); assert.equal(check(bare, 'street-grade').status, 'fail');
  assert.ok(Math.abs(L.stats.terrain.earthworks.steepestBefore - Math.max(...bare.roads.map(grade))) < 0.02);
  assert.ok(L.earthworks.walls.some((w) => w.kind === 'cut') && L.earthworks.walls.some((w) => w.kind === 'fill'));
});

for (const name of ['town, 15 m of relief', 'town, 15 m of relief with rivers and lakes', 'square town, canals', 'city, valleys with rivers', 'city, relief']) test(`${name}: every bridge end has its ramp`, () => {
  const p = PLANS[name], L = city(p), T = L.meta.terrain, at = new Map();
  for (const r of L.roads) for (const [P, Q] of [[r.a, r.b], [r.b, r.a]]) { const k = key(P); (at.get(k) ?? at.set(k, []).get(k)).push({ r, P, Q }); }
  const sea = T.waterLevel; let ends = 0, ramps = 0;
  for (const list of at.values()) {
    if (!list.some((x) => x.r.bridge)) continue;
    const off = list.filter((x) => !x.r.bridge); if (!off.length) continue; ends++;
    for (const x of off) assert.ok(Math.abs(x.Q[1] - x.P[1]) / plan(x.r) <= limit(x.r.kind) + 1e-6);
    if (sea !== null && !p.terrain.rivers) assert.ok(list[0].P[1] >= sea + T.freeboard - 1e-9, 'the bridge end is at deck height');
  }
  const E = L.stats.terrain.earthworks; assert.equal(E.bridgeEnds, ends); assert.ok(ends > 5);
  for (const r of L.earthworks.ramps) { assert.ok(L.roads[r.road].ramp && !L.roads[r.road].bridge); assert.ok(Math.abs(r.length - plan(L.roads[r.road])) < 1e-9); ramps++; }
  assert.ok(ramps > 0); assert.equal(ramps, L.roads.filter((r) => r.ramp).length); assert.equal(check(L, 'bridge-ramps').status, 'pass');
});

for (const name of ['town, 15 m of relief', 'city, relief']) test(`${name}: a wall wherever a street stands more than 1.5 m off the ground beside it, and nowhere else`, () => {
  const p = PLANS[name], L = city(p), z = groundOf(p), sea = L.meta.terrain.waterLevel, by = new Map();
  for (const w of L.earthworks.walls) { const k = `${w.road}/${w.side}`; (by.get(k) ?? by.set(k, []).get(k)).push(w); }
  const strip = (x, q, own) => L.roads.some((r, i) => { if (i === own) return false; const dx = r.b[0] - r.a[0], dz = r.b[2] - r.a[2], t = Math.max(0, Math.min(1, ((x - r.a[0]) * dx + (q - r.a[2]) * dz) / (dx * dx + dz * dz))); return Math.sqrt((x - r.a[0] - dx * t) ** 2 + (q - r.a[2] - dz * t) ** 2) < r.w / 2; });
  let need = 0;
  L.roads.forEach((r, i) => {
    if (r.bridge) return;
    const l = plan(r), n = Math.max(1, Math.ceil(l / 10));
    for (const [side, s] of [['right', 1], ['left', -1]]) for (let k = 0; k < n; k++) { // the middle of each stretch of ten metres
      const t = (k + 0.5) / n, x = r.a[0] + (r.b[0] - r.a[0]) * t - (s * (r.b[2] - r.a[2]) * r.w) / 2 / l, q = r.a[2] + (r.b[2] - r.a[2]) * t + (s * (r.b[0] - r.a[0]) * r.w) / 2 / l;
      const off = r.a[1] + (r.b[1] - r.a[1]) * t - z(x, q), here = (by.get(`${i}/${side}`) ?? []).filter((w) => { const mx = (w.a[0] + w.b[0]) / 2, mz = (w.a[2] + w.b[2]) / 2; return Math.abs(mx - x) < 0.01 && Math.abs(mz - q) < 0.01; });
      if (Math.abs(off) > 1.501 && z(x, q) >= sea && !here.length) assert.ok(strip(x, q, i), `${off.toFixed(2)} m off the ground at ${x.toFixed(0)}, ${q.toFixed(0)} with no wall`);
      for (const w of here) { need++; assert.equal(w.kind, off > 0 ? 'fill' : 'cut'); assert.ok(w.height >= Math.abs(off) - 1e-9 && w.height > 1.5); }
    }
  });
  assert.equal(need, L.earthworks.walls.length); assert.ok(need > 20);
  // a wall runs from the lower side to the higher one
  for (const w of L.earthworks.walls) { const r = L.roads[w.road], t = Math.min(1, Math.max(0, ((w.a[0] - r.a[0]) * (r.b[0] - r.a[0]) + (w.a[2] - r.a[2]) * (r.b[2] - r.a[2])) / plan(r) ** 2)), street = r.a[1] + (r.b[1] - r.a[1]) * t, g = z(w.a[0], w.a[2]); assert.ok(Math.abs(w.a[1] - Math.min(street, g)) < 1e-6 && Math.abs(w.heights[0] - Math.max(0, w.kind === 'fill' ? street - g : g - street)) < 1e-6); assert.ok(w.height >= w.heights[0] - 1e-6); }
});

test('Rankine by hand: a 3 m wall, its thrust, its moments and its two factors', () => {
  // φ = 30° → Ka = (1 − 0.5) / (1 + 0.5) = 1/3; 3 m retained on a 0.6 m footing: H = 3.6 m; γ = 18, q = 12 kPa, concrete 24
  const H = 3.6, B = 2.4, t = 0.3, toe = 0.6, heel = 1.5;
  const earth = 0.5 * (1 / 3) * 18 * H * H, load = (1 / 3) * 12 * H; // 38.88 and 14.4 kN/m
  assert.ok(Math.abs(earth - 38.88) < 1e-9 && Math.abs(load - 14.4) < 1e-9);
  const turning = (earth * H) / 3 + (load * H) / 2; // 46.656 + 25.92 = 72.576 kNm/m
  const stem = t * 3.3 * 24, slab = B * t * 24, soil = heel * 3.3 * 18; // 23.76, 17.28, 89.1 kN/m
  const holding = stem * (toe + t / 2) + (slab * B) / 2 + soil * (B - heel / 2); // 17.82 + 20.736 + 147.015
  const f = wallForces(3, B);
  assert.ok(Math.abs(f.Ka - 1 / 3) < 1e-12); assert.ok(Math.abs(f.thrust - 53.28) < 1e-9);
  assert.ok(Math.abs(f.overturning - holding / turning) < 1e-9); assert.ok(Math.abs(f.overturning - 185.571 / 72.576) < 1e-6);
  assert.ok(Math.abs(f.sliding - (0.5 * (23.76 + 17.28 + 89.1)) / 53.28) < 1e-9);
  assert.equal(f.stem, t);
  // the design is the narrowest base that stands
  for (const h of [1.51, 2, 3, 4.7, 8, 12]) {
    const w = designWall(h), less = wallForces(h, Math.round((w.base - 0.05) * 100) / 100);
    assert.ok(w.overturning >= 2 && w.sliding >= 1.5, `${h} m: ${w.overturning}, ${w.sliding}`); assert.ok(less.overturning < 2 || less.sliding < 1.5, `${h} m: a narrower base would do`);
  }
  assert.ok(designWall(6).base > designWall(3).base);
});

test('every wall in a town stands by the same sums, worked again here', () => {
  const L = city(PLANS['town, 15 m of relief']);
  for (const w of L.earthworks.walls) {
    const H = w.height + 0.6, t = Math.max(0.3, H / 12), toe = w.base / 4, heel = w.base - toe - t, thrust = 3 * H * H + 4 * H, down = 24 * t * (H - t) + 24 * w.base * t + 18 * heel * (H - t);
    const over = (24 * t * (H - t) * (toe + t / 2) + (24 * w.base * t * w.base) / 2 + 18 * heel * (H - t) * (w.base - heel / 2)) / (H * H * H + 2 * H * H);
    assert.ok(Math.abs(over - w.overturning) < 1e-9 && over >= 2); assert.ok(Math.abs((0.5 * down) / thrust - w.sliding) < 1e-9 && w.sliding >= 1.5);
  }
  assert.equal(check(L, 'wall-stability').status, 'pass'); assert.match(check(L, 'wall-stability').value, /against overturning.*against sliding/);
});

for (const name of ['town, 15 m of relief', 'town, relief']) test(`${name}: cut and fill, integrated again on a finer grid`, () => {
  const p = PLANS[name], L = city(p), z = groundOf(p), at = L.meta.terrain.earthworks.wallAt; let cut = 0, fill = 0;
  for (const r of L.roads) {
    if (r.bridge) continue; const l = plan(r), n = Math.ceil(l / 2), m = 8, nx = -(r.b[2] - r.a[2]) / l, nz = (r.b[0] - r.a[0]) / l;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, x = r.a[0] + (r.b[0] - r.a[0]) * t, q = r.a[2] + (r.b[2] - r.a[2]) * t, h = r.a[1] + (r.b[1] - r.a[1]) * t;
      const put = (d, area) => { if (d > 0) fill += d * area; else cut -= d * area; };
      for (let j = 0; j < m; j++) { const o = r.w * ((j + 0.5) / m - 0.5); put(h - z(x + nx * o, q + nz * o), ((r.w / m) * l) / n); }
      for (const s of [-1, 1]) { const d = h - z(x + (s * nx * r.w) / 2, q + (s * nz * r.w) / 2); if (Math.abs(d) <= at) put(d, (Math.abs(d) * 1.5 * l) / n / 2); }
    }
  }
  const E = L.earthworks; assert.ok(Math.abs(E.cutM3 - cut) < 0.06 * cut + 50, `${E.cutM3} cut, measured ${cut}`); assert.ok(Math.abs(E.fillM3 - fill) < 0.06 * fill + 50, `${E.fillM3} filled, measured ${fill}`);
  // balanced where the grading leaves a choice
  if (name === 'town, 15 m of relief') assert.ok(Math.abs(E.cutM3 - E.fillM3) < 0.01 * E.fillM3, `${E.cutM3} cut and ${E.fillM3} filled`);
});

test('the networks and the growth stand on the graded streets', () => {
  const p = PLANS['town, 15 m of relief with rivers and lakes'], L = city(p), I = buildInfrastructure(L);
  for (const c of [...L.checks, ...I.checks]) assert.notEqual(c.status, 'fail', `${c.id}: ${c.value}`);
  const L2 = city(PLANS['town, 15 m of relief']);
  for (const k of simulate(L2, { years: 80, keyframes: 2 }).keyframes) {
    const W = k.layout.earthworks.walls;
    for (const w of W) { const r = k.layout.roads[w.road], l = plan(r); const m = [(w.a[0] + w.b[0]) / 2, (w.a[2] + w.b[2]) / 2], off = Math.abs((m[0] - r.a[0]) * -(r.b[2] - r.a[2]) + (m[1] - r.a[2]) * (r.b[0] - r.a[0])) / l; assert.ok(Math.abs(off - r.w / 2) < 1e-6, 'a wall still runs along its own street'); }
    assert.ok(W.length <= L2.earthworks.walls.length && (k.layout.roads.length < L2.roads.length || W.length === L2.earthworks.walls.length));
  }
});

let validator = null; try { validator = createRequire(import.meta.url)('gltf-validator'); } catch { /* optional */ }
test('walls in files and queries, the drawn ground, and --earthworks', { skip: !validator && 'gltf-validator is not installed' }, async () => {
  const p = PLANS['town, 15 m of relief'], L = city(p), z = groundOf(p), drawn = gradedGround(L, z);
  // the drawn ground lies just under every street, and is the natural ground away from them
  for (const r of L.roads) if (!r.bridge) { const x = (r.a[0] + r.b[0]) / 2, q = (r.a[2] + r.b[2]) / 2; const under = (r.a[1] + r.b[1]) / 2 - drawn(x, q); assert.ok(under >= 0.1 - 1e-9 && under < 0.1 + 0.1 * 14, `the ground ${under} m under its street`); }
  assert.equal(gradedGround(city({ ...TOWN, terrain: 'relief' }), z), z);
  const glb = toGLB(L, { elevation: drawn }), v = await validator.validateBytes(glb, { uri: 'city' }); assert.equal(v.issues.numErrors + v.issues.numWarnings, 0, JSON.stringify(v.issues.messages.slice(0, 3)));
  assert.ok(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true))).includes('"retaining_walls"'));
  for (const w of L.earthworks.walls.slice(0, 40)) { const { verts, faces } = wallMesh(w); let vol = 0; for (const f of faces) for (let k = 1; k + 1 < f.length; k++) { const [a, b, c] = [verts[f[0]], verts[f[k]], verts[f[k + 1]]]; vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } assert.ok(Math.abs(vol - ((Math.max(w.heights[0], 0.05) + Math.max(w.heights[1], 0.05)) / 2) * w.length * w.stem) < 0.02 * vol + 1e-6, 'a closed solid facing out'); }
  const g = JSON.parse(toGeoJSON(L, { origin: [45, 7] })); assert.equal(g.features.filter((f) => f.properties.kind === 'retainingWall').length, L.earthworks.walls.length);
  const C = cityOf(L), tall = query(C, { from: 'walls', orderBy: [{ field: 'height', dir: 'desc' }], limit: 1 }).rows[0]; assert.equal(tall.height, Math.max(...L.earthworks.walls.map((w) => w.height)));
  assert.match(ask(C, 'How many retaining walls are there?').answer, new RegExp(`^${L.earthworks.walls.length.toLocaleString('en-US')} sections of retaining wall`));
  assert.ok(ask(C, 'how much earth is moved').answer.startsWith(`${Math.round(L.earthworks.cutM3).toLocaleString('en-US')} m³ cut`));
  const most = (k) => Math.max(0, ...L.earthworks.walls.filter((w) => w.kind === k).map((w) => w.height)), row = query(C, { from: 'levels', where: [{ field: 'layer', op: '=', value: 'walls' }] }).rows[0];
  assert.ok(most('cut') > 0 && most('fill') > 0); assert.ok(Math.abs(row.top - most('fill')) < 0.011 && Math.abs(row.bottom + most('cut')) < 0.011, 'a fill wall stands up, a cut wall goes down');
  const out = []; run(['summary', '-f', '300', '--preset', 'town', '--terrain', 'relief', '--earthworks'], { log: (s) => out.push(s) }); assert.match(out.join('\n'), /earthworks cutM3 [\d,]+ · fillM3/);
});

// Phase 9 review: the pairs of streets already compared were kept in one Set, which holds 16.7 million at most. The alien
// city { frequency: 474.4, plate: 'square', seed: 880, terrain: { mode: 'valleys', rivers: true, earthworks: true } }
// stopped with "Set maximum size exceeded".
test('streets crowded into one place are cut at their joints, however many pairs that is', () => {
  const roads = []; for (let y = 0; y < 158; y++) for (let x = 0; x < 53; x++) roads.push({ a: [0.75 * x, 0, 0.25 * y], b: [0.75 * x + 0.5, 0, 0.25 * y], w: 4, kind: 'ring' });
  assert.ok((roads.length * (roads.length - 1)) / 2 > 2 ** 24);
  roads.push({ a: [100, 0, 0], b: [120, 0, 0], w: 4, kind: 'ring' }, { a: [110, 0, -10], b: [110, 0, 10], w: 4, kind: 'ring' }); // two that cross
  const { pieces, nodes } = piecesOf(roads);
  assert.equal(pieces.length, roads.length + 2); assert.equal(nodes.length, 2 * roads.length + 1);
});

// Phase 9 review: at year 20 the check counted the 5,846 wall sections of the finished plan beside the 124 that stood, and
// a shell not yet begun had "25 gates".
test('a year of growth says which of its checks measure the finished plan', () => {
  const says = (L, id) => /finished plan/.test(L.checks.find((c) => c.id === id).value);
  const land = generateCity({ frequency: 300, preset: 'town', terrain: { mode: 'relief', relief: 15, rivers: true, earthworks: true } }), shell = generateCity({ frequency: 432, shellChord: [648], preset: 'megastructure' });
  for (const [L, ids] of [[land, ['street-grade', 'bridge-ramps', 'wall-stability', 'earth-balance', 'river-crossings']], [shell, ['shell-wall', 'voice-streets']]]) {
    const early = cityAt(L, { year: 20 }).layout, last = cityAt(L, { year: 100 }).layout; assert.ok(early.roads.length < L.roads.length);
    for (const id of ids) { assert.ok(says(early, id), `${id}: ${early.checks.find((c) => c.id === id).value}`); assert.ok(!says(L, id)); if (last.roads.length === L.roads.length) assert.ok(!says(last, id)); }
  }
});
