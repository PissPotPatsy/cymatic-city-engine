// Walks a generated Octave mod by the game's own collision (js/game.js solidAt, js/maps.js deco): the player is 0.24 of a
// cell each way against walls, and every prop is solid, blocking within 0.35 + 0.22 of its centre. Reports the maps
// whose way out cannot be walked to from the start, and how many open cells the props cut off.
//   node walk.mjs '{"frequency":528,…,"magic":{"underworld":{…}}}' …
import { cityOf } from '../../../src/query.js';
import { toOctaveMod } from '../../../src/adapters/octave.js';

export function walk(map) {
  const N = 20, W = map.w * N, H = map.h * N, blocked = (i, j) => map.rows[j]?.[i] === undefined || map.rows[j][i] === '1' || map.rows[j][i] === 'X';
  const solid = (x, y) => { const r = 0.24; for (const [a, b] of [[-r, -r], [r, -r], [-r, r], [r, r]]) if (blocked(Math.floor(x + a), Math.floor(y + b))) return true; return map.entities.some((e) => e.kind === 'prop' && (x - e.x) ** 2 + (y - e.y) ** 2 < 0.57 ** 2); };
  const all = map.rows.join(''), s = all.indexOf('S'), e = all.indexOf('X'), ex = e % map.w, ey = Math.floor(e / map.w);
  const seen = new Uint8Array(W * H), q = [((Math.floor(s / map.w) + 0.5) * N) * W + (s % map.w + 0.5) * N]; seen[q[0]] = 1;
  const cells = new Set(); let out = false;
  while (q.length) {
    const c = q.pop(), i = c % W, j = (c - i) / W, cx = Math.floor(i / N), cy = Math.floor(j / N); cells.add(cy * map.w + cx);
    if (Math.abs(cx - ex) + Math.abs(cy - ey) === 1) out = true; // beside the way out
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = (j + b) * W + i + a; if (!seen[n] && !solid((i + a) / N, (j + b) / N)) { seen[n] = 1; q.push(n); } }
  }
  const open = [...all].filter((c) => c === '.' || c === 'S').length;
  return { out, open, reached: cells.size };
}
if (import.meta.url === `file://${process.argv[1]}`) for (const s of process.argv.slice(2)) {
  const { mod, stats } = toOctaveMod(cityOf(JSON.parse(s)), { id: 'walk_it' });
  mod.maps.forEach((m, k) => { const w = walk(m); console.log(`${s.slice(0, 60)} ${stats[k].kind} ${m.id}: way out ${w.out ? 'reached' : 'BLOCKED'}; ${w.reached} of ${w.open} open cells walked`); });
}
