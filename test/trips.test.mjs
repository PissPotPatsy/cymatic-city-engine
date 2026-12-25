// All trips (Phase 9c): the rates of the 2022 NHTS by purpose, conserved at every origin, by hour, with the commute
// left exactly as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityOf } from '../src/query.js';
import { people, TRAFFIC } from '../src/people.js';
import { TRIPS } from '../src/traffic.js';
import { dijkstra } from '../src/infrastructure.js';
import { flows } from '../src/simulation.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, expected ${b}`);
const cache = new Map();
const city = (o) => { const k = JSON.stringify(o); if (!cache.has(k)) cache.set(k, cityOf(o)); return cache.get(k); };
const TOWN = { frequency: 432, preset: 'town' }, CITY = { frequency: 432 };
const plain = (x) => JSON.stringify({ ...x, timingMs: 0 }, (k, v) => (ArrayBuffer.isView(v) ? [...v] : v));
// table 4-5 of the 2022 Summary of Travel Trends, typed here from the report
const NHTS = { shopping: 0.80, school: 0.26, social: 0.67, other: 0.13 };

test('with only the commute, the numbers are the plain commute\'s, to the byte', () => {
  for (const o of [TOWN, CITY]) { const c = city(o); assert.equal(plain(people(c.layout, c.infra, { trips: 'commute' })), plain(c.people)); }
  assert.throws(() => people(city(TOWN).layout, city(TOWN).infra, { trips: 'some' }), /traffic\.trips/);
});

test('trips conserve per origin: residents of its streets × the published rate, for every purpose', () => {
  for (const o of [TOWN, CITY]) {
    const c = city(o), P = people(c.layout, c.infra, { trips: 'all' }), A = P.allTrips;
    // the residents each sampled origin stands for, found again from the networks
    const { src } = dijkstra(c.infra.graph, P.sample.origins), residents = new Float64Array(P.sample.origins.length);
    for (const l of c.infra.laterals) if (src[l.node] >= 0) residents[src[l.node]] += l.residents;
    assert.deepEqual(Object.keys(A.byPurpose), ['commute', 'shopping', 'school', 'social', 'other']);
    for (const [k, rate] of Object.entries(NHTS)) residents.forEach((r, i) => close(A.assigned[k][i], r * rate, 1e-6 * r, `${k} from origin ${i}`));
    A.assigned.commute.forEach((t, i) => close(t, P.sample.commuters[i], 1e-6 * t, `commute from origin ${i}`));
    // the day adds up: by purpose, by hour, by resident
    const sum = Object.values(A.byPurpose).reduce((s, p) => s + p.perDay, 0); close(sum, A.perDay, 1e-6 * sum);
    close(Object.values(A.byHour).reduce((s, h) => s + h.reduce((a, b) => a + b, 0), 0), A.perDay, 1e-6 * sum, 'the hours');
    close((A.perDay - A.byPurpose.commute.perDay) / P.stats.residents, 1.86, 1e-3, 'other trips a resident (the count of residents is rounded)');
    for (const p of Object.values(A.byPurpose)) close(p.modeShare.walk + p.modeShare.metro + p.modeShare.car, 1, 1e-9);
    assert.equal(P.checks.find((x) => x.id === 'trips').status, 'pass');
    // the commute beside them is the commute alone (these streets do not congest)
    close(P.stats.meanTripKm, c.people.stats.meanTripKm, 1e-3); close(P.stats.modeShare.car, c.people.stats.modeShare.car, 1e-3);
  }
});

test('the peak hour is the busiest for cars, and its cars are on the streets', () => {
  const c = city(CITY), P = people(c.layout, c.infra, { trips: 'all' }), A = P.allTrips, G = c.infra.graph;
  assert.equal(A.peakHour, A.vehiclesByHour.indexOf(Math.max(...A.vehiclesByHour))); close(P.stats.peakVehicles, A.vehiclesByHour[A.peakHour], 0.51);
  // by hand: at 7:00 the commute sends the quarter it always did, and school 22.93 % of its day
  close(A.byHour.commute[7], TRAFFIC.peakShare * P.stats.commuters, 1, 'commute at 7:00'); close(A.byHour.school[7], (22.93 / 99.98) * 0.26 * P.stats.residents, 5, 'school at 7:00');
  close(A.byPurpose.commute.perDay / P.stats.commuters, (0.25 * TRIPS.commute.hours.reduce((s, x) => s + x, 0)) / 13.72, 1e-4, 'there and back, nearly');
  // vehicle-kilometres in that hour are the cars times their routes: more than the commute's alone
  let vkt = 0; G.edges.forEach((e, i) => { vkt += P.traffic.edgeFlow[i] * e.len / 1000; });
  close(vkt, P.stats.vkt, 1e-6 * vkt); assert.ok(P.stats.vkt > 1.4 * c.people.stats.vkt && P.stats.maxVC > c.people.stats.maxVC, `${P.stats.vkt} against ${c.people.stats.vkt}`);
  // shorter errands: shopping trips decay by the survey's ratio of median lengths and come out shorter than the commute
  close(A.byPurpose.shopping.decayKm, (5 * 5.67) / 12.14, 1e-9); assert.ok(A.byPurpose.shopping.meanKm < A.byPurpose.commute.meanKm);
  // the metro carries every purpose, one way for the flow model and both ways a day
  const M = A.byPurpose, riders = P.stats.modeShare.metro * P.stats.commuters + 0.5 * ['shopping', 'school', 'social', 'other'].reduce((s, k) => s + M[k].perDay * M[k].modeShare.metro, 0);
  close(P.stats.metroTrips, riders, 1e-3 * riders); close(flows(c.layout, c.infra, 8, { metroTrips: P.stats.metroTrips }).transit.dailyTrips, riders, 1e-3 * riders);
});

test('all three together: conserved, checked, repeatable, and the empty city keeps its shape', () => {
  const c = city(TOWN), o = { trips: 'all', signals: true, parking: true }, P = people(c.layout, c.infra, o);
  assert.equal(plain(P), plain(people(c.layout, c.infra, o)));
  const v = cityOf({ ...TOWN, traffic: o }); assert.equal(plain(v.people), plain(P), 'the profile says the same as the options');
  for (const x of P.checks) for (const k of ['id', 'label', 'value', 'status', 'basis']) assert.ok(x[k], `${x.id}.${k}`);
  for (const k of Object.keys(NHTS)) P.allTrips.due[k].forEach((d, i) => close(P.allTrips.assigned[k][i], d, 1e-6 * d));
  const E = people(c.layout, { ...c.infra, laterals: [] }, o);
  for (const k of ['allTrips', 'signals', 'parking']) { assert.ok(k in E, k); for (const f of Object.keys(P[k])) assert.ok(f in E[k], `${k}.${f}`); }
  for (const k of Object.keys(P.stats)) assert.ok(k in E.stats, `stats.${k}`);
});
