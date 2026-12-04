// Phase 8: writes the compact plan the Octave map scripts read (tools/maps/tiers92.py, wall100.py): roads
// [ax, az, bx, bz, w, kind] and buildings [x, z, w, d, h, floors, rot], from generateCity at fundamentalHz 48, seed 1,
// preset city. node docs/phase8-measurements/octave-compact-plan.mjs 528 /tmp/cy_heights.json
import { generateCity } from '../../src/cymatic-engine.js';
import { writeFileSync } from 'node:fs';
const [,, hz, out, rotMode = 'xz'] = process.argv;
const L = generateCity({ frequency: +hz, fundamentalHz: 48, seed: 1, preset: 'city' });
const roads = L.roads.map((r) => [r.a[0], r.a[2], r.b[0], r.b[2], r.w, r.kind]);
const b = L.buildings.map((q) => { const rot = rotMode === 'xz' ? Math.atan2(q.fwd[2], q.fwd[0]) : Math.atan2(q.fwd[0], q.fwd[2]); return [q.pos[0], q.pos[2], q.w, q.d, q.h, q.floors, rot]; });
writeFileSync(out, JSON.stringify({ roads, b }));
console.log(L.meta.engine, roads.length, b.length);
