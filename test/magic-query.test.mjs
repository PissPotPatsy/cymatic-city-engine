// Queries over the fantasy layers (wards and ley): every collection equals the layout and networks it reads,
// plan-level collections do not build the networks, cities without magic answer with empty collections, and the
// English front end answers ward and nexus questions with the numbers people see (counted from 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCity } from '../src/cymatic-engine.js';
import { impact } from '../src/simulation.js';
import { POWER } from '../src/infrastructure.js';
import { cityOf, query, ask, COLLECTIONS, agentTools } from '../src/query.js';

const MAGIC = { frequency: 432, magic: { wards: [{ where: { polarity: 1 }, gravity: 0.5, height: 4 }, { where: { district: 3 }, strength: 2 }], ley: true } };
const cache = new Map();
const city = (o) => { const k = JSON.stringify(o); if (!cache.has(k)) cache.set(k, cityOf(generateCity(o))); return cache.get(k); };
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, expected ${b}`);

test('wards, nexuses and ley lines are collections; a city without magic has none of them', () => {
  for (const c of ['wards', 'nexuses', 'leyLines']) assert.ok(COLLECTIONS.includes(c), c);
  const plain = cityOf(generateCity({ frequency: 300, preset: 'town' }));
  for (const c of ['wards', 'nexuses', 'leyLines']) {
    const r = query(plain, { from: c });
    assert.equal(r.total, 0, c); assert.deepEqual(r.rows, [], c);
  }
  assert.equal(query(plain, { from: 'buildings', where: [{ field: 'ward', op: '!=', value: null }], aggregate: { n: 'count' } }).rows[0].n, 0);
  assert.equal(query(plain, { from: 'buildings', where: [{ field: 'nexus', op: '!=', value: null }], aggregate: { n: 'count' } }).rows[0].n, 0);
});

test('the wards collection is layout.wards, and buildings say which ward holds them, without building the networks', () => {
  const C = cityOf(generateCity(MAGIC)), W = C.layout.wards;
  const r = query(C, { from: 'wards' });
  assert.deepEqual(r.computed, [], 'wards are plan-level: no networks built');
  assert.equal(r.rows.length, W.length);
  r.rows.forEach((row, i) => {
    assert.equal(row.index, i);
    assert.equal(row.districts, W[i].districts.length);
    for (const f of ['gravity', 'strength', 'pressure', 'height', 'effectiveGravity', 'buildings', 'residents']) close(row[f], W[i][f], 1e-3 * Math.max(1, Math.abs(W[i][f])), f);
    assert.equal(row.dependent, W[i].dependent.buildings.length);
    assert.equal(row.dependentResidents, W[i].dependent.residents);
  });
  const by = query(C, { from: 'buildings', groupBy: 'ward', aggregate: { n: 'count' } });
  assert.deepEqual(by.computed, []);
  for (const g of by.rows) {
    if (g.ward === null) assert.equal(g.n, C.layout.buildings.filter((b) => b.ward == null).length);
    else assert.equal(g.n, W[g.ward].buildings, `ward ${g.ward}`);
  }
});

test('nexuses and ley lines equal infra.ley; buildings and substations name the substation and nexus that feed them', () => {
  const C = city(MAGIC), I = C.infra, ley = I.ley, base = C.layout.meta.magic.ley.nexuses;
  // plan-level fields come from the plan alone
  const plan = query(cityOf(generateCity(MAGIC)), { from: 'nexuses', fields: ['index', 'sign', 'strength', 'outputMW', 'x', 'z'] });
  assert.deepEqual(plan.computed, []);
  assert.equal(plan.rows.length, base.length);
  plan.rows.forEach((row, i) => { close(row.outputMW, base[i].outputMW, 1e-3); close(row.x, base[i].pos[0], 1e-3); assert.equal(row.sign, base[i].sign); });
  // with the networks: demand, delivery, substations and lines per nexus
  const N = query(C, { from: 'nexuses', fields: ['index', 'demandMW', 'deliveredMW', 'substations', 'lines'] }).rows; // network fields are computed when named, as for buildings
  N.forEach((row, i) => {
    const taps = ley.taps.filter((t) => t.nexus === i);
    close(row.demandMW, ley.nexuses[i].demandMW, 1e-3, `nexus ${i} demand`);
    close(row.deliveredMW, taps.reduce((s, t) => s + t.MW, 0), 1e-3, `nexus ${i} delivered`);
    assert.equal(row.substations, taps.length);
    assert.equal(row.lines, ley.lines.filter((l) => l.a === i || l.b === i).length);
  });
  close(N.reduce((s, r) => s + r.deliveredMW, 0), ley.deliveredMW, 0.05, 'every delivered MW counted once');
  const lines = query(C, { from: 'leyLines', orderBy: [{ field: 'loading', dir: 'desc' }], limit: 3 }).rows;
  const sorted = ley.lines.map((l, i) => ({ i, x: l.loadMW / l.capacityMW })).sort((a, b) => b.x - a.x || a.i - b.i);
  assert.deepEqual(lines.map((r) => r.index), sorted.slice(0, 3).map((x) => x.i));
  close(lines[0].capacityMW, ley.lines[lines[0].index].capacityMW, 1e-3);
  // buildings → substation → nexus
  const tapOf = new Map(ley.taps.map((t) => [t.substation, t.nexus]));
  const lat = new Map(I.laterals.map((l) => [l.building, l]));
  const B = query(C, { from: 'buildings', fields: ['index', 'substation', 'nexus'] }).rows;
  for (const b of B) {
    const l = lat.get(b.index), s = l && I.power.nodeFeeder[l.node] >= 0 ? I.power.nodeFeeder[l.node] : null;
    assert.equal(b.substation, s, `building ${b.index}`);
    assert.equal(b.nexus, s == null ? null : tapOf.get(s) ?? null, `building ${b.index}`);
  }
  const S = query(C, { from: 'substations', fields: ['index', 'nexus'] }).rows;
  for (const s of S) assert.equal(s.nexus, tapOf.get(s.index) ?? null);
});

test('ask: what falls if a ward fails, which nexus feeds a zone or district, counts and the busiest ley line', () => {
  const C = city(MAGIC), I = C.infra, L = C.layout;
  const fall = ask(C, 'What falls if ward 1 fails?');
  const imp = impact(L, I, { kind: 'ward', index: 0 });
  assert.deepEqual(fall.understood.fail, { kind: 'ward', index: 0 });
  assert.ok(fall.answer.includes(imp.summary), fall.answer);
  assert.equal(fall.rows.reduce((s, r) => s + r.lost, 0), imp.affected.length, 'every fallen building in a district row');
  assert.equal(ask(C, 'what happens if ward 2 fails').understood.fail.index, 1);
  assert.match(ask(C, 'what falls if ward 2 fails').answer, /nothing falls/);
  assert.equal(ask(C, 'which districts lose service if ward 1 fails').understood.fail.kind, 'ward');
  assert.throws(() => ask(C, 'what falls if ward 3 fails'), /no ward 3/);

  // which nexus feeds the core: the nexus whose substations carry most of the core's peak load
  const feeds = (pick) => {
    const lat = new Map(I.laterals.map((l) => [l.building, l])), tapOf = new Map(I.ley.taps.map((t) => [t.substation, t.nexus]));
    const load = new Map(); let total = 0;
    L.buildings.forEach((b, i) => {
      if (!pick(b)) return;
      const l = lat.get(i); if (!l) return;
      const kw = POWER.kWPerResident * l.residents + POWER.kWPerJob * l.jobs; total += kw;
      const n = tapOf.get(I.power.nodeFeeder[l.node]) ?? null;
      load.set(n, (load.get(n) ?? 0) + kw);
    });
    const best = [...load].filter(([n]) => n !== null).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    return { nexus: best[0], share: best[1] / total };
  };
  assert.match(ask(C, 'Which nexus feeds the core?').answer, /no buildings in the core zone \(its zones: mixed, residential\)/, 'this city has no core zone, and says so');
  const mixed = ask(C, 'Which nexus feeds the mixed zone?'), want = feeds((b) => b.zone === 'mixed');
  assert.match(mixed.answer, new RegExp(`^Nexus ${want.nexus + 1} `), mixed.answer);
  assert.ok(mixed.answer.includes(`${(100 * want.share).toFixed(0)} %`), mixed.answer);
  assert.throws(() => ask(C, 'which nexus feeds district 999'), /no district 999/);
  const d4 = ask(C, 'which nexus feeds district 4'), w4 = feeds((b) => b.district === 4);
  assert.match(d4.answer, new RegExp(`^Nexus ${w4.nexus + 1} `), d4.answer);
  assert.match(ask(cityOf(generateCity({ frequency: 300, preset: 'town' })), 'which nexus feeds the core').answer, /no ley/i);

  assert.equal(ask(C, 'how many nexuses are there').rows[0].count, I.ley.nexuses.length);
  assert.equal(ask(C, 'how many ley lines are there').rows[0].count, I.ley.lines.length);
  assert.equal(ask(C, 'how many wards').rows[0].count, L.wards.length);
  const busiest = ask(C, 'what is the busiest ley line');
  const top = I.ley.lines.map((l, i) => ({ i, x: l.loadMW / l.capacityMW })).sort((a, b) => b.x - a.x || a.i - b.i)[0];
  assert.match(busiest.answer, new RegExp(`^Ley line ${top.i + 1} \\(nexus ${I.ley.lines[top.i].a + 1} to ${I.ley.lines[top.i].b + 1}\\)`), busiest.answer);
});

test('the agent tool lists the new collections and answers them', () => {
  const tools = Object.fromEntries(agentTools().map((t) => [t.name, t]));
  assert.deepEqual(tools.query_city.input_schema.properties.from.enum, COLLECTIONS);
  for (const c of ['wards', 'nexuses', 'leyLines', 'galleries']) assert.ok(tools.query_city.description.includes(`${c}(`), c);
  const state = {};
  tools.generate_city.run({ profile: MAGIC }, state);
  const r = tools.query_city.run({ from: 'wards', fields: ['index', 'dependent'] }, state);
  assert.equal(r.rows.length, 2);
});

test('the MCP evaluation answers on wards and the ley are what the tools say', () => {
  const tools = Object.fromEntries(agentTools().map((t) => [t.name, t]));
  const s1 = {}, s2 = {};
  tools.generate_city.run({ profile: { frequency: 432, magic: { ley: true } } }, s1);
  assert.equal(tools.query_city.run({ from: 'nexuses', aggregate: { n: 'count' } }, s1).rows[0].n, 36);
  assert.match(tools.ask_city.run({ question: 'Which nexus feeds district 4?' }, s1).answer, /^Nexus 6 /);
  tools.generate_city.run({ profile: { frequency: 432, magic: { wards: [{ where: { polarity: 1 }, gravity: 0.5, height: 4 }] } } }, s2);
  assert.equal(tools.query_city.run({ from: 'wards', fields: ['dependent'] }, s2).rows[0].dependent, 267);
  // and on the underworld (1.7.9: the spec asks for five)
  const s3 = {}, s4 = {};
  tools.generate_city.run({ profile: { frequency: 432, magic: { ley: true, underworld: { catacombs: true } } } }, s3);
  assert.match(tools.ask_city.run({ question: 'How deep are the catacombs?' }, s3).answer, / 42 entrances,/);
  tools.generate_city.run({ profile: { frequency: 432, magic: { underworld: { deeps: true } } } }, s4);
  assert.match(tools.ask_city.run({ question: 'How deep are the deeps?' }, s4).answer, /: 43 shafts,/);
});

test('galleries: the catacombs as a collection, with each gallery\'s distance to an entrance, and a question about them', () => {
  const C = cityOf(generateCity({ frequency: 432, preset: 'town', magic: { ley: true, underworld: { catacombs: true } } }));
  assert.ok(COLLECTIONS.includes('galleries'));
  const c = C.infra.underworld.catacombs, rows = query(C, { from: 'galleries', fields: ['index', 'edge', 'length', 'crown', 'floor', 'toEntrance'] }).rows;
  assert.equal(rows.length, c.galleries.length);
  rows.forEach((r, i) => { assert.equal(r.edge, c.galleries[i].edge); close(r.crown, c.galleries[i].crown, 1e-3); close(r.floor, c.galleries[i].floor, 1e-3); });
  close(Math.max(...rows.map((r) => r.toEntrance)), c.farthestM, 1e-3, 'the farthest gallery point is the builder\'s');
  const a = ask(C, 'How deep are the catacombs?');
  assert.match(a.answer, new RegExp(`^${c.km.toFixed(1)} km of catacombs in ${c.galleries.length.toLocaleString('en-US')} galleries around ${c.seedNodes.length} nexuses`), a.answer);
  assert.equal(query(cityOf(generateCity({ frequency: 300, preset: 'town' })), { from: 'galleries' }).total, 0);
  assert.match(ask(cityOf(generateCity({ frequency: 300, preset: 'town' })), 'how long are the catacombs').answer, /no catacombs/);
});
