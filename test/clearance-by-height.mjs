// Independent clearance check by real heights. Shares no code with src/layers.js: it reads the raw networks (pipes, mains,
// feeders, tunnels, …), lays its own street section, turns every depth into a height with the ground at that element's own
// ends, clips every pair of plan rectangles exactly (Sutherland–Hodgman) and minimises the gap over the shared polygon.
// Grown from the Phase 8 reviewer's script (docs/reviews/phase8-scripts/clearance.mjs), which compared depths.
//   node test/clearance-by-height.mjs '{"frequency":432,"terrain":"relief"}' ['{…}' …]
import { fieldPreview } from '../src/cymatic-engine.js';
import { buildCity } from '../src/simulation.js';
import { buildInfrastructure } from '../src/infrastructure.js';
import { gradedGround } from '../src/earthworks.js';

const CLEAR = { sewer: 0.45, water: 0.3, power: 0.3, transmission: 0.3, utilidor: 0.5, metro: 2, station: 2, foundation: 4.5, catacomb: 1, deep: 6, shaft: 0.5, lift: 0.5, inlet: 0.45, riverbed: 0.9 };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// every element: { k: layer, i, edge?, nodes?, C, u, v (plan axes), hu, hv, t: [top at −hu, at +hu], b: [...] }
export function elements(L, I) {
  const sphere = L.meta.plate === 'sphere', G = I.graph, out = [];
  const flat = (P) => (sphere ? add([0, 0, 0], P, L.meta.world.Rs / len(P)) : [P[0], 0, P[2]]), upAt = (P) => (sphere ? unit(P) : [0, 1, 0]);
  const tunnel = new Set(I.utilidors.map((u) => u.edge));
  const strip = (k, i, ei, a, b, off, w, t, bt) => {
    const E = G.edges[ei], ea = flat(G.nodes[E.a].pos), eb = flat(G.nodes[E.b].pos), right = unit(cross(sub(eb, ea), upAt(ea)));
    const A = add(flat(G.nodes[a].pos), right, off), B = add(flat(G.nodes[b].pos), right, off), l = len(sub(B, A));
    if (!(l > 1e-9) || !(w > 0)) return;
    const u = unit(sub(B, A)), C = add(A, sub(B, A), 0.5), z = [h(G.nodes[a].pos), h(G.nodes[b].pos)];
    out.push({ k, i, edge: ei, nodes: [a, b], C, u, v: unit(cross(u, upAt(C))), hu: l / 2, hv: w / 2, t: below(t, z), b: below(bt, z) });
  };
  const box = (k, i, P, ax, hu, hv, top, bottom, extra = {}) => { const up = upAt(P), f = unit(add(ax, up, -dot(ax, up))); out.push({ k, i, C: flat(P), u: f, v: unit(cross(f, up)), hu, hv, t: below([top, top], Array(2).fill((k === 'shaft' ? ground : h)(P))), b: below([bottom, bottom], Array(2).fill((k === 'shaft' ? ground : h)(P))), ...extra }); };
  const sewerD = new Map(I.sewer.pipes.map((p) => [p.edge, p.diameter]));
  const w2 = (ei) => G.edges[ei].w / 2;
  // heights: the ground at each element's own ends. The deep roads and shafts are drawn at the ground over them.
  const Rs = L.meta.world.Rs, h = (P) => (sphere ? len(P) - Rs : P[1]), below = (d, z) => d.map((x, i) => x - z[i]);
  const T = L.meta.terrain, hilly = T && T.mode !== 'flat' && T.mode !== 'heightmap', m = L.meta, vs = (c) => c.map(({ hz, weight }) => ({ hz, weight }));
  let ground = h;
  if (hilly && I.underworld?.deeps && !sphere) {
    const F = fieldPreview({ frequency: m.frequency, plate: m.plate, preset: m.preset, Q: m.Q, fundamentalHz: m.fundamentalHz, driveOffset: m.driveOffset, azimuthal: m.azimuthal, gravity: m.gravity, material: m.material, ...(m.chord ? { chord: vs(m.chord) } : {}), ...(m.shellChord ? { shellChord: vs(m.shellChord) } : {}), terrain: { mode: T.mode, relief: T.relief, ...(T.canals ? { canals: true } : {}), ...(T.rivers ? { rivers: T.rivers } : {}), ...(T.waterLevel === null ? {} : { waterLevel: T.waterLevel }) } });
    const z = gradedGround(L, (x, y) => F.terrain.z(...F.toNorm([x, 0, y]))); ground = (P) => z(P[0], P[2]);
  }
  I.sewer.pipes.forEach((p, i) => { if (!tunnel.has(p.edge)) strip('sewer', i, p.edge, p.up, p.down, 0, p.diameter, [p.upDepth, p.downDepth], [p.upDepth + p.diameter, p.downDepth + p.diameter]); });
  I.water.mains.forEach((m, i) => { if (tunnel.has(m.edge)) return; const w = (m.barrels ?? 1) * m.diameter; strip('water', i, m.edge, m.a, m.b, Math.max(0, Math.min(3.05 + w / 2 + (sewerD.get(m.edge) ?? 0) / 2, w2(m.edge) - w / 2)), w, [m.depth, m.depth], [m.depth + m.diameter, m.depth + m.diameter]); });
  I.power.feeders.forEach((f, i) => { if (!tunnel.has(f.edge)) strip('power', i, f.edge, f.a, f.b, -Math.max(1, w2(f.edge) - 1.5), 0.6, [f.depth, f.depth], [f.depth + 0.3, f.depth + 0.3]); });
  I.power.transmission.forEach((f, i) => { if (!tunnel.has(f.edge)) strip('transmission', i, f.edge, f.a, f.b, -Math.max(1.75, w2(f.edge) - 0.75), 0.6, [f.depth, f.depth], [f.depth + 0.3, f.depth + 0.3]); });
  I.utilidors.forEach((u, i) => strip('utilidor', i, u.edge, u.a, u.b, 0, u.width, [u.depth, u.depth], [u.depth + u.height, u.depth + u.height]));
  I.transit.tunnels.forEach((t, i) => strip('metro', i, t.edge, t.a, t.b, 0, t.diameter, [t.depth - t.diameter / 2, t.depth - t.diameter / 2], [t.depth + t.diameter / 2, t.depth + t.diameter / 2]));
  I.transit.stations.forEach((s, i) => { if (s.box) box('station', i, s.box.center, s.box.axis, s.box.length / 2, s.box.width / 2, s.box.top, s.box.bottom); });
  const outOf = new Map(I.sewer.pipes.map((p) => [p.up, p]));
  I.sewer.liftStations.forEach((ls, i) => { const p = outOf.get(ls.node), P = ls.well?.pos ?? G.nodes[ls.node].pos; box('lift', i, P, ls.well?.axis ?? [1, 0, 0], 1.5, 1.5, ls.well?.chamber ?? 0, (ls.well?.inlet ? ls.well.inlet[1] : Math.max(ls.fromDepth, ls.well?.chamber ?? 0)) + (p?.diameter ?? 0) + 1.5, { node: ls.node, along: ls.well?.along ?? [], chamber: ls.well?.chamber !== undefined }); });
  I.sewer.liftStations.forEach((ls, i) => { // the inlet to a well that stands off its node
    if (!ls.well?.inlet) return;
    const P = G.nodes[ls.node].pos, Q = ls.well.pos, A = flat(P), B = flat(Q), u = unit(sub(B, A)), C = add(A, sub(B, A), 0.5), D = outOf.get(ls.node).diameter, z = [h(P), h(Q)];
    out.push({ k: 'inlet', i, node: ls.node, C, u, v: unit(cross(u, upAt(C))), hu: len(sub(B, A)) / 2, hv: D / 2, t: below(ls.well.inlet, z), b: below(ls.well.inlet.map((x) => x + D), z) });
  });
  L.buildings.forEach((b, i) => box('foundation', i, b.pos, b.fwd, b.w / 2, b.d / 2, 0, Math.min(60, 2 + 0.1 * b.h)));
  const c = I.underworld?.catacombs, d = I.underworld?.deeps;
  c?.galleries.forEach((g, i) => strip('catacomb', i, g.edge, g.a, g.b, 0, 2, [g.crown, g.crown], [g.floor, g.floor]));
  if (d && !d.reason) {
    d.roads.forEach((r, i) => { const A = flat(r.a), B = flat(r.b), l = len(sub(B, A)); if (!(l > 1e-9)) return; const u = unit(sub(B, A)), C = add(A, sub(B, A), 0.5); out.push({ k: 'deep', i, C, u, v: unit(cross(u, upAt(C))), hu: l / 2, hv: 4, t: below([d.top, d.top], [ground(r.a), ground(r.b)]), b: below([d.bottom, d.bottom], [ground(r.a), ground(r.b)]) }); });
    d.shafts.forEach((s, i) => box('shaft', i, s.pos, s.axis, 1.5, 1.5, 0, s.bottom));
  }
  // the beds as they lie: from the water's surface down to the floor
  const bed = (i, a, b, w, top, floor) => { const A = [a[0], 0, a[2]], B = [b[0], 0, b[2]], l = len(sub(B, A)); if (!(l > 1e-9)) return; const u = unit(sub(B, A)); out.push({ k: 'riverbed', i, C: add(A, sub(B, A), 0.5), u, v: unit(cross(u, [0, 1, 0])), hu: l / 2, hv: w / 2, t: top.map((y) => -y), b: floor.map((y) => -y) }); };
  (L.rivers ?? []).forEach((r, i) => { for (let k = 0; k + 1 < r.points.length; k++) bed(i, r.points[k], r.points[k + 1], r.widths[k + 1], [r.points[k][1], r.points[k + 1][1]], [r.points[k][1] - r.depths[k], r.points[k + 1][1] - r.depths[k + 1]]); });
  (L.lakes ?? []).forEach((k, i) => { for (const b of k.bed) bed(i, b.from, b.to, b.width, [k.level, k.level], [b.from[1], b.to[1]]); });
  return out;
}

const clip = (poly, n, c) => { // keep n·p ≤ c
  const out = [];
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], a = n[0] * p[0] + n[1] * p[1] - c, b = n[0] * q[0] + n[1] * q[1] - c; if (a <= 0) out.push(p); if ((a < 0 && b > 0) || (a > 0 && b < 0)) { const s = a / (a - b); out.push([p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s]); } }
  return out;
};
// the least gap over the shared polygon, or null when the plans share less than `eps` metres
export function pairGap(A, B, eps = 5e-3) {
  const o = A.C, X = A.u, Y = A.v, to = (P) => { const d = sub(P, o); return [dot(d, X), dot(d, Y)]; }, dir = (V) => { const a = dot(V, X), b = dot(V, Y), l = Math.hypot(a, b); return [a / l, b / l]; };
  const N = cross(X, Y); if (Math.abs(dot(sub(B.C, o), N)) > 60) return null; // the far side of a sphere is not the same place
  const c = to(B.C), u = dir(B.u), v = [-u[1], u[0]];
  let poly = [[-A.hu, -A.hv], [A.hu, -A.hv], [A.hu, A.hv], [-A.hu, A.hv]];
  for (const [n, h] of [[u, B.hu], [v, B.hv]]) for (const s of [1, -1]) { poly = clip(poly, [n[0] * s, n[1] * s], s * (n[0] * c[0] + n[1] * c[1]) + h - eps); if (poly.length < 3) return null; }
  const at = (R, s, b) => { const f = Math.max(0, Math.min(1, (s + R.hu) / (2 * R.hu))); return b[0] + (b[1] - b[0]) * f; };
  const f = (p) => { const s = p[0], q = (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1]; return [at(B, q, B.t) - at(A, s, A.b), at(A, s, A.t) - at(B, q, B.b)]; };
  let g = Infinity, where = null; const see = (p) => { const [x, y] = f(p), m = Math.max(x, y); if (m < g) { g = m; where = p; } };
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; see(p); const [a, b] = f(p), [c2, d2] = f(q), da = a - b, db = c2 - d2; if (da * db < 0) { const s = da / (da - db); see([p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s]); } }
  return { gap: g, at: add(add(o, X, where[0]), Y, where[1]) };
}

const CARRIED = new Set(['sewer', 'water', 'power', 'transmission']), SELF = new Set(['lift', 'inlet', 'shaft', 'station']), OWN = new Set(['shaft', 'station']);
export function survey(L, I) {
  const E = elements(L, I), cell = 40, grid = new Map(), res = { pairs: 0, short: {}, exempt: {} }, B = E.map((e) => { const r = [0, 1, 2].map((k) => Math.abs(e.u[k]) * e.hu + Math.abs(e.v[k]) * e.hv + 1e-6); return [sub(e.C, r), add(e.C, r)]; });
  const done = new Set();
  E.forEach((e, i) => { const [lo, hi] = B[i].map((p) => p.map((x) => Math.floor(x / cell))); for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = `${x},${y},${z}`; (grid.get(k) ?? grid.set(k, []).get(k)).push(i); } });
  for (const list of grid.values()) for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
    const i = list[x], j = list[y], a = E[i], b = E[j];
    if (a.k === b.k && !SELF.has(a.k)) continue;
    if ([0, 1, 2].some((k) => B[i][0][k] > B[j][1][k] || B[j][0][k] > B[i][1][k])) continue;
    const id = i * E.length + j; if (done.has(id)) continue; done.add(id);
    const r = pairGap(a, b); if (!r) continue;
    const k = [a.k, b.k].sort().join('/'), need = Math.max(CLEAR[a.k], CLEAR[b.k]);
    const lift = a.k === 'lift' ? [a, b] : b.k === 'lift' ? [b, a] : null;
    const inlet = a.k === 'inlet' ? [a, b] : b.k === 'inlet' ? [b, a] : null;
    const exempt = (inlet && ((inlet[1].k === 'lift' && inlet[1].i === inlet[0].i) || (inlet[1].k === 'sewer' && inlet[1].nodes.includes(inlet[0].node)))) || (a.k === b.k && OWN.has(a.k)) || (a.k === 'utilidor' && CARRIED.has(b.k)) || (b.k === 'utilidor' && CARRIED.has(a.k)) || k === 'metro/station' || k === 'deep/shaft' || (lift && lift[1].k === 'sewer' && (lift[1].nodes.includes(lift[0].node) || lift[0].along.includes(lift[1].edge))) || (lift && lift[1].k === 'utilidor' && lift[0].chamber && lift[1].nodes.includes(lift[0].node));
    if (!exempt) res.pairs++;
    if (r.gap >= need - 1e-6) continue;
    const T = exempt ? res.exempt : res.short, c = (T[k] ??= { n: 0, worst: Infinity, need });
    c.n++; if (r.gap < c.worst) { c.worst = +r.gap.toFixed(4); c.eg = [a.k, a.i, b.k, b.i, r.at.map((q) => +q.toFixed(1))]; }
  }
  return res;
}

if (import.meta.url === `file://${process.argv[1]}`) for (const s of process.argv.slice(2)) {
  const L = buildCity(JSON.parse(s)), I = buildInfrastructure(L), r = survey(L, I), chk = I.checks.find((c) => c.id === 'layer-clearance');
  console.log(`${s}\n  pairs ${r.pairs}; rule: ${chk ? chk.status + ' ' + chk.value : 'not run'}\n  short: ${JSON.stringify(r.short)}\n  exempt: ${JSON.stringify(r.exempt)}`);
}
