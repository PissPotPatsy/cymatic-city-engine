// Phase 9's rule: with every extension off, a profile gives the bytes it gave in 1.7.9 (the version string aside).
// Recorded from 90c9ff7 (1.7.9) with CYMATIC_RECORD. These hashes are not re-recorded for an "off by default" feature:
// if one moves, the feature leaks.
// Two faults of 1.7.9 were fixed in 1.8.0, and three things differ for that reason alone:
//  - every city now reports `layer-clearance` (1.7.9 ran it only with an underworld); it is left out of the comparison here;
//  - `sphere` and `chord3` are recorded from 1.8.0: 1.7.9 laid service links, and the pipes in them, under buildings, and
//    did not see streets crossing on the sphere (docs/reviews/PHASE8-REVIEW.md, findings 8 to 10).
// In 1.8.1 the networks of `relief` and `canals` were recorded again: pipes on slopes are laid clear by height, not by depth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { cityOf } from '../src/query.js';
import { simulate } from '../src/simulation.js';
import { toGeoJSON, toGLB } from '../src/export.js';

const FILE = new URL('./fixtures/baseline-179.json', import.meta.url);
const PROFILES = {
  town: { frequency: 300, preset: 'town' },
  city: { frequency: 432 },
  square: { frequency: 540, plate: 'square' },
  sphere: { frequency: 432, plate: 'sphere', preset: 'town' },
  mega: { frequency: 432, preset: 'megastructure' },
  alien: { frequency: 432, preset: 'alien' },
  relief: { frequency: 432, preset: 'town', terrain: 'relief' },
  canals: { frequency: 432, preset: 'town', terrain: { mode: 'valleys', canals: true } },
  chord3: { chord: [432, 540, 648], preset: 'town' },
  magic: { frequency: 432, preset: 'town', magic: { wards: [{ where: { polarity: 1 }, gravity: 0.5 }], ley: true, underworld: { catacombs: true, deeps: true } } },
};
const plain = (k, v) => (k === 'engine' || k === 'generator' || k === 'ms' || k === 'timingMs' ? undefined : ArrayBuffer.isView(v) ? [...v] : v instanceof Map ? [...v] : v instanceof Set ? [...v] : typeof v === 'function' ? undefined : v);
const h = (x) => createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x, plain)).digest('hex').slice(0, 16);
const noVersion = (s) => s.replace(/\d+\.\d+\.\d+/g, (v) => (/^1\.\d+\.\d+$/.test(v) ? 'V' : v));

function hashes(name) {
  const c = cityOf(PROFILES[name]);
  if (!PROFILES[name].magic) c.infra.checks = c.infra.checks.filter((x) => x.id !== 'layer-clearance');
  const { meta, roads, buildings, trees, stats, checks, wards } = c.layout;
  const out = { plan: h({ meta, roads, buildings, trees, stats, checks, wards }), networks: h(c.infra), };
  const withNets = { ...c.layout, infra: c.infra };
  if (c.layout.meta.plate !== 'sphere') out.geojson = h(noVersion(JSON.stringify(toGeoJSON(withNets, { infra: true, origin: [45, 7] }))));
  if (['town', 'chord3', 'magic'].includes(name)) out.people = h(c.people);
  if (['town', 'chord3', 'relief'].includes(name)) { const s = simulate(c.layout, { years: 100, keyframes: 2 }); out.growth = h({ events: s.events, history: s.history }); }
  if (name === 'magic') out.glb = h(noVersion(Buffer.from(toGLB(withNets, { infra: true })).toString('latin1')));
  return out;
}

const want = JSON.parse(readFileSync(FILE, 'utf8'));
// CYMATIC_RECORD=name,name records those cities only
if (process.env.CYMATIC_RECORD) { for (const n of process.env.CYMATIC_RECORD.split(',')) want[n] = hashes(n); writeFileSync(FILE, `${JSON.stringify(want, null, 2)}\n`); }
for (const name of Object.keys(PROFILES)) test(`extensions off: ${name} keeps its 1.7.9 bytes`, () => assert.deepEqual(hashes(name), want[name]));
