// Phase 9l: the levels of a city, from the skyline to the deeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cityOf, query, ask } from '../src/query.js';
import { layerRegistry } from '../src/layers.js';
import { LEVELS, cityLevels, layersAt, heightLayer } from '../src/levels.js';

const MAGIC = { ley: true, underworld: { catacombs: true, deeps: true } };
const PROFILES = [{ frequency: 432, preset: 'town', magic: MAGIC }, { frequency: 432 }, { frequency: 432, preset: 'megastructure' }, { frequency: 432, plate: 'sphere', preset: 'town' }, { frequency: 432, preset: 'town', terrain: 'relief' }, { frequency: 299, preset: 'town', gravity: 0.38 }];
const built = new Map(), city = (p) => { const k = JSON.stringify(p); if (!built.has(k)) built.set(k, cityOf(p)); return built.get(k); };
const all = (levels) => levels.flatMap((l) => l.layers.map((x) => ({ ...x, level: l.id })));

test('every record of a city is in exactly one layer, and every layer in one level', () => {
  const ids = LEVELS.flatMap((l) => l.layers.map((x) => x.id));
  assert.equal(new Set(ids).size, ids.length, 'layer ids are unique');
  assert.equal(new Set(LEVELS.map((l) => l.id)).size, LEVELS.length);
  for (const p of PROFILES) {
    const c = city(p), L = c.layout, I = c.infra, got = Object.fromEntries(all(cityLevels(L, I)).map((x) => [x.id, x.count]));
    const n = (id) => got[id] ?? 0;
    assert.equal(n('skyscrapers') + n('highrise') + n('midrise') + n('lowrise'), L.buildings.length, 'buildings');
    assert.equal(n('streets'), L.roads.length); assert.equal(n('trees'), L.trees.length);
    assert.equal(n('foundations'), L.buildings.length); assert.equal(n('service'), I.laterals.length);
    assert.equal(n('water'), I.water.mains.length); assert.equal(n('power'), I.power.feeders.length); assert.equal(n('transmission'), I.power.transmission.length);
    assert.equal(n('sewers'), I.sewer.pipes.length); assert.equal(n('manholes'), I.sewer.manholes.length); assert.equal(n('lifts'), I.sewer.liftStations.length);
    assert.equal(n('inlets'), I.sewer.liftStations.filter((s) => s.well?.inlet).length);
    assert.equal(n('utilidors'), I.utilidors.length); assert.equal(n('metro'), I.transit.tunnels.length); assert.equal(n('stations'), I.transit.stations.length);
    assert.equal(n('waterworks'), 1 + I.water.towers.length); assert.equal(n('powerworks'), I.power.plants.length + I.power.substations.length); assert.equal(n('sewageworks'), I.sewer.plants.length);
    assert.equal(n('nexuses'), I.ley ? L.meta.magic.ley.nexuses.length : 0); assert.equal(n('leylines'), I.ley?.lines.length ?? 0);
    assert.equal(n('galleries'), I.underworld?.catacombs?.galleries.length ?? 0); assert.equal(n('entrances'), I.underworld?.catacombs?.entrances.length ?? 0);
    assert.equal(n('deeproads'), I.underworld?.deeps?.roads.length ?? 0); assert.equal(n('shafts'), I.underworld?.deeps?.shafts.length ?? 0);
  }
});

test('the bands are the extremes of the elements, by the layer registry that the clearance rule uses', () => {
  const NAME = { sewer: 'sewers', water: 'water', power: 'power', transmission: 'transmission', utilidor: 'utilidors', lift: 'lifts', inlet: 'inlets', foundation: 'foundations', metro: 'metro', station: 'stations', catacomb: 'galleries', deep: 'deeproads', shaft: 'shafts' };
  for (const p of PROFILES) {
    const c = city(p), got = Object.fromEntries(all(cityLevels(c.layout, c.infra)).map((x) => [x.id, x]));
    let compared = 0;
    for (const l of layerRegistry(c.layout, c.infra)) {
      if (!l.elements.length) { assert.equal(got[NAME[l.name]], undefined, `${l.name} is empty, so it is not listed`); continue; }
      const tops = l.elements.flatMap((e) => e.top), bots = l.elements.flatMap((e) => e.bottom), g = got[NAME[l.name]];
      // utilities a tunnel carries are in the city but not the registry, so there the registry's band lies inside
      if (c.infra.utilidors.length && ['sewer', 'water', 'power', 'transmission'].includes(l.name)) {
        assert.ok(g.top >= -tops.reduce((m, x) => Math.min(m, x), Infinity) - 0.011 && g.bottom <= -bots.reduce((m, x) => Math.max(m, x), 0) + 0.011, `${l.name} within`); compared++; continue;
      }
      assert.ok(Math.abs(g.top + tops.reduce((m, x) => Math.min(m, x), Infinity)) < 0.011, `${JSON.stringify(p)} ${l.name}: top ${g.top}`);
      assert.ok(Math.abs(g.bottom + bots.reduce((m, x) => Math.max(m, x), 0)) < 0.011, `${JSON.stringify(p)} ${l.name}: bottom ${g.bottom} vs ${Math.max(...bots.slice(0, 1e5))}`);
      compared++;
    }
    assert.ok(compared >= 5);
    // an entrance reaches the lowest floor of the galleries it opens into (the registry has no entrances)
    const cat = c.infra.underworld?.catacombs;
    if (cat) { let low = 0; for (const e of cat.entrances) for (const g of cat.galleries) if (g.a === e.node || g.b === e.node) low = Math.max(low, g.floor); assert.ok(Math.abs(got.entrances.bottom + low) < 0.011, `entrances down to ${got.entrances.bottom}, floors to ${low}`); }
    const hs = c.layout.buildings.map((b) => b.h), tall = Object.values(got).reduce((m, x) => Math.max(m, x.top), 0);
    assert.ok(tall >= hs.reduce((m, x) => Math.max(m, x), 0) - 0.011);
  }
});

test('levels run from the sky down, list only what the city has, and cover their layers', () => {
  const c = city(PROFILES[0]), lv = cityLevels(c.layout, c.infra), order = LEVELS.map((l) => l.id);
  assert.deepEqual(lv.map((l) => l.id), order.filter((id) => lv.some((l) => l.id === id)));
  for (const l of lv) {
    assert.ok(l.layers.length > 0 && l.layers.every((x) => x.count > 0));
    assert.equal(l.top, Math.max(...l.layers.map((x) => x.top))); assert.equal(l.bottom, Math.min(...l.layers.map((x) => x.bottom)));
    assert.equal(l.count, l.layers.reduce((s, x) => s + x.count, 0));
  }
  assert.ok(lv.some((l) => l.id === 'catacombs') && lv.some((l) => l.id === 'deeps') && !lv.some((l) => l.id === 'metro'), 'a town has no metro');
  const plan = cityLevels(c.layout); // a plan with no networks: only what stands on it
  assert.ok(plan.every((l) => ['sky', 'rooftops', 'street', 'foundations'].includes(l.id)));
});

test('buildings fall in a layer by height, at the edges too', () => {
  assert.deepEqual([1, 11.99, 12, 34.99, 35, 149.99, 150, 900].map(heightLayer), ['lowrise', 'lowrise', 'midrise', 'midrise', 'highrise', 'highrise', 'skyscrapers', 'skyscrapers']);
});

test('what lies at a depth: every layer whose band holds it, and no other', () => {
  const c = city(PROFILES[0]), lv = cityLevels(c.layout, c.infra);
  for (const d of [-20, 0, 1, 2.2, 5, 10, 20, 24, 100]) {
    const want = all(lv).filter((x) => -d <= x.top && -d >= x.bottom).map((x) => x.id);
    assert.deepEqual(layersAt(lv, d).map((x) => x.id), want, `${d} m down`);
  }
  assert.equal(layersAt(lv, 500).length, 0);
});

test('levels in queries and in English', () => {
  const c = city(PROFILES[0]), lv = cityLevels(c.layout, c.infra);
  const q = query(c, { from: 'levels', limit: 100 });
  assert.equal(q.rows.length, all(lv).length);
  assert.deepEqual(q.rows.map((r) => r.layer), all(lv).map((x) => x.id));
  const under = query(c, { from: 'levels', where: [{ field: 'bottom', op: '<', value: -10 }] });
  assert.deepEqual(under.rows.map((r) => r.layer), all(lv).filter((x) => x.bottom < -10).map((x) => x.id));
  const a = ask(c, 'What levels does the city have?');
  assert.match(a.answer, new RegExp(`${lv.length} levels`)); assert.match(a.answer, /Deeps/);
  const b = ask(c, 'What is 20 m under the street?');
  for (const x of layersAt(lv, 20)) assert.ok(b.answer.toLowerCase().includes(x.label.toLowerCase()), `${x.label} in: ${b.answer}`);
  assert.match(ask(c, 'What is 500 m under the street?').answer, /nothing/i);
});

test('reading the levels changes nothing in the city', () => {
  const c = city(PROFILES[0]), before = JSON.stringify([c.layout.buildings, c.infra.sewer.pipes, c.layout.meta]);
  cityLevels(c.layout, c.infra); assert.equal(JSON.stringify([c.layout.buildings, c.infra.sewer.pipes, c.layout.meta]), before);
});
