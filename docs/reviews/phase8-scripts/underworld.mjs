// Independent checks of the catacomb entrances and the deeps' shafts (Phase 8 review).
//   node underworld.mjs '{"frequency":…,"magic":{…}}' …
// Entrances: the builder's rule replayed from scratch, a full search from every entrance after each one placed.
// Shafts: the whole contour (the same city at the default reach) sampled every 2 m; how much of it lies within `access`
// of a built shaft, against how much the builder kept.
import { generateCity } from '../../../src/cymatic-engine.js';
import { buildInfrastructure } from '../../../src/infrastructure.js';

const search = (adj, from) => { const d = new Map(from.map((n) => [n, 0])), q = new Set(from); while (q.size) { let u = null; for (const x of q) if (u === null || d.get(x) < d.get(u)) u = x; q.delete(u); for (const [v, w] of adj.get(u) ?? []) if (!(d.get(v) <= d.get(u) + w)) { d.set(v, d.get(u) + w); q.add(v); } } return d; };
const graphOf = (list) => { const adj = new Map(); for (const [a, b, w] of list) { (adj.get(a) ?? adj.set(a, []).get(a)).push([b, w]); (adj.get(b) ?? adj.set(b, []).get(b)).push([a, w]); } return adj; };
const farOf = (d, [a, b, w]) => { const x = d.get(a) ?? Infinity, y = d.get(b) ?? Infinity; return x === Infinity && y === Infinity ? Infinity : Math.abs(x - y) >= w ? Math.max(x, y) : (x + y + w) / 2; };

export function entrancesFromScratch(c) {
  const E = c.galleries.map((g) => [g.a, g.b, g.length, g.edge]), adj = graphOf(E), nodes = new Set(c.seedNodes.filter((n) => adj.has(n)));
  for (;;) {
    const d = search(adj, [...nodes]); let worst = null, wf = -1;
    for (const e of E) { const f = farOf(d, e); if (f > wf + 1e-9 || (Math.abs(f - wf) <= 1e-9 && worst && e[3] < worst[3])) { wf = f; worst = e; } }
    if (!worst || wf <= c.egress + 1e-9) return { nodes: [...nodes].sort((a, b) => a - b), farthest: Math.max(0, wf) };
    if (wf === Infinity) nodes.add(Math.min(...search(adj, [worst[0]]).keys()));
    else { const x = d.get(worst[0]) ?? Infinity, y = d.get(worst[1]) ?? Infinity; nodes.add(x > y || (x === y && worst[0] < worst[1]) ? worst[0] : worst[1]); }
  }
}
export function shaftReach(full, dp) {
  const key = (P) => P.map((x) => Math.round(x * 100)).join(), dist2 = (A, B) => Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
  const cuts = full.roads.map(() => []), names = [];
  dp.shafts.forEach((s, k) => { let best = null; full.roads.forEach((r, i) => { const ab = r.b.map((x, j) => x - r.a[j]), t = Math.max(0, Math.min(1, ab.reduce((m, x, j) => m + x * (s.pos[j] - r.a[j]), 0) / r.length ** 2)), d = dist2(s.pos, r.a.map((x, j) => x + ab[j] * t)); if (!best || d < best.d) best = { d, i, t }; }); cuts[best.i].push([best.t, `s${k}`]); names.push(`s${k}`); });
  const E = []; full.roads.forEach((r, i) => { const st = [[0, key(r.a)], ...cuts[i].sort((a, b) => a[0] - b[0]), [1, key(r.b)]]; for (let k = 0; k + 1 < st.length; k++) E.push([st[k][1], st[k + 1][1], (st[k + 1][0] - st[k][0]) * r.length]); });
  const d = search(graphOf(E), names); let within = 0;
  for (const [a, b, w] of E) { const n = Math.max(1, Math.round(w / 2)); for (let k = 0; k < n; k++) { const s = (k + 0.5) / n * w; if (Math.min((d.get(a) ?? Infinity) + s, (d.get(b) ?? Infinity) + w - s) <= dp.access) within += w / n; } }
  return within / 1000;
}
if (import.meta.url === `file://${process.argv[1]}`) for (const s of process.argv.slice(2)) {
  const p = JSON.parse(s), run = (q) => buildInfrastructure(generateCity(q)).underworld, u = run(p);
  if (u.catacombs) { const c = u.catacombs, r = entrancesFromScratch(c), mine = r.nodes.join(), built = c.entrances.map((e) => e.node).join(); console.log(`${s}\n  entrances ${c.entrances.length}: ${mine === built ? 'the same from scratch' : `DIFFER (${r.nodes.length} from scratch)`}; farthest ${c.farthestM} / ${r.farthest}`); }
  if (u.deeps && !u.deeps.reason) { const full = run({ ...p, magic: { ...p.magic, underworld: { ...p.magic.underworld, deeps: true } } }).deeps, dp = u.deeps; console.log(`${s}\n  deeps at ${dp.access} m: ${dp.shafts.length} shafts, kept ${dp.km.toFixed(2)} km of ${full.km.toFixed(2)}, left out ${dp.skipped.unreachedKm}; within reach of a built shaft ${shaftReach(full, dp).toFixed(2)} km`); }
}
