// 1.8.1: on a slope, things under the plan are compared by their real heights, and the city is laid so that they clear;
// sewers go round deep water. `clearance-by-height.mjs` is the independent check: it shares no code with src/layers.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundOf } from '../src/cymatic-engine.js';
import { buildCity } from '../src/simulation.js';
import { buildInfrastructure, SEWER } from '../src/infrastructure.js';
import { layerRegistry, layerClearance, crownNeeds, LAYER_RULES } from '../src/layers.js';
import { RIVERS } from '../src/hydrology.js';
import { deepLayers } from '../src/underworld.js';
import { survey } from './clearance-by-height.mjs';

const cache = new Map();
const built = (p) => { const k = JSON.stringify(p); if (!cache.has(k)) { const L = buildCity(p); cache.set(k, { L, I: buildInfrastructure(L) }); } return cache.get(k); };
const check = (I, id) => I.checks.find((c) => c.id === id);
const ALL = { ley: true, underworld: { catacombs: true, deeps: true } };

// (short by more than 5 mm: the rule reads a band on its element's centre line, the independent check over the whole strip)
test('hilly cities: nothing under the plan is closer than its clearance, by the rule and by an independent check of real heights', () => {
  for (const [p, before] of [ // conflicts the independent check finds in 1.8.0, where the rule said "every one clear"
    [{ frequency: 432, terrain: 'relief' }, 1327],
    [{ frequency: 432, preset: 'town', terrain: 'valleys' }, 157],
    [{ frequency: 432, terrain: { mode: 'relief', relief: 40, earthworks: true } }, 1734],
    [{ frequency: 432, terrain: { mode: 'relief', rivers: true } }, 1328],
    [{ frequency: 432, preset: 'megastructure', terrain: { mode: 'relief', relief: 30 } }, 8],
    [{ frequency: 432, terrain: 'relief', magic: ALL }, 1345],
    [{ preset: 'city', plate: 'sphere', seed: 621, chord: [616.3, 253.7], terrain: { mode: 'relief', relief: 26 } }, 1776],
    [{ preset: 'alien', plate: 'sphere', seed: 764, chord: [189.7, 472.6], terrain: { mode: 'valleys' }, magic: ALL }, 1446],
  ]) {
    const { L, I } = built(p), c = check(I, 'layer-clearance'), s = survey(L, I);
    assert.equal(c.status, 'pass', `${JSON.stringify(p)} (${before} before): ${c.value}`);
    assert.ok(s.pairs > 1000);
    for (const [k, v] of Object.entries(s.short)) assert.ok(v.worst > v.need - 0.005, `${JSON.stringify(p)} ${k}: ${JSON.stringify(v)}`);
    assert.equal(check(I, 'sewer-depth').status, 'pass', check(I, 'sewer-depth').value);
  }
});

test('the rule sees two pipes at one height under two streets of different height, and lets pass what only looks close', () => {
  // two streets cross in plan with no shared corner, the second 1.2 m higher
  const graph = { nodes: [[-20, 0, 0], [20, 0, 0], [0, 1.2, -20], [0, 1.2, 20]].map((pos) => ({ pos, elev: pos[1], deg: 1 })), edges: [{ a: 0, b: 1, w: 12 }, { a: 2, b: 3, w: 12 }] };
  const el = (edge, a, b, top) => ({ edge, a, b, offset: 0, width: 0.3, top: [top, top], bottom: [top + 0.3, top + 0.3] });
  const run = (mode, d1, d2) => layerClearance({ meta: { plate: 'square', terrain: { mode }, world: {} }, buildings: [] }, graph, [{ name: 'power', kind: 'street', clearance: 0.3, elements: [el(0, 0, 1, d1)] }, { name: 'water', kind: 'street', clearance: 0.3, elements: [el(1, 2, 3, d2)] }]);
  assert.equal(run('relief', 0.9, 2.1).conflictCount, 1, 'cable at 0.9 m under the low street, main at 2.1 m under the high one: the same place');
  assert.equal(run('relief', 0.9, 2.1).worst.gap, -0.3);
  assert.equal(run('relief', 0.9, 0.9).conflictCount, 0, 'the same depth, 1.2 m apart');
  assert.equal(run('flat', 0.9, 2.1).conflictCount, 0); assert.equal(run('flat', 0.9, 0.9).conflictCount, 1);
  // and what must go under is told how deep below its own street
  const [need] = crownNeeds({ meta: { plate: 'square', terrain: { mode: 'relief' }, world: {} }, buildings: [] }, graph, [{ name: 'water', kind: 'street', clearance: 0.3, elements: [el(1, 2, 3, 0)] }, { name: 'power', kind: 'street', clearance: 0.3, elements: [el(0, 0, 1, 0.9)] }], 0);
  assert.ok(Math.abs(Math.max(...need) - 2.7) < 1e-9, `${need}`);
});

test('mains and cables step aside once: no deeper than the slope asks, a cable over a main', () => {
  const { I } = built({ frequency: 432, terrain: 'relief' });
  const deepest = (l) => l.reduce((m, x) => Math.max(m, x.depth), 0);
  assert.equal(deepest(I.power.feeders), 0.9, 'a street cable never moves');
  assert.ok(deepest(I.power.transmission) < 3 && deepest(I.water.mains) < 3.5, `${deepest(I.power.transmission)} ${deepest(I.water.mains)}`);
  assert.ok(I.water.mains.filter((m) => m.depth > 2.1).length < 0.03 * I.water.mains.length, 'most mains stay where they were');
});

test('the deeps follow the ground: 6 m under everything, their ends and shafts at the height drawn', () => {
  for (const p of [{ frequency: 432, terrain: 'relief', magic: ALL }, { preset: 'alien', plate: 'sphere', seed: 764, chord: [189.7, 472.6], terrain: { mode: 'valleys' }, magic: ALL }]) {
    const { L, I } = built(p), d = I.underworld.deeps, lift = groundOf(L), far = (P) => { const Q = lift(P); return Math.hypot(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]); };
    assert.ok(d.roads.length > 50 && d.shafts.length);
    for (const P of [...d.roads.flatMap((r) => [r.a, r.b]), ...d.shafts.map((s) => s.pos)]) assert.ok(far(P) < 1e-6);
    const r = layerClearance(L, I.graph, layerRegistry(L, I, deepLayers(d)));
    assert.equal(r.conflictCount, 0, JSON.stringify(r.worst));
  }
});

test('catacombs keep off a metro that only the slope brings near', () => { // by depth both galleries looked clear of it
  const { I } = built({ frequency: 300, terrain: { mode: 'relief', relief: 30 }, magic: { ley: true, underworld: { catacombs: true } } });
  assert.equal(I.underworld.catacombs.skipped.metro, 2);
  assert.equal(check(I, 'layer-clearance').status, 'pass', check(I, 'layer-clearance').value);
});

test('a riverbank well stands on the bank, not at the height of its street', () => {
  const { L, I } = built({ chord: [404.7, 674.8, 315], preset: 'town', plate: 'square', gravity: 0.38, terrain: { mode: 'relief', rivers: true } }), lift = groundOf(L), wells = I.sewer.liftStations.filter((s) => s.well.aside);
  assert.ok(wells.length > 1);
  for (const s of wells) assert.ok(Math.abs(s.well.pos[1] - lift(s.well.pos)[1]) < 1e-9);
  assert.ok(wells.some((s) => Math.abs(s.well.pos[1] - I.graph.nodes[s.node].pos[1]) > 0.01), 'no bank here is off its street\'s level');
});

test('the check can fail: tunnels, stations or mains put back at the depths of 1.8.0 are seen', () => {
  const { L, I } = built({ frequency: 432, preset: 'megastructure', terrain: { mode: 'relief', relief: 30 } });
  const up = { ...I, utilidors: I.utilidors.map((u) => ({ ...u, depth: Math.min(u.depth, 6) })) };
  assert.ok(layerClearance(L, I.graph, layerRegistry(L, up)).conflictCount > 0);
  const { L: M, I: J } = built({ frequency: 432, terrain: 'relief' });
  const flat = { ...J, water: { ...J.water, mains: J.water.mains.map((m) => ({ ...m, depth: 2.1 })) } }, r = layerClearance(M, J.graph, layerRegistry(M, flat));
  assert.ok(r.byPair['transmission/water'].conflicts > 20, JSON.stringify(r.byPair));
});

// ---------------------------------------------------------------- sewers go round deep water
const SHORES = [ // the sewer went to 8.6, 12.2, 8.3 and 8.7 m
  { preset: 'city', plate: 'square', frequency: 478.2, seed: 232, terrain: { mode: 'valleys', rivers: true } },
  { frequency: 474.4, plate: 'square', seed: 880, preset: 'alien', terrain: { mode: 'valleys', rivers: true, earthworks: true } },
  { frequency: 520, preset: 'town', terrain: { mode: 'relief', relief: 15, rivers: true } },
  { preset: 'alien', plate: 'square', seed: 653, chord: [304.1, 378.1, 393.1, 676, 354.2], terrain: { mode: 'valleys', rivers: true, earthworks: true }, year: 83 },
];
test('sewers go round deep water: none under a deep bed, none over 8 m, and every building still drains to a plant', () => {
  for (const p of SHORES) {
    const { L, I } = built(p), G = I.graph, S = I.sewer, what = JSON.stringify(p);
    for (const id of ['sewer-depth', 'layer-clearance', 'sewer-gravity']) assert.equal(check(I, id).status, 'pass', `${what} ${id}: ${check(I, id).value}`);
    for (const q of S.pipes) assert.ok(!(G.edges[q.edge].bedUnder > RIVERS.deepest), `${what}: a sewer under a bed ${G.edges[q.edge].bedUnder} m down`);
    assert.ok(S.pipes.every((q) => Math.max(q.upDepth, q.downDepth) <= SEWER.maxDepth + 1e-9));
    // follow each building's sewage down the pipes to a plant
    const plantAt = new Set(S.plants.map((x) => x.node));
    for (const l of I.laterals) { let n = l.node, k = 0; while (!plantAt.has(n)) { const i = S.byUp[n]; assert.ok(i >= 0 && k++ < G.nodes.length, `${what}: building ${l.building} drains nowhere`); n = S.pipes[i].down; } }
    assert.equal(I.laterals.length, L.buildings.length);
    for (const x of S.plants) assert.ok(x.served > 0, `${what}: a plant that serves nobody`);
  }
  assert.equal(built(SHORES[0]).I.sewer.plants.length, 2); assert.equal(built(SHORES[1]).I.sewer.plants.length, 2);
  assert.equal(built({ frequency: 432, terrain: { mode: 'relief', rivers: true } }).I.sewer.plants.length, 1, 'one shore, one plant');
});

test('a sewer passes over a main that dives under a deep lake, by the same 18 in', () => {
  const { I } = built(SHORES[2]), G = I.graph, mains = new Map();
  for (const m of I.water.mains) for (const n of [m.a, m.b]) if (m.depth > SEWER.maxDepth - 1) (mains.get(n) ?? mains.set(n, []).get(n)).push(m);
  let over = 0;
  for (const q of I.sewer.pipes) for (const [n, d] of [[q.up, q.upDepth], [q.down, q.downDepth]]) for (const m of mains.get(n) ?? []) if (m.edge !== q.edge && d + q.diameter <= m.depth) { over++; assert.ok(m.depth - d - q.diameter >= LAYER_RULES.clearance.sewer - 1e-6); }
  assert.ok(over > 0, 'no sewer passes over a deep main');
});
