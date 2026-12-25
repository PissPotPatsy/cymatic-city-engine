// Value feeds growth (Phase 9f): with growth.valueFeedback the densification order follows a blend of the wave's
// amplitude and the commute model's land value. Off, growth is what it was; on, the plan it ends as is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCity, toJSON } from '../src/cymatic-engine.js';
import { simulate, schedule, frameAt, cityAt, buildCity, addYear } from '../src/simulation.js';
import { people } from '../src/people.js';
import { resolveGrowth, blendValue } from '../src/traffic.js';

const TOWN = { frequency: 432, preset: 'town' }, CITY = { frequency: 432 };
const cache = new Map();
const plan = (o) => { const k = JSON.stringify(o); if (!cache.has(k)) cache.set(k, generateCity(o)); return cache.get(k); };
const on = (o, valueFeedback = true) => ({ ...o, growth: { valueFeedback } });
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const ranks = (a) => { const r = new Array(a.length); a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).forEach(([, i], k) => { r[i] = k; }); return r; };
const spearman = (x, y) => { const a = ranks(x), b = ranks(y), m = (x.length - 1) / 2; let n = 0, d = 0; a.forEach((v, i) => { n += (v - m) * (b[i] - m); d += (v - m) ** 2; }); return n / d; };

test('the key: true is a half, 0 and false are off, and only what is on reaches meta', () => {
  assert.deepEqual(resolveGrowth({ valueFeedback: true }), { valueFeedback: 0.5 }); assert.deepEqual(resolveGrowth({ valueFeedback: 0.3 }), { valueFeedback: 0.3 });
  for (const g of [null, undefined, {}, { valueFeedback: false }, { valueFeedback: 0 }]) assert.equal(resolveGrowth(g), null);
  for (const [growth, says] of [[true, /growth must be an object/], [{ rate: 1 }, /growth: unknown key "rate"/], [{ valueFeedback: 'yes' }, /growth\.valueFeedback/], [{ valueFeedback: 1.5 }, /growth\.valueFeedback/], [{ valueFeedback: NaN }, /growth\.valueFeedback/]]) assert.throws(() => generateCity({ ...TOWN, growth }), says);
  const plain = plan(TOWN); assert.equal(toJSON(generateCity({ ...TOWN, growth: { valueFeedback: false } })), toJSON(plain));
  const { growth, ...rest } = plan(on(TOWN)).meta; assert.deepEqual(growth, { valueFeedback: 0.5 }); assert.deepEqual(rest, plain.meta);
  assert.deepEqual(plan(on(TOWN)).buildings, plain.buildings, 'the plan itself is the same plan');
});

test('the blend, by hand: land value takes the amplitudes in its own order, then the two are mixed', () => {
  // the best lot by value takes the highest amplitude, 0.8, and so on down; half and half
  assert.deepEqual(blendValue([0.2, 0.8, 0.4], [1, 0.1, 0.5], 0.5).map((x) => +x.toFixed(9)), [0.5, 0.5, 0.4]);
  assert.deepEqual(blendValue([0.2, 0.8, 0.4], [1, 0.1, 0.5], 1), [0.8, 0.2, 0.4]);
  assert.deepEqual(blendValue([0.2, 0.8, 0.4], [1, 0.1, 0.5], 0), [0.2, 0.8, 0.4]);
  assert.deepEqual(blendValue([0.2, 0.8, 0.4], [0.3, 0.9, 0.6], 1), [0.2, 0.8, 0.4], 'where value agrees with the wave nothing changes');
});

test('growth changes only when on, and where value agrees with the wave it does not change at all', () => {
  const L = plan(TOWN), V = plan(on(TOWN)), a = schedule(L, { years: 100 }), b = schedule(V, { years: 100 });
  assert.ok(!('feedback' in a)); assert.ok(b.feedback); assert.notDeepEqual(a.history.map((h) => h.built), b.history.map((h) => h.built));
  const same = schedule(V, { years: 100, landValue: L.buildings.map((x) => x.amp) });
  assert.deepEqual(same.history, a.history, 'land value in the amplitude\'s own order is the amplitude');
  // the pace is the city's: as many buildings by any year as before, and no year out of range
  const sorted = (s) => s.history.map((h) => h.built).sort((x, y) => x - y); assert.deepEqual(sorted(b), sorted(a));
  for (const h of b.history) { h.generations.forEach((g, i) => { assert.ok(g.year >= h.built && g.year <= 100); if (i) assert.ok(g.year > h.generations[i - 1].year && g.floors >= h.generations[i - 1].floors); }); }
});

test('the plan at the horizon is unchanged: the same buildings, heights, streets and networks', () => {
  for (const o of [TOWN, { chord: [432, 540], preset: 'town' }, { frequency: 432, preset: 'alien', plate: 'sphere' }]) {
    const a = cityAt(plan(o), { year: 80, horizon: 80 }), b = cityAt(plan(on(o)), { year: 80, horizon: 80 });
    const strip = (f) => f.layout.buildings.map(({ built, rebuilt, ...x }) => x);
    assert.deepEqual(strip(b), strip(a), JSON.stringify(o)); assert.deepEqual(b.stats, a.stats); assert.deepEqual(b.infra.stats, a.infra.stats);
    assert.deepEqual(b.layout.roads.map((r) => [r.a, r.b, r.kind]), a.layout.roads.map((r) => [r.a, r.b, r.kind]));
    if (o.chord) { const S = schedule(plan(on(o)), { years: 80 }), last = [0, 1].map((e) => plan(o).buildings.map((x, i) => [x, i]).filter(([x]) => (x.era ?? 0) === e).map(([, i]) => S.history[i].built)); assert.ok(Math.max(...last[0]) <= Math.min(...last[1]), 'the voices still settle in turn'); }
  }
});

test('the densest districts move towards the most accessible', () => {
  const L = plan(CITY), V = plan(on(CITY)), P = people(L, L.infra ??= cityAt(L, { year: 100 }).infra), node = new Int32Array(L.buildings.length).fill(-1);
  for (const l of L.infra.laterals) node[l.building] = l.node;
  const access = L.buildings.map((_, i) => P.access[node[i]]), D = Math.max(...L.buildings.map((b) => b.district)) + 1;
  V.infra = L.infra;
  const a = schedule(L, { years: 100 }), b = schedule(V, { years: 100, landValue: P.landValue });
  const look = (s, year) => { // how built up each district is against its plan, and the access a floor stands at
    const floor = new Array(D).fill(0), full = new Array(D).fill(0), acc = new Array(D).fill(0), n = new Array(D).fill(0); let f = 0, fa = 0;
    s.history.forEach((h) => { const x = L.buildings[h.building], area = x.w * x.d, g = h.generations.filter((y) => y.year <= year).at(-1); full[x.district] += area * x.floors; acc[x.district] += access[h.building]; n[x.district]++; if (g) { floor[x.district] += area * g.floors; f += area * g.floors; fa += area * g.floors * access[h.building]; } });
    const real = n.map((v, i) => i).filter((i) => n[i] > 0); // district ids may skip a number
    return { rho: spearman(real.map((i) => floor[i] / full[i]), real.map((i) => acc[i] / n[i])), access: fa / f };
  };
  for (const year of [50, 75, 90]) {
    const x = look(a, year), y = look(b, year);
    assert.ok(y.access > x.access, `year ${year}: floors stand at access ${y.access.toFixed(3)}, ${x.access.toFixed(3)} without`);
    assert.ok(y.rho >= x.rho, `year ${year}: rank correlation of district build-up and access ${y.rho.toFixed(2)}, ${x.rho.toFixed(2)} without`);
  }
  assert.ok(look(b, 75).rho > look(a, 75).rho, 'and strictly so at three quarters of the way');
  assert.ok(Math.abs(look(a, 100).access - look(b, 100).access) < 1e-12, 'and end in the same place');
});

test('years, simulations and profiles agree, and the frame says what the feedback did', () => {
  const V = plan(on(TOWN)), sim = simulate(V, { years: 100, keyframes: 4 }), at = cityAt(V, { year: 50, horizon: 100 });
  assert.equal(toJSON(sim.keyframes[1].layout), toJSON(at.layout)); assert.equal(toJSON(buildCity({ ...on(TOWN), year: 50 })), toJSON(at.layout));
  assert.deepEqual(frameAt(V, schedule(V, { years: 100 }), 50).stats, at.stats);
  const k = addYear(sim, V, 33); assert.equal(toJSON(sim.keyframes[k].layout), toJSON(cityAt(V, { year: 33 }).layout));
  assert.deepEqual(at.layout.meta.growth, { valueFeedback: 0.5 });
  const c = at.layout.checks.find((x) => x.id === 'value-growth'); assert.ok(c && ['pass', 'warn'].includes(c.status) && c.label && c.value && c.basis);
  assert.ok(!cityAt(plan(TOWN), { year: 50 }).layout.checks.some((x) => x.id === 'value-growth')); assert.ok(mean(sim.landValue) > 0); assert.ok(!('landValue' in simulate(plan(TOWN), { keyframes: 2 })));
});
