// Signals, parking, trips and value growth through the query layer, the plain-English questions and the command line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityOf, query, ask, metricsOf, ASK_TRAFFIC_EXAMPLES } from '../src/query.js';
import { parseArgs, run } from '../bin/cymatic.mjs';

const TOWN = { frequency: 432, preset: 'town' }, all = { signals: true, parking: true, trips: 'all' };
const on = cityOf({ ...TOWN, traffic: all }), off = cityOf(TOWN);
const cli = (...args) => { const lines = []; const code = run(args, { log: (s) => lines.push(s) }); return { code, out: lines.join('\n') }; };

test('collections, fields and metrics read the traffic results, and are empty or null without them', () => {
  const S = on.people.stats, s = query(on, { from: 'signals' }); assert.equal(s.total, S.signals.count); assert.ok(s.computed.includes('people'));
  assert.equal(query(on, { from: 'parking', aggregate: { n: 'sum:spaces' } }).rows[0].n, S.parking.spaces);
  assert.equal(query(on, { from: 'buildings', aggregate: { n: 'sum:spaces' } }).rows[0].n, S.parking.spaces);
  assert.ok(query(on, { from: 'streets', where: [{ field: 'delay', op: '>', value: 0 }] }).count > 0);
  for (const from of ['signals', 'parking']) assert.equal(query(off, { from }).total, 0);
  assert.equal(query(off, { from: 'streets', where: [{ field: 'delay', op: '=', value: null }] }).count, off.infra.graph.edges.length);
  const names = ['signals', 'signalDelaySec', 'parkingFull', 'parkingSearchMin', 'tripsPerDay'];
  assert.deepEqual(metricsOf(TOWN, names, { city: on }), { signals: S.signals.count, signalDelaySec: S.signals.meanDelaySec, parkingFull: S.parking.occupancy, parkingSearchMin: S.parking.meanSearchMin, tripsPerDay: S.trips.perDay });
  assert.deepEqual(metricsOf(TOWN, names, { city: off }), Object.fromEntries(names.map((n) => [n, null])));
});

test('the questions are answered, and a city without the key says which key', () => {
  for (const q of ASK_TRAFFIC_EXAMPLES) { const r = ask(on, q); assert.ok(r.understood && r.rows.length && !/undefined|NaN/.test(r.answer), `${q} → ${r.answer}`); assert.match(ask(off, q).answer, /"traffic"/, q); }
  assert.match(ask(on, 'How many signals are there?').answer, new RegExp(`^${on.people.stats.signals.count} signal`));
  const j = [...on.people.signals.junctions].sort((a, b) => b.delay - a.delay)[0]; assert.match(ask(on, 'what is the slowest signal').answer, new RegExp(`street node ${j.node}\\)`));
});

test('the command line turns them on', () => {
  assert.deepEqual(parseArgs(['-f', '432', '--signals', '--parking', '--trips', 'all']).profile, { frequency: 432, traffic: all });
  assert.deepEqual(parseArgs(['{"frequency":432,"traffic":{"parking":{"supply":2}}}', '--signals']).profile.traffic, { parking: { supply: 2 }, signals: true });
  assert.deepEqual(parseArgs(['-f', '432', '--value-growth']).profile.growth, { valueFeedback: true });
  assert.deepEqual(parseArgs(['{"frequency":432,"growth":{"valueFeedback":0.2}}', '--value-growth']).profile.growth, { valueFeedback: 0.2 });
  const { code, out } = cli('-f', '432', '--preset', 'town', '--signals', '--parking', '--trips', 'all'); assert.equal(code, 0);
  for (const k of [/^trips perDay/m, /^signals count/m, /^parking spaces/m, /^people checks/m]) assert.match(out, k);
  assert.match(cli('checks', '-f', '432', '--preset', 'town', '--signals').out, /signal-delay = /);
  assert.ok(!/signals|people checks/.test(cli('-f', '432', '--preset', 'town', '--people').out), 'the plain commute prints as before');
  assert.throws(() => cli('-f', '432', '--preset', 'town', '--trips', 'some'), /traffic\.trips/);
});
