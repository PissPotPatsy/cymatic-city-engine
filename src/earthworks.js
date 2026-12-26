// Earthworks (Phase 9b, `terrain.earthworks`): streets graded to their limits, the cut and fill that takes, and the
// retaining walls that hold it.
//
// Streets are cut where they join and cross, so every junction has one height. The height is found on the street
// graph with each street's length times its grade limit as distance D. up(n) = max over m of ground(m) − D(m, n) is
// the lowest grading that never cuts, down(n) = min of ground(m) + D(m, n) the highest that never fills; both keep
// every limit, and so does any blend of the two, and so does the higher of a blend and the bridge decks run out the
// same way (their approach ramps). The blend is chosen so that cut and fill come out equal where they can.
//
// Pure: plain data in, plain data out. Flat plates only.
import { DM } from './detmath.js';

// What each figure rests on: docs/research-notes/rivers_walls_traffic_checked.md.
export const EARTHWORKS = {
  arterial: 0.06, local: 0.10,           // grade limits, design choices (TxDOT, urban: arterials 5–9 % by speed and terrain, local streets 8 %)
  arterials: ['boulevard', 'wall'],      // the streets held to the arterial limit
  wallAt: 1.5,                           // m of cut or fill at a street's edge that needs a wall
  slope: 1.5,                            // unwalled cut and fill: 1 m up for each 1.5 m out, a design choice (Caltrans: steeper than 2 wants a stability analysis)
  section: 10,                           // m: the longest stretch of wall built to one design
  soil: { phi: 30, gamma: 18 },          // friction angle (degrees; TxDOT 30) and unit weight (kN/m³; a little under TxDOT's 120 pcf = 18.9) of a granular backfill
  surcharge: 12,                         // kPa of traffic or buildings on the retained ground (NYSDOT: 250 psf)
  concrete: 24,                          // kN/m³, plain (EN 1991-1-1; reinforced is 25, so the wall's own weight is on the safe side)
  friction: 0.5,                         // base on soil (US Army Corps ETL 1110-3-446: 0.45–0.55 on clean fine to medium sand, 0.55–0.60 on gravel and coarse sand)
  footing: 0.6,                          // m from the lower ground down to the underside of the base: a design choice, not a frost depth
  overturning: 2, sliding: 1.5,          // factors of safety asked of a wall (NYSDOT, fill-type walls)
};

// The `earthworks` key of a terrain: null when off, { wallAt } when on; anything else is refused by name.
export function resolveEarthworks(v) {
  if (v === undefined || v === null || v === false) return null;
  if (v === true) return { wallAt: EARTHWORKS.wallAt };
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error(`terrain.earthworks must be true or { wallAt } (got ${JSON.stringify(v)})`);
  for (const k of Object.keys(v)) if (k !== 'wallAt') throw new Error(`terrain.earthworks has no key "${k}" (wallAt)`);
  const w = v.wallAt === undefined ? EARTHWORKS.wallAt : v.wallAt;
  if (typeof w !== 'number' || !(w >= 0.5 && w <= 10)) throw new Error(`terrain.earthworks.wallAt must be a height between 0.5 and 10 m (got ${JSON.stringify(v.wallAt)})`);
  return { wallAt: w };
}
export const gradeLimit = (kind) => (EARTHWORKS.arterials.includes(kind) ? EARTHWORKS.arterial : EARTHWORKS.local);

// ---------------------------------------------------------------- one wall
// Rankine's active pressure on a concrete cantilever wall holding `height` m of level ground with a surcharge.
// The forces are per metre of wall. Every one of them is a weight or comes from one, so gravity cancels out of both
// factors and they hold at any g. The surcharge pushes and is never counted as holding the wall down.
export function wallForces(height, base) {
  const { soil, surcharge, concrete, friction, footing } = EARTHWORKS;
  const H = height + footing, t = Math.max(0.3, H / 12), toe = 0.25 * base, heel = base - toe - t;
  const s = DM.sin((soil.phi * Math.PI) / 180), Ka = (1 - s) / (1 + s);
  const earth = 0.5 * Ka * soil.gamma * H * H, load = Ka * surcharge * H;
  const stem = t * (H - t) * concrete, slab = base * t * concrete, over = heel * (H - t) * soil.gamma; // the soil on the heel
  const turning = (earth * H) / 3 + (load * H) / 2;
  const holding = stem * (toe + t / 2) + (slab * base) / 2 + over * (base - heel / 2);
  return { Ka, thrust: earth + load, weight: stem + slab + over, overturning: holding / turning, sliding: (friction * (stem + slab + over)) / (earth + load), stem: t, concrete: (t * (H - t) + base * t) };
}
// The narrowest base, to 5 cm, at which the wall stands.
export function designWall(height) {
  for (let k = Math.ceil((0.4 * (height + EARTHWORKS.footing)) / 0.05); ; k++) {
    const base = Math.round(k * 5) / 100, f = wallForces(height, base);
    if (base > 0.25 * base + f.stem && f.overturning >= EARTHWORKS.overturning && f.sliding >= EARTHWORKS.sliding) return { base, ...f };
    if (base > 20 * (height + 1)) throw new Error(`No base holds a wall ${height} m high`);
  }
}

// ---------------------------------------------------------------- the street network, cut at its joints
// Pieces between joints, on shared nodes: the joints buildStreetGraph finds (ends within its quarter-metre grid, an
// end on another street's side, two streets crossing), so the graph built from these pieces is the same one.
export function piecesOf(roads) {
  const nodes = [], height = [], index = new Map(); // height: the streets' own, at each joint
  const nodeOf = (x, y, h) => { const k = `${Math.round(x * 4)},${Math.round(y * 4)}`; let id = index.get(k); if (id === undefined) { id = nodes.length; index.set(k, id); nodes.push([x, y]); height.push(h); } return id; };
  let pieces = [];
  roads.forEach((r, road) => { const a = nodeOf(r.a[0], r.a[2], r.a[1]), b = nodeOf(r.b[0], r.b[2], r.b[1]); if (a !== b) pieces.push({ a, b, road }); });
  const size = 40, cellsOf = (A, B, pad) => { const out = []; for (let x = Math.floor((Math.min(A[0], B[0]) - pad) / size); x <= Math.floor((Math.max(A[0], B[0]) + pad) / size); x++) for (let y = Math.floor((Math.min(A[1], B[1]) - pad) / size); y <= Math.floor((Math.max(A[1], B[1]) + pad) / size); y++) out.push(`${x},${y}`); return out; };
  const cut = (splits) => {
    const out = [];
    pieces.forEach((p, i) => {
      let prev = p.a;
      for (const [, n] of splits[i].sort((x, y) => x[0] - y[0] || x[1] - y[1])) if (n !== prev) { out.push({ ...p, a: prev, b: n }); prev = n; }
      if (prev !== p.b) out.push({ ...p, a: prev, b: p.b });
    });
    pieces = out;
  };
  // an end on another street's side
  const at = new Map();
  nodes.forEach((P, i) => { for (const k of cellsOf(P, P, 0)) (at.get(k) ?? at.set(k, []).get(k)).push(i); });
  cut(pieces.map((p) => {
    const A = nodes[p.a], B = nodes[p.b], dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy, out = [];
    for (const k of cellsOf(A, B, 0.5)) for (const n of at.get(k) ?? []) {
      if (n === p.a || n === p.b) continue;
      const x = nodes[n][0] - A[0], y = nodes[n][1] - A[1], t = (x * dx + y * dy) / L2;
      if (t > 0.02 && t < 0.98 && DM.hypot(x - dx * t, y - dy * t) < 0.5) out.push([t, n]);
    }
    return out;
  }));
  // two streets crossing
  const by = new Map(), splits = pieces.map(() => []);
  pieces.forEach((p, i) => { for (const k of cellsOf(nodes[p.a], nodes[p.b], 0)) (by.get(k) ?? by.set(k, []).get(k)).push(i); });
  const had = new Int32Array(pieces.length).fill(-1); // had[j]: the last street compared with j (a pair shares many cells)
  pieces.forEach((p, i) => {
    for (const k of cellsOf(nodes[p.a], nodes[p.b], 0)) for (const j of by.get(k)) {
      const q = pieces[j];
      if (j <= i || had[j] === i) continue; had[j] = i;
      if (p.a === q.a || p.a === q.b || p.b === q.a || p.b === q.b) continue;
      const A = nodes[p.a], B = nodes[p.b], C = nodes[q.a], D = nodes[q.b];
      const ux = B[0] - A[0], uy = B[1] - A[1], vx = D[0] - C[0], vy = D[1] - C[1], den = ux * vy - uy * vx;
      if (Math.abs(den) < 1e-6) continue;
      const wx = C[0] - A[0], wy = C[1] - A[1], t = (wx * vy - wy * vx) / den, s = (wx * uy - wy * ux) / den;
      if (t <= 0.03 || t >= 0.97 || s <= 0.03 || s >= 0.97) continue;
      const n = nodeOf(A[0] + ux * t, A[1] + uy * t, (height[p.a] + (height[p.b] - height[p.a]) * t + height[q.a] + (height[q.b] - height[q.a]) * s) / 2);
      splits[i].push([t, n]); splits[j].push([s, n]);
    }
  });
  cut(splits);
  return { nodes, height, pieces };
}

// Spread values over the graph: out[n] = the largest over m of from[m] − D(m, n), D the shortest Σ length × limit.
function spread(adj, from) {
  const out = Float64Array.from(from), heap = [], less = (i, j) => out[i] > out[j] || (out[i] === out[j] && i < j);
  // an indexed heap: each node is in it once, moved up when its value rises
  const pos = new Int32Array(out.length).fill(-1);
  const up = (i) => { const c = heap[i]; while (i > 0) { const p = (i - 1) >> 1; if (!less(c, heap[p])) break; heap[i] = heap[p]; pos[heap[i]] = i; i = p; } heap[i] = c; pos[c] = i; };
  const down = (i) => { const c = heap[i], n = heap.length; for (;;) { let k = 2 * i + 1; if (k >= n) break; if (k + 1 < n && less(heap[k + 1], heap[k])) k++; if (!less(heap[k], c)) break; heap[i] = heap[k]; pos[heap[i]] = i; i = k; } heap[i] = c; pos[c] = i; };
  for (let n = 0; n < out.length; n++) if (out[n] > -Infinity) { heap.push(n); up(heap.length - 1); }
  while (heap.length) {
    const c = heap[0], last = heap.pop(); pos[c] = -2;
    if (heap.length) { heap[0] = last; down(0); }
    for (const [m, d] of adj[c]) if (pos[m] !== -2 && out[c] - d > out[m]) { out[m] = out[c] - d; if (pos[m] < 0) { heap.push(m); up(heap.length - 1); } else up(pos[m]); }
  }
  return out;
}

// ---------------------------------------------------------------- the grading
// site: { ground(x, z), waterLevel, shore, waters (hydrology) or null, before(P): the ungraded street height }.
// Returns { roads: the streets cut at their joints, at their heights, works: { walls, ramps, … }, stats }.
export function gradeStreets(roads, site, spec) {
  const { nodes, pieces } = piecesOf(roads), { ground, waters } = site;
  const G = nodes.map(([x, y]) => ground(x, y)), adj = nodes.map(() => []);
  for (const p of pieces) {
    const A = nodes[p.a], B = nodes[p.b], r = roads[p.road];
    p.w = r.w; p.kind = r.kind; p.len = DM.hypot(B[0] - A[0], B[1] - A[1]); p.limit = gradeLimit(r.kind);
    const d = p.len * p.limit; adj[p.a].push([p.b, d]); adj[p.b].push([p.a, d]);
  }
  // the decks: over water, and along a shore below its freeboard
  const least = new Float64Array(nodes.length).fill(-Infinity), sea = site.waterLevel;
  nodes.forEach(([x, y], n) => {
    if (G[n] < sea + site.shore) least[n] = sea + site.shore;
    const k = waters ? waters.lakeAt(x, y, site.shore) : -1;
    if (k >= 0) least[n] = Math.max(least[n], waters.lakes[k].level + site.shore);
  });
  for (const p of pieces) {
    const A = nodes[p.a], B = nodes[p.b]; let top = -Infinity;
    for (let k = 0; k <= 8; k++) if (ground(A[0] + ((B[0] - A[0]) * k) / 8, A[1] + ((B[1] - A[1]) * k) / 8) < sea) { top = sea; break; }
    const over = waters ? waters.crossing([A[0], 0, A[1]], [B[0], 0, B[1]], p.w) : null;
    if (over !== null) top = Math.max(top, over);
    p.bridge = top > -Infinity;
    if (p.bridge) for (const n of [p.a, p.b]) least[n] = Math.max(least[n], top + site.shore);
  }
  const up = spread(adj, G), down = spread(adj, G.map((g) => -g)).map((g) => -g), decks = spread(adj, least);

  // stretches of at most `section` metres, each with the ground under its middle and both edges
  const spans = [];
  pieces.forEach((p, i) => {
    const A = nodes[p.a], B = nodes[p.b], m = Math.max(1, Math.ceil(p.len / EARTHWORKS.section)), nx = -(B[1] - A[1]) / p.len, ny = (B[0] - A[0]) / p.len;
    for (let k = 0; k < m && !p.bridge; k++) {
      const t = (k + 0.5) / m, x = A[0] + (B[0] - A[0]) * t, y = A[1] + (B[1] - A[1]) * t, h = p.w / 2;
      spans.push({ i, t, t0: k / m, t1: (k + 1) / m, len: p.len / m, g: [ground(x + nx * h, y + ny * h), ground(x, y), ground(x - nx * h, y - ny * h)] });
    }
  });
  // cut and fill of a set of node heights: the street's own section, and the side slopes where there is no wall
  const n4 = spans.length, eA = Int32Array.from(spans, (s) => pieces[s.i].a), eB = Int32Array.from(spans, (s) => pieces[s.i].b), at = Float64Array.from(spans, (s) => s.t), area = Float64Array.from(spans, (s) => pieces[s.i].w * s.len), under = Float64Array.from({ length: 3 * n4 }, (_, k) => spans[Math.floor(k / 3)].g[k % 3]);
  const volumes = (H) => {
    let cutM3 = 0, fillM3 = 0;
    for (let k = 0; k < n4; k++) {
      const h = H[eA[k]] + (H[eB[k]] - H[eA[k]]) * at[k];
      for (let q = 0; q < 3; q++) {
        const d = h - under[3 * k + q], side = q !== 1 && Math.abs(d) <= spec.wallAt ? (Math.abs(d) * d * EARTHWORKS.slope * spans[k].len) / 2 : 0, v = d * (q === 1 ? 0.5 : 0.25) * area[k] + side;
        if (v > 0) fillM3 += v; else cutM3 -= v;
      }
    }
    return { cutM3, fillM3 };
  };
  const heights = (mix) => up.map((u, n) => Math.max(u + (down[n] - u) * mix, decks[n]));
  // the blend at which they are equal; where every street already keeps its limit the two gradings are one
  let mix = 1;
  if (up.some((u, n) => u - down[n] > 1e-9)) {
    const most = volumes(heights(1));
    if (most.cutM3 > most.fillM3) { let lo = 0, hi = 1; for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2, v = volumes(heights(m)); if (v.cutM3 < v.fillM3) lo = m; else hi = m; } mix = (lo + hi) / 2; }
  }
  const H = heights(mix), moved = volumes(H), plain = up.map((u, n) => u + (down[n] - u) * mix);

  const out = pieces.map((p) => {
    const { a: _a, b: _b, ...rest } = roads[p.road], A = nodes[p.a], B = nodes[p.b];
    const r = { a: [A[0], H[p.a], A[1]], b: [B[0], H[p.b], B[1]], ...rest, dz: [H[p.a] - G[p.a], H[p.b] - G[p.b]] };
    if (p.bridge) r.bridge = true; else if (H[p.a] > plain[p.a] + 0.01 || H[p.b] > plain[p.b] + 0.01) r.ramp = true;
    return r;
  });

  // walls: at each edge of a stretch, where the street stands more than `wallAt` over or under the ground beside it
  // and that ground is not another street or water
  const walls = [], size = 60, near = new Map(), designs = new Map();
  pieces.forEach((p, i) => { const A = nodes[p.a], B = nodes[p.b], h = p.w / 2; for (let x = Math.floor((Math.min(A[0], B[0]) - h) / size); x <= Math.floor((Math.max(A[0], B[0]) + h) / size); x++) for (let y = Math.floor((Math.min(A[1], B[1]) - h) / size); y <= Math.floor((Math.max(A[1], B[1]) + h) / size); y++) { const k = `${x},${y}`; (near.get(k) ?? near.set(k, []).get(k)).push(i); } });
  const onStreet = (x, y, own) => (near.get(`${Math.floor(x / size)},${Math.floor(y / size)}`) ?? []).some((j) => {
    if (j === own) return false;
    const q = pieces[j], C = nodes[q.a], D = nodes[q.b], dx = D[0] - C[0], dy = D[1] - C[1], t = Math.max(0, Math.min(1, ((x - C[0]) * dx + (y - C[1]) * dy) / (q.len * q.len)));
    return DM.hypot(x - C[0] - dx * t, y - C[1] - dy * t) < q.w / 2 - 1; // the next piece of the same street, round a bend, is not in the way
  });
  for (const s of spans) {
    const p = pieces[s.i], A = nodes[p.a], B = nodes[p.b], nx = -(B[1] - A[1]) / p.len, ny = (B[0] - A[0]) / p.len;
    for (const [side, k] of [[1, 0], [-1, 2]]) {
      const ends = [s.t0, s.t1].map((t) => { const x = A[0] + (B[0] - A[0]) * t + (side * nx * p.w) / 2, y = A[1] + (B[1] - A[1]) * t + (side * ny * p.w) / 2, h = H[p.a] + (H[p.b] - H[p.a]) * t; return { x, y, h, g: ground(x, y) }; });
      const mid = H[p.a] + (H[p.b] - H[p.a]) * s.t - s.g[k], d = [ends[0].h - ends[0].g, mid, ends[1].h - ends[1].g];
      const top = d.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
      if (Math.abs(top) <= spec.wallAt) continue;
      const mx = (ends[0].x + ends[1].x) / 2, my = (ends[0].y + ends[1].y) / 2;
      if (onStreet(mx, my, s.i) || ground(mx, my) < sea || (waters && !waters.dry(mx, my))) continue;
      const fill = top > 0, tall = Math.ceil(Math.abs(top) * 100 - 1e-9) / 100;
      if (!designs.has(tall)) designs.set(tall, designWall(tall));
      const w = designs.get(tall), foot = (e) => (fill ? Math.min(e.h, e.g) : Math.min(e.h, e.g)), high = (e) => (fill ? Math.max(0, e.h - e.g) : Math.max(0, e.g - e.h));
      walls.push({
        road: s.i, kind: fill ? 'fill' : 'cut', side: side > 0 ? 'right' : 'left', // of the street's own a → b
        a: [ends[0].x, foot(ends[0]), ends[0].y], b: [ends[1].x, foot(ends[1]), ends[1].y], heights: [high(ends[0]), high(ends[1])],
        height: tall, length: s.len, base: w.base, stem: w.stem, overturning: w.overturning, sliding: w.sliding, concreteM3: w.concrete * s.len,
      });
    }
  }
  const ramps = []; out.forEach((r, i) => { if (r.ramp) ramps.push({ road: i, length: pieces[i].len, grade: Math.abs(r.b[1] - r.a[1]) / pieces[i].len }); });

  // measured on the finished streets
  const steepest = { arterial: 0, local: 0 }, class_ = (k) => (EARTHWORKS.arterials.includes(k) ? 'arterial' : 'local');
  let over = 0, was = 0, overBefore = 0;
  out.forEach((r, i) => { const g = Math.abs(r.b[1] - r.a[1]) / pieces[i].len, c = class_(r.kind); steepest[c] = Math.max(steepest[c], g); if (g > pieces[i].limit + 1e-6) over++; });
  if (site.before) for (const r of roads) { const L = DM.hypot(r.b[0] - r.a[0], r.b[2] - r.a[2]); if (!(L > 0)) continue; const g = Math.abs(site.before(r.b) - site.before(r.a)) / L; was = Math.max(was, g); if (g > gradeLimit(r.kind) + 1e-6) overBefore++; }
  // a bridge end is a node where a bridge meets a street on the ground: its approaches, and the deck above the water
  const wet = new Uint8Array(nodes.length), ends = new Set(); let steepRamp = 0, steepEnds = 0;
  pieces.forEach((p) => { if (p.bridge) { wet[p.a] = 1; wet[p.b] = 1; } });
  pieces.forEach((p, i) => { if (p.bridge) return; const g = Math.abs(out[i].b[1] - out[i].a[1]) / p.len; for (const n of [p.a, p.b]) if (wet[n]) { ends.add(n); steepRamp = Math.max(steepRamp, g / p.limit); if (g > p.limit + 1e-6) steepEnds++; } });
  const stats = {
    cutM3: moved.cutM3, fillM3: moved.fillM3, importM3: moved.fillM3 - moved.cutM3,
    maxCut: spans.length ? out.reduce((m, r) => Math.max(m, -r.dz[0], -r.dz[1]), 0) : 0, maxFill: out.reduce((m, r) => (r.bridge ? m : Math.max(m, r.dz[0], r.dz[1])), 0),
    steepestBefore: was, overBefore, steepestArterial: steepest.arterial, steepestLocal: steepest.local, limits: { arterial: EARTHWORKS.arterial, local: EARTHWORKS.local }, over,
    ramps: ramps.length, rampKm: ramps.reduce((s, r) => s + r.length, 0) / 1000, bridgeEnds: ends.size, steepEnds, steepestApproach: steepRamp,
    walls: walls.length, wallKm: walls.reduce((s, w) => s + w.length, 0) / 1000, wallAt: spec.wallAt, tallestWall: walls.reduce((m, w) => Math.max(m, w.height), 0), concreteM3: walls.reduce((s, w) => s + w.concreteM3, 0),
    overturning: walls.length ? walls.reduce((m, w) => Math.min(m, w.overturning), Infinity) : null, sliding: walls.length ? walls.reduce((m, w) => Math.min(m, w.sliding), Infinity) : null,
  };
  return { roads: out, works: { cutM3: stats.cutM3, fillM3: stats.fillM3, walls, ramps }, stats };
}

export function earthworksChecks(s) {
  const pc = (x) => `${(100 * x).toFixed(1)} %`, n = (x) => Math.round(x).toLocaleString('en-US');
  const stand = s.walls === 0 || (s.overturning >= EARTHWORKS.overturning - 1e-9 && s.sliding >= EARTHWORKS.sliding - 1e-9);
  return [
    { id: 'street-grade', label: 'Steepest street', value: `arterials ${pc(s.steepestArterial)}, local streets ${pc(s.steepestLocal)}${s.over ? `; ${n(s.over)} pieces over their limit` : ''} (${pc(s.steepestBefore)} before the earthworks, ${n(s.overBefore)} over)`,
      status: s.over ? 'fail' : 'pass', basis: `Every street graded: arterials to ${100 * s.limits.arterial} %, local streets to ${100 * s.limits.local} % (this engine's limits)` },
    { id: 'bridge-ramps', label: 'Bridge approaches', value: `${n(s.bridgeEnds)} bridge ends, ${s.rampKm.toFixed(1)} km of ramps; ${s.steepEnds ? `${n(s.steepEnds)} approaches too steep` : `steepest at ${(100 * s.steepestApproach).toFixed(0)} % of its limit`}`,
      status: s.steepEnds ? 'fail' : 'pass', basis: 'Every street that leaves a bridge comes down at its own grade limit or less' },
    { id: 'wall-stability', label: 'Retaining walls', value: s.walls ? `${n(s.walls)} sections, ${s.wallKm.toFixed(1)} km, up to ${s.tallestWall.toFixed(1)} m; least factor ${s.overturning.toFixed(2)} against overturning, ${s.sliding.toFixed(2)} against sliding` : 'none needed',
      status: stand ? 'pass' : 'fail', basis: `Rankine active pressure (φ ${EARTHWORKS.soil.phi}°, ${EARTHWORKS.surcharge} kPa surcharge) on walls over ${s.wallAt} m: at least ${EARTHWORKS.overturning} against overturning and ${EARTHWORKS.sliding} against sliding` },
    { id: 'earth-balance', label: 'Cut and fill', value: `${n(s.cutM3)} m³ cut, ${n(s.fillM3)} m³ filled${Math.abs(s.importM3) > 0.01 * Math.max(s.cutM3, s.fillM3) ? `; ${n(Math.abs(s.importM3))} m³ ${s.importM3 > 0 ? 'brought in' : 'carried away'}` : ', in balance'}`,
      status: 'info', basis: 'Streets only: the bridge approaches are fill, so a city with much water needs earth from outside' },
  ];
}
// The earthworks of a city with only some of its streets: `kept` lists their indices in the plan, in order.
export function earthworksFor(works, kept) {
  const at = new Map(kept.map((i, k) => [i, k])), pick = (list) => list.filter((x) => at.has(x.road)).map((x) => ({ ...x, road: at.get(x.road) }));
  return { ...works, walls: pick(works.walls), ramps: pick(works.ramps) };
}

// The ground with the streets' cuts and banks in it, for drawing: ground(x, z) under a layout's graded streets. A street
// carries its bed 10 cm under it; beside it the bank runs out at the side slope, or stops at the wall.
export function gradedGround(layout, ground) {
  if (!layout.earthworks) return ground;
  const size = 60, pad = 1, map = new Map(), at = layout.meta.terrain.earthworks.wallAt, reach = at * EARTHWORKS.slope;
  layout.roads.forEach((r, i) => {
    if (r.bridge) return; const h = r.w / 2 + reach;
    for (let x = Math.floor((Math.min(r.a[0], r.b[0]) - h) / size); x <= Math.floor((Math.max(r.a[0], r.b[0]) + h) / size); x++) for (let y = Math.floor((Math.min(r.a[2], r.b[2]) - h) / size); y <= Math.floor((Math.max(r.a[2], r.b[2]) + h) / size); y++) { const k = `${x},${y}`; (map.get(k) ?? map.set(k, []).get(k)).push(i); }
  });
  return (x, y) => {
    const g = ground(x, y); let best = Infinity, h = 0;
    for (const i of map.get(`${Math.floor(x / size)},${Math.floor(y / size)}`) ?? []) {
      const r = layout.roads[i], dx = r.b[0] - r.a[0], dz = r.b[2] - r.a[2], t = Math.max(0, Math.min(1, ((x - r.a[0]) * dx + (y - r.a[2]) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.max(0, DM.hypot(x - r.a[0] - dx * t, y - r.a[2] - dz * t) - r.w / 2);
      const here = r.a[1] + (r.b[1] - r.a[1]) * t;
      if (d < best || (d === best && here < h)) { best = d; h = here; } // where streets overlap, under the lowest
    }
    if (best === 0) return h - 0.1;
    if (best > reach) return g;
    if (Math.abs(h - g) > at) return best < pad ? h - 0.1 : g;
    return h > g ? Math.max(g, h - best / EARTHWORKS.slope) : Math.min(g, h + best / EARTHWORKS.slope);
  };
}

// A wall section as a solid: its exposed face along the street's edge, `stem` thick, from the lower ground to the top.
// { verts, faces } like buildingMesh, faces turned outward.
export function wallMesh(w) {
  const dx = w.b[0] - w.a[0], dz = w.b[2] - w.a[2], l = DM.hypot(dx, dz) || 1, ox = (-dz / l) * w.stem, oz = (dx / l) * w.stem;
  const at = (P, h, k) => [P[0] + ox * k, P[1] + h, P[2] + oz * k], [ha, hb] = w.heights.map((h) => Math.max(h, 0.05));
  const verts = [at(w.a, 0, -0.5), at(w.b, 0, -0.5), at(w.b, 0, 0.5), at(w.a, 0, 0.5), at(w.a, ha, -0.5), at(w.b, hb, -0.5), at(w.b, hb, 0.5), at(w.a, ha, 0.5)];
  return { verts, faces: [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]] };
}
