// "Or" groups, joins across collections and the search over chords (Phase 9j). A join is compared with the same join
// done by hand from the city's own records; a search's results are regenerated and measured again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCity } from '../src/cymatic-engine.js';
import { cityOf, query, search, metricsOf, satisfies, agentTools, COLLECTIONS, QUERY_OPS, QUERY_LINKS } from '../src/query.js';
import { impact } from '../src/simulation.js';

const CITY = cityOf({ frequency: 432 });
const TOWN = cityOf({ frequency: 432, preset: 'town', magic: { wards: [{ where: { polarity: 1 }, gravity: 0.5 }], ley: true, underworld: { catacombs: true } } });
const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1e-3 * Math.max(1, Math.abs(b)), `${msg ?? ''} got ${a}, expected ${b}`);

test('any: a row passes when one of its conditions holds, a list inside it is an "and", and where still applies', () => {
  const B = CITY.layout.buildings, ids = (f) => B.flatMap((b, i) => (f(b) ? [i] : []));
  const run = (q) => query(CITY, { from: 'buildings', fields: ['index'], ...q }).rows.map((r) => r.index);
  const tall = { field: 'floors', op: '>', value: 30 }, green = { field: 'zone', op: '=', value: 'core' }, small = { field: 'h', op: '<', value: 15 };
  assert.deepEqual(run({ any: [tall, small] }), ids((b) => b.floors > 30 || b.h < 15));
  assert.deepEqual(run({ any: [[green, tall], small] }), ids((b) => (b.zone === 'core' && b.floors > 30) || b.h < 15));
  assert.deepEqual(run({ where: [green], any: [tall, { field: 'district', op: '=', value: 4 }] }), ids((b) => b.zone === 'core' && (b.floors > 30 || b.district === 4)));
  assert.deepEqual(run({ any: [tall] }), run({ where: [tall] }));
  const n = ids((b) => b.floors > 30 || b.h < 15).length; assert.ok(n > 0 && n < B.length, 'the premise: some rows and not all');
  // it filters before groups and aggregates, and pulls in the models its fields need
  assert.equal(query(CITY, { from: 'buildings', any: [tall, small], aggregate: { n: 'count' } }).rows[0].n, n);
  assert.ok(query(CITY, { from: 'buildings', any: [{ field: 'residents', op: '>', value: 500 }] }).computed.includes('infra'));
  const r = impact(CITY.layout, CITY.infra, { kind: 'substation', index: 1 }), lost = new Set(r.affected);
  assert.equal(query(CITY, { from: 'buildings', fail: { kind: 'substation', index: 1 }, any: [{ field: 'status', op: '=', value: 'lost' }, tall] }).count, ids(() => true).filter((i) => lost.has(i) || B[i].floors > 30).length);
});

test('any is validated like where', () => {
  for (const [any, re] of [[[], /any.* at least one/], [{}, /any.*list/], [[[]], /any.*empty/], [[{ field: 'colour', op: '=', value: 1 }], /no field "colour"/], [[[{ field: 'h', op: '~', value: 1 }]], /Unknown operator/], [['h > 3'], /any.*condition/], [[{ field: 'status', op: '=', value: 'lost' }], /need a `fail/]]) {
    assert.throws(() => query(CITY, { from: 'buildings', any }), re, JSON.stringify(any));
  }
});

test('a join by an index field equals the join done by hand from the raw records', () => {
  const L = CITY.layout, I = CITY.infra, lat = new Map(I.laterals.map((l) => [l.building, l])), feeder = I.power.nodeFeeder;
  const subOf = (i) => { const n = lat.get(i)?.node ?? -1; return n >= 0 && feeder[n] >= 0 ? feeder[n] : null; };
  const load = I.power.substations.map((s) => s.loadMVA / s.ratingMVA);
  // buildings → the substation that feeds each, filtered on a field of the substation
  const cut = [...load].sort((a, b) => a - b)[load.length >> 1];
  const got = query(CITY, { from: 'buildings', join: [{ with: 'substations', on: 'substation' }], where: [{ field: 'substations.loading', op: '>', value: cut }, { field: 'floors', op: '>', value: 10 }], fields: ['index', 'substation', 'substations.index', 'substations.loadMVA'] });
  const hand = L.buildings.flatMap((b, i) => { const s = subOf(i); return s !== null && load[s] > cut && b.floors > 10 ? [[i, s, I.power.substations[s].loadMVA]] : []; });
  assert.ok(hand.length > 10);
  assert.deepEqual(got.rows.map((r) => [r.index, r.substation, r['substations.index']]), hand.map(([i, s]) => [i, s, s]));
  got.rows.forEach((r, k) => near(r['substations.loadMVA'], hand[k][2]));
  assert.equal(got.total, L.buildings.filter((_, i) => subOf(i) !== null).length, 'total counts the joined rows');
  // grouped over the joined field
  const g = query(CITY, { from: 'buildings', join: [{ with: 'substations', on: 'substation' }], groupBy: 'substations.index', aggregate: { n: 'count', people: 'sum:residents', load: 'max:substations.loadMVA' }, orderBy: [{ field: 'substations.index', dir: 'asc' }] }).rows;
  g.forEach((r) => {
    const mine = L.buildings.flatMap((_, i) => (subOf(i) === r['substations.index'] ? [i] : []));
    assert.equal(r.n, mine.length); near(r.people, mine.reduce((s, i) => s + lat.get(i).residents, 0)); near(r.load, I.power.substations[r['substations.index']].loadMVA);
  });
  assert.equal(g.length, new Set(L.buildings.map((_, i) => subOf(i)).filter((x) => x !== null)).size);
});

test('the same link from its other end, by district id, through two joins, and keeping rows with no partner', () => {
  const L = CITY.layout, I = CITY.infra;
  // stations → the district each stands in; the other way: districts → their stations (`by`), one row per pair
  const districts = [...new Set(L.buildings.map((b) => b.district).filter((d) => d >= 0))].sort((a, b) => a - b);
  const count = (d) => L.buildings.filter((b) => b.district === d).length;
  const st = I.transit.stations;
  const fwd = query(CITY, { from: 'stations', join: [{ with: 'districts', on: 'district' }], fields: ['index', 'districts.district', 'districts.buildings'] }).rows;
  assert.deepEqual(fwd, st.flatMap((s, i) => (districts.includes(s.district) ? [{ index: i, 'districts.district': s.district, 'districts.buildings': count(s.district) }] : [])));
  const back = query(CITY, { from: 'districts', join: [{ with: 'stations', by: 'district' }], fields: ['district', 'stations.index'] }).rows;
  assert.deepEqual(back, districts.flatMap((d) => st.flatMap((s, i) => (s.district === d ? [{ district: d, 'stations.index': i }] : []))));
  assert.ok(back.length > 0);
  // keep: a district without a station keeps its row, with nulls
  const kept = query(CITY, { from: 'districts', join: [{ with: 'stations', by: 'district', keep: true }], fields: ['district', 'stations.index'] }).rows;
  assert.deepEqual(kept, districts.flatMap((d) => { const m = st.flatMap((s, i) => (s.district === d ? [{ district: d, 'stations.index': i }] : [])); return m.length ? m : [{ district: d, 'stations.index': null }]; }));
  assert.ok(kept.length > back.length, 'the premise: some district has no station');
  // two joins, and two links into one collection told apart by `as`
  const ley = TOWN.infra.ley, nex = TOWN.layout.meta.magic.ley.nexuses;
  const two = query(TOWN, { from: 'leyLines', join: [{ with: 'nexuses', on: 'a', as: 'from' }, { with: 'nexuses', on: 'b', as: 'to' }], fields: ['index', 'from.strength', 'to.strength'] }).rows;
  assert.equal(two.length, ley.lines.length); assert.ok(two.length > 0);
  two.forEach((r, i) => { near(r['from.strength'], nex[ley.lines[i].a].strength); near(r['to.strength'], nex[ley.lines[i].b].strength); });
  // galleries lie under street edges: no model but the networks is run for it
  const g = query(TOWN, { from: 'galleries', join: [{ with: 'streets', on: 'edge' }], fields: ['index', 'edge', 'streets.kind', 'streets.length'] });
  g.rows.forEach((r) => { const e = TOWN.infra.graph.edges[r.edge]; assert.equal(r['streets.kind'], e.kind); near(r['streets.length'], e.len); });
  assert.deepEqual(g.computed, ['infra']);
});

test('any and a failure reach across a join', () => {
  const L = CITY.layout, I = CITY.infra, fail = { kind: 'substation', index: 0 }, lost = new Set(impact(L, I, fail).affected);
  const q = query(CITY, { from: 'stations', fail, join: [{ with: 'districts', on: 'district' }], where: [{ field: 'districts.lost', op: '>', value: 0 }], fields: ['index', 'districts.lost'] });
  const byDistrict = (d) => L.buildings.reduce((s, b, i) => s + (b.district === d && lost.has(i) ? 1 : 0), 0);
  assert.deepEqual(q.rows, I.transit.stations.flatMap((s, i) => (byDistrict(s.district) > 0 && s.district >= 0 ? [{ index: i, 'districts.lost': byDistrict(s.district) }] : [])));
  const a = query(CITY, { from: 'stations', join: [{ with: 'districts', on: 'district' }], any: [{ field: 'districts.buildings', op: '>', value: 300 }, { field: 'index', op: '=', value: 0 }], fields: ['index'] }).rows.map((r) => r.index);
  assert.deepEqual(a, I.transit.stations.flatMap((s, i) => (s.district >= 0 && (i === 0 || L.buildings.filter((b) => b.district === s.district).length > 300) ? [i] : [])));
});

test('a join that is not a link between two collections is refused, and says which are', () => {
  const J = (join, more = {}) => () => query(CITY, { from: 'buildings', join, ...more });
  assert.throws(J([{ with: 'castles', on: 'district' }]), /Unknown collection "castles"/);
  assert.throws(J([{ with: 'substations', on: 'district' }]), /"district" does not name a row of substations.*substation/);
  assert.throws(J([{ with: 'substations', on: 'floors' }]), /"floors" does not name a row of substations/);
  assert.throws(J([{ with: 'towers', on: 'substation' }]), /buildings and towers.*no link/);
  assert.throws(J([{ with: 'substations' }]), /needs `on`.*or `by`/); assert.throws(J([{ with: 'substations', on: 'substation', by: 'index' }]), /`on`.*or `by`.*not both/);
  assert.throws(J([{ with: 'substations', on: 'substation' }, { with: 'substations', on: 'substation' }]), /twice.*as/);
  assert.throws(J([{ with: 'substations', on: 'substation', as: 'a.b' }]), /as/); assert.throws(J([{ with: 'substations', on: 'substation', how: 'left' }]), /unknown key "how"/);
  assert.throws(J([]), /at least one/); assert.throws(J({}), /list/);
  assert.throws(J([{ with: 'substations', on: 'substation' }], { where: [{ field: 'substations.colour', op: '=', value: 1 }] }), /"substations" has no field "colour"/);
  assert.throws(J([{ with: 'substations', on: 'substation' }], { fields: ['nexuses.sign'] }), /no field "nexuses.sign"/);
  assert.throws(() => query(CITY, { from: 'towers', fail: { kind: 'tower', index: 0 }, join: [] }), /applies to buildings and districts|at least one/);
  // a single join may stand without its list
  assert.equal(query(CITY, { from: 'buildings', join: { with: 'substations', on: 'substation' }, aggregate: { n: 'count' } }).rows[0].n, query(CITY, { from: 'buildings', join: [{ with: 'substations', on: 'substation' }], aggregate: { n: 'count' } }).rows[0].n);
});

test('a query without the new keys is answered as before, and the links are the schema\'s own', () => {
  const r = query(CITY, { from: 'towers', limit: 1 });
  assert.deepEqual(Object.keys(r), ['query', 'rows', 'count', 'total', 'computed']); assert.ok(Object.keys(r.rows[0]).every((k) => !k.includes('.')));
  for (const [from, links] of Object.entries(QUERY_LINKS)) for (const [f, to] of Object.entries(links)) {
    assert.ok(COLLECTIONS.includes(from) && COLLECTIONS.includes(to));
    const c = ['wards', 'nexuses', 'leyLines', 'galleries', 'deepRoads'].includes(from) || ['wards', 'nexuses'].includes(to) ? TOWN : CITY;
    query(c, { from, join: [{ with: to, on: f }], limit: 1 }); query(c, { from: to, join: [{ with: from, by: f }], limit: 1 });
  }
});

test('the agent tools describe the new keys, and take them', () => {
  const tools = Object.fromEntries(agentTools().map((t) => [t.name, t])), P = tools.query_city.input_schema.properties;
  const cond = P.where.items; assert.deepEqual(cond.properties.op.enum, QUERY_OPS);
  assert.deepEqual(P.any.items.anyOf[0], cond); assert.deepEqual(P.any.items.anyOf[1].items, cond);
  assert.deepEqual(P.join.items.properties.with.enum, COLLECTIONS); assert.deepEqual(P.join.items.required, ['with']);
  for (const k of ['on', 'by', 'as']) assert.equal(P.join.items.properties[k].type, 'string'); assert.equal(P.join.items.properties.keep.type, 'boolean');
  assert.match(tools.query_city.description, /buildings\.substation → substations/);
  const state = { city: CITY }, r = tools.query_city.run({ from: 'buildings', join: [{ with: 'substations', on: 'substation' }], any: [{ field: 'substations.index', op: '=', value: 0 }], aggregate: { n: 'count' } }, state);
  assert.equal(r.rows[0].n, query(CITY, { from: 'buildings', where: [{ field: 'substation', op: '=', value: 0 }] }).count);
  const V = tools.search_plans.input_schema.properties.vary.properties;
  assert.ok(V.chord); assert.match(V.chord.description, /two and three voices/);
  assert.equal(tools.generate_city.input_schema.properties.profile.properties.chord.maxItems, 6); assert.equal(tools.generate_city.input_schema.properties.profile.properties.shellChord.maxItems, 6);
});

// ---------------------------------------------------------------- the search over chords
const SPEC = { base: { preset: 'town' }, vary: { chord: true, frequency: [150, 700] }, constraints: [{ metric: 'population', op: '>', value: 4000 }, { metric: 'greenShare', op: '<', value: 0.06 }, { metric: 'sharpness', op: '>', value: 0.8 }], budget: 8, top: 8, seed: 4 };
test('a chord search: every result is a chord of two or three voices that meets its constraints when built again', () => {
  let built = 0;
  const s = search(SPEC, () => built++);
  assert.equal(built, 8); assert.equal(s.evaluated, 8); assert.ok(s.candidates.length > 0, s.text);
  const sizes = new Set();
  for (const c of [...s.candidates, ...s.nearMisses]) {
    const p = c.profile; assert.ok(Array.isArray(p.chord) && !('frequency' in p), JSON.stringify(p)); sizes.add(p.chord.length);
    assert.ok(p.chord.length === 2 || p.chord.length === 3);
    const hz = p.chord.map((v) => (typeof v === 'object' ? v.hz : v)); assert.ok(hz.every((f) => f >= 150 && f <= 700), `${hz}`);
    for (let i = 1; i < hz.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.abs(hz[i] - hz[j]) >= 0.01 * Math.min(hz[i], hz[j]));
    const m = metricsOf(p, SPEC.constraints.map((x) => x.metric)), L = generateCity(p);
    assert.equal(m.population, L.stats.population); assert.equal(L.meta.chord.length, p.chord.length);
    for (const k of SPEC.constraints) near(c.metrics[k.metric] ?? m[k.metric], m[k.metric], `${hz} ${k.metric}`);
    assert.equal(SPEC.constraints.every((k) => satisfies(m[k.metric], k)), c.feasible, `${hz}: ${JSON.stringify(m)}`);
    assert.equal(c.dominant, L.meta.chord.map((v) => v.dominant).join(' + '), 'the pattern is every voice\'s mode');
  }
  assert.deepEqual([...sizes].sort(), [2, 3], 'both sizes are tried');
});

test('a chord search is deterministic for a seed, holds its budget, and leaves the plain search as it was', () => {
  const spec = { ...SPEC, budget: 4 }, a = JSON.stringify(search(spec));
  assert.equal(a, JSON.stringify(search(spec)));
  assert.notEqual(JSON.stringify(search({ ...spec, seed: 5 }).candidates), JSON.stringify(JSON.parse(a).candidates));
  const pairs = search({ ...spec, vary: { chord: [2] } }); assert.ok([...pairs.candidates, ...pairs.nearMisses].every((c) => c.profile.chord.length === 2));
  // the refinement moves one voice at a time and stays in the range it was given, two voices never closer than 1 %
  const tried = []; search({ base: { preset: 'town' }, vary: { chord: [2], frequency: [300, 345] }, constraints: [{ metric: 'buildings', op: '>', value: 0 }], budget: 7, seed: 2 }, (_n, _b, r) => tried.push(r.profile.chord));
  assert.equal(tried.length, 7); assert.equal(new Set(tried.map(String)).size, 7, 'nothing built twice');
  for (const [a2, b2] of tried) assert.ok(a2 >= 300 && b2 <= 345 && b2 - a2 >= 0.01 * a2, `${a2} + ${b2} Hz`);
  // physics alone answers without building a city
  let built = 0; const phys = search({ base: { preset: 'town' }, vary: { chord: [3] }, constraints: [{ metric: 'sharpness', op: '>', value: 0.95 }], top: 5 }, () => built++);
  assert.equal(built, 0); assert.equal(phys.candidates.length, 5); for (const c of phys.candidates) assert.ok(metricsOf(c.profile, ['sharpness']).sharpness > 0.95);
  // off: chord false is the plain search
  const plain = { base: { preset: 'town' }, constraints: [{ metric: 'buildings', op: '>', value: 0 }], budget: 2 };
  assert.equal(JSON.stringify(search({ ...plain, vary: { frequency: true, chord: false } })), JSON.stringify(search({ ...plain, vary: { frequency: true } })));
  assert.ok(search(plain).candidates.every((c) => !('chord' in c.profile)));
});

test('a chord search refuses what a chord does not have', () => {
  const s = (vary, constraints = [{ metric: 'buildings', op: '>', value: 0 }], more = {}) => () => search({ base: { preset: 'town' }, vary, constraints, budget: 1, ...more });
  assert.throws(s({ chord: true }, [{ metric: 'radialBoulevards', op: '=', value: 12 }]), /"radialBoulevards".*single frequency/);
  assert.throws(s({ chord: true }, undefined, { objective: { metric: 'nodalCircles', dir: 'max' } }), /"nodalCircles".*single frequency/);
  for (const bad of [[4], [], [1], 'yes', 7, [2, 'x']]) assert.throws(s({ chord: bad }), /vary\.chord is true, or a list of 2 and 3/, JSON.stringify(bad));
  assert.throws(s({ chord: true, frequency: [300, 300.5] }), /distinct/, 'no two voices fit the range');
});
