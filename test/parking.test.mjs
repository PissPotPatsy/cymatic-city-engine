// Parking (Phase 9e): spaces counted per lot and zone from floor area, the search a short supply costs, and the cars
// it moves to walking and the metro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityOf } from '../src/query.js';
import { people, TRAFFIC } from '../src/people.js';
import { PARKING, lotSpaces, searchMinutes, extraSearch, modeSplit } from '../src/traffic.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, expected ${b}`);
const cache = new Map();
const city = (o) => { const k = JSON.stringify(o); if (!cache.has(k)) cache.set(k, cityOf(o)); return cache.get(k); };
const TOWN = { frequency: 432, preset: 'town' }, CITY = { frequency: 432 };

test('spaces by hand: ratios by zone on floor area and dwellings', () => {
  // 100 jobs fill 1,500 m² net, 2,142.86 m² gross, 23.065 thousand sq ft; 240 residents are 100 dwellings
  assert.deepEqual(lotSpaces('mixed', 0, 100), { reserved: 0, open: 32 }); // × 1.4 = 32.3
  assert.deepEqual(lotSpaces('core', 0, 100), { reserved: 0, open: 28 }); // × 1.2 = 27.7
  assert.deepEqual(lotSpaces('residential', 0, 100), { reserved: 0, open: 69 }); // × 3 = 69.2
  assert.deepEqual(lotSpaces('residential', 240, 0), { reserved: 110, open: 20 }); // 1.3 a dwelling, 0.2 of it for visitors
  assert.deepEqual(lotSpaces('core', 240, 0), { reserved: 58, open: 20 }); // 0.78 a dwelling
  assert.deepEqual(lotSpaces('mixed', 240, 100, 0.5), { reserved: 36, open: 26 }); // half of 71 and of 52.3
});

test("every lot has its zone's spaces, from its own floor area, and the zones add up", () => {
  for (const o of [TOWN, CITY]) {
    const c = city(o), P = people(c.layout, c.infra, { parking: true }), K = P.parking, B = c.layout.buildings;
    const volume = { block: 1, house: 1, tower: 1, terrace: 1, pod: 0.785, dome: 0.5, spire: 0.33 }, homes = { residential: 0.9, mixed: 0.5, core: 0.25, green: 0 };
    const jobs = { residential: 3, green: 3, mixed: 1.4, core: 1.2 }, home = { residential: 1.3, green: 1.3, mixed: 0.91, core: 0.78 }, by = {};
    const served = new Set(c.infra.laterals.map((l) => l.building));
    B.forEach((b, i) => {
      if (!served.has(i)) return;
      const gross = b.w * b.d * volume[b.shape] * b.floors, ksf = (gross * (1 - homes[b.zone]) * 10.7639104) / 1000, dwellings = (gross * 0.7 * homes[b.zone]) / 45 / 2.4;
      close(K.open[i], ksf * jobs[b.zone] + 0.2 * dwellings, 0.5 + 1e-6, `open spaces of lot ${i} (${b.zone})`);
      close(K.reserved[i], dwellings * (home[b.zone] - 0.2), 0.5 + 1e-6, `residents' spaces of lot ${i}`);
      const z = by[b.zone] ??= { lots: 0, open: 0, reserved: 0 }; z.lots++; z.open += K.open[i]; z.reserved += K.reserved[i];
    });
    assert.deepEqual(K.byZone, by);
    assert.equal(K.cells.reduce((s, x) => s + x.open, 0), P.stats.parking.spaces); assert.equal(K.cells.reduce((s, x) => s + x.lots, 0), served.size);
    // a cell is one walk wide
    B.forEach((b, i) => { if (K.cell[i] >= 0) assert.ok(Math.hypot(b.pos[0] - K.cells[K.cell[i]].pos[0], b.pos[2] - K.cells[K.cell[i]].pos[2]) < 2 * PARKING.poolM, 'near its cell'); });
  }
});

test('the search: 1.8 s a space over the share free, the measured average when a cell is full, more beyond', () => {
  close(searchMinutes(0.5), 0.06, 1e-12); close(searchMinutes(0.85), 0.2, 1e-9, '12 s at Shoup\'s target');
  assert.equal(searchMinutes(1), 8.1); assert.equal(searchMinutes(2), 16.2, 'wanted twice over, tried twice');
  assert.equal(extraSearch(0.85), 0); assert.equal(extraSearch(0.2), 0); close(extraSearch(0.9), 0.1, 1e-9);
  let last = 0; for (let r = 0; r < 3; r += 0.001) { const s = searchMinutes(r); assert.ok(s >= last - 1e-12); last = s; }
  // a pair 3 km apart without a metro: 10 minutes multiply the odds of walking by e^1.2; with one, the metro gains by the same rule
  const [w0, , c0] = modeSplit(TRAFFIC, 1.5, 12, Infinity, 0), [w1, m1, c1] = modeSplit(TRAFFIC, 1.5, 12, Infinity, 10);
  close((w1 / c1) / (w0 / c0), Math.exp(1.2), 1e-9); assert.equal(m1, 0); close(w1 + c1, 1, 1e-12);
  const a = modeSplit(TRAFFIC, 1.5, 12, 15, 0), b = modeSplit(TRAFFIC, 1.5, 12, 15, 10);
  close((b[1] / b[2]) / (a[1] / a[2]), Math.exp(1.2), 1e-9); close(b[0] / b[1], a[0] / a[1], 1e-9, 'walking and the metro gain alike'); close(b[0] + b[1] + b[2], 1, 1e-12);
  const e = modeSplit(TRAFFIC, 1.5, 12, 15, 1e-13); a.forEach((x, i) => close(e[i], x, 1e-12, 'no jump where the search begins'));
});

test('the car share falls where supply is short, and only there', () => {
  const c = city(CITY), plain = c.people, share = (supply) => people(c.layout, c.infra, { parking: { supply } });
  const ample = share(10), one = share(1), short = share(0.4);
  for (const k of ['walk', 'metro', 'car']) close(ample.stats.modeShare[k], plain.stats.modeShare[k], 1e-9, `ample ${k}`);
  assert.equal(ample.stats.parking.overCells, 0);
  assert.ok(one.stats.modeShare.car < plain.stats.modeShare.car - 0.01 && short.stats.modeShare.car < one.stats.modeShare.car - 0.05, `car ${plain.stats.modeShare.car} → ${one.stats.modeShare.car} → ${short.stats.modeShare.car}`);
  assert.ok(short.stats.modeShare.walk > plain.stats.modeShare.walk && short.stats.modeShare.metro > plain.stats.modeShare.metro, 'to walking and to the metro');
  assert.ok(short.stats.peakVehicles < one.stats.peakVehicles && short.stats.meanTripMin > one.stats.meanTripMin);
  let tight = 0;
  for (const x of one.parking.cells) {
    if (x.occupancy <= PARKING.freeOccupancy) { close(x.parked, x.wanted, 1e-6 * Math.max(1, x.wanted), 'nobody moves where there is room'); assert.equal(x.extraMin, 0); }
    else { tight++; assert.ok(x.parked < x.wanted, 'a tight cell loses cars'); }
    close(x.searchMin, searchMinutes(x.occupancy), 1e-12); close(x.parked, x.occupancy * Math.max(1, x.open), 1e-6);
  }
  assert.ok(tight > 0 && tight < one.parking.cells.length, `${tight} tight cells`);
  // the same cars on both sides: those that end their trip there at the busiest hour are the ones parked
  const s = one.stats.parking; close(s.parked, (one.stats.commuters * one.stats.modeShare.car * 0.772) / TRAFFIC.occupancy, 1e-4 * s.parked, 'parked at 11:00');
  assert.equal(s.hour, 11);
});

test('supply and search balance: worked on one destination', () => {
  const nodes = [[0, 0], [3000, 0]].map((p) => ({ pos: [p[0], 0, p[1]], deg: 1, elev: 0 }));
  const layout = { meta: { plate: 'circle', seed: 1 }, buildings: nodes.map((n) => ({ pos: n.pos, zone: 'mixed', amp: 0.5, w: 20, d: 20, h: 10, floors: 3 })) };
  const infra = { graph: { nodes, edges: [{ a: 0, b: 1, kind: 'boulevard', w: 30, len: 3000 }], adj: [[0], [0]] }, laterals: [{ building: 0, node: 0, residents: 4000, jobs: 0 }, { building: 1, node: 1, residents: 0, jobs: 2200 }], transit: { stations: [], tunnels: [] } };
  const P = people(layout, infra, { parking: true }), cell = P.parking.cells[P.parking.cell[1]];
  // 2,200 jobs: 507.4 thousand sq ft × 1.4 = 710 spaces, for 2,200 / 1.3 × 0.772 = 1,306 cars before anyone gives up
  assert.equal(cell.open, 710); assert.ok(cell.occupancy > 1 && cell.occupancy < 1306 / 710);
  const walk = 1 / (1 + Math.exp((3 - 1.2) / 0.3)), odds = (walk / (1 - walk)) * Math.exp(0.12 * (8.1 * cell.occupancy - 0.2));
  close(cell.occupancy * 710, (2200 / 1.3) * 0.772 * (1 / (1 + odds)), 0.01, 'cars parked = cars that still drive at that search');
  // no spaces at all: the model stays finite and the cars go
  const none = people(layout, infra, { parking: { supply: 0 } }); assert.ok(none.stats.modeShare.car < 0.2 && Number.isFinite(none.stats.meanTripMin));
});

test('off is off, twice is the same, and the check reports', () => {
  const c = city(TOWN), P = people(c.layout, c.infra, { parking: true }), Q = people(c.layout, c.infra, { parking: true });
  assert.ok(!('parking' in c.people) && !('parking' in c.people.stats));
  const plain = (x) => JSON.stringify({ ...x, timingMs: 0 }, (k, v) => (ArrayBuffer.isView(v) ? [...v] : v)); assert.equal(plain(P), plain(Q));
  const k = P.checks.find((x) => x.id === 'parking'); assert.ok(['pass', 'warn', 'fail'].includes(k.status) && k.value && k.basis && k.label);
  assert.equal(people(c.layout, c.infra, { parking: { supply: 0.1 } }).checks.find((x) => x.id === 'parking').status, 'fail', 'a tenth of the spaces is not enough');
});
