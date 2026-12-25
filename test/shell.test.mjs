// Shell and interior (Phase 9h): on a megastructure the outer shell follows one chord and the interior another, a
// wall stands between them, and the two street networks meet only at the gates through it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCity, toJSON, fieldPreview, buildingMesh, PRESETS } from '../src/cymatic-engine.js';
import { buildInfrastructure, buildStreetGraph } from '../src/infrastructure.js';
import { simulate } from '../src/simulation.js';
import { people } from '../src/people.js';
import { toGeoJSON, toGLB, toCityJSON } from '../src/export.js';
import { cityOf, query, metricsOf } from '../src/query.js';
import { SHELL } from '../src/shell.js';
import { eraVoices } from '../src/voices.js';
import { run } from '../bin/cymatic.mjs';

const MEGA = { preset: 'megastructure', frequency: 432 }, SHELLED = { ...MEGA, shellChord: [648] };
const cache = new Map();
const city = (o) => { const k = JSON.stringify(o); if (!cache.has(k)) cache.set(k, cityOf(o)); return cache.get(k); };
const len = (r) => Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1], r.b[2] - r.a[2]);
// how far out a point is, in plate radii (half-widths on the square plate): written here from the definition
const out = (L) => { const E = L.meta.world.extent; return L.meta.plate === 'square' ? (P) => Math.max(Math.abs(P[0]), Math.abs(P[2])) / E : (P) => Math.hypot(P[0], P[2]) / E; };
const pieces = (n, edges) => { // connected pieces of a graph, by depth-first search
  const adj = Array.from({ length: n }, () => []); for (const [a, b] of edges) { adj[a].push(b); adj[b].push(a); }
  const c = new Int32Array(n).fill(-1); let k = 0;
  for (let s = 0; s < n; s++) { if (c[s] >= 0) continue; const st = [s]; c[s] = k; while (st.length) for (const v of adj[st.pop()]) if (c[v] < 0) { c[v] = k; st.push(v); } k++; }
  return { of: c, count: k };
};
const CASES = [
  SHELLED,
  { preset: 'megastructure', chord: [432, 540], shellChord: [648, { hz: 720, weight: 0.8 }] },
  { preset: 'megastructure', plate: 'square', frequency: 540, shellChord: [300, 450] },
  { preset: 'megastructure', frequency: 90, shellChord: [700] },          // a low mode inside a busy one
  { preset: 'megastructure', frequency: 700, shellChord: [90] },          // and the other way round
  { preset: 'megastructure', frequency: 46.1, shellChord: [548.7, 106] },  // an interior with no sand line at all
  { preset: { base: 'megastructure', radius: 900 }, frequency: 300, shellChord: [500] },
];

test('a shell chord belongs to megastructures: refused elsewhere by name, and off means the same bytes', () => {
  for (const preset of ['town', 'city', 'alien']) assert.throws(() => generateCity({ preset, shellChord: [432] }), new RegExp(`shellChord .*megastructure.*"${preset}"`), preset);
  assert.throws(() => generateCity({ preset: { base: 'city', arcology: true, label: 'X' }, shellChord: [432] }), /shellChord .*megastructure/);
  assert.throws(() => generateCity({ ...SHELLED, plate: 'sphere', frequency: 300 }), /shellChord.*sphere.*no rim/);
  assert.throws(() => generateCity({ ...MEGA, shellChord: [] }), /shellChord is a list of 1 to 6/);
  assert.throws(() => generateCity({ ...MEGA, shellChord: 648 }), /shellChord is a list of 1 to 6/);
  assert.throws(() => generateCity({ ...MEGA, shellChord: [300, 360, 432, 520, 624, 750, 770] }), /shellChord is a list of 1 to 6/);
  assert.throws(() => generateCity({ ...MEGA, shellChord: ['x'] }), /Shell voice 1 must be a number/);
  assert.throws(() => generateCity({ ...MEGA, shellChord: [648, 650] }), /Shell voices 1 and 2 .*within 1 %/);
  assert.throws(() => generateCity({ ...MEGA, shellChord: [99999] }), /outside this plate/);
  assert.throws(() => generateCity({ ...MEGA, shellChord: [{ hz: 648, weight: 0 }] }), /Shell voice 1 weight/);
  assert.throws(() => generateCity({ preset: { base: 'megastructure', radius: 150 }, shellChord: [648] }), /shellChord.*radius/, 'too small for a wall with cells on both sides');
  const plain = toJSON(generateCity(MEGA));
  for (const off of [undefined, null]) assert.equal(toJSON(generateCity({ ...MEGA, shellChord: off })), plain);
  assert.ok(!/shell|"part"|gate/i.test(plain), 'nothing of the shell in a plain megastructure');
  // the interior chord of one is the plain frequency, with a shell too
  assert.equal(toJSON(generateCity(SHELLED)), toJSON(generateCity({ preset: 'megastructure', chord: [432], shellChord: [{ hz: 648, weight: 1 }] })));
});

test('each part follows its own chord, on its own side of the wall', () => {
  for (const p of CASES) {
    const L = city(p).layout, F = fieldPreview(p), far = out(L), S = L.meta.shell, name = JSON.stringify(p);
    const voices = eraVoices(L.meta), inner = (p.chord ?? [p.frequency]).length;
    assert.equal(voices.length, inner + p.shellChord.length);
    assert.ok(0 < S.inner && S.inner < S.outer && S.outer < 1, name);
    let onLine = 0;
    for (const r of L.roads) {
      const [a, b] = [far(r.a), far(r.b)];
      assert.ok(r.part === 'shell' || r.part === 'interior', `${name}: every street says which part it is in`);
      if (r.gate == null) {
        if (r.part === 'interior') assert.ok(Math.max(a, b) <= S.inner + 1e-9, `${name}: an interior street at ${Math.max(a, b)}`);
        else assert.ok(Math.min(a, b) >= S.outer - 0.01, `${name}: a shell street at ${Math.min(a, b)}`);
      }
      assert.equal(r.part === 'interior', r.era < inner, `${name}: the interior's voices lay the interior's streets`);
      if (r.kind !== 'boulevard' || r.gate != null || Math.abs(a - S.inner) < 2e-3 || Math.abs(a - S.outer) < 2e-3) continue;
      const [u, v] = F.toNorm([0, 1, 2].map((i) => (r.a[i] + r.b[i]) / 2));
      assert.ok(Math.abs(F.voices[r.era].S(u, v)) < 0.06, `${name}: a boulevard of voice ${r.era + 1} off its sand lines`); onLine++;
    }
    assert.ok(onLine > 50, `${name}: ${onLine} boulevard pieces on sand lines`);
    // inside the wall the plate moves with the interior chord alone, outside it with the shell's alone (one scale each)
    for (const [lo, hi, set] of [[0.05, S.inner, [0, inner]], [S.outer, 0.97, [inner, voices.length]]]) {
      let ratio = null, seen = 0;
      for (let i = 0; i < 200; i++) {
        const rho = lo + (hi - lo) * ((i * 37) % 97) / 97, t = i * 0.7, h = p.plate === 'square' ? 0.5 : 1, c = Math.cos(t), s = Math.sin(t), k = p.plate === 'square' ? Math.max(Math.abs(c), Math.abs(s)) : 1;
        const u = (h * rho * c) / k, v = (h * rho * s) / k;
        const A = Math.sqrt(F.voices.slice(...set).reduce((q, vc, j) => q + (voices[set[0] + j].weight * vc.at(u, v).A) ** 2, 0)), got = F.at(u, v).A;
        if (A < 0.02) continue; seen++;
        if (ratio == null) ratio = got / A; else assert.ok(Math.abs(got / A - ratio) < 1e-6 * ratio, `${name}: ${got / A} against ${ratio}`);
      }
      assert.ok(seen > 100);
    }
    const eraParts = L.buildings.map((b) => [b.part, b.era < inner]);
    assert.ok(eraParts.every(([part, isInner]) => (part === 'interior') === isInner));
    assert.ok(eraParts.some(([x]) => x === 'shell') && eraParts.some(([x]) => x === 'interior'), `${name}: both parts are built up`);
    assert.equal(L.checks.find((c) => c.id === 'voice-streets').status, 'pass', name);
  }
});

test('the two street networks are one connected graph through the gates, and only through them', () => {
  for (const p of CASES) {
    const c = city(p), L = c.layout, S = L.meta.shell, far = out(L), G = c.infra.graph, name = JSON.stringify(p);
    const side = G.nodes.map((n) => (far(n.pos) < (S.inner + S.outer) / 2 ? 'interior' : 'shell'));
    const all = G.edges.map((e) => [e.a, e.b]), noGate = G.edges.filter((e) => e.gate == null).map((e) => [e.a, e.b]);
    assert.equal(pieces(G.nodes.length, all).count, 1, `${name}: one network with the gates`);
    const cut = pieces(G.nodes.length, noGate), of = (part) => new Set(side.flatMap((x, i) => (x === part ? [cut.of[i]] : [])));
    assert.equal(of('interior').size, 1, `${name}: the interior is one network by itself`);
    assert.equal(of('shell').size, 1, `${name}: so is the shell`);
    assert.equal(cut.count, 2, `${name}: and nothing but the gates joins them`);
    for (const e of G.edges) assert.equal(side[e.a] !== side[e.b], e.gate != null, `${name}: an edge over the wall that is no gate`);
    const k = c.infra.checks.find((x) => x.id === 'shell-gates');
    assert.equal(k.status, 'pass', `${name}: ${k.value}`); assert.match(k.value, new RegExp(`${L.gates.length} gates`));
    // any one gate can close and the city stays whole
    for (const g of [0, L.gates.length >> 1]) assert.equal(pieces(G.nodes.length, G.edges.filter((e) => e.gate !== g).map((e) => [e.a, e.b])).count, 1);
  }
});

test('the gate check reports a wall without gates, and a street that crosses it elsewhere', () => {
  const L = generateCity(SHELLED);
  const sealed = buildInfrastructure({ ...L, roads: L.roads.filter((r) => r.gate == null) }).checks.find((c) => c.id === 'shell-gates');
  assert.equal(sealed.status, 'fail', sealed.value);
  const g = L.roads.find((r) => r.gate === 0), { gate: _g, ...breach } = g;
  const breached = buildInfrastructure({ ...L, roads: L.roads.map((r) => (r === g ? breach : r)) }).checks.find((c) => c.id === 'shell-gates');
  assert.equal(breached.status, 'fail', breached.value); assert.match(breached.value, /1 street/);
});

test('a stray street joins its own side, even where the street along the wall is not built yet', () => {
  // a year of growth can look like this: a stretch of the shell is missing, and a lone piece there is nearer to the
  // interior's streets, through the wall, than to its own
  const L = generateCity(SHELLED), E = L.meta.world.extent, S = L.meta.shell, ahead = (r) => r.a[0] > 0 && Math.abs(r.a[2]) < 0.35 * r.a[0];
  const R = (S.outer + 0.01) * E, lone = { a: [R, 0, -10], b: [R, 0, 10], w: 22, kind: 'boulevard', era: 1, part: 'shell' };
  const roads = [...L.roads.filter((r) => r.part === 'interior' || !ahead(r)), lone];
  const G = buildStreetGraph({ ...L, roads }), far = out(L), side = G.nodes.map((n) => far(n.pos) < S.middle);
  assert.ok(G.connectors >= 1);
  for (const e of G.edges) if (e.gate == null) assert.equal(side[e.a], side[e.b], 'a connector through the wall');
});

test('the gates are listed as they stand: on both rings, near enough, wide as their street', () => {
  for (const p of CASES) {
    const L = city(p).layout, S = L.meta.shell, far = out(L), E = L.meta.world.extent, name = JSON.stringify(p);
    assert.ok(L.gates.length >= 4, `${name}: ${L.gates.length} gates`);
    L.gates.forEach((g, i) => {
      assert.equal(g.index, i);
      const r = L.roads.filter((x) => x.gate === i); assert.equal(r.length, 1);
      assert.deepEqual([g.inside, g.outside, g.width], [r[0].a, r[0].b, r[0].w]);
      assert.ok(Math.abs(far(g.inside) - S.inner) < 1e-9 && Math.abs(far(g.outside) - S.outer) < 1e-9, `${name}: gate ${i}`);
      assert.ok(Math.abs(g.length - len(r[0])) < 1e-9);
    });
    // walk the wall: from any point of it the nearest gate is within half the reach, along the wall
    const h = p.plate === 'square', per = (h ? 8 : 2 * Math.PI) * S.inner * E;
    const at = (P) => { const [x, z] = [P[0] / (S.inner * E), P[2] / (S.inner * E)]; if (!h) return ((Math.atan2(z, x) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI); return z <= -1 + 1e-6 ? (x + 1) / 8 : x >= 1 - 1e-6 ? (3 + z) / 8 : z >= 1 - 1e-6 ? (5 - x) / 8 : (7 - z) / 8; };
    const s = L.gates.map((g) => at(g.inside) * per).sort((a, b) => a - b), gaps = s.map((x, i) => (i ? x - s[i - 1] : x + per - s[s.length - 1]));
    assert.ok(Math.max(...gaps) <= SHELL.gateReach + 1, `${name}: ${Math.max(...gaps).toFixed(0)} m between gates`);
    const wall = L.checks.find((c) => c.id === 'shell-wall');
    assert.equal(wall.status, 'pass'); assert.match(wall.value, new RegExp(`${Math.max(...gaps).toFixed(0)} m`), 'and the check says so');
  }
});

test('no cell stands in the wall, and no district runs through it', () => {
  for (const p of CASES) {
    const L = city(p).layout, S = L.meta.shell, far = out(L), name = JSON.stringify(p), by = new Map();
    for (const b of L.buildings) {
      const rho = buildingMesh(b).verts.map(far);
      if (b.part === 'interior') assert.ok(Math.max(...rho) < S.inner, `${name}: a cell in the wall`); else assert.ok(Math.min(...rho) > S.outer - 0.01, `${name}: a cell in the wall`);
      if (by.has(b.district)) assert.equal(by.get(b.district), b.part, `${name}: district ${b.district} on both sides`); else by.set(b.district, b.part);
    }
  }
});

test('every check a plain megastructure passes still passes with a shell', () => {
  const magic = { wards: [{ where: { polarity: 1 }, gravity: 0.6 }], ley: true, underworld: { catacombs: true, deeps: true } };
  const extra = [[{ terrain: 'relief' }], [{ terrain: { mode: 'valleys', canals: true } }], [{ gravity: 0.38 }], [{ magic }]].map(([x]) => [{ ...MEGA, ...x }, { ...SHELLED, ...x }]);
  for (const [plain, shelled] of [...CASES.map((p) => { const { shellChord: _s, ...rest } = p; return [rest, p]; }), ...extra]) {
    const a = city(plain), b = city(shelled), name = JSON.stringify(shelled);
    const before = new Map([...a.layout.checks, ...a.infra.checks].map((c) => [c.id, c]));
    for (const c of [...b.layout.checks, ...b.infra.checks]) {
      assert.notEqual(c.status, 'fail', `${name}: ${c.id} ${c.value}`);
      if (before.get(c.id)?.status === 'pass' && c.id !== 'sharpness' && c.id !== 'grid-n1') assert.notEqual(c.status, 'warn', `${name}: ${c.id} ${c.value}, was ${before.get(c.id).value}`);
      before.delete(c.id);
    }
    assert.deepEqual([...before.keys()].filter((id) => id !== 'tunnel-clearance' && id !== 'station-spacing'), [], `${name}: no check went missing`);
    assert.equal(b.infra.laterals.length, b.layout.buildings.length);
  }
});

test('the interior is the old city: it settles first, the shell after it, and every year holds', () => {
  const p = CASES[1], L = city(p).layout, sim = simulate(L, { years: 100, keyframes: 4 });
  assert.deepEqual(sim.eraStarts.map((x) => x.hz), [432, 540, 648, 720]);
  assert.equal(L.buildings[sim.founding.building].part, 'interior');
  const built = (part) => sim.history.filter((h) => L.buildings[h.building].part === part).map((h) => h.built);
  assert.ok(Math.max(...built('interior')) <= Math.min(...built('shell')) + 1e-9);
  let before = 0;
  for (const k of sim.keyframes) {
    for (const c of [...k.layout.checks, ...k.infra.checks]) assert.notEqual(c.status, 'fail', `year ${k.year}: ${c.id} ${c.value}`);
    const open = new Set(k.layout.roads.flatMap((r) => (r.gate == null ? [] : [r.gate])));
    assert.deepEqual(k.layout.gates.map((g) => g.index).sort((a, b) => a - b), [...open].sort((a, b) => a - b), `year ${k.year}: the gates listed are the gates open`);
    if (!k.layout.buildings.some((b) => b.part === 'shell')) { assert.equal(open.size, 0, `year ${k.year}: no gate before there is a shell`); before++; }
  }
  assert.ok(before > 0, 'some keyframe shows the interior alone');
  assert.equal(sim.keyframes.at(-1).layout.gates.length, L.gates.length);
  // a plain interior under a shell has eras too: the interior is voice 1
  assert.deepEqual(simulate(city(SHELLED).layout, { years: 60, keyframes: 2 }).eraStarts.map((x) => x.hz), [432, 648]);
});

test('commutes cross the wall, and the queries and metrics know the parts', () => {
  const c = city(SHELLED), P = people(c.layout, c.infra), L = c.layout;
  assert.ok(c.infra.graph.edges.reduce((s, e, i) => s + (e.gate != null ? P.traffic.edgeFlow[i] : 0), 0) > 0, 'cars pass the gates');
  const g = query(c, { from: 'buildings', groupBy: 'part', orderBy: [{ field: 'part', dir: 'asc' }] }).rows;
  assert.deepEqual(g, ['interior', 'shell'].map((part) => ({ part, count: L.buildings.filter((b) => b.part === part).length })));
  assert.equal(query(c, { from: 'streets', where: [{ field: 'gate', op: '!=', value: null }] }).count, L.gates.length);
  assert.equal(query(city(MEGA), { from: 'streets', where: [{ field: 'gate', op: '!=', value: null }] }).count, 0);
  assert.ok(Math.abs(metricsOf(SHELLED, ['sharpness']).sharpness - L.meta.sharpness) < 1e-12);
});

test('deterministic, and the files name both chords and both parts', () => {
  const p = CASES[1], a = toJSON(generateCity(p)), L = JSON.parse(a);
  assert.equal(a, toJSON(generateCity(p)));
  assert.deepEqual(L.meta.shellChord.map((v) => v.hz), [648, 720]); assert.deepEqual(L.meta.chord.map((v) => v.hz), [432, 540]);
  assert.ok(L.meta.shellChord.every((v) => v.note && v.dominant && v.modes.length));
  const G = JSON.parse(toGeoJSON(L, { origin: [45, 7] }));
  // the identity in a file regenerates the city
  const { chord, shellChord, plate, preset, seed, Q } = G.cymatic;
  assert.equal(toJSON(generateCity({ chord, shellChord, plate, preset, seed, Q })), a);
  assert.deepEqual([...new Set(G.features.filter((f) => ['road', 'building'].includes(f.properties.kind)).map((f) => f.properties.part))].sort(), ['interior', 'shell']);
  assert.equal(G.features.filter((f) => f.properties.gate != null).length, L.gates.length);
  assert.ok(Buffer.from(toGLB(L)).toString('latin1').includes('"part":"shell"'));
  assert.ok(toCityJSON(L).includes('"part":"shell"'));
  const roads = Object.values(JSON.parse(toCityJSON(L)).CityObjects).filter((o) => o.type === 'Road');
  assert.deepEqual([...new Set(roads.map((o) => o.attributes.part))].sort(), ['interior', 'shell']);
  const bare = JSON.parse(toGeoJSON(city(MEGA).layout, { origin: [45, 7] }));
  assert.ok(bare.features.every((f) => !('part' in f.properties)) && !('shellChord' in bare.cymatic));
});

test('the command line builds one', () => {
  const lines = []; run(['summary', '-f', '432', '--preset', 'megastructure', '--shell-chord', '648,720:0.8', '--infra', '--json'], { log: (s) => lines.push(s) });
  const S = JSON.parse(lines[0]);
  assert.deepEqual(S.input, { frequency: 432, note: S.input.note, shellChord: [648, 720] });
  assert.ok(S.gates >= 4);
  assert.throws(() => run(['summary', '-f', '432', '--shell-chord', '648'], { log: () => {} }), /megastructure/);
  assert.ok(PRESETS.megastructure.arcology);
});
