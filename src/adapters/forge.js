// Phase 8d: an adapter for the Forge (PissPotPatsy/idtech3-nextgen-forge), a Godot engine whose places are data: a JSON
// file in places/, read by scripts/core/forge_place_file.gd and checked whole before anything is built. Pure and
// deterministic: plain data in, plain data out.
//
//   toForgePlace(layout, opts)  a window of a city as such a place: its streets as laid stone, the Forge's own houses on
//                               the plan's building plots, lamps where streets meet, the plan's trees, and the land
//                               levelled under it all
//
// The Forge never loads a file it did not make, so a place names only what is in its library and carries no mesh. What
// the format cannot say (storeys, hills, what is underground) is left out and counted in `stats`, never written as a
// key its loader does not know.
import { DM } from '../detmath.js';
import { PLATES } from '../cymatic-engine.js';

// What each piece draws, [x0, z0, x1, z1] in metres in its own frame, eaves and porches counted (measured in Godot
// 4.6.2; test/fixtures/forge-library.json). A house's front is +z.
const BOX = {
  stone_house_a: [-4.95, -3.91, 4.95, 5.01], timber_house_a: [-4.31, -3.69, 4.85, 3.64], timber_house_b: [-3.61, -3.65, 3.61, 3.95],
  timber_house_c: [-4.72, -3.49, 4.86, 3.61], timber_house_c_honey: [-4.72, -3.49, 4.86, 3.61], timber_house_c_cream: [-4.72, -3.49, 4.86, 3.61],
  lamp_post: [-0.33, -0.24, 0.33, 0.24], tree: [-3.24, -3.44, 3.14, 3.35],
};
export const FORGE_HOUSES = Object.keys(BOX).filter((k) => k.includes('house')); // the houses its town blocks are built of
const HOUSE_STOREYS = 3; // the tallest of them

// The Forge's limits (forge_place_file.gd MAX_PARTS; forge_landscape.gd: a pad is 2 to 200 m a side) and, for paving, the
// largest piece its builder takes: 400,000 triangles a recipe, some 940 a square metre in setts and 96 in flags. Streets
// may take 120 of the 200 parts, so that houses have the rest.
const MAX_PLACED = 200, MAX_STREETS = 120, MAX_LAMPS = 24, MIN_SIDE = 40, MAX_SIDE = 200;
// Below this no building of a city holds even the narrowest house (measured on nine cities: none at 0.3, 30 % of the plots
// at 0.35, 55 % at 0.4; a town's plots are smaller and want 0.5).
const MIN_SCALE = 0.35;
const OPTIONS = ['name', 'cityName', 'centre', 'size', 'scale', 'houses'];
const PAVE_M2 = { sett: 400, flag: 1600 };
// Streets are laid as the Forge's own are: setts, and flags for the broad ways, as its square and its quay have.
const PAVING = { boulevard: 'flag', wall: 'flag', ring: 'sett', spoke: 'sett' };
const STONE = { base: 'stone', albedo: '#5a554c' }; // the paving of its town blocks
const LIFT = 0.05; // where two pieces of paving cross, one lies this much higher, so neither shows through the other
const MAX_LEVEL = 3; // a heap deeper than this (the hub where every spoke of a pattern meets) is a step nobody could climb
const BEND = 0.6;  // a street is laid in straight pieces that keep within this of the plan's line
// The land: Port Cantabile's, whose shore is known to take the anchor (the loader can only find a quay). The window
// stands this far east and north of the anchor, on the land's level middle.
const LAND = { style: 'highlands', seed: 7, size: 600, height: 40, trees: 0.5, rocks: 0.4, grass: 0.6, coast: 'west', time_of_day: 15.5 };
const ANCHOR = { find: 'quay', deck: 1.4, north: 60 }, OFFSET = [197, -60], PAD = { height: -0.05, blend: 12 };

const cm = (v) => { const r = Math.round(v * 100) / 100; return r === 0 ? 0 : r; };
const len2 = (x, z) => Math.sqrt(x * x + z * z);
const yawOf = (x, z) => cm(DM.atan2(x, z) * 180 / Math.PI); // the turn that takes +z to (x, z)

// Clip a segment to |x| ≤ X, |z| ≤ Z (Liang-Barsky): the part inside as [t0, t1], or null.
function clip([ax, az], [bx, bz], X, Z) {
  if (!(X > 0 && Z > 0)) return null;
  let t0 = 0, t1 = 1; const dx = bx - ax, dz = bz - az;
  for (const [p, q] of [[-dx, ax + X], [dx, X - ax], [-dz, az + Z], [dz, Z - az]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [t0, t1];
}
function nearest(x, z, a, b) { // the nearest point of a segment, as [distance, dx, dz]
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)) : 0;
  const ex = a[0] + t * dx - x, ez = a[1] + t * dz - z;
  return [len2(ex, ez), ex, ez];
}
// a turned box: its middle, the unit vector n its front faces, its half width and half depth
const box = (x, z, n, hw, hd) => ({ x, z, n, hw, hd, r: len2(hw, hd) });
const reach = (b, x, z) => Math.abs(x * b.n[1] - z * b.n[0]) * b.hw + Math.abs(x * b.n[0] + z * b.n[1]) * b.hd;
function meet(a, b, slack = 0.01) { // separating axes: do two turned boxes overlap by more than slack?
  const dx = b.x - a.x, dz = b.z - a.z;
  if (len2(dx, dz) >= a.r + b.r) return false;
  return [a.n, [a.n[1], -a.n[0]], b.n, [b.n[1], -b.n[0]]].every(([x, z]) => Math.abs(dx * x + dz * z) < reach(a, x, z) + reach(b, x, z) - slack);
}

// Where the window might stand: middles on a street, those with the most buildings round them first and none within half
// a window, both ways, of a better one. Counted on a 20 m grid; a window with less street than its own two sides counts for less.
const TRIES = 16;
function likely(layout, w, d) {
  const C = 20, cell = (v) => Math.floor(v / C); let R = 0;
  for (const r of layout.roads) R = Math.max(R, Math.abs(r.a[0]), Math.abs(r.a[2]), Math.abs(r.b[0]), Math.abs(r.b[2]));
  const lo = cell(-R) - 1, n = cell(R) + 2 - lo, sum = () => new Float64Array((n + 1) * (n + 1)), B = sum(), S = sum(), on = new Map();
  const add = (A, x, z, v) => { const i = cell(x) - lo, j = cell(z) - lo; if (i >= 0 && j >= 0 && i < n && j < n) A[(j + 1) * (n + 1) + i + 1] += v; };
  for (const b of layout.buildings) add(B, b.pos[0], b.pos[2], 1);
  for (const r of layout.roads) {
    const x = (r.a[0] + r.b[0]) / 2, z = (r.a[2] + r.b[2]) / 2, k = (cell(z) - lo) * n + cell(x) - lo;
    add(S, x, z, len2(r.b[0] - r.a[0], r.b[2] - r.a[2])); if (!on.has(k)) on.set(k, [x, z]);
  }
  for (const A of [B, S]) for (let j = 1; j <= n; j++) for (let i = 1; i <= n; i++) A[j * (n + 1) + i] += A[(j - 1) * (n + 1) + i] + A[j * (n + 1) + i - 1] - A[(j - 1) * (n + 1) + i - 1];
  const hi = Math.max(0, Math.round((w / C - 1) / 2)), hj = Math.max(0, Math.round((d / C - 1) / 2));
  const total = (A, i, j, hi, hj) => { const i0 = Math.max(0, i - hi), i1 = Math.min(n, i + hi + 1), j0 = Math.max(0, j - hj), j1 = Math.min(n, j + hj + 1); return A[j1 * (n + 1) + i1] - A[j0 * (n + 1) + i1] - A[j1 * (n + 1) + i0] + A[j0 * (n + 1) + i0]; };
  const scored = [...on].map(([k, at]) => { const i = k % n, j = (k - i) / n; return { k, at, score: total(B, i, j, Math.max(0, hi - 1), Math.max(0, hj - 1)) * Math.min(1, total(S, i, j, hi, hj) / (w + d)) }; }).sort((p, q) => q.score - p.score || p.k - q.k);
  const out = [];
  for (const { at } of scored) { if (out.length >= TRIES) break; if (!out.some((q) => Math.abs(q[0] - at[0]) < w / 2 && Math.abs(q[1] - at[1]) < d / 2)) out.push(at.map(cm)); }
  return out;
}

// The plan's street pieces joined into lines: pieces of one kind that meet end to end, two at a point. Then each line
// is drawn with fewer points (Douglas-Peucker), so a street is a few straight pieces and not a hundred.
function linesOf(roads) {
  const key = (p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`, at = new Map(), used = new Uint8Array(roads.length), out = [];
  const id = (r, p) => `${r.kind}|${r.w}|${key(p)}`;
  roads.forEach((r, k) => [r.a, r.b].forEach((p) => { const q = id(r, p); (at.get(q) ?? at.set(q, []).get(q)).push(k); }));
  const walk = (k, end) => {
    const pts = [];
    for (let r = roads[k]; ;) {
      const nb = at.get(id(r, end)); if (nb.length !== 2) return pts;
      const o = nb[0] === k ? nb[1] : nb[0]; if (used[o]) return pts;
      used[o] = 1; k = o; r = roads[o]; end = key(r.a) === key(end) ? r.b : r.a; pts.push(end);
    }
  };
  for (let k = 0; k < roads.length; k++) {
    if (used[k]) continue;
    used[k] = 1; const r = roads[k], on = walk(k, r.b), back = walk(k, r.a);
    out.push({ kind: r.kind, w: r.w, pts: [...back.reverse(), r.a, r.b, ...on] });
  }
  return out;
}
function straighten(pts, tol) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const todo = [[0, pts.length - 1]];
  while (todo.length) {
    const [i, j] = todo.pop(); let far = tol, k = -1;
    for (let m = i + 1; m < j; m++) { const [d] = nearest(pts[m][0], pts[m][1], pts[i], pts[j]); if (d > far) { far = d; k = m; } }
    if (k > 0) { keep[k] = 1; todo.push([i, k], [k, j]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/*
 * opts:
 *   name       the place's name, as the Forge asks for it: a-z, 0-9 and _, starting with a letter, 48 at most (default:
 *              cymatic_ and the note or chord, then what differs from a plain city: preset, plate, seed, first note, year.
 *              The window is not in it: name two windows of one city yourself, the Forge keys its places by name)
 *   cityName   what the description calls it
 *   centre     [x, z] of the window's middle on the plan, in the city's metres. Without it, the 16 windows centred on a
 *              street with the most buildings round them are laid out, and the best kept: a point a house, three a lit
 *              crossing (four at most, and never more points than houses), one off for each piece of street heaped too deep
 *   size       [east-west, north-south] metres of the place, 40 to 200 each: one levelled pad (default [160, 160])
 *   scale      metres of the place per metre of the city, 0.35 to 1 (default 1, real metres)
 *   houses     which of FORGE_HOUSES may stand on the plots (default all)
 * Returns { place, stats }: `place` is the file, `stats` what was laid and what was left out.
 */
export function toForgePlace(layout, opts = {}) {
  const meta = layout.meta;
  if (meta.plate === 'sphere') throw new Error('A Forge place is flat land: a city on a sphere has no plan to lay on it');
  for (const k of Object.keys(opts)) if (!OPTIONS.includes(k)) throw new Error(`A Forge place has no option "${k}" (options: ${OPTIONS.join(', ')})`);
  const { name = defaultName(meta), size = [160, 160], scale: s = 1, houses = FORGE_HOUSES, cityName = 'A city', centre } = opts;
  if (typeof name !== 'string' || !/^[a-z][a-z0-9_]{0,47}$/.test(name)) throw new Error('A place\'s name is a-z, 0-9 and _, starting with a letter, 48 at most');
  if (typeof cityName !== 'string') throw new Error('cityName is the city\'s name, in words');
  if (!Array.isArray(size) || size.length !== 2 || !size.every((v) => typeof v === 'number' && v >= MIN_SIDE && v <= MAX_SIDE)) throw new Error(`A place's window is [east-west, north-south] metres, each ${MIN_SIDE} to ${MAX_SIDE} (one levelled pad)`);
  if (!(typeof s === 'number' && s >= MIN_SCALE && s <= 1)) throw new Error(`scale is metres of the place per metre of the city, ${MIN_SCALE} to 1: below that no plot of a city holds a house`);
  if (!Array.isArray(houses) || !houses.length || !houses.every((h) => FORGE_HOUSES.includes(h))) throw new Error(`houses are some of ${FORGE_HOUSES.join(', ')}`);
  if (centre !== undefined && !(Array.isArray(centre) && centre.length === 2 && centre.every(Number.isFinite))) throw new Error('centre is [x, z] on the plan, in metres');
  if (!layout.roads.length) throw new Error('There is no street in this city to lay a place on');
  const lay = (c) => layPlace(layout, { name, size, s, houses, cityName, centre: c });
  const tried = centre ? [lay(centre)] : likely(layout, size[0] / s, size[1] / s).map(lay), good = tried.filter((t) => t.place);
  if (!good.length) throw new Error(tried[0].refused);
  const worth = ({ stats: t }) => t.houses + Math.min(t.houses, 3 * Math.min(4, t.lamps)) - t.leftOut.heapedPieces;
  return good.reduce((best, one) => (worth(one) > worth(best) ? one : best));
}

// A name that tells one city from another: its note or chord (432, 432_540; a point is written p, a voice's weight w), then
// whatever is not a plain city's. One too long for the Forge ends in a hash of the whole.
function defaultName(meta) {
  const n = (v) => String(v).replace('.', 'p').replace(/[^0-9a-z]+/gi, '').toLowerCase();
  const voice = (v) => n(v.hz) + ((v.weight ?? 1) === 1 ? '' : `w${n(v.weight)}`);
  const said = ['cymatic', ...(meta.chord?.length > 1 ? meta.chord.map(voice) : [n(meta.frequency)]), ...(meta.shellChord ? ['shell', ...meta.shellChord.map(voice)] : [])];
  if ((meta.preset ?? 'city') !== 'city') said.push(n(meta.preset));
  if (meta.plate !== 'circle') said.push(n(meta.plate));
  if ((meta.seed ?? 1) !== 1) said.push(`s${n(meta.seed)}`);
  const first = PLATES[meta.plate].defaultFundamental;
  if ((meta.fundamentalHz ?? first) !== first) said.push(`f${n(meta.fundamentalHz)}`);
  if (meta.year !== undefined) said.push(`y${n(meta.year)}`, ...((meta.horizon ?? 100) === 100 ? [] : [`h${n(meta.horizon)}`]));
  const whole = said.join('_');
  if (whole.length <= 48) return whole;
  let h = 2166136261; for (let i = 0; i < whole.length; i++) h = Math.imul(h ^ whole.charCodeAt(i), 16777619) >>> 0; // FNV-1a
  return `${whole.slice(0, 39).replace(/_+$/, '')}_${h.toString(16).padStart(8, '0')}`;
}

// One window laid out: { place, stats }, or { refused: why } when no street of it can be laid.
function layPlace(layout, { name, size, s, houses, cityName, centre }) {
  const meta = layout.meta, X = size[0] / 2, Z = size[1] / 2;
  const at = (p) => [(p[0] - centre[0]) * s, (p[2] - centre[1]) * s]; // the plan in the window: metres of the place from its middle
  const inside = (b) => Math.abs(b.x) + reach(b, 1, 0) <= X + 1e-6 && Math.abs(b.z) + reach(b, 0, 1) <= Z + 1e-6;
  const out = (x, z) => [cm(x + OFFSET[0]), cm(z + OFFSET[1])]; // from the anchor
  let lowest = Infinity, highest = -Infinity;
  const ground = (y) => { lowest = Math.min(lowest, y * s); highest = Math.max(highest, y * s); };

  // the streets that come near the window, joined and straightened, then cut to it so that their whole width is inside
  const near = [], M = 60; let inWindowM = 0;
  for (const r of layout.roads) {
    const a = at(r.a), b = at(r.b);
    if (!clip(a, b, X + M, Z + M)) continue;
    near.push({ a, b, w: r.w * s, kind: r.kind });
    const c = clip(a, b, X, Z); if (c) { inWindowM += (c[1] - c[0]) * len2(b[0] - a[0], b[1] - a[1]); ground(r.a[1]); ground(r.b[1]); }
  }
  if (!inWindowM) return { refused: 'There is no street in this window: put its centre on the city' };
  let pieces = [];
  linesOf(near).forEach((line, street) => {
    const pts = straighten(line.pts, BEND).filter((p, i, all) => i === 0 || len2(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 0.01), hw = line.w / 2, dir = [];
    for (let i = 1; i < pts.length; i++) { const L = len2(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); dir.push([(pts[i][0] - pts[i - 1][0]) / L, (pts[i][1] - pts[i - 1][1]) / L]); }
    // where it bends, each piece runs on until their outer corners meet: half the width by the tangent of half the turn
    const turn = (i) => { const p = dir[i - 1], q = dir[i]; if (!p || !q) return 0; const c = p[0] * q[0] + p[1] * q[1]; return c > -0.5 ? hw * Math.abs(p[0] * q[1] - p[1] * q[0]) / (1 + c) : hw; };
    dir.forEach((u, i) => {
      const e0 = turn(i), e1 = turn(i + 1), a = pts[i], b = pts[i + 1], A = [a[0] - u[0] * e0, a[1] - u[1] * e0], B = [b[0] + u[0] * e1, b[1] + u[1] * e1];
      const ix = X - Math.abs(u[1]) * hw, iz = Z - Math.abs(u[0]) * hw, c = clip(A, B, ix, iz), L = len2(B[0] - A[0], B[1] - A[1]);
      if (!c || (c[1] - c[0]) * L < 1) return;
      const own = clip(a, b, ix, iz), ownM = own ? (own[1] - own[0]) * len2(b[0] - a[0], b[1] - a[1]) : 0; // without the corners
      const kind = PAVING[line.kind] ?? 'sett', len = (c[1] - c[0]) * L, n = Math.ceil(len * line.w / PAVE_M2[kind]), f = len / n;
      for (let k = 0; k < n; k++) { const t = c[0] * L + (k + 0.5) * f; pieces.push({ ...box(A[0] + u[0] * t, A[1] + u[1] * t, u, hw, f / 2), kind, w: line.w, len: f, ownM: ownM / n, street, level: 0 }); }
    });
  });
  if (!pieces.length) return { refused: `No street fits in this window at its whole width: give it a larger size or another centre (${size.join(' x ')} m round ${centre.map(cm).join(', ')})` };
  // the widest lie lowest; a piece that crosses others takes the lowest level none of them has
  const order = (p, q) => q.w - p.w || p.street - q.street;
  const level = () => pieces.sort(order).forEach((p, i) => { const taken = new Set(pieces.slice(0, i).filter((q) => meet(p, q)).map((q) => q.level)); p.level = 0; while (taken.has(p.level)) p.level++; });
  level();
  const heaped = pieces.filter((p) => p.level > MAX_LEVEL).length;
  pieces = pieces.filter((p) => p.level <= MAX_LEVEL);
  // more than the streets' share: whole streets are kept, the widest first and the longest of those, while they fit
  const over = { pieces: 0, m: 0 };
  if (pieces.length > MAX_STREETS) {
    const streets = new Map(); for (const p of pieces) (streets.get(p.street) ?? streets.set(p.street, []).get(p.street)).push(p);
    const long = (S) => S.reduce((m, p) => m + p.ownM, 0), kept = [];
    for (const S of [...streets.values()].sort((a, b) => b[0].w - a[0].w || long(b) - long(a) || a[0].street - b[0].street)) {
      if (kept.length + S.length <= MAX_STREETS) kept.push(...S); else { over.pieces += S.length; over.m += long(S); }
    }
    if (!kept.length) return { refused: `Every street of this window is in more than ${MAX_STREETS} pieces: give it a smaller size` };
    pieces = kept; level();
  }
  const laidM = pieces.reduce((m, p) => m + p.ownM, 0);
  const parts = pieces.map((p) => {
    const [x, z] = out(p.x, p.z);
    return { name: 'street', at: [x, cm(p.level * LIFT), z], yaw: yawOf(p.n[0], p.n[1]), recipe: { name: 'street', materials: { paving: STONE },
      parts: [{ name: 'street', paving: { kind: p.kind, size: [cm(p.w), cm(p.len)], wear: 0.3, puddles: 0.3 }, pos: [0, 0, 0], mat: 'paving' }] } };
  });

  // houses: a row of the Forge's own along the side of each plot that faces the nearest street, nearest plots first
  const stood = [], plots = { inWindow: 0, built: 0, cutByEdge: 0, tooSmall: 0, blocked: 0, overLimit: 0 }; let storeys = 0;
  const put = (recipe, b, yaw) => { const [x, z] = out(b.ox, b.oz); parts.push({ name: recipe, at: [x, 0, z], ...(yaw ? { yaw } : null), recipe }); stood.push(b); };
  const pieceBox = (recipe, x, z, n) => { const [x0, z0, x1, z1] = BOX[recipe], mx = (x0 + x1) / 2, mz = (z0 + z1) / 2; return { ...box(x + n[1] * mx + n[0] * mz, z - n[0] * mx + n[1] * mz, n, (x1 - x0) / 2, (z1 - z0) / 2), ox: x, oz: z }; };
  const here = layout.buildings.map((b, i) => ({ b, i, at: at(b.pos) })).filter(({ at: [x, z] }) => Math.abs(x) <= X && Math.abs(z) <= Z)
    .sort((p, q) => len2(...p.at) - len2(...q.at) || p.i - q.i);
  for (const { b, i, at: [x, z] } of here) {
    plots.inWindow++; ground(b.pos[1]);
    const u = [b.fwd[0], b.fwd[2]], v = [-u[1], u[0]], hw = b.w * s / 2, hd = b.d * s / 2; // w runs along fwd
    if (!inside(box(x, z, v, hw, hd))) { plots.cutByEdge++; continue; }
    let front = null, least = Infinity;
    for (const [n, far, half] of [[v, hd, hw], [[-v[0], -v[1]], hd, hw], [u, hw, hd], [[-u[0], -u[1]], hw, hd]]) {
      const mx = x + n[0] * far, mz = z + n[1] * far;
      for (const r of near) { const [d, ex, ez] = nearest(mx, mz, r.a, r.b); if (ex * n[0] + ez * n[1] > 0 && d - r.w / 2 < least) { least = d - r.w / 2; front = { n, far, half }; } }
    }
    front ??= { n: v, far: hd, half: hw };
    const { n, far, half } = front, fits = (h, room) => BOX[h][2] - BOX[h][0] <= room && BOX[h][3] - BOX[h][1] <= 2 * far, row = [];
    let room = 2 * half;
    for (let k = i; ; k++) { const h = houses.map((_, m) => houses[(k + m) % houses.length]).find((q) => fits(q, room)); if (!h) break; row.push(h); room -= BOX[h][2] - BOX[h][0]; }
    if (!row.length) { plots.tooSmall++; continue; }
    if (parts.length + row.length > MAX_PLACED) { plots.overLimit++; continue; }
    const gap = room / row.length; let t = -half + gap / 2, stands = 0;
    for (const h of row) {
      const [x0, , x1, z1] = BOX[h], lx = t - x0, lz = far - z1, c = pieceBox(h, x + n[1] * lx + n[0] * lz, z - n[0] * lx + n[1] * lz, n);
      t += x1 - x0 + gap;
      if (pieces.some((p) => meet(c, p)) || stood.some((q) => meet(c, q))) continue;
      put(h, c, yawOf(n[0], n[1])); stands++;
    }
    if (stands) { plots.built++; storeys += Math.max(0, b.floors - HOUSE_STOREYS); } else plots.blocked++;
  }
  const houseBoxes = [...stood];

  // a lamp beside each crossing of two streets, off the paving; then the plan's trees
  const free = (b) => inside(b) && !pieces.some((p) => meet(b, p)) && !stood.some((q) => meet(b, q));
  const lamps = [];
  for (let i = 0; i < pieces.length; i++) for (let j = 0; j < i; j++) {
    const p = pieces[i], q = pieces[j], D = p.n[0] * q.n[1] - p.n[1] * q.n[0];
    if (p.street === q.street || Math.abs(D) < 0.2 || lamps.length >= MAX_LAMPS || parts.length >= MAX_PLACED) continue;
    const dx = q.x - p.x, dz = q.z - p.z, tp = (dx * q.n[1] - dz * q.n[0]) / D, tq = (dx * p.n[1] - dz * p.n[0]) / D;
    if (Math.abs(tp) > p.hd + q.hw || Math.abs(tq) > q.hd + p.hw) continue; // they do not come together
    const x = p.x + p.n[0] * tp, z = p.z + p.n[1] * tp;
    if (lamps.some(([lx, lz]) => len2(lx - x, lz - z) < 12)) continue;
    // the four corners of the crossing, a little out from both kerbs
    const corner = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([f, g]) => { const a = (f * (p.hw + 0.7)) / D, b = (g * (q.hw + 0.7)) / D; return pieceBox('lamp_post', x + q.n[0] * a + p.n[0] * b, z + q.n[1] * a + p.n[1] * b, [0, 1]); }).find(free);
    if (corner) { put('lamp_post', corner, 0); lamps.push([x, z]); }
  }
  const trees = { inWindow: 0, placed: 0 };
  for (const t of layout.trees) {
    const [x, z] = at(t.pos); if (Math.abs(x) > X || Math.abs(z) > Z) continue;
    trees.inWindow++;
    const b = pieceBox('tree', x, z, [0, 1]); if (parts.length < MAX_PLACED && free(b)) { put('tree', b, 0); trees.placed++; }
  }

  // where the player stands: on a street, looking along it to where the most houses line it
  let eye = null, most = -1;
  for (const p of pieces) for (const g of [1, -1]) {
    const u = [p.n[0] * g, p.n[1] * g], e = [p.x - u[0] * (p.hd - 1), p.z - u[1] * (p.hd - 1)]; let n = 0;
    for (const h of houseBoxes) { const f = (h.x - e[0]) * u[0] + (h.z - e[1]) * u[1], side = Math.abs((h.x - e[0]) * u[1] - (h.z - e[1]) * u[0]); if (f > 5 && f < 70 && side < p.hw + 14) n++; }
    if (n > most) { most = n; eye = { e, u }; }
  }
  const foot = box(eye.e[0], eye.e[1], eye.u, 0.02, 0.02), underfoot = Math.max(...pieces.filter((p) => meet(foot, p)).map((p) => p.level)) * LIFT;
  const [ex, ez] = out(...eye.e), [lx, lz] = out(eye.e[0] + eye.u[0] * 40, eye.e[1] + eye.u[1] * 40);
  const chord = meta.chord?.length > 1 ? meta.chord.map((v) => v.hz).join(' + ') : meta.frequency, metres = size.map((v) => String(cm(v))).join(' x ');
  const called = [...cityName.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim()].slice(0, 80).join('') || 'A city'; // by whole characters
  const place = {
    name,
    description: `${called}, laid out by ${chord} Hz: ${metres} m of its plan, its streets in stone and the Forge's houses on its plots. Written by the Cymatic City Engine (Forge adapter, engine ${meta.engine}).`,
    land: { ...LAND }, anchor: { ...ANCHOR },
    pads: [{ at: out(0, 0), size: size.map(cm), height: PAD.height, blend: PAD.blend }],
    parts,
    light: { time_of_day: 15.5, overcast: 1, grade: 'ochre' }, // Port Cantabile's grey day
    eye: [ex, cm(underfoot), ez], look: [lx, 1.2, lz],
  };
  const wet = (pts) => pts.some((p) => { const [x, z] = at(p); return Math.abs(x) <= X && Math.abs(z) <= Z; });
  const waters = (layout.rivers ?? []).filter((r) => wet(r.points)).length + (layout.lakes ?? []).filter((l) => wet(l.outline)).length;
  return { place, stats: {
    window: { centre: [...centre], size: size.map(cm), scale: s }, placed: parts.length,
    streets: { laid: pieces.length, laidM: Math.round(laidM), inWindowM: Math.round(inWindowM), levels: pieces.reduce((m, p) => Math.max(m, p.level + 1), 0) },
    plots, houses: houseBoxes.length, lamps: lamps.length, trees,
    leftOut: { streetM: Math.round(inWindowM) - Math.round(laidM), heapedPieces: heaped, overLimitPieces: over.pieces, overLimitM: Math.round(over.m), storeys, reliefM: highest > lowest ? cm(highest - lowest) : 0, waters },
  } };
}
