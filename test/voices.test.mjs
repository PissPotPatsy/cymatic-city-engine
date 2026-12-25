// More voices (Phase 9g): chords of four to six. Every voice lays streets on its own sand lines or a check says it
// is silent; eras run in voice order; the networks hold; and a chord of up to three voices says nothing new.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCity, toJSON, fieldPreview, checksFor, MAX_VOICES, VOICE_BAND } from '../src/cymatic-engine.js';
import { simulate, cityAt } from '../src/simulation.js';
import { toGeoJSON, toGLB, EXPORT_COLORS } from '../src/export.js';
import { cityOf, metricsOf, query } from '../src/query.js';
import { run } from '../bin/cymatic.mjs';

const SIX = [300, 360, 432, 520, 624, 750];
const cache = new Map();
const city = (o) => { const k = JSON.stringify(o); if (!cache.has(k)) cache.set(k, cityOf(o)); return cache.get(k); };
const len = (r) => Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1], r.b[2] - r.a[2]);
const mid = (r) => [0, 1, 2].map((i) => (r.a[i] + r.b[i]) / 2);
const kmOf = (L, n) => Array.from({ length: n }, (_, e) => L.roads.filter((r) => r.era === e).reduce((s, r) => s + len(r), 0) / 1000);
const voiceCheck = (L) => L.checks.find((c) => c.id === 'voice-streets');

test('a chord takes one to six voices, all distinct', () => {
  assert.equal(MAX_VOICES, 6);
  assert.throws(() => generateCity({ preset: 'town', chord: [...SIX, 900] }), /1 to 6/);
  assert.throws(() => generateCity({ preset: 'town', chord: [] }), /1 to 6/);
  assert.throws(() => generateCity({ preset: 'town', chord: [300, 360, 432, 520, 624, 302] }), /Voices 1 and 6 .*within 1 %/);
});

test('four, five and six voices: every voice lays streets in its own territory, on its own sand lines', () => {
  const cases = [];
  for (const n of [4, 5, 6]) cases.push({ preset: 'town', chord: SIX.slice(0, n) });
  cases.push({ preset: 'city', chord: SIX }, { preset: 'town', plate: 'square', chord: SIX }, { preset: 'town', plate: 'sphere', chord: [150, 200, 250, 300, 350, 400] },
    { preset: 'megastructure', chord: SIX }, { preset: 'alien', chord: SIX.slice(0, 4) });
  for (const p of cases) {
    const L = city(p).layout, F = fieldPreview(p), n = p.chord.length, name = JSON.stringify(p);
    const km = kmOf(L, n);
    assert.ok(km.every((x) => x > 0.1), `${name}: ${km.map((x) => x.toFixed(2))} km`);
    // what the city says about itself is what its streets say
    L.stats.voiceStreetKm.forEach((x, e) => assert.ok(Math.abs(x - km[e]) < 1e-9, `${name}: voice ${e + 1}`));
    assert.equal(voiceCheck(L).status, 'pass', name);
    assert.match(voiceCheck(L).value, new RegExp(`^${n} of ${n}`));
    assert.equal(L.stats.eras.length, n);
    assert.ok(L.stats.eras.every((x) => x > 0), `${name}: buildings per voice ${L.stats.eras}`);
    for (const r of L.roads) {
      const [u, v] = F.toNorm(mid(r)), w = F.voices.map((vc) => vc.env(u, v));
      if (r.kind === 'boulevard') assert.ok(Math.abs(F.voices[r.era].S(u, v)) < 0.06, `${name}: a boulevard off voice ${r.era + 1}'s sand lines`);
      if (r.kind !== 'wall') assert.ok(w[r.era] >= (1 - VOICE_BAND) * Math.max(...w) - 1e-9, `${name}: a street outside voice ${r.era + 1}'s territory`);
    }
  }
});

test('a voice too faint to lay a street is named, never dropped quietly', () => {
  const p = { preset: 'town', chord: [300, 360, 432, { hz: 520, weight: 0.01 }] };
  const L = city(p).layout;
  assert.equal(kmOf(L, 4)[3], 0, 'the premise: the faint voice lays nothing');
  const c = voiceCheck(L);
  assert.equal(c.status, 'warn');
  assert.match(c.value, /^3 of 4/); assert.match(c.value, /voice 4 \(520 Hz\) is silent/);
  assert.equal(L.meta.chord.length, 4, 'and it stays in the profile');
  // the check is recomputed from the stats wherever checks are recomputed, year frames included
  assert.deepEqual(checksFor(L.meta, L.stats).find((x) => x.id === 'voice-streets'), c);
});

test('one to three voices carry nothing new', () => {
  for (const p of [{ preset: 'town', frequency: 300 }, { preset: 'town', chord: [300, 450] }, { preset: 'town', chord: [300, 375, 450] }]) {
    const L = city(p).layout;
    assert.equal(voiceCheck(L), undefined); assert.ok(!('voiceStreetKm' in L.stats));
  }
});

test('the plan and the networks hold with four to six voices', () => {
  for (const p of [{ preset: 'city', chord: SIX.slice(0, 4) }, { preset: 'city', chord: SIX.slice(0, 5) }, { preset: 'city', chord: SIX }, { preset: 'town', chord: SIX }, { preset: 'megastructure', chord: SIX }, { preset: 'town', plate: 'square', chord: SIX }]) {
    const c = city(p);
    for (const k of [...c.layout.checks, ...c.infra.checks]) assert.notEqual(k.status, 'fail', `${JSON.stringify(p)}: ${k.id} ${k.value}`);
    assert.equal(c.infra.laterals.length, c.layout.buildings.length);
    assert.ok(c.infra.graph.edges.every((e) => e.era != null || e.kind === 'service' || e.kind === 'corridor'), 'every street keeps the voice that laid it');
  }
});

test('eras run in voice order: each voice breaks ground after the one before it has settled', () => {
  const p = { preset: 'town', chord: SIX }, L = city(p).layout, sim = simulate(L, { years: 100, keyframes: 4 });
  assert.deepEqual(sim.eraStarts.map((x) => x.era), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(sim.eraStarts.map((x) => x.hz), SIX);
  for (let e = 1; e < 6; e++) {
    const last = Math.max(...sim.history.filter((h) => L.buildings[h.building].era < e).map((h) => h.built));
    assert.ok(sim.eraStarts[e].year >= last - 1e-9, `voice ${e + 1} at ${sim.eraStarts[e].year}, the older voices finish at ${last}`);
  }
  const notes = sim.events.map((e) => e.note).join(' ');
  for (let e = 1; e < 6; e++) assert.match(notes, new RegExp(`voice ${e + 1} \\(${SIX[e]} Hz\\) breaks ground`));
  for (const k of sim.keyframes) {
    for (const r of k.layout.roads) assert.ok(r.era === 0 || sim.eraStarts[r.era].year <= k.year + 1e-9, `year ${k.year}: a street credited to voice ${r.era + 1} before it breaks ground`);
    for (const c of k.infra.checks) assert.notEqual(c.status, 'fail', `year ${k.year}: ${c.id} ${c.value}`);
  }
  assert.equal(JSON.stringify(cityAt(L, { year: 50, horizon: 100 }).layout.roads), JSON.stringify(sim.keyframes[1].layout.roads));
});

test('a voice near the plate\'s lowest mode, with hardly a sand line of its own, is built and not waited for', { timeout: 120000 }, () => {
  // its envelope radius came to thousands of plates and the search along it ran for ever (1.7.9, any chord with such a voice)
  const t = process.cpuUsage(), L = generateCity({ preset: 'town', chord: [300, 46.1, 450, 600] });
  assert.ok(process.cpuUsage(t).user / 1e6 < 60, 'seconds, not hours');
  assert.equal(L.meta.chord.length, 4); assert.ok(L.stats.eras[1] > 0, 'it has lots of its own'); assert.ok(voiceCheck(L));
});

test('six voices are deterministic, and the exports tell them apart', () => {
  const p = { preset: 'town', chord: SIX.map((hz, i) => ({ hz, weight: 1 - 0.05 * i })) };
  const a = toJSON(generateCity(p)), b = toJSON(generateCity(p));
  assert.equal(a, b);
  const L = JSON.parse(a);
  const G = JSON.parse(toGeoJSON(L, { origin: [45, 7] }));
  assert.deepEqual(G.cymatic.chord, p.chord);
  assert.deepEqual([...new Set(G.features.filter((f) => f.properties.kind === 'road').map((f) => f.properties.era))].sort(), [0, 1, 2, 3, 4, 5]);
  assert.ok(new Set(EXPORT_COLORS.era).size === EXPORT_COLORS.era.length && EXPORT_COLORS.era.length >= 6, 'a colour for every voice');
  const text = Buffer.from(toGLB(L, { paint: 'era' })).toString('latin1');
  for (let e = 0; e < 6; e++) assert.ok(text.includes(`era:${e}`), `glTF material of voice ${e + 1}`);
});

test('metrics and queries read a chord as a chord', () => {
  const p = { preset: 'town', chord: [300, 375, 450, 560] }, L = city(p).layout;
  const m = metricsOf(p, ['frequency', 'sharpness', 'nodalDiameters', 'population']);
  assert.equal(m.frequency, 300, 'named for its first voice');
  assert.ok(Math.abs(m.sharpness - L.meta.sharpness) < 1e-12, 'the weighted mean of the voices, as the city reports');
  assert.equal(m.nodalDiameters, L.meta.modes[0].m); assert.equal(m.population, L.stats.population);
  const g = query(city(p), { from: 'buildings', groupBy: 'era', orderBy: [{ field: 'era', dir: 'asc' }] });
  assert.deepEqual(g.rows.map((r) => r.count), L.stats.eras);
});

test('the command line takes six voices, with weights', () => {
  const lines = []; run(['summary', '--chord', '300,360:0.9,432,520,624,750', '--preset', 'town', '--json'], { log: (s) => lines.push(s) });
  assert.deepEqual(JSON.parse(lines[0]).input.chord, SIX);
  assert.throws(() => run(['summary', '--chord', '300,360,432,520,624,750,800', '--preset', 'town'], { log: () => {} }), /1 to 6/);
});
