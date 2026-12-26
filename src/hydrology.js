// Rivers and lakes (Phase 9a, `terrain.rivers`): where the rain that falls on the plate goes.
//
// The ground is sampled on a grid of cells over a flat plate. A priority flood from the rim and the standing water
// (Barnes, Lehman & Mulla 2014, "Priority-flood") raises every cell to the lowest level at which it can drain. A
// sink deeper than `minLakeDepth` keeps its water and is a lake, spilling at its lowest rim; a shallower one is
// filled with earth, so the ground itself is raised there and everything stands on the raised ground. Each cell
// then drains to its lowest neighbour (D8), what passes through a cell is counted, and the cells that drain
// `share` of the plate or more are rivers, traced from source to mouth. Ties are broken by level, then distance
// from the drained edge of the flat, then cell index: never by the order things were pushed.
//
// A river runs level with the ground beside it and its bed is cut below that. Streets bridge it at the terrain's
// own freeboard, as they bridge standing water, and come down to the ground at `ramp`. The bed is a layer of the
// underground registry (`riverbed`), so everything that crosses it passes under.
//
// Pure: plain data in, plain data out. Flat plates only: a sphere has no rim for water to leave by.
import { DM } from './detmath.js';
import { segSeg, segBox, LAYER_RULES, networkLayers, streetElement, crownNeeds, layerClearance } from './layers.js';

// Every number here is a design choice of this engine: no standard sets them. What sources say near them is in
// docs/research-notes/rivers_walls_traffic_checked.md (measured streams are narrower than these rivers).
export const RIVERS = {
  grid: 256,          // cells along each side of the plate
  share: 0.002,       // a river drains at least this share of the plate
  minLakeDepth: 1,    // m: a sink deeper than this holds a lake; a shallower one is filled
  widthPerRootKm2: 8, // m of width per √km² drained (Leopold & Maddock 1953 have width as the square root of discharge; here the area stands in for it)
  minWidth: 2,        // m
  depthPerWidth: 0.1, // bed depth as a share of the width (ten times as wide as deep)
  minDepth: 0.5,      // m
  setback: 3,         // m from the water's edge to the nearest building
  ramp: 0.08,         // m/m: how fast a bridge's approach comes down to the ground
  deepest: 4.5,       // m: utilities go round water whose bed lies further below the street than this, where a way exists
  islet: 0.05,        // of the street corners: a part of the plan smaller than this, reached only over deeper water, is left unbuilt
};
export const riverWidth = (areaM2) => Math.max(RIVERS.minWidth, RIVERS.widthPerRootKm2 * Math.sqrt(areaM2 / 1e6));
export const riverDepth = (width) => Math.max(RIVERS.minDepth, RIVERS.depthPerWidth * width);

// The `rivers` key of a terrain: null when off, { share, minLakeDepth } when on; anything else is refused by name.
export function resolveRivers(v) {
  if (v === undefined || v === null || v === false) return null;
  if (v === true) return { share: RIVERS.share, minLakeDepth: RIVERS.minLakeDepth };
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error(`terrain.rivers must be true or { share, minLakeDepth } (got ${JSON.stringify(v)})`);
  for (const k of Object.keys(v)) if (k !== 'share' && k !== 'minLakeDepth') throw new Error(`terrain.rivers has no key "${k}" (share, minLakeDepth)`);
  const num = (k, lo, hi, what) => {
    if (v[k] === undefined) return RIVERS[k];
    if (typeof v[k] !== 'number' || !(v[k] >= lo && v[k] <= hi)) throw new Error(`terrain.rivers.${k} must be ${what} (got ${JSON.stringify(v[k])})`);
    return v[k];
  };
  return { share: num('share', 0.0005, 0.5, 'a share of the plate between 0.0005 and 0.5'), minLakeDepth: num('minLakeDepth', 0.1, 100, 'a depth between 0.1 and 100 m') };
}

// ---------------------------------------------------------------- the flood
const STEPS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]]; // [row, column]
// a binary heap of cells ordered by (a, b, index); the key decides, never the order of insertion
function cellHeap(a, b) {
  const h = [];
  const less = (i, j) => a[i] < a[j] || (a[i] === a[j] && (b[i] < b[j] || (b[i] === b[j] && i < j)));
  return {
    get size() { return h.length; },
    push(c) { let i = h.length; h.push(c); while (i > 0) { const p = (i - 1) >> 1; if (!less(c, h[p])) break; h[i] = h[p]; i = p; } h[i] = c; },
    pop() {
      const top = h[0], last = h.pop(), n = h.length;
      if (n) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= n) break; if (k + 1 < n && less(h[k + 1], h[k])) k++; if (!less(h[k], last)) break; h[i] = h[k]; i = k; } h[i] = last; }
      return top;
    },
  };
}

// Flood an N × N grid of ground levels z (cells with valid[c] = 0 are outside the plate). Returns, per cell, the
// drained level, the cell it drains to (−1 where the water leaves: the rim, or standing water below `waterLevel`),
// the number of cells that drain through it (itself included) and the pop order.
export function drain(N, z, valid, waterLevel = -Infinity) {
  const n = N * N, level = new Float64Array(n), flat = new Float64Array(n), to = new Int32Array(n).fill(-1), seen = new Uint8Array(n);
  const rim = (c) => { const i = Math.floor(c / N), j = c % N; for (const [di, dj] of STEPS) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= N || b >= N || !valid[a * N + b]) return true; } return false; };
  const heap = cellHeap(level, flat), order = [];
  for (let c = 0; c < n; c++) {
    if (!valid[c]) continue;
    const sea = z[c] < waterLevel;
    if (sea || rim(c)) { seen[c] = 1; level[c] = sea ? waterLevel : z[c]; heap.push(c); }
  }
  const outlet = Uint8Array.from(seen);
  while (heap.size) {
    const c = heap.pop(); order.push(c);
    const i = Math.floor(c / N), j = c % N;
    for (const [di, dj] of STEPS) {
      const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= N || b >= N) continue;
      const m = a * N + b; if (!valid[m] || seen[m]) continue;
      seen[m] = 1; to[m] = c;
      const d = di && dj ? Math.SQRT2 : 1;
      if (z[m] > level[c]) level[m] = z[m]; else { level[m] = level[c]; flat[m] = flat[c] + d; }
      heap.push(m);
    }
  }
  // steepest way down on the drained surface; across a flat, the way the flood came (always popped earlier, so no loops)
  for (const c of order) {
    if (outlet[c]) continue;
    const i = Math.floor(c / N), j = c % N; let best = -1, steep = 0;
    for (const [di, dj] of STEPS) {
      const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= N || b >= N) continue;
      const m = a * N + b; if (!valid[m]) continue;
      const s = (level[c] - level[m]) / (di && dj ? Math.SQRT2 : 1);
      if (s > steep || (s === steep && s > 0 && m < best)) { steep = s; best = m; }
    }
    if (best >= 0) to[c] = best;
  }
  const through = new Float64Array(n);
  for (let k = order.length - 1; k >= 0; k--) { const c = order[k]; through[c] += 1; if (to[c] >= 0) through[to[c]] += through[c]; }
  return { level, to, through, order };
}

// ---------------------------------------------------------------- lakes
// Closed outlines of the cells of one lake, where the ground meets its level: marching squares over the cell
// centres with v = level − ground (positive only in the lake's own cells). A diagonal pair of lake cells is joined,
// as the flood joins them. Rings are counter-clockwise in (x, z) for the shore and clockwise round islands.
function outlineOf(N, cells, v, at) {
  const own = new Set(cells), edges = new Map(), pts = new Map();
  const cut = (a, b) => { // the crossing on the grid edge between cells a (in) and b (out)
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    if (!pts.has(k)) { const va = v(a), vb = Math.min(0, v(b)), t = va / (va - vb), A = at(a), B = at(b); pts.set(k, [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
    return k;
  };
  const squares = new Set();
  for (const c of cells) for (const [di, dj] of [[0, 0], [0, -1], [-1, 0], [-1, -1]]) squares.add(c + di * N + dj);
  for (const s of [...squares].sort((a, b) => a - b)) {
    const q = [s, s + 1, s + N + 1, s + N], inn = q.map((c) => own.has(c)); // a ring of corners
    // walk the ring: the shore leaves the water at each in → out edge and comes back at the next out → in edge
    for (let k = 0; k < 4; k++) {
      if (!(inn[k] && !inn[(k + 1) % 4])) continue;
      const from = cut(q[k], q[(k + 1) % 4]);
      let m = (k + 1) % 4;
      while (!inn[(m + 1) % 4]) m = (m + 1) % 4;
      edges.set(from, cut(q[(m + 1) % 4], q[m]));
    }
  }
  const rings = [];
  for (const start of [...edges.keys()].sort()) {
    if (!edges.has(start)) continue;
    const ring = []; let k = start;
    while (edges.has(k)) { ring.push(pts.get(k)); const next = edges.get(k); edges.delete(k); k = next; }
    const clean = ring.filter((p, i) => { const o = ring[(i + ring.length - 1) % ring.length]; return p[0] !== o[0] || p[1] !== o[1]; });
    if (clean.length >= 3) rings.push(clean);
  }
  return rings;
}
// A lake's floor as level strips across it, a third of a cell wide and at most four cells long: { from, to, width },
// y the lowest ground under the strip. Each strip covers all the water between its edges, islands left out where
// the whole strip's width is dry.
function bedRows(rings, cell, floor) {
  const h = cell / 3, out = []; let lo = Infinity, hi = -Infinity;
  for (const p of rings[0]) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); }
  const wetAlong = (y) => { const xs = []; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y)) xs.push(((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]); xs.sort((a, b) => a - b); const s = []; for (let i = 0; i + 1 < xs.length; i += 2) s.push([xs[i], xs[i + 1]]); return s; };
  for (let k = 0; lo + k * h < hi; k++) {
    const y0 = lo + k * h, all = [];
    for (const f of [0.001, 0.25, 0.5, 0.75, 0.999]) all.push(...wetAlong(y0 + f * h));
    all.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = []; for (const [a, b] of all) { const m = merged[merged.length - 1]; if (m && a <= m[1]) m[1] = Math.max(m[1], b); else merged.push([a, b]); }
    for (const [a, b] of merged) {
      const n = Math.max(1, Math.ceil((b - a) / (4 * cell))), y = y0 + h / 2;
      for (let q = 0; q < n; q++) {
        const x0 = a + ((b - a) * q) / n, x1 = a + ((b - a) * (q + 1)) / n; let g = Infinity;
        for (let x = x0; ; x = Math.min(x1, x + cell / 2)) { g = Math.min(g, floor(x, y)); if (x >= x1) break; }
        if (x1 > x0) out.push({ from: [x0, g, y], to: [x1, g, y], width: h });
      }
    }
  }
  return out;
}
export const ringArea = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
// A river as a strip of water: its left and right banks (looking downstream), one pair a point, `lift` above the water.
export function riverRibbon(river, lift = 0) {
  const P = river.points, left = [], right = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], dx = b[0] - a[0], dz = b[2] - a[2], l = DM.hypot(dx, dz) || 1, h = river.widths[i] / 2;
    const ox = (dz / l) * h, oz = (-dx / l) * h, y = P[i][1] + lift;
    left.push([P[i][0] + ox, y, P[i][2] + oz]); right.push([P[i][0] - ox, y, P[i][2] - oz]);
  }
  return { left, right };
}
// Triangles of a level polygon with holes (ear clipping): { points: [[x, y, z]…], triangles: [[i, j, k]…] }, each
// triangle counter-clockwise in (x, z), so it faces down in this y-up world: reverse it to face up.
export function ringTriangles(outline, holes = []) {
  const y = outline[0][1], flat = (r, sign) => { const q = r.map((p) => [p[0], p[2]]); return ringArea(q) * sign < 0 ? q.reverse() : q; };
  let ring = flat(outline, 1);
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  // each hole is joined to the ring by a cut from its easternmost point to a ring point it can see
  const cuts = holes.map((h) => flat(h, -1)).map((h) => { let k = 0; h.forEach((p, i) => { if (p[0] > h[k][0]) k = i; }); return [...h.slice(k), ...h.slice(0, k)]; }).sort((a, b) => b[0][0] - a[0][0] || a[0][1] - b[0][1]);
  const meets = (p, q, a, b) => { const c1 = cross(p, q, a), c2 = cross(p, q, b), c3 = cross(a, b, p), c4 = cross(a, b, q); return ((c1 > 0 && c2 < 0) || (c1 < 0 && c2 > 0)) && ((c3 > 0 && c4 < 0) || (c3 < 0 && c4 > 0)); };
  cuts.forEach((h, n) => {
    const p = h[0], order = ring.map((q, i) => [(q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]), i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const sees = ([, i]) => { const q = ring[i], u = ring[(i + ring.length - 1) % ring.length], v = ring[(i + 1) % ring.length], inside = cross(u, q, v) >= 0 ? cross(q, v, p) >= 0 && cross(u, q, p) >= 0 : cross(q, v, p) >= 0 || cross(u, q, p) >= 0;
      return inside && ![ring, ...cuts.slice(n)].some((r) => r.some((a, k) => meets(p, q, a, r[(k + 1) % r.length]))); };
    const i = (order.find(sees) ?? order[0])[1];
    ring = [...ring.slice(0, i + 1), ...h, p, ...ring.slice(i)];
  });
  const triangles = [], left = ring.map((_, i) => i);
  while (left.length > 3) {
    let cut = -1, least = -1;
    for (let k = 0; k < left.length && cut < 0; k++) {
      const [ia, ib, ic] = [left[(k + left.length - 1) % left.length], left[k], left[(k + 1) % left.length]], a = ring[ia], b = ring[ib], c = ring[ic], area = cross(a, b, c);
      if (area < 0) continue;
      if (area === 0) { least = k; continue; }
      if (!left.some((i) => { const p = ring[i]; if ((p[0] === a[0] && p[1] === a[1]) || (p[0] === b[0] && p[1] === b[1]) || (p[0] === c[0] && p[1] === c[1])) return false; return cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0; })) cut = k;
    }
    const flatPoint = cut < 0; if (flatPoint) cut = Math.max(0, least);
    if (!flatPoint) triangles.push([left[(cut + left.length - 1) % left.length], left[cut], left[(cut + 1) % left.length]]);
    left.splice(cut, 1); // a point on a straight line encloses nothing and is dropped
  }
  if (left.length === 3 && cross(ring[left[0]], ring[left[1]], ring[left[2]]) > 0) triangles.push([...left]);
  return { points: ring.map((p) => [p[0], y, p[1]]), triangles };
}
const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };

// ---------------------------------------------------------------- the waters of a plate
// plate: { extent, inside(x, z), z(x, z), waterLevel, shore }. Returns the plain rivers and lakes and the samplers
// the plan is built with: raise(x, z), the earth filled into shallow sinks; deck(x, z), the lowest a street may
// stand there; lakeAt, crossing and clear, the tests for points, streets and footprints.
export function buildWaters(plate, spec) {
  const N = RIVERS.grid, n = N * N, E = plate.extent, cell = (2 * E) / N, mid = (i) => -E + (i + 0.5) * cell;
  const z = new Float64Array(n), valid = new Uint8Array(n);
  let count = 0;
  const at = (c) => [mid(c % N), mid(Math.floor(c / N))]; // columns run along x, rows along z
  for (let c = 0; c < n; c++) { const [x, y] = at(c); if (plate.inside(x, y)) { valid[c] = 1; count++; z[c] = plate.z(x, y); } }
  const { level, to, through, order } = drain(N, z, valid, plate.waterLevel);

  // sinks: connected cells the flood raised. Neighbours in one sink always share its level.
  const lakeOf = new Int32Array(n).fill(-1), fill = new Float64Array(n), done = new Uint8Array(n), lakes = [], lakeCells = [];
  for (let c0 = 0; c0 < n; c0++) {
    if (!valid[c0] || done[c0] || !(level[c0] > z[c0]) || z[c0] < plate.waterLevel) continue;
    const cells = [c0]; done[c0] = 1; let deep = level[c0] - z[c0];
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k], i = Math.floor(c / N), j = c % N;
      deep = Math.max(deep, level[c] - z[c]);
      for (const [di, dj] of STEPS) {
        const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= N || b >= N) continue;
        const m = a * N + b; if (valid[m] && !done[m] && level[m] > z[m] && !(z[m] < plate.waterLevel)) { done[m] = 1; cells.push(m); }
      }
    }
    if (deep > spec.minLakeDepth) { cells.sort((a, b) => a - b); for (const c of cells) lakeOf[c] = lakeCells.length; lakeCells.push({ cells }); }
    else for (const c of cells) fill[c] = level[c] - z[c];
  }
  // a lake's floor is read nine times a cell: a valley's crease runs between cell centres. `low` is the lowest reading,
  // `bed` a floor nothing between the readings lies under (half the steepest step between two of them, each way).
  const low = new Map(), bed = new Map(), sub = cell / 3;
  for (const { cells } of lakeCells) for (const c of cells) {
    const [x, y] = at(c), g = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) g.push(plate.z(x + j * sub, y + i * sub));
    let along = 0, across = 0; for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { along = Math.max(along, Math.abs(g[3 * i + j + 1] - g[3 * i + j])); across = Math.max(across, Math.abs(g[3 * j + 3 + i] - g[3 * j + i])); }
    const least = Math.min(...g); low.set(c, least); bed.set(c, least - (along + across) / 2);
  }
  lakeCells.forEach(({ cells }, k) => {
    const L = level[cells[0]], deep = L - cells.reduce((m, c) => Math.min(m, low.get(c)), Infinity);
    let spill = -1; for (const c of cells) if (to[c] >= 0 && lakeOf[to[c]] !== k && (spill < 0 || through[to[c]] > through[spill])) spill = to[c];
    const rings = outlineOf(N, cells, (c) => (lakeOf[c] === k ? L - z[c] : L - level[c]), at).map((r) => ({ r, a: ringArea(r) })).sort((p, q) => Math.abs(q.a) - Math.abs(p.a));
    const lift = (r) => r.map(([x, y]) => [x, L, y]);
    const rows = bedRows(rings.map((q) => q.r), cell, (x, y) => { // the lowest ground of the cells round a point
      const i = Math.max(1, Math.min(N - 2, Math.floor((y + E) / cell))), j = Math.max(1, Math.min(N - 2, Math.floor((x + E) / cell))); let g = L;
      for (const [di, dj] of [...STEPS, [0, 0]]) { const m = (i + di) * N + j + dj; if (lakeOf[m] === k) g = Math.min(g, bed.get(m)); }
      return g;
    });
    const S = at(spill), area = rings.reduce((s, q, i) => s + (i ? -1 : 1) * Math.abs(q.a), 0);
    lakes.push({
      level: L, depth: deep, areaM2: area, spill: [S[0], L, S[1]], drains: through[spill] / count, out: null,
      outline: lift(rings[0].r), holes: rings.slice(1).map((q) => lift(q.r)),
      bed: rows,
    });
  });

  // rivers: the cells that drain `share` of the plate or more, outside lakes and standing water
  const need = spec.share * count, wetSea = (c) => z[c] < plate.waterLevel;
  const river = (c) => c >= 0 && valid[c] && through[c] >= need && lakeOf[c] < 0 && !wetSea(c);
  const donors = new Map();
  for (const c of order) if (to[c] >= 0 && through[c] >= need && river(to[c])) (donors.get(to[c]) ?? donors.set(to[c], []).get(to[c])).push(c);
  const stem = (c) => (donors.get(c) ?? []).reduce((m, d) => (m < 0 || through[d] > through[m] || (through[d] === through[m] && d < m) ? d : m), -1);
  const rank = (a, b) => through[b] - through[a] || a - b;
  const mouths = order.filter((c) => river(c) && !river(to[c])).sort(rank);
  const rivers = [], queue = mouths.map((c) => ({ c, into: -1, joint: -1 }));
  const smooth = new Map(); // river cell → its point
  for (let k = 0; k < queue.length; k++) {
    const { c, into, joint } = queue[k], path = [];
    let u = c, source = { kind: 'spring' };
    while (u >= 0 && river(u)) {
      path.push(u);
      const s = stem(u);
      for (const d of (donors.get(u) ?? []).slice().sort(rank)) if (d !== s && river(d)) queue.push({ c: d, into: k, joint: u });
      if (s >= 0 && !river(s)) source = { kind: 'lake', index: lakeOf[s] };
      u = s;
    }
    path.reverse();
    // the end: the river it joins, a lake, the standing water, or the rim
    const end = to[c], raw = path.map((q) => [...at(q), level[q]]);
    let last, target;
    if (into >= 0) { last = smooth.get(joint); target = { kind: 'river', index: into }; }
    else if (end < 0) { const [x, y] = at(c), [X, Y] = plate.toRim(x, y); last = [X, Y, Math.min(level[c], plate.z(X, Y))]; target = { kind: 'rim' }; }
    else if (lakeOf[end] >= 0) { last = [...at(end), level[end]]; target = { kind: 'lake', index: lakeOf[end] }; }
    else { last = [...at(end), level[end]]; target = { kind: 'water' }; }
    // round off the eight-way steps a little: each point a quarter of the way to its neighbours, never rising
    const all = [...raw, last];
    const pts = raw.map((p, i) => {
      if (i === 0) return p;
      const a = all[i - 1], b = all[i + 1], m = (q) => (a[q] + 2 * p[q] + b[q]) / 4;
      return [m(0), m(1), Math.min(p[2], m(2))];
    });
    path.forEach((q, i) => smooth.set(q, pts[i]));
    pts.push(last);
    const widths = [...path.map((q) => riverWidth(through[q] * cell * cell))]; widths.push(widths[widths.length - 1]);
    let length = 0; for (let i = 1; i < pts.length; i++) length += DM.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (source.kind === 'lake') lakes[source.index].out = k;
    rivers.push({
      points: pts.map(([x, y, h]) => [x, h, y]), widths, depths: widths.map(riverDepth),
      length, fall: pts[0][2] - last[2], drains: through[c] / count, from: source, to: target,
    });
  }
  return watersOf(plate, { N, cell, E, fill, lakeOf, rivers, lakes });
}

// a grid of values at cell centres, read between them
function sampler(N, E, cell, g) {
  return (x, y) => {
    const fx = Math.max(0, Math.min(N - 1, (x + E) / cell - 0.5)), fy = Math.max(0, Math.min(N - 1, (y + E) / cell - 0.5));
    const i = Math.min(N - 2, Math.floor(fx)), j = Math.min(N - 2, Math.floor(fy)), s = fx - i, t = fy - j, c = j * N + i;
    return (g[c] * (1 - s) + g[c + 1] * s) * (1 - t) + (g[c + N] * (1 - s) + g[c + N + 1] * s) * t;
  };
}

function watersOf(plate, { N, cell, E, fill, lakeOf, rivers, lakes }) {
  const raise = sampler(N, E, cell, fill), ground = (x, y) => plate.z(x, y) + raise(x, y);
  const index = riverIndex(rivers), shores = lakes.map((l) => [l.outline, ...l.holes].map((r) => r.map((p) => [p[0], p[2]])));
  // the lake over a point, or −1; `margin` metres of height above its level count as its shore
  const lakeAt = (x, y, margin = 0) => {
    const i = Math.floor((x + E) / cell), j = Math.floor((y + E) / cell); let k = -1;
    for (let b = Math.max(0, j - 1); b <= Math.min(N - 1, j + 1) && k < 0; b++) for (let a = Math.max(0, i - 1); a <= Math.min(N - 1, i + 1); a++) if (lakeOf[b * N + a] >= 0) { k = lakeOf[b * N + a]; break; }
    if (k < 0) return -1;
    if (margin > 0) return ground(x, y) < lakes[k].level + margin ? k : -1;
    return inRing(shores[k][0], x, y) && !shores[k].some((r, q) => q > 0 && inRing(r, x, y)) ? k : -1;
  };
  // a street from A to B, w wide: the highest water it stands over anywhere across its width, or null
  const crossing = (A, B, w) => {
    let top = null;
    for (const s of index.near(A, B, w / 2)) {
      const [d, , t] = segSeg([A[0], 0, A[2]], [B[0], 0, B[2]], s.P, s.Q);
      if (d >= w / 2 + s.half) continue;
      // the highest of the water it covers: the first point of the reach under the street (distance is convex along it)
      const covers = (x) => { const Q = [s.P[0] + (s.Q[0] - s.P[0]) * x, 0, s.P[2] + (s.Q[2] - s.P[2]) * x]; return segSeg([A[0], 0, A[2]], [B[0], 0, B[2]], Q, Q)[0] < w / 2 + s.half; };
      let first = 0; if (!covers(0)) { let out = 0; first = t; for (let k = 0; k < 24; k++) { const m = (out + first) / 2; if (covers(m)) first = m; else out = m; } }
      top = Math.max(top ?? -Infinity, s.ya + (s.yb - s.ya) * first);
    }
    const dx = B[0] - A[0], dz = B[2] - A[2], L = DM.hypot(dx, dz) || 1, steps = Math.max(1, Math.ceil(L / 4));
    for (const side of [0, -w / 2, w / 2]) for (let k = 0; k <= steps; k++) {
      const q = lakeAt(A[0] + (dx * k) / steps - (dz / L) * side, A[2] + (dz * k) / steps + (dx / L) * side);
      if (q >= 0) top = Math.max(top ?? -Infinity, lakes[q].level);
    }
    return top;
  };
  // does a footprint (centre P, unit fwd, w along it and d across) stand clear of the rivers and lakes? A lake's
  // shore is the ground under level + `freeboard`; 0 asks only that the footprint is out of the water.
  const clear = (P, fwd, w, d, freeboard) => {
    const f = [fwd[0], 0, fwd[2]], r = [-fwd[2], 0, fwd[0]], C = [P[0], 0, P[2]], reach = DM.hypot(w, d) / 2 + RIVERS.setback;
    for (const s of index.near(C, C, reach)) if (segBox(s.P, s.Q, { C, f, r, hf: w / 2, hr: d / 2 })[0] < s.half + RIVERS.setback) return false;
    const a = Math.max(1, Math.ceil(w / 4)), b = Math.max(1, Math.ceil(d / 4));
    for (let i = 0; i <= a; i++) for (let j = 0; j <= b; j++) {
      const u = -w / 2 + (w * i) / a, v = -d / 2 + (d * j) / b;
      if (lakeAt(C[0] + f[0] * u + r[0] * v, C[2] + f[2] * u + r[2] * v, freeboard) >= 0) return false;
    }
    return true;
  };
  const dry = (x, y) => { const Q = [x, 0, y]; for (const s of index.near(Q, Q, 0)) if (segSeg(Q, Q, s.P, s.Q)[0] < s.half) return false; return lakeAt(x, y) < 0; };
  // the lowest a street may stand: freeboard over the water at both ends of every street that crosses some (`tops`:
  // the street → the water under it) and along a lake's shore, falling away from there at the ramp grade
  const deckField = (tops) => {
    const top = new Float64Array(N * N).fill(-Infinity), cap = (i) => Math.max(0, Math.min(N - 1, i));
    const put = (i, j, h) => { const c = cap(j) * N + cap(i); if (h > top[c]) top[c] = h; };
    // a value read between cells is their mean, so all four round a point carry its water
    for (const [r, h] of tops) for (const P of [r.a, r.b]) { const i = Math.floor((P[0] + E) / cell - 0.5), j = Math.floor((P[2] + E) / cell - 0.5); put(i, j, h); put(i + 1, j, h); put(i, j + 1, h); put(i + 1, j + 1, h); }
    for (let c = 0; c < N * N; c++) if (lakeOf[c] >= 0) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) put((c % N) + a, Math.floor(c / N) + b, lakes[lakeOf[c]].level);
    // the queue holds entries, each a cell with the level it was reached at: a level never changes while it waits
    const neg = new Float64Array(N * N), level = [], cells = [], heap = cellHeap(level, cells), out = new Uint8Array(N * N);
    const reach = (c, h) => { neg[c] = h; level.push(h); cells.push(c); heap.push(cells.length - 1); };
    for (let c = 0; c < N * N; c++) { neg[c] = -top[c]; if (top[c] > -Infinity) reach(c, neg[c]); }
    if (!heap.size) return () => -Infinity; // no water to stand over
    while (heap.size) {
      const c = cells[heap.pop()]; if (out[c]) continue; out[c] = 1;
      const i = Math.floor(c / N), j = c % N;
      for (const [di, dj] of STEPS) {
        const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= N || b >= N) continue;
        const m = a * N + b; if (out[m]) continue;
        const h = neg[c] + RIVERS.ramp * cell * (di && dj ? Math.SQRT2 : 1);
        if (h < neg[m]) reach(m, h);
      }
    }
    for (let c = 0; c < N * N; c++) top[c] = -neg[c];
    const s = sampler(N, E, cell, top);
    return (x, y) => s(x, y) + plate.shore;
  };
  return { rivers, lakes, raise, ground, lakeAt, crossing, clear, dry, deckField, cell };
}

// The river reaches as segments { P, Q (plan), half, ya, yb, bed: [at P, at Q], river }, found by place.
export function riverIndex(rivers, size = 60) {
  const map = new Map(), segs = [];
  rivers.forEach((r, river) => {
    for (let k = 0; k + 1 < r.points.length; k++) {
      const a = r.points[k], b = r.points[k + 1], s = { P: [a[0], 0, a[2]], Q: [b[0], 0, b[2]], half: r.widths[k + 1] / 2, ya: a[1], yb: b[1], bed: [a[1] - r.depths[k], b[1] - r.depths[k + 1]], river, id: segs.length };
      segs.push(s);
      for (let x = Math.floor((Math.min(a[0], b[0]) - s.half) / size); x <= Math.floor((Math.max(a[0], b[0]) + s.half) / size); x++) for (let y = Math.floor((Math.min(a[2], b[2]) - s.half) / size); y <= Math.floor((Math.max(a[2], b[2]) + s.half) / size); y++) { const key = `${x},${y}`; (map.get(key) ?? map.set(key, []).get(key)).push(s); }
    }
  });
  const near = (A, B, pad) => {
    const out = [], had = new Set();
    for (let x = Math.floor((Math.min(A[0], B[0]) - pad) / size); x <= Math.floor((Math.max(A[0], B[0]) + pad) / size); x++) for (let y = Math.floor((Math.min(A[2], B[2]) - pad) / size); y <= Math.floor((Math.max(A[2], B[2]) + pad) / size); y++) for (const s of map.get(`${x},${y}`) ?? []) if (!had.has(s.id)) { had.add(s.id); out.push(s); }
    return out.sort((a, b) => a.id - b.id);
  };
  return { segs, near };
}

// ---------------------------------------------------------------- what the plan reports
// The summary kept in stats.terrain.rivers: counts and the two rules, measured on the finished streets.
// `roads` carry their heights by now; a street over water must be a bridge with its deck clear of it.
export function waterStats(waters, roads, shore, areaM2) {
  const { rivers, lakes } = waters;
  // every river's way out, followed: it never rises, and it ends at the rim or in standing water
  let lost = 0, rising = 0;
  for (const r of rivers) {
    for (let k = 1; k < r.points.length; k++) if (r.points[k][1] > r.points[k - 1][1] + 1e-9) rising++;
    let t = r.to, hops = 0;
    while (t.kind === 'river' && hops++ <= rivers.length) t = rivers[t.index].to;
    if (t.kind === 'river') lost++;
  }
  let crossings = 0, unbridged = 0, low = Infinity;
  for (const r of roads) {
    const top = waters.crossing(r.a, r.b, r.w); if (top === null) continue;
    crossings++; if (!r.bridge) unbridged++;
    low = Math.min(low, r.a[1] - top, r.b[1] - top);
  }
  const water = rivers.reduce((s, r) => { let a = 0; for (let k = 1; k < r.points.length; k++) a += DM.hypot(r.points[k][0] - r.points[k - 1][0], r.points[k][2] - r.points[k - 1][2]) * r.widths[k]; return s + a; }, 0);
  return {
    rivers: rivers.length, lakes: lakes.length, riverKm: rivers.reduce((s, r) => s + r.length, 0) / 1000, widest: rivers.reduce((m, r) => Math.max(m, r.widths[r.widths.length - 1]), 0),
    lakeShare: lakes.reduce((s, l) => s + l.areaM2, 0) / areaM2, riverShare: water / areaM2, deepestLake: lakes.reduce((m, l) => Math.max(m, l.depth), 0),
    crossings, unbridged, lowestDeck: crossings ? low : null, freeboard: shore, lost, rising,
  };
}
export function waterChecks(s) {
  const n = (x, one, many = `${one}s`) => `${x.toLocaleString('en-US')} ${x === 1 ? one : many}`;
  const drains = s.lost === 0 && s.rising === 0, bridged = s.unbridged === 0 && (s.lowestDeck === null || s.lowestDeck >= s.freeboard - 1e-6);
  return [
    { id: 'river-drainage', label: 'Rivers that reach the rim or standing water', value: `${n(s.rivers, 'river')} (${s.riverKm.toFixed(1)} km) and ${n(s.lakes, 'lake')}${drains ? '' : `; ${s.lost} never leave, ${s.rising} stretches rise`}`,
      status: drains ? 'pass' : 'fail', basis: 'Priority flood from the rim: every river runs down all its way to the rim, a lake or the water level' },
    { id: 'river-crossings', label: 'Streets over rivers and lakes', value: `${n(s.crossings, 'street piece')} over water, ${s.unbridged ? `${s.unbridged} without a bridge` : 'every one a bridge'}${s.lowestDeck === null ? '' : `; lowest deck ${s.lowestDeck.toFixed(1)} m over the water`}`,
      status: bridged ? 'pass' : 'fail', basis: `Bridge decks at the freeboard (${s.freeboard.toFixed(1)} m, a design choice, measured to the deck and not its underside) or more above the water they cross` },
  ];
}

// ---------------------------------------------------------------- the bed under the streets
const ceilCm = (x) => Math.ceil(x * 100 - 1e-6) / 100;
// The river and lake beds as a layer of the underground registry. Depths there are below the local street, so each
// stretch of bed is measured from the highest street over it (from the water's own level where none passes).
// `under` gets, per street edge, how far below it the lowest bed it passes over lies.
export function bedLayer(layout, graph, under = null) {
  const elements = [], N = graph.nodes, size = 80, map = new Map();
  graph.edges.forEach((e, i) => {
    const A = N[e.a].pos, B = N[e.b].pos, h = e.w / 2;
    for (let x = Math.floor((Math.min(A[0], B[0]) - h) / size); x <= Math.floor((Math.max(A[0], B[0]) + h) / size); x++) for (let y = Math.floor((Math.min(A[2], B[2]) - h) / size); y <= Math.floor((Math.max(A[2], B[2]) + h) / size); y++) { const k = `${x},${y}`; (map.get(k) ?? map.set(k, []).get(k)).push(i); }
  });
  const flat = (P) => [P[0], 0, P[2]];
  const add = (from, to, width, bedA, bedB, own, what) => {
    const P = flat(from), Q = flat(to), h = width / 2, seen = new Set(), len = DM.hypot(Q[0] - P[0], Q[2] - P[2]);
    let ref = own;
    const hits = [];
    for (let x = Math.floor((Math.min(P[0], Q[0]) - h) / size); x <= Math.floor((Math.max(P[0], Q[0]) + h) / size); x++) for (let y = Math.floor((Math.min(P[2], Q[2]) - h) / size); y <= Math.floor((Math.max(P[2], Q[2]) + h) / size); y++) for (const i of map.get(`${x},${y}`) ?? []) {
      if (seen.has(i)) continue; seen.add(i);
      const e = graph.edges[i], A = N[e.a], B = N[e.b], [d, u] = segSeg(flat(A.pos), flat(B.pos), P, Q);
      if (d >= e.w / 2 + h) continue;
      const reach = (len + width + e.w) / (e.len || 1), ea = A.pos[1], eb = B.pos[1], at = (t) => ea + (eb - ea) * Math.max(0, Math.min(1, t));
      ref = Math.max(ref, at(u - reach), at(u + reach)); hits.push(i);
    }
    const bottom = [ceilCm(ref - bedA), ceilCm(ref - bedB)];
    if (under) for (const i of hits) under[i] = Math.max(under[i], bottom[0], bottom[1]);
    elements.push({ from: P, to: Q, width, ref: [ref, ref], top: [0, 0], bottom, ...what });
  };
  (layout.rivers ?? []).forEach((r, river) => { for (let k = 0; k + 1 < r.points.length; k++) add(r.points[k], r.points[k + 1], r.widths[k + 1], r.points[k][1] - r.depths[k], r.points[k + 1][1] - r.depths[k + 1], Math.max(r.points[k][1], r.points[k + 1][1]), { river }); });
  (layout.lakes ?? []).forEach((l, lake) => { for (const b of l.bed) add(b.from, b.to, b.width, b.from[1], b.to[1], l.level, { lake }); });
  return { name: 'riverbed', kind: 'segment', clearance: LAYER_RULES.clearance.riverbed, elements };
}

// Ground that only a deep crossing reaches: on the street network (`net`: the plan's streets cut at their joints, as
// { nodes: [{ pos }], edges: [{ a, b, w, len }] }), the parts that come away from the main one when the streets over
// water too deep to dig under are taken out. Returns cutOff(P): is the street corner nearest P on such an island?
// A part with more than `RIVERS.islet` of the corners is no islet: it keeps its buildings and its deep crossing.
export function isletsOf(layout, net) {
  const under = new Float64Array(net.edges.length); bedLayer(layout, net, under);
  const n = net.nodes.length, partsBy = (use) => {
    const up = Int32Array.from({ length: n }, (_, i) => i), root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    net.edges.forEach((e, i) => { if (use(i)) { const a = root(e.a), b = root(e.b); if (a !== b) up[Math.max(a, b)] = Math.min(a, b); } });
    const of = Int32Array.from({ length: n }, (_, i) => root(i)), size = new Int32Array(n); for (const r of of) size[r]++;
    return { of, size };
  };
  const all = partsBy(() => true), dug = partsBy((i) => !(under[i] > RIVERS.deepest)), main = new Map();
  for (let i = 0; i < n; i++) { const w = all.of[i], r = dug.of[i]; if (!main.has(w) || dug.size[r] > dug.size[main.get(w)]) main.set(w, r); }
  const stands = new Uint8Array(n); net.edges.forEach((e, i) => { if (!(under[i] > RIVERS.deepest)) { stands[e.a] = 1; stands[e.b] = 1; } });
  const size = 80, grid = new Map(), key = (x, y) => `${x},${y}`;
  for (let i = 0; i < n; i++) if (stands[i]) { const P = net.nodes[i].pos, k = key(Math.floor(P[0] / size), Math.floor(P[2] / size)); (grid.get(k) ?? grid.set(k, []).get(k)).push(i); }
  return (P) => {
    const cx = Math.floor(P[0] / size), cy = Math.floor(P[2] / size); let best = -1, bd = Infinity;
    for (let ring = 1; ring <= 12 && !(bd <= size * ring); ring++) for (let x = cx - ring; x <= cx + ring; x++) for (let y = cy - ring; y <= cy + ring; y++) for (const i of grid.get(key(x, y)) ?? []) { const Q = net.nodes[i].pos, d = DM.hypot(Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]); if (d < bd) { bd = d; best = i; } }
    return best >= 0 && dug.of[best] !== main.get(all.of[best]) && dug.size[dug.of[best]] <= RIVERS.islet * n;
  };
}

// Mains and cables pass under the beds they cross: each one that shares plan position with a bed goes down to the
// bed's clearance below it. Down there they meet each other and the mains and cables of the streets around, so
// wherever two are too close one goes under the other, until all are clear. `carried(edge)` is a street
// whose utilities run in a utility tunnel. Changes the `depth` of the runs given; returns how many went down.
export function diveUnder(graph, layout, bed, { mains, feeders, transmission, sewerSizes }, carried = () => false) { // bed: null where there is none
  const kinds = [['power', feeders], ['transmission', transmission], ['water', mains]].map(([name, list]) => [name, list.filter((x) => !carried(graph.edges[x.edge]))]);
  const rank = { power: 0, transmission: 1, water: 2 }, down = new Set();
  const layerFor = (name, list) => { const L = networkLayers(graph, { mains: name === 'water' ? list : undefined, feeders: name === 'power' ? list : undefined, transmission: name === 'transmission' ? list : undefined, sewerSizes }); return L[0]; };
  for (const [name, list] of kinds) {
    if (!list.length || !bed) continue;
    crownNeeds(layout, graph, [layerFor(name, list), bed], 0).forEach(([a, b], i) => { const need = ceilCm(Math.max(a, b)); if (need > list[i].depth) { list[i].depth = need; down.add(list[i]); } });
  }
  const bedded = new Set(down);
  for (let round = 0; round < 60; round++) {
    // the first round compares every pair (on a slope any two can meet), the rest only what has moved
    const layers = [], lists = [], focus = new Set();
    for (const [name, list] of kinds) for (const deep of [true, false]) {
      const part = list.filter((x) => down.has(x) === deep); if (!part.length) continue;
      if (deep || round === 0) focus.add(layers.length);
      layers.push(layerFor(name, part)); lists.push(part);
    }
    if (!focus.size) break;
    const push = new Map(), names = layers.map((L) => L.name);
    const { conflicts } = layerClearance(layout, graph, layers.map((L, i) => ({ ...L, id: i })), { keep: Infinity, focus, index: true });
    for (const c of conflicts) {
      const [i, j] = c.pair, x = { o: lists[i][c.elements[0]], L: layers[i], e: c.elements[0], n: names[i] }, y = { o: lists[j][c.elements[1]], L: layers[j], e: c.elements[1], n: names[j] };
      if (x.n === y.n) continue; // a network meets itself at its own joints
      // which passes under is settled once for every pair, so nothing can go on ducking under the other: what a bed
      // sent down goes under what it did not, then a main goes under a cable and a high-voltage cable under a street one
      const [dx, dy] = c.lower, order = (o) => (bedded.has(o.o) ? 3 : 0) + rank[o.n], first = order(x) > order(y), under = first ? x : y;
      push.set(under.o, Math.max(push.get(under.o) ?? 0, ceilCm(under.o.depth + (first ? dx : dy))));
    }
    let moved = false;
    for (const [o, d] of push) if (d > o.depth) { o.depth = d; down.add(o); moved = true; }
    if (!moved) break;
  }
  return down.size;
}
// how deep each utility tunnel's crown must lie to clear the beds over it
export const tunnelNeeds = (graph, layout, bed, edges, width) => crownNeeds(layout, graph, [{ name: 'utilidor', kind: 'street', clearance: LAYER_RULES.clearance.utilidor, elements: edges.map((i) => streetElement(graph, 'utilidor', i, graph.edges[i].a, graph.edges[i].b, width, [0, 0], [0, 0])) }, bed], 0).map(([a, b]) => ceilCm(Math.max(a, b)));
