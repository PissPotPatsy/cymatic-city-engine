// Phase 8: adapters for Echoes of the Shattered Octave (PissPotPatsy/echoes-of-the-shattered-octave).
// Pure and deterministic like the rest of src/: plain data in, plain data out, no DOM, no I/O, no Math trig.
//
//   toOctaveGrid(layout, opts)  a window of a city cut into the game's cells, as the game loads it
//                               ({ w, h, key, rows } with run-length rows; js/heights92_grid.js is one)
//   toOctaveMod(city, opts)     the catacombs and deeps around chosen entrances as a data-only mod (mod.v1),
//                               entered from the game's Options → Mod dungeons with no game code change
//
// Only a region's largest city is laid out by its note (sleeves, 2026-12-04); the places table that says which
// city that is, and its profile, lives in the game (tools/cymatic/places.json).

export const OCTAVE_FORMAT = 1;

// ---------------------------------------------------------------- the grid

const CLASSES = ['street', 'ring', 'broad', 'house'];
const KEY_ORDER = ['background', 'street', 'ring', 'broad', 'house']; // the key's characters, in order; a sixth is the rock outside
const MAX_CELLS = 1000000; // the game's largest cut place has 49,476

// The game's two cut places, as settings (tools/maps/tiers92.py and wall100.py). A cell is a step and a half and a
// city is 500 steps across (Phase 90), so the window in city radii sets the size.
export const OCTAVE_GRID_PRESETS = {
  tiers92: { // the Umbral Tiers of Sol-Luminary, 528 Hz
    w: 160, h: 226, window: [-0.48, 0.48, -0.40, 0.95], key: '.,=#Hr',
    classes: { background: '.', street: ',', ring: '=', broad: '#', house: 'H' },
    outside: { char: 'r', belowY: 0.9, belowChar: '.' },
    order: ['broad', 'house', 'street'],
  },
  wall100: { // Null-Watch, 852 Hz
    window: [-1.03, 1.20, -0.66, 0.14], cellsPerRadius: 500 / 1.5 / 2, key: '.,=#Ho',
    classes: { background: '.', street: ',', ring: '=', broad: '#', house: 'H' },
    outside: { char: 'o' },
    order: ['broad', 'street', 'house'],
  },
};

const THRESHOLD = { broad: 70, house: 110, street: 90 }; // of 255, as the Python cuts read their box-filtered layers

function roadClass(kind) { return kind === 'boulevard' ? 'broad' : kind === 'ring' || kind === 'wall' ? 'ring' : 'street'; }

// The cut the game's plans were made with: Pillow 13's ImageDraw (libImaging/Draw.c), ported step for step so this
// gives the shipped grids back. Coordinates are truncated to whole sub-pixels, polygons are filled by Pillow's scan
// line (its float32 sums, its corner rule, ROUND_UP to ROUND_DOWN), wide lines are its four-vertex polygon, and a
// line one sub-pixel wide is its Bresenham.
const f32 = Math.fround;
const roundUp = (v) => (v >= 0 ? Math.floor(f32(v + 0.5)) : -Math.floor(f32(Math.abs(v) + 0.5)));
const roundDown = (v) => (v >= 0 ? Math.ceil(f32(v - 0.5)) : -Math.ceil(f32(Math.abs(v) - 0.5)));
const roundf = (v) => (v >= 0 ? Math.floor(v + 0.5) : -Math.floor(-v + 0.5));

function hline(layer, W, H, x0, y, x1) {
  if (y < 0 || y >= H) return;
  if (x0 < 0) x0 = 0; else if (x0 >= W) return;
  if (x1 < 0) return; else if (x1 >= W) x1 = W - 1;
  for (let x = x0; x <= x1; x++) layer[y * W + x] = 1;
}
function point(layer, W, H, x, y) { if (x >= 0 && y >= 0 && x < W && y < H) layer[y * W + x] = 1; }

function edge(x0, y0, x1, y1) {
  const e = { xmin: Math.min(x0, x1), xmax: Math.max(x0, x1), ymin: Math.min(y0, y1), ymax: Math.max(y0, y1), x0, y0, dx: 0 };
  if (y0 !== y1) e.dx = f32(f32(x1 - x0) / (y1 - y0));
  return e;
}
const xAt = (e, y) => f32(f32(f32(y - e.y0) * e.dx) + e.x0);

function polygonGeneric(layer, W, H, edges) {
  let ymin = H - 1, ymax = 0; const table = [];
  for (const e of edges) {
    if (ymin > e.ymin) ymin = e.ymin;
    if (ymax < e.ymax) ymax = e.ymax;
    if (e.ymin === e.ymax) { hline(layer, W, H, e.xmin, e.ymin, e.xmax); continue; }
    table.push(e);
  }
  if (ymin < 0) ymin = 0;
  if (ymax > H) ymax = H;
  for (let y = ymin; y <= ymax; y++) {
    const xx = [];
    for (let i = 0; i < table.length; i++) {
      const cur = table[i];
      if (y < cur.ymin || y > cur.ymax) continue;
      xx.push(xAt(cur, y));
      if (y === cur.ymax && y < ymax) xx.push(xx[xx.length - 1]);
      else if ((y === cur.ymin || y === cur.ymax) && cur.dx !== 0) {
        for (let k = 0; k < i; k++) {
          const other = table[k];
          if ((y !== other.ymin && y !== other.ymax) || other.dx === 0) continue;
          if (roundf(xx[xx.length - 1]) === roundf(xAt(other, y))) {
            const offset = y === cur.ymax ? -1 : 1, adj = xAt(cur, y + offset);
            if (y + offset >= other.ymin && y + offset <= other.ymax) {
              const adjO = xAt(other, y + offset), last = xx[xx.length - 1];
              if (last > f32(adj + 1) && last > f32(adjO + 1)) xx[xx.length - 1] = roundf(Math.max(adj, adjO)) + 1;
              else if (last < f32(adj - 1) && last < f32(adjO - 1)) xx[xx.length - 1] = roundf(Math.min(adj, adjO)) - 1;
              break;
            }
          }
        }
      }
    }
    xx.sort((p, q) => p - q);
    for (let i = 1; i < xx.length; i += 2) hline(layer, W, H, roundUp(xx[i - 1]), y, roundDown(xx[i]));
  }
}

// ImagingDrawPolygon, filled: whole-pixel vertices, runs of horizontal edges merged
function fillPoly(layer, W, H, pts) {
  const xy = pts.map(([x, y]) => [Math.trunc(x), Math.trunc(y)]), edges = [];
  let i = 0;
  for (; i < xy.length - 1; i++) {
    const [x0, y0] = xy[i], [x1, y1] = xy[i + 1];
    if (y0 === y1 && i !== 0 && y0 === xy[i - 1][1]) {
      const last = edges[edges.length - 1];
      if (x1 > x0 && x0 > xy[i - 1][0]) { last.xmax = x1; continue; }
      if (x1 < x0 && x0 < xy[i - 1][0]) { last.xmin = x1; continue; }
    }
    edges.push(edge(x0, y0, x1, y1));
  }
  if (xy[i][0] !== xy[0][0] || xy[i][1] !== xy[0][1]) edges.push(edge(xy[i][0], xy[i][1], xy[0][0], xy[0][1]));
  polygonGeneric(layer, W, H, edges);
}

// line() for width 1: Bresenham that stops short of the end, then the end point itself (draw_lines)
function pixelLine(layer, W, H, x0, y0, x1, y1) {
  let dy = y1 - y0, dx = x1 - x0, ys = 1, xs = 1;
  if (dy < 0) { dy = -dy; ys = -1; }
  else if (dy === 0) {
    if (x1 > x0) hline(layer, W, H, x0, y0, x1 - 1); else if (x0 > x1) hline(layer, W, H, x1 + 1, y0, x0);
    point(layer, W, H, x1, y1); return;
  }
  if (dx < 0) { dx = -dx; xs = -1; }
  if (dx === 0) { for (let i = 0; i < dy; i++) { point(layer, W, H, x0, y0); y0 += ys; } }
  else if (dx > dy) {
    const n = dx; dy += dy; let e = dy - dx; dx += dx;
    for (let i = 0; i < n; i++) { point(layer, W, H, x0, y0); if (e >= 0) { y0 += ys; e -= dx; } e += dy; x0 += xs; }
  } else {
    const n = dy; dx += dx; let e = dx - dy; dy += dy;
    for (let i = 0; i < n; i++) { point(layer, W, H, x0, y0); if (e >= 0) { x0 += xs; e -= dy; } e += dx; y0 += ys; }
  }
  point(layer, W, H, x1, y1);
}

// ImagingDrawWideLine
function fillSegment(layer, W, H, ax, ay, bx, by, width) {
  const x0 = Math.trunc(ax), y0 = Math.trunc(ay), x1 = Math.trunc(bx), y1 = Math.trunc(by);
  if (width <= 1) { pixelLine(layer, W, H, x0, y0, x1, y1); return; }
  const dx = x1 - x0, dy = y1 - y0;
  if (dx === 0 && dy === 0) { point(layer, W, H, x0, y0); return; }
  const big = Math.sqrt(dx * dx + dy * dy), small = (width - 1) / 2;
  const rMax = roundUp(small) / big, rMin = roundDown(small) / big;
  const rd = (v) => (v >= 0 ? Math.ceil(v - 0.5) : -Math.ceil(Math.abs(v) - 0.5));
  const dxmin = rd(rMin * dy), dxmax = rd(rMax * dy), dymin = rd(rMin * dx), dymax = rd(rMax * dx);
  const v = [[x0 - dxmin, y0 + dymax], [x1 - dxmin, y1 + dymax], [x1 + dxmax, y1 - dymin], [x0 + dxmax, y0 - dymin]];
  polygonGeneric(layer, W, H, [0, 1, 2, 3].map((k) => edge(v[k][0], v[k][1], v[(k + 1) % 4][0], v[(k + 1) % 4][1])));
}

// Run-length rows, as the game stores them: "3#.,.2=" is "###.,..=".
export function rle(s) {
  if (/[0-9]/.test(s)) throw new Error('A run-length row cannot hold digits: the counts are digits');
  let out = '', i = 0;
  while (i < s.length) { let j = i; while (j < s.length && s[j] === s[i]) j++; out += (j - i > 1 ? String(j - i) : '') + s[i]; i = j; }
  return out;
}
export function unrle(s) {
  let out = '', n = '';
  for (const ch of s) { if (ch >= '0' && ch <= '9') n += ch; else { out += ch.repeat(n ? +n : 1); n = ''; } }
  return out;
}

// A city's radius: how far its streets reach. A year of growth passes its plan's, so its cells lie on the plan's.
export function planRadius(layout) {
  let R = 0;
  for (const r of layout.roads) R = Math.max(R, Math.abs(r.a[0]), Math.abs(r.a[2]), Math.abs(r.b[0]), Math.abs(r.b[2]));
  return R;
}

/*
 * A window of a city laid into the game's cells.
 * opts: { preset } or { window: [x0, x1, y0, y1] in city radii (y is the plan's z, down the page), w and h in cells or
 * cellsPerRadius, key, classes, outside, order, radius (metres; default how far this layout's streets reach) }. `key` is five or six characters that say what each class becomes:
 * gulf, street, ring, broad way, house, and the rock outside the plate (the gulf again when there are five). Returns { w, h, key, rows (plain), cellM, counts, format }.
 */
export function toOctaveGrid(layout, opts = {}) {
  const o = { ...(opts.preset ? OCTAVE_GRID_PRESETS[opts.preset] : {}), ...opts };
  if (opts.preset && !OCTAVE_GRID_PRESETS[opts.preset]) throw new Error(`Unknown grid preset ${opts.preset}`);
  flatPlan(layout);
  const [X0, X1, Y0, Y1] = o.window ?? [-1, 1, -1, 1];
  if (![X0, X1, Y0, Y1].every(Number.isFinite) || !(X1 > X0 && Y1 > Y0)) throw new Error('A window is x0, x1, y0, y1 in city radii, with x1 above x0 and y1 above y0');
  const W = o.w ?? Math.round((X1 - X0) * o.cellsPerRadius), H = o.h ?? Math.round((Y1 - Y0) * o.cellsPerRadius);
  if (!(W > 0 && H > 0)) throw new Error('A grid needs a size: w and h, or cellsPerRadius');
  if (!Number.isInteger(W) || !Number.isInteger(H) || W * H > MAX_CELLS) throw new Error(`A grid is a whole number of cells each way, at most ${MAX_CELLS.toLocaleString('en-US')} in all`);
  let cls = o.classes ?? { background: '.', street: ',', ring: '=', broad: '#', house: 'H' }, outside = o.outside;
  if (opts.key != null && !opts.classes) { // a key of one's own names the classes
    const k = [...String(opts.key)];
    if (k.length < 5 || k.length > 6 || new Set(k).size !== k.length || !k.every((c) => /^[!-/:-~]$/.test(c))) throw new Error('A key is five or six different characters, none of them digits or spaces: gulf, street, ring, broad way, house, and the rock outside');
    cls = Object.fromEntries(KEY_ORDER.map((c, i) => [c, k[i]]));
    outside = { ...outside, char: k[5] ?? k[0], ...(outside?.belowY != null ? { belowChar: k[0] } : null) };
  }
  const order = o.order ?? ['broad', 'house', 'street'];
  const SS = 4, SW = W * SS, SH = H * SS;
  const R = o.radius ?? planRadius(layout);
  if (o.radius != null && !(R > 0 && R < Infinity)) throw new Error('radius is the whole city\'s, in metres');
  const sx = SW / ((X1 - X0) * R), sy = SH / ((Y1 - Y0) * R), cellM = (X1 - X0) * R / W;
  const P = (x, z) => [(x / R - X0) * R * sx, (z / R - Y0) * R * sy];
  const layers = Object.fromEntries(CLASSES.map((k) => [k, new Uint8Array(SW * SH)]));
  for (const b of layout.buildings) {
    const c = b.fwd[0], s = b.fwd[2], x = b.pos[0], z = b.pos[2], hw = b.w / 2, hd = b.d / 2;
    fillPoly(layers.house, SW, SH, [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([dx, dy]) => P(x + c * dx - s * dy, z + s * dx + c * dy)));
  }
  for (const r of layout.roads) {
    const k = roadClass(r.kind), px = Math.max(1, Math.round(r.w / cellM * SS * (k === 'broad' ? 1 : 0.8)));
    const [ax, ay] = P(r.a[0], r.a[2]), [bx, by] = P(r.b[0], r.b[2]);
    fillSegment(layers[k], SW, SH, ax, ay, bx, by, px);
  }
  // 0..255 as Pillow's box resize gives it: rows first, then columns, each pass rounded (fixed point, 22 bits)
  const pass = (sum) => Math.floor((sum * 1048576 + 2097152) / 4194304);
  const level = (k, i, j) => {
    const L = layers[k]; let col = 0;
    for (let b = 0; b < SS; b++) { let n = 0; for (let a = 0; a < SS; a++) n += L[(j * SS + b) * SW + i * SS + a]; col += pass(n * 255); }
    return pass(col);
  };
  const rows = [], counts = {}, square = layout.meta.plate === 'square'; // the plate's rim: a square plate's is square
  for (let j = 0; j < H; j++) {
    let row = '';
    for (let i = 0; i < W; i++) {
      const nx = X0 + (i + 0.5) / W * (X1 - X0), ny = Y0 + (j + 0.5) / H * (Y1 - Y0);
      let ch = null;
      if (square ? Math.max(Math.abs(nx), Math.abs(ny)) > 1 : nx * nx + ny * ny > 1) ch = outside?.belowY != null && ny >= outside.belowY ? outside.belowChar : (outside?.char ?? cls.background);
      for (const k of order) {
        if (ch) break;
        if (k === 'street') {
          const vr = level('ring', i, j), vs = level('street', i, j);
          if (vr > THRESHOLD.street || vs > THRESHOLD.street) ch = vr >= vs ? cls.ring : cls.street;
        } else if (level(k, i, j) > THRESHOLD[k]) ch = cls[k];
      }
      ch ??= cls.background; row += ch; counts[ch] = (counts[ch] ?? 0) + 1;
    }
    rows.push(row);
  }
  return { format: OCTAVE_FORMAT, w: W, h: H, key: o.key ?? Object.values(cls).join(''), rows, cellM, counts };
}

// The grid as the game's own JavaScript file (the shape of js/heights92_grid.js).
export function octaveGridFile(grid, { name, note = '' }) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) throw new Error('The grid constant name is upper case, letters, digits and _');
  return [
    `// Generated by the Cymatic City Engine's Octave adapter (do not edit).${note ? ' ' + String(note).replace(/\s+/g, ' ') : ''}`,
    `// ${grid.w} x ${grid.h} cells; rows run-length coded: ${JSON.stringify(grid.key)}.`,
    "'use strict';",
    `const ${name} = { w: ${grid.w}, h: ${grid.h}, key: ${JSON.stringify(grid.key)}, rows: [`,
    ...grid.rows.map((r) => `  ${JSON.stringify(rle(r))},`),
    '] };',
    `if (typeof window !== 'undefined') window.${name} = ${name};`,
    `if (typeof module !== 'undefined' && module.exports) module.exports = ${name};`,
    '',
  ].join('\n');
}

// ---------------------------------------------------------------- the mod dungeons

const MAP_N = 40;                 // the game's largest map, in cells
const CELL = 2;                   // metres a cell (call C: real metres)
const NEAR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function segPoints(infra, kind) {
  const u = infra.underworld ?? {};
  if (kind === 'catacombs') {
    const g = infra.graph;
    return (u.catacombs?.galleries ?? []).map((q) => [g.nodes[q.a].pos, g.nodes[q.b].pos, u.catacombs.width ?? 2]);
  }
  return (u.deeps?.roads ?? []).map((r) => [r.a, r.b, u.deeps.width ?? 8]);
}

// Open cells: within half the passage width of its centre line, and never less than 0.75 of a cell, so a
// diagonal passage stays one walkable piece (0.75 · 2 m ≥ √2/2 · 2 m).
function carve(segs, cx, cz) {
  const open = new Uint8Array(MAP_N * MAP_N), half = MAP_N * CELL / 2;
  const x0 = cx - half, z0 = cz - half;
  for (const [a, b, width] of segs) {
    const hw = Math.max(width / 2, 0.75 * CELL);
    const ax = a[0] - x0, az = a[2] - z0, bx = b[0] - x0, bz = b[2] - z0;
    if (Math.max(ax, bx) < -hw || Math.min(ax, bx) > MAP_N * CELL + hw || Math.max(az, bz) < -hw || Math.min(az, bz) > MAP_N * CELL + hw) continue;
    const dx = bx - ax, dz = bz - az, LL = dx * dx + dz * dz;
    const i0 = Math.max(1, Math.floor((Math.min(ax, bx) - hw) / CELL)), i1 = Math.min(MAP_N - 2, Math.floor((Math.max(ax, bx) + hw) / CELL));
    const j0 = Math.max(1, Math.floor((Math.min(az, bz) - hw) / CELL)), j1 = Math.min(MAP_N - 2, Math.floor((Math.max(az, bz) + hw) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = (i + 0.5) * CELL, pz = (j + 0.5) * CELL;
      const t = LL ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / LL)) : 0;
      const ex = ax + t * dx - px, ez = az + t * dz - pz;
      if (ex * ex + ez * ez <= hw * hw) open[j * MAP_N + i] = 1;
    }
  }
  return { open, x0, z0 };
}

function cellOf(pos, x0, z0) { return [Math.floor((pos[0] - x0) / CELL), Math.floor((pos[2] - z0) / CELL)]; }

function bfs(open, si, sj) {
  const dist = new Int32Array(MAP_N * MAP_N).fill(-1), q = [sj * MAP_N + si]; dist[q[0]] = 0;
  for (let h = 0; h < q.length; h++) {
    const c = q[h], i = c % MAP_N, j = (c - i) / MAP_N;
    for (const [di, dj] of NEAR4) { const n = (j + dj) * MAP_N + i + di; if (open[n] && dist[n] < 0) { dist[n] = dist[c] + 1; q.push(n); } }
  }
  return dist;
}

// Text the game takes (js/mods.js BAD_TEXT): no markup, control or direction characters, cut to n without splitting a
// character in two.
const safeText = (s, n) => String(s).replace(/[<>&`\\\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, n).replace(/[\ud800-\udbff]$/, '').trim();
function named(s, n, what) {
  const t = safeText(s, n);
  if (!t || /\b(?:javascript|vbscript)\s*:/i.test(t)) throw new Error(`The game cannot show this ${what}: ${JSON.stringify(s)}`);
  return t;
}
const flatPlan = (layout) => { if (layout.meta.plate === 'sphere') throw new Error('The game\'s maps are flat: a city on a sphere has no plan to cut'); };

/*
 * One dungeon around a stair: the catacombs (or the deeps) in an 80 m square centred on it.
 * Returns { map, stats } with map in mod.v1's map.v1 shape, or null when the stair opens on nothing walkable.
 */
export function octaveDungeon(infra, { kind = 'catacombs', at, others = [], id, name }) {
  const segs = segPoints(infra, kind);
  const { open, x0, z0 } = carve(segs, at[0], at[2]);
  const [si, sj] = cellOf(at, x0, z0);
  open[sj * MAP_N + si] = 1; // the stair itself
  const dist = bfs(open, si, sj);
  // keep only what the stair reaches: anything else is rock you could never walk to
  for (let c = 0; c < open.length; c++) if (dist[c] < 0) open[c] = 0;
  // the way out: the nearest other stair inside the window, else the cell farthest from the start
  let exit = -1, how = 'far';
  const inside = others.map((p) => cellOf(p, x0, z0)).filter(([i, j]) => i > 0 && j > 0 && i < MAP_N - 1 && j < MAP_N - 1 && dist[j * MAP_N + i] > 0);
  if (inside.length) { inside.sort((p, q) => dist[p[1] * MAP_N + p[0]] - dist[q[1] * MAP_N + q[0]] || p[1] - q[1] || p[0] - q[0]); exit = inside[0][1] * MAP_N + inside[0][0]; how = 'stair'; }
  else { let best = 0; for (let c = 0; c < dist.length; c++) if (dist[c] > best) { best = dist[c]; exit = c; } }
  if (exit < 0) return null; // the stair opens on nothing
  // the way out is a door that takes you out, not one you walk through: what lies only beyond it is rock too
  open[exit] = 0;
  const walk = bfs(open, si, sj);
  let reached = 1;
  for (let c = 0; c < open.length; c++) if (walk[c] > 0) reached++; else if (walk[c] < 0) open[c] = 0;
  open[exit] = 1;
  if (reached < 12) return null;
  // what stands in the passages: a lamp where three ways meet, tombs at the dead ends, bones along the way
  const degree = (c) => { const i = c % MAP_N, j = (c - i) / MAP_N; return NEAR4.reduce((t, [di, dj]) => t + open[(j + dj) * MAP_N + i + di], 0); };
  const start = sj * MAP_N + si, entities = [], used = new Set([start, exit]);
  const put = (c, e) => { const i = c % MAP_N, j = (c - i) / MAP_N; entities.push({ ...e, x: i + 0.5, y: j + 0.5 }); used.add(c); };
  const cells = [...open.keys()].filter((c) => open[c] && !used.has(c)).sort((a, b) => dist[a] - dist[b] || a - b);
  // the game's props are solid (js/maps.js deco: 0.35 of a cell, and the player's 0.22), so one in a passage a cell wide
  // stops it: a prop stands only where the way out and every other open cell can still be walked to from the stair
  const clear = (c) => {
    const free = open.slice(); free[c] = 0; free[exit] = 0;
    for (const e of entities) free[(e.y - 0.5) * MAP_N + e.x - 0.5] = 0;
    const d = bfs(free, si, sj);
    return NEAR4.some(([di, dj]) => d[exit + dj * MAP_N + di] >= 0) && free.every((o, k) => !o || d[k] >= 0);
  };
  const spaced = (c, gap) => [...used].every((u) => Math.abs((u % MAP_N) - (c % MAP_N)) + Math.abs(Math.floor(u / MAP_N) - Math.floor(c / MAP_N)) >= gap);
  for (const c of cells) if (entities.length < 14 && degree(c) >= 3 && spaced(c, 6) && clear(c)) put(c, { kind: 'prop', sprite: 'lamp' });
  const deco = kind === 'catacombs' ? ['tomb', 'bones', 'grave'] : ['bones', 'crates', 'gear'];
  let d = 0;
  for (const c of cells) if (entities.length < 30 && degree(c) === 1 && !used.has(c) && spaced(c, 3) && clear(c)) put(c, { kind: 'prop', sprite: deco[d++ % deco.length] });
  for (const c of cells) if (entities.length < 40 && !used.has(c) && dist[c] % 23 === 11 && degree(c) === 2 && spaced(c, 5) && clear(c)) put(c, { kind: 'prop', sprite: 'bones' });
  const rows = [];
  for (let j = 0; j < MAP_N; j++) {
    let row = '';
    for (let i = 0; i < MAP_N; i++) { const c = j * MAP_N + i; row += c === start ? 'S' : c === exit ? 'X' : open[c] ? '.' : '1'; }
    rows.push(row);
  }
  // face the way the passage leaves the stair: 0 east, 90 south (y down), 180 west, 270 north
  const dirs = [[1, 0, 0], [0, 1, 90], [-1, 0, 180], [0, -1, 270]];
  const startDir = (dirs.find(([di, dj]) => open[(sj + dj) * MAP_N + si + di]) ?? dirs[0])[2];
  const deeps = kind === 'deeps';
  const map = {
    id, name: safeText(name, 40), w: MAP_N, h: MAP_N,
    floor: deeps ? 't_stone' : 't_flag', ceil: deeps ? 'c_rock' : 't_stone',
    walls: [deeps ? 't_stone' : 't_catacomb'], rows,
    ambient: deeps ? 0.1 : 0.14, fog: deeps ? 14 : 10, music: deeps ? 'root' : 'mausoleum', startDir, entities,
  };
  return { map, stats: { open: reached + 1, exit: how, steps: dist[exit], lamps: entities.filter((e) => e.sprite === 'lamp').length } };
}

/*
 * A mod of dungeons under one great city. city: a cityOf() with magic.underworld on.
 * opts: { id, name, cityName, catacombs: n (default 2), deeps: n (default 1), version }. Up to 3 maps (the game's limit).
 * Stairs are chosen by how much passage they open on, best first, with windows that do not overlap.
 */
export function toOctaveMod(city, opts = {}) {
  const infra = city.infra, u = infra.underworld ?? {};
  flatPlan(city.layout);
  const id = opts.id, cityName = named(opts.cityName ?? 'the city', 40, 'city name'), version = opts.version ?? '1.0.0';
  if (!/^[a-z][a-z0-9_]{2,23}$/.test(id ?? '')) throw new Error('A mod id is 3-24 characters: a-z, 0-9, _, starting with a letter');
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(version)) throw new Error('A mod version looks like 1.0.0');
  const want = { catacombs: opts.catacombs ?? 2, deeps: opts.deeps ?? 1 };
  if (!Object.values(want).every((n) => Number.isInteger(n) && n >= 0) || want.catacombs + want.deeps < 1) throw new Error('catacombs and deeps are counts of dungeons: whole numbers of 0 or more, at least one between them');
  if (want.catacombs + want.deeps > 3) throw new Error('The game takes at most 3 maps in a mod');
  const maps = [], stats = [], chosen = [];
  for (const kind of ['catacombs', 'deeps']) {
    if (!want[kind]) continue;
    const stairs = kind === 'catacombs' ? (u.catacombs?.entrances ?? []).map((e) => e.pos) : (u.deeps?.shafts ?? []).map((s) => s.pos);
    if (!stairs.length) continue;
    const tried = stairs.map((p, n) => {
      const r = octaveDungeon(infra, { kind, at: p, others: stairs.filter((_, m) => m !== n), id: 'x', name: 'x' });
      return r ? { n, p, open: r.stats.open } : null;
    }).filter(Boolean).sort((a, b) => b.open - a.open || a.n - b.n);
    let k = 0;
    for (const t of tried) {
      if (k >= want[kind]) break;
      if (chosen.some((q) => Math.abs(q[0] - t.p[0]) < MAP_N * CELL && Math.abs(q[2] - t.p[2]) < MAP_N * CELL)) continue;
      k++; chosen.push(t.p);
      // the stair's number is what tells two dungeons apart: a long city name gives way to it
      const stair = kind === 'catacombs' ? `: catacomb stair ${t.n + 1}` : `: the deeps, shaft ${t.n + 1}`, label = named(safeText(cityName, 40 - stair.length) + stair, 40, 'dungeon name');
      const r = octaveDungeon(infra, { kind, at: t.p, others: stairs.filter((_, m) => m !== t.n), id: `${kind === 'catacombs' ? 'c' : 'd'}${t.n + 1}`, name: label });
      maps.push(r.map); stats.push({ kind, stair: t.n, ...r.stats });
    }
  }
  if (!maps.length) {
    const any = u.catacombs?.entrances.length || u.deeps?.shafts.length;
    throw new Error(`No dungeon: ${any ? 'no stair of the kinds asked for opens on enough passage to walk' : u.deeps?.reason ? `no deeps, as ${u.deeps.reason}` : 'the city has no catacombs or deeps (turn on magic.underworld)'}`);
  }
  const chord = city.layout.meta.chord, note = chord?.length > 1 ? `its chord (${chord.map((v) => v.hz).join(' + ')} Hz)` : `its note (${city.layout.meta.frequency} Hz)`;
  const mod = {
    schemaVersion: 1, id, version,
    name: named(opts.name ?? `Under ${cityName}`, 40, 'mod name'), author: 'Cymatic City Engine',
    description: safeText(`The catacombs and deeps under ${cityName}, laid out by ${note}. Engine ${city.layout.meta.engine}.`, 200),
    maps,
  };
  return { mod, stats };
}

// For the tests: the raster steps alone, on a layer of W × H.
export const _raster = { fillPoly, fillSegment };
