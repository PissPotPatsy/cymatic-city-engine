// Phase 8: the catacombs and deeps under the 528 Hz city (Sol-Luminary) at the Octave settings. ~2 min.
import { cityOf } from '../../src/query.js';
const c = cityOf({ frequency: 528, fundamentalHz: 48, seed: 1, preset: 'city', magic: { ley: true, underworld: { catacombs: true, deeps: true } } });
const u = c.infra.underworld;
const cat = u.catacombs, dp = u.deeps;
const len = (s) => s.reduce((t, g) => t + (g.length ?? 0), 0);
console.log('catacomb keys', Object.keys(cat), 'deeps keys', Object.keys(dp));
console.log('galleries', cat.galleries?.length, 'km', (len(cat.galleries ?? []) / 1000).toFixed(1), 'entrances', cat.entrances?.length);
console.log('deep roads', dp.roads?.length, 'km', (len(dp.roads ?? []) / 1000).toFixed(1), 'shafts', dp.shafts?.length);
console.log('sample gallery', JSON.stringify(cat.galleries?.[0]).slice(0, 200));
