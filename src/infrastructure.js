// Underground infrastructure for a generated city: a street graph, service connections for every
// building, gravity sewers with lift stations, looped water mains fed from elevated tanks, a power
// plant with substations and feeders, metro tunnels under the foundations, and utility tunnels for
// arcologies. Pure data in, pure data out; the viewer draws it and the tests check it.
import { mulberry32, octaveBelow, groundOf } from './cymatic-engine.js';
import { DM } from './detmath.js';
import { buildLey, LEY } from './ley.js';
import { nodeParts, gateCheck } from './shell.js';
import { LAYER_RULES, foundationDepth, segBox, streetElement, networkLayers, crownNeeds, crownPoints, foundationLayer, liftInlets, layerClearance, layerCheck, streetSlot, waterSewerPairs, separationCheck } from './layers.js';
import { RIVERS, bedLayer, diveUnder, tunnelNeeds } from './hydrology.js';
import { buildCatacombs, catacombLayer, egressCheck, buildDeeps, deepLayers, deepAccessCheck } from './underworld.js';

const G0 = 9.80665;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len3 = (a) => DM.hypot(a[0], a[1], a[2]);
const norm3 = (a) => { const l = len3(a); return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; };
const dist = (a, b) => len3(sub(a, b));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------------------------------------------------------------- design constants (see utility_networks.md)
export const SEWER = {
  minCover: 1.5,          // m to pipe crown at the start of a run (Illinois 0.9 m cover + pipe)
  maxDepth: 8,            // m, beyond which a lift station is cheaper than digging (unsourced, common practice)
  manningN: 0.013,        // concrete
  fullness: 0.8,          // design pipes to run 80 % full at peak
  perCapitaLpd: 300,      // wastewater incl. infiltration (Utah 380, Saanich 360; towns lower)
  perJobLpd: 60,
  manholeSpacing: 120,    // m (Utah, pipes ≤ 375 mm)
  plantPopulation: 300000,
  diameters: [0.2, 0.25, 0.3, 0.375, 0.45, 0.6, 0.75, 0.9, 1.05, 1.2, 1.5, 1.8, 2.1, 2.4, 3.0],
};
// Ten-State minimum slopes (m/m) by diameter, Earth gravity
const SLOPE_TABLE = [[0.2, 0.004], [0.25, 0.0028], [0.3, 0.0022], [0.375, 0.0015], [0.45, 0.0012], [0.6, 0.0008], [0.75, 0.00058], [0.9, 0.00046]];
export function sewerMinSlope(diameter, gravityRel) {
  let s = SLOPE_TABLE[0][1];
  for (const [d, sl] of SLOPE_TABLE) if (diameter >= d - 1e-9) s = sl;
  if (diameter > 0.9) s = 0.00046 * DM.pow(0.9 / diameter, 1.2);
  return s / gravityRel; // self-cleansing velocity criterion: v = √(8 g R S / f) → S ∝ 1/g
}
// Manning full-flow capacity, with n rescaled by √(g₀/g) so the velocity criterion carries over
function sewerCapacity(D, slope, gravityRel) {
  const A = Math.PI * D * D / 4, R = D / 4;
  return SEWER.fullness * A * (1 / SEWER.manningN) * DM.pow(R, 2 / 3) * Math.sqrt(slope) * Math.sqrt(gravityRel);
}
// Harmon peaking factor (P in thousands)
const harmon = (pop) => 1 + 14 / (4 + Math.sqrt(Math.max(pop, 1) / 1000));

export const WATER = {
  perCapitaLpd: 300, perJobLpd: 60, peakHour: 3.0, maxDay: 1.8,
  minMain: 0.15, designVelocity: 1.5, maxVelocity: 2.5,
  cover: 2.1,             // m to the crown: below frost (1.5 m) and 0.3 m under the 110 kV cable bank (1.5 m + 0.3 m), which crosses it at junctions
  headM: 35,              // ≈ 3.4 bar static at the tap on Earth
  maxTowerHeight: 80,     // taller than this and the zone is pumped instead
  minHeadM: 20,           // ≈ 2.0 bar static: below this a node needs its own (higher) tank
  maxHeadM: 56,           // ≈ 5.5 bar (AWWA 552 kPa): above this a pressure-reducing valve is fitted
  tankSearch: 300,        // m: a tank moves to the highest ground within this distance of its site
  zonePopulation: 25000,
  diameters: [0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0, 1.2, 1.5],
};
export const POWER = {
  kWPerResident: 0.7, kWPerJob: 1.0, peakFactor: 1.6, powerFactor: 0.9,   // ≈1.2 kW per resident all-in at peak
  substationMVA: { town: 30, city: 60, megastructure: 120, alien: 90 },
  loadingLimit: 0.75,     // initial substation count assumes 75 % loading; zones split only when a rating is exceeded
  cableDepth: 0.9, transmissionDepth: 1.5,
  feederClassesMVA: [2, 4, 8, 12, 20, 30, 40, 60, 90, 120, 180],
  transmissionKV: 110, distributionKV: 11,
};
export const TRANSIT = {
  minDepth: 20, diameter: 6.3, clearance: 4.5, minSpacing: 700, maxStations: 24,
  stationLength: 120, stationWidth: 20, corridor: 12,
};
export const UTILIDOR = { width: 3, height: 3, depth: 6 };

// Foundations are a layer like any other: their depth rule lives with the layers.
export { foundationDepth };

// ---------------------------------------------------------------- helpers
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = [k[0], v[0]], lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}
class PointHash {
  constructor(cell) { this.cell = cell; this.map = new Map(); }
  // a cell as one integer (17 bits an axis)
  at(x, y, z) { return ((x + 65536) * 131072 + (y + 65536)) * 131072 + (z + 65536); }
  key(P) { const c = this.cell; return this.at(Math.floor(P[0] / c), Math.floor(P[1] / c), Math.floor(P[2] / c)); }
  add(P, val) { const k = this.key(P); (this.map.get(k) ?? this.map.set(k, []).get(k)).push([P, val]); }
  // all values within r (r ≤ cell · rings)
  near(P, r, rings = 1) {
    const c = this.cell, x0 = Math.floor(P[0] / c), y0 = Math.floor(P[1] / c), z0 = Math.floor(P[2] / c), out = [];
    for (let x = x0 - rings; x <= x0 + rings; x++) for (let y = y0 - rings; y <= y0 + rings; y++) for (let z = z0 - rings; z <= z0 + rings; z++) {
      const arr = this.map.get(this.at(x, y, z)); if (!arr) continue;
      for (const [Q, v] of arr) { const d = dist(P, Q); if (d <= r) out.push([v, d]); }
    }
    return out;
  }
  nearest(P, maxRings = 6) {
    for (let rings = 1; rings <= maxRings; rings++) {
      const got = this.near(P, this.cell * rings, rings);
      if (got.length) { got.sort((a, b) => a[1] - b[1]); return got[0]; }
    }
    return null;
  }
}
// Dijkstra from several sources; returns distance, parent node (toward the source), parent edge and source id.
export function dijkstra(graph, sources, weight = (e) => e.len) {
  const n = graph.nodes.length;
  const d = new Float64Array(n).fill(Infinity), parent = new Int32Array(n).fill(-1), pedge = new Int32Array(n).fill(-1), src = new Int32Array(n).fill(-1);
  const heap = new Heap(), order = [];
  sources.forEach((s, i) => { d[s] = 0; src[s] = i; heap.push(0, s); });
  while (heap.size) {
    const [dd, u] = heap.pop();
    if (dd > d[u]) continue;
    order.push(u); // settled in order of distance: parents always precede their children
    for (const ei of graph.adj[u]) {
      const e = graph.edges[ei], v = e.a === u ? e.b : e.a, w = weight(e, u, v, ei);
      if (dd + w < d[v] - 1e-12) { d[v] = dd + w; parent[v] = u; pedge[v] = ei; src[v] = src[u]; heap.push(d[v], v); }
    }
  }
  return { d, parent, pedge, src, order };
}
// Nodes ordered leaves-first (decreasing distance) so loads can be accumulated toward the sources.
const leavesFirst = (d) => Array.from(d.keys()).filter((i) => Number.isFinite(d[i])).sort((a, b) => d[b] - d[a] || a - b);
// Farthest-point sampling over a candidate node list
function farthestPoints(graph, candidates, k, start) {
  const picked = [start];
  const best = new Float64Array(graph.nodes.length).fill(Infinity);
  while (picked.length < k) {
    const P = graph.nodes[picked[picked.length - 1]].pos;
    let far = -1, farD = -1;
    for (const c of candidates) {
      best[c] = Math.min(best[c], dist(graph.nodes[c].pos, P));
      if (best[c] > farD) { farD = best[c]; far = c; }
    }
    if (far < 0 || farD < 1) break;
    picked.push(far);
  }
  return picked;
}
const pickDiameter = (list, need) => list.find((d) => d >= need - 1e-12) ?? list[list.length - 1];

// ---------------------------------------------------------------- street graph
export function buildStreetGraph(layout) {
  const roads = layout.roads;
  const sphere0 = layout.meta.plate === 'sphere', Rs0 = layout.meta.world.Rs;
  // on terrain, streets meet in plan: positions carry an elevation, the graph is built on their plan projection
  const terrainOn = !!(layout.meta.terrain && layout.meta.terrain.mode !== 'flat');
  const plan = !terrainOn ? (P) => P : sphere0 ? (P) => scale3(norm3(P), Rs0) : (P) => [P[0], 0, P[2]];
  const elevOf = !terrainOn ? () => 0 : sphere0 ? (P) => len3(P) - Rs0 : (P) => P[1];
  const placed = sphere0 ? (M, el) => scale3(norm3(M), Rs0 + el) : (M, el) => [M[0], el, M[2]];
  const nodes = [], index = new Map();
  const key = (P) => { const Q = plan(P); return `${Math.round(Q[0] * 4)},${Math.round(Q[1] * 4)},${Math.round(Q[2] * 4)}`; };
  const nodeOf = (P) => {
    const k = key(P); let id = index.get(k);
    if (id === undefined) { id = nodes.length; index.set(k, id); nodes.push({ pos: P, deg: 0, elev: elevOf(P) }); }
    return id;
  };
  const raw = roads.map((r) => ({ a: nodeOf(r.a), b: nodeOf(r.b), kind: r.kind, w: r.w, bridge: !!r.bridge, era: r.era, ...(r.part ? { more: { part: r.part, ...(r.gate != null ? { gate: r.gate } : null) } } : null) })).filter((e) => e.a !== e.b);
  // split any segment that another node sits on (spoke starts at segment midpoints)
  const hash = new PointHash(40);
  nodes.forEach((n, i) => hash.add(plan(n.pos), i));
  const edges = [];
  const seen = new Set();
  const pushEdge = (a, b, kind, w, bridge = false, era = undefined, more = null) => { // `more`: a shell's part and gate
    if (a === b) return;
    const k = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (seen.has(k)) return;
    seen.add(k);
    const e = { a, b, kind, w, len: dist(nodes[a].pos, nodes[b].pos) };
    if (bridge) e.bridge = true;
    if (era != null) e.era = era; // a chord's street keeps the voice that laid it
    if (more) { e.part = more.part; if (more.gate != null) e.gate = more.gate; }
    edges.push(e);
  };
  for (const e of raw) {
    const A = plan(nodes[e.a].pos), B = plan(nodes[e.b].pos), ab = sub(B, A), L2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
    const mid = scale3(add(A, B), 0.5), splits = [];
    for (const [ni] of hash.near(mid, Math.sqrt(L2) / 2 + 0.5, 1)) {
      if (ni === e.a || ni === e.b) continue;
      const ap = sub(plan(nodes[ni].pos), A), t = (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / L2;
      if (t <= 0.02 || t >= 0.98) continue;
      const perp = len3(sub(ap, scale3(ab, t)));
      if (perp < 0.5) splits.push([t, ni]);
    }
    splits.sort((x, y) => x[0] - y[0]);
    let prev = e.a;
    for (const [, ni] of splits) { pushEdge(prev, ni, e.kind, e.w, e.bridge, e.era, e.more); prev = ni; }
    pushEdge(prev, e.b, e.kind, e.w, e.bridge, e.era, e.more);
  }
  // junctions where streets cross without sharing a node (spokes across rings, spokes across spokes)
  {
    const sphere = sphere0, Rs = Rs0;
    const cell = 40, ehash = new Map();
    const ekey = (x, z, y) => `${x},${y},${z}`;
    const cellsOf = (e) => {
      const A = plan(nodes[e.a].pos), B = plan(nodes[e.b].pos), out = [];
      const x0 = Math.floor(Math.min(A[0], B[0]) / cell), x1 = Math.floor(Math.max(A[0], B[0]) / cell);
      const z0 = Math.floor(Math.min(A[2], B[2]) / cell), z1 = Math.floor(Math.max(A[2], B[2]) / cell);
      const y0 = sphere ? Math.floor(Math.min(A[1], B[1]) / cell) : 0, y1 = sphere ? Math.floor(Math.max(A[1], B[1]) / cell) : 0;
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) out.push(ekey(x, z, y));
      return out;
    };
    edges.forEach((e, i) => { for (const k of cellsOf(e)) (ehash.get(k) ?? ehash.set(k, []).get(k)).push(i); });
    const splits = edges.map(() => []);
    const tested = new Set();
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      for (const k of cellsOf(e)) for (const j of ehash.get(k)) {
        if (j <= i) continue;
        const pk = i * edges.length + j; if (tested.has(pk)) continue; tested.add(pk);
        const f = edges[j];
        if (e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) continue;
        // closest approach of the two segments; a crossing has interior parameters and near-zero gap
        const P = plan(nodes[e.a].pos), Q = plan(nodes[f.a].pos), u = sub(plan(nodes[e.b].pos), P), v = sub(plan(nodes[f.b].pos), Q), w = sub(P, Q);
        const a = u[0] * u[0] + u[1] * u[1] + u[2] * u[2], b = u[0] * v[0] + u[1] * v[1] + u[2] * v[2], c = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
        const d = u[0] * w[0] + u[1] * w[1] + u[2] * w[2], g2 = v[0] * w[0] + v[1] * w[1] + v[2] * w[2], den = a * c - b * b;
        if (den < 1e-9) continue;
        const t = (b * g2 - c * d) / den, r = (a * g2 - b * d) / den;
        if (t <= 0.03 || t >= 0.97 || r <= 0.03 || r >= 0.97) continue;
        const X = add(P, scale3(u, t)), Y = add(Q, scale3(v, r));
        if (dist(X, Y) > 1.0) continue;
        let M = scale3(add(X, Y), 0.5);
        if (sphere) M = scale3(norm3(M), Rs);
        let el = 0;
        if (terrainOn) {
          // the junction sits on the ground: elevation interpolated along both streets
          const ea = nodes[e.a].elev + t * (nodes[e.b].elev - nodes[e.a].elev), fb = nodes[f.a].elev + r * (nodes[f.b].elev - nodes[f.a].elev);
          el = 0.5 * (ea + fb); M = placed(M, el);
        }
        const id = nodes.length; nodes.push({ pos: M, deg: 0, elev: el });
        splits[i].push([t, id]); splits[j].push([r, id]);
      }
    }
    if (splits.some((x) => x.length)) {
      const old = edges.splice(0, edges.length); seen.clear();
      old.forEach((e, i) => {
        const sp = splits[i].sort((x, y) => x[0] - y[0]);
        let prev = e.a;
        for (const [, id] of sp) { pushEdge(prev, id, e.kind, e.w, e.bridge, e.era, e.part ? e : null); prev = id; }
        pushEdge(prev, e.b, e.kind, e.w, e.bridge, e.era, e.part ? e : null);
      });
    }
  }
  // connect stray components to the main one with short service roads
  const comp = new Int32Array(nodes.length).fill(-1); let nc = 0;
  const adj = nodes.map(() => []);
  edges.forEach((e, i) => { adj[e.a].push(i); adj[e.b].push(i); });
  for (let s = 0; s < nodes.length; s++) {
    if (comp[s] >= 0) continue;
    const stack = [s]; comp[s] = nc;
    while (stack.length) { const u = stack.pop(); for (const ei of adj[u]) { const e = edges[ei], v = e.a === u ? e.b : e.a; if (comp[v] < 0) { comp[v] = nc; stack.push(v); } } }
    nc++;
  }
  const sizes = new Array(nc).fill(0); for (const c of comp) sizes[c]++;
  // with a shell the main component is the one the gates stand in: it has a street in both parts for strays to join
  const gateEdge = layout.meta.shell ? edges.find((e) => e.gate != null) : null;
  const main = gateEdge ? comp[gateEdge.a] : sizes.indexOf(Math.max(...sizes));
  const spacing = Math.sqrt(layout.meta.world.area / Math.max(1, nodes.length));
  const mainHash = new PointHash(Math.max(100, 4 * spacing));
  const mainNodes = [];
  nodes.forEach((n, i) => { if (comp[i] === main) { mainHash.add(n.pos, i); mainNodes.push(i); } });
  // with a shell a stray street joins the network of its own part: only a gate goes through the wall
  const sides = layout.meta.shell ? nodeParts(nodes, layout.meta) : null, sideHash = {}, sideNodes = { shell: [], interior: [] };
  if (sides) for (const i of mainNodes) { (sideHash[sides[i]] ??= new PointHash(Math.max(100, 4 * spacing))).add(nodes[i].pos, i); sideNodes[sides[i]].push(i); }
  let connectors = 0;
  // Utilities run under these links, so a link keeps off the buildings: a piece whose shortest link to the main one
  // would pass under a footprint waits, then takes the shortest link that passes under none, to the main piece or to
  // any piece joined to it by then. Only one that no clear link reaches keeps its shortest.
  // A megastructure's links are corridors through the building itself, hundreds of metres long: those stay as they are.
  const corridors = layout.meta.arcology ?? layout.meta.preset === 'megastructure';
  const LINK_W = 4, underBuilding = corridors ? () => false : footprintTest(layout, LINK_W / 2);
  const members = Array.from({ length: nc }, () => []);
  nodes.forEach((_, i) => members[comp[i]].push(i));
  const link = ([i, j]) => { pushEdge(i, j, corridors ? 'corridor' : 'service', LINK_W); connectors++; };
  const joined = new PointHash(mainHash.cell), joinPiece = (c) => { for (const i of members[c]) joined.add(nodes[i].pos, i); };
  let waiting = [];
  for (let c = 0; c < nc; c++) {
    if (c === main) continue;
    let bestPair = null;
    const side = sides && sideNodes[sides[members[c][0]]].length ? sides[members[c][0]] : null, toHash = side ? sideHash[side] : mainHash, toNodes = side ? sideNodes[side] : mainNodes;
    for (const i of members[c]) {
      const got = toHash.nearest(nodes[i].pos, 3);
      if (got && (!bestPair || got[1] < bestPair[2])) bestPair = [i, got[0], got[1]];
    }
    if (!bestPair) {
      // far from everything: brute force from the component's centroid
      const cen = members[c].reduce((a, i) => add(a, nodes[i].pos), [0, 0, 0]).map((x) => x / members[c].length);
      const j = toNodes.reduce((m, i) => (dist(nodes[i].pos, cen) < dist(nodes[m].pos, cen) ? i : m), toNodes[0]);
      const i = members[c].reduce((m, k) => (dist(nodes[k].pos, nodes[j].pos) < dist(nodes[m].pos, nodes[j].pos) ? k : m), members[c][0]);
      bestPair = [i, j, dist(nodes[i].pos, nodes[j].pos)];
    }
    if (underBuilding(nodes[bestPair[0]].pos, nodes[bestPair[1]].pos)) { waiting.push({ c, shortest: bestPair }); continue; }
    link(bestPair); joinPiece(c);
  }
  if (waiting.length) joinPiece(main);
  for (let moved = true; waiting.length && moved;) {
    moved = false;
    const still = [];
    for (const w of waiting) {
      const reach = Math.min(LINK_REACH, Math.max(4 * w.shortest[2], 2 * spacing)), cands = [];
      for (const i of members[w.c]) for (const [j, d] of joined.near(nodes[i].pos, reach, Math.ceil(reach / joined.cell))) cands.push([i, j, d]);
      cands.sort((x, y) => x[2] - y[2] || x[0] - y[0] || x[1] - y[1]);
      const clear = cands.find(([i, j]) => !underBuilding(nodes[i].pos, nodes[j].pos));
      if (clear) { link(clear); joinPiece(w.c); moved = true; } else still.push(w);
    }
    waiting = still;
  }
  for (const w of waiting) link(w.shortest);
  const adj2 = nodes.map(() => []);
  edges.forEach((e, i) => { adj2[e.a].push(i); adj2[e.b].push(i); nodes[e.a].deg++; nodes[e.b].deg++; });
  return { nodes, edges, adj: adj2, connectors };
}

// ---------------------------------------------------------------- wards
// Gravity at a street node, and the gravity the water head rules see there (a ward's `pressure` multiplies the
// head a pressure needs, so it divides the gravity those rules use). The world's value unless the node is warded.
export function wardGravity(meta) {
  const g = meta.gravity ?? 1, wards = meta.magic?.wards;
  if (!wards?.length) return { g, on: false, gAt: () => g, headGAt: () => g };
  const gs = wards.map((w) => g * w.gravity), hs = wards.map((w) => (g * w.gravity) / w.pressure);
  return { g, on: true, gAt: (node) => (node.ward == null ? g : gs[node.ward]), headGAt: (node) => (node.ward == null ? g : hs[node.ward]) };
}
// Streets are nodal lines, the borders between districts, so a street node has no district of its own: it takes the
// ward holding the most floor area among the buildings it serves (a tie goes to no ward, then to the lower index),
// and a node that serves nothing is unwarded. A ward over everything ("all") holds every node.
function wardNodes(graph, layout, laterals, areaOf) {
  const wards = layout.meta.magic?.wards;
  if (!wards?.length) return;
  const all = wards.findIndex((w) => w.where === 'all');
  if (all >= 0) { for (const n of graph.nodes) n.ward = all; return; }
  const share = graph.nodes.map(() => null);
  for (const l of laterals) {
    const w = layout.buildings[l.building].ward ?? -1, m = share[l.node] ?? (share[l.node] = new Map());
    m.set(w, (m.get(w) ?? 0) + areaOf[l.building]);
  }
  share.forEach((m, i) => {
    if (!m) return;
    let best = -1, top = m.get(-1) ?? 0;
    for (let w = 0; w < wards.length; w++) if ((m.get(w) ?? 0) > top) { top = m.get(w); best = w; }
    if (best >= 0) graph.nodes[i].ward = best;
  });
}

// The ground at a plan position as the nearest street has it (its surface, level across).
function streetGround(layout, graph) {
  const sphere = layout.meta.plate === 'sphere', flat = (P) => (sphere ? P : [P[0], 0, P[2]]), size = 80, hash = new PointHash(size);
  graph.nodes.forEach((n, i) => { if (graph.adj[i].length) hash.add(flat(n.pos), i); });
  return (P) => {
    const n = hash.nearest(flat(P), 60)?.[0]; if (n === undefined) return P;
    let best = Infinity, elev = graph.nodes[n].elev ?? 0;
    for (const k of graph.adj[n]) {
      const e = graph.edges[k], A = flat(graph.nodes[e.a].pos), ab = sub(flat(graph.nodes[e.b].pos), A), ap = sub(flat(P), A);
      const t = clamp((ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / (ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1), 0, 1), d = len3(sub(ap, scale3(ab, t)));
      if (d < best) { best = d; elev = (graph.nodes[e.a].elev ?? 0) * (1 - t) + (graph.nodes[e.b].elev ?? 0) * t; }
    }
    return sphere ? scale3(norm3(P), layout.meta.world.Rs + elev) : [P[0], elev, P[2]];
  };
}

// ---------------------------------------------------------------- main entry
export function buildInfrastructure(layout) {
  const t0 = Date.now();
  const meta = layout.meta, pr = layout.presetParams ?? null;
  const base = meta.base ?? meta.preset;
  const g = meta.gravity, arcology = meta.arcology ?? base === 'megastructure', town = base === 'town';
  const sphere = meta.plate === 'sphere';
  const upAt = (P) => (sphere ? norm3(P) : [0, 1, 0]);
  const graph = buildStreetGraph(layout);
  const N = graph.nodes.length;
  // an arcology's boulevards and corridors carry their utilities in utility tunnels
  const carriedEdge = (e) => arcology && (e.kind === 'boulevard' || e.kind === 'corridor');
  // rivers and lakes (terrain.rivers): their beds are a layer every network passes under, and `bedUnder` is how far
  // below each street the lowest bed under it lies; where that is too deep to dig, the networks go round
  const bedUnder = layout.rivers ? new Float64Array(graph.edges.length) : null;
  const beds = bedUnder ? [bedLayer(layout, graph, bedUnder)] : [];
  // (the links that join stray pieces are laid after the plan's bridges: one over water is a bridge too)
  if (bedUnder) graph.edges.forEach((e, i) => { if (bedUnder[i] > 0) { e.bedUnder = bedUnder[i]; if (e.kind === 'service' || e.kind === 'corridor') e.bridge = true; } });
  const tooDeep = (e) => e.bedUnder > RIVERS.deepest;
  // the ground at a plan position off the streets (a riverbank, the plate over a deep road): the terrain itself, or, over
  // a heightmap, whose data a layout does not keep, the nearest street's
  let liftTo = null;
  const ground = () => (liftTo ??= groundOf(layout) ?? streetGround(layout, graph));
  const rng = mulberry32((meta.seed ^ 0x5bd1e995) >>> 0);

  // ---- service connections and loads
  // cell size follows node density so the nearest-node search stays a few cells wide
  const nodeHash = new PointHash(Math.max(40, 2.5 * Math.sqrt(meta.world.area / Math.max(1, N))));
  // (a street corner out over deep water serves nobody and holds nothing)
  graph.nodes.forEach((n, i) => { if (!beds.length || !graph.adj[i].length || graph.adj[i].some((k) => !tooDeep(graph.edges[k]))) nodeHash.add(n.pos, i); });
  const laterals = [], areaOf = meta.magic?.wards?.length ? [] : null;
  const resAt = new Float64Array(N), jobsAt = new Float64Array(N), bAt = new Int32Array(N);
  const shapeVolume = { block: 1, house: 1, tower: 1, terrace: 1, pod: 0.785, dome: 0.5, spire: 0.33 };
  const resShare = { residential: 0.9, mixed: 0.5, core: 0.25, green: 0 };
  layout.buildings.forEach((b, bi) => {
    const hit = nodeHash.nearest(b.pos, 12);
    if (!hit) return;
    const area = b.w * b.d * (shapeVolume[b.shape] ?? 1) * b.floors * 0.7 * (arcology ? 0.25 : 1);
    const share = arcology ? 0.75 : resShare[b.zone] ?? 0.5;
    const res = (area * share) / 45, jobs = (area * (1 - share)) / 15;
    resAt[hit[0]] += res; jobsAt[hit[0]] += jobs; bAt[hit[0]]++;
    laterals.push({ building: bi, node: hit[0], length: hit[1], residents: res, jobs });
    if (areaOf) areaOf[bi] = area;
  });
  const terrainOn = !!(meta.terrain && meta.terrain.mode !== 'flat');
  // wards: gravity and head rules are read at the node; without wards these return the world's g
  wardNodes(graph, layout, laterals, areaOf);
  const wg = wardGravity(meta), gOf = (i) => wg.gAt(graph.nodes[i] ?? {}), headG = (i) => wg.headGAt(graph.nodes[i] ?? {});
  // head rules differ from node to node only under a ward that covers part of the plan; then the tanks are sized
  // and split by the customers they serve, as they are on terrain
  const headsVary = wg.on && graph.nodes.some((n) => wg.headGAt(n) !== headG(0));
  const zoned = terrainOn || headsVary;
  const population = resAt.reduce((s, x) => s + x, 0), jobs = jobsAt.reduce((s, x) => s + x, 0);
  const loadNodes = []; for (let i = 0; i < N; i++) if (bAt[i]) loadNodes.push(i);
  const centre = sphere ? [0, meta.world.Rs, 0] : [0, 0, 0];
  const perimeter = []; for (const e of graph.edges) if (e.kind === 'wall') { perimeter.push(e.a); }
  let siteCandidates = perimeter.length ? [...new Set(perimeter)] : graph.nodes.map((_, i) => i).filter((i) => !bAt[i] || sphere);
  // the shores: the pieces of the street graph that hold together along the streets `use` lets through. Which one each
  // node stands on, and the largest
  const shoresOf = (use) => {
    const part = new Int32Array(N).fill(-1), sizes = [];
    for (let s = 0; s < N; s++) { if (part[s] >= 0) continue; const st = [s]; part[s] = sizes.length; let n = 0; while (st.length) { const u = st.pop(); n++; for (const k of graph.adj[u]) { const e = graph.edges[k], v = e.a === u ? e.b : e.a; if (use(k) && part[v] < 0) { part[v] = sizes.length; st.push(v); } } } sizes.push(n); }
    return { part, main: sizes.indexOf(sizes.reduce((a, b) => Math.max(a, b), 0)) };
  };
  const everySite = siteCandidates;
  if (beds.length) { // plants stand where every street out does not cross deep water
    const { part, main } = shoresOf((k) => !tooDeep(graph.edges[k])), dry = siteCandidates.filter((i) => part[i] === main);
    if (dry.length) siteCandidates = dry;
  }
  const nearestNode = (P) => nodeHash.nearest(P, 40)[0];
  const cornerStart = siteCandidates.reduce((m, i) => (graph.nodes[i].pos[0] + graph.nodes[i].pos[2] - graph.nodes[i].pos[1] < graph.nodes[m].pos[0] + graph.nodes[m].pos[2] - graph.nodes[m].pos[1] ? i : m), siteCandidates[0]);

  const elev = Float64Array.from(graph.nodes, (n) => n.elev ?? 0);
  // pressure limits are pressures: the heads that give them scale as 1/g, like the tank height
  const minHeadAt = (i) => WATER.minHeadM / headG(i), maxHeadAt = (i) => WATER.maxHeadM / headG(i);
  // bridges carry no trench: utilities avoid them where a ground route exists
  const trenchWeight = (e) => (tooDeep(e) ? 1e5 : e.bedUnder ? 20 : e.bridge ? 4 : 1) * e.len;
  const cableWeight = beds.length ? trenchWeight : (e) => e.len; // cables run in the bridge decks unless there are beds to pass under

  // ---- sewer: multi-source shortest-path forest toward treatment plants, then size and deepen leaves-first
  // on terrain the pipes follow true inverts: ground elevation minus depth, falling at least the self-cleansing slope
  // `round`: streets that no sewer takes: over water too deep to dig under, and where a run came out too deep
  const round = new Set();
  graph.edges.forEach((e, i) => { if (tooDeep(e)) round.add(i); });
  const routeSewers = () => {
    const shore = round.size ? shoresOf((i) => !round.has(i)) : null;
    const k = Math.max(1, Math.ceil(population / SEWER.plantPopulation));
    let sites = siteCandidates, start = cornerStart;
    if (terrainOn) {
      // treatment plants sit on the lowest ground available at the perimeter
      const byElev = [...siteCandidates].sort((a, b) => elev[a] - elev[b]);
      sites = byElev.slice(0, Math.max(k * 3, Math.ceil(byElev.length * 0.3)));
      start = byElev[0];
    }
    const plantNodes = farthestPoints(graph, sites, k, start);
    // a sewer goes round deep water, never under it. A shore that streets reach only over such water has no way round:
    // it treats its own sewage, at the lowest free corner it has
    if (shore) {
      const served = new Set(plantNodes.map((n) => shore.part[n])), lowest = new Map(), better = (i, j) => j === undefined || elev[i] < elev[j];
      for (const i of loadNodes) if (!served.has(shore.part[i])) lowest.set(shore.part[i], undefined);
      for (const list of [everySite, loadNodes]) { // (a built corner only where no other is free)
        const found = new Map();
        for (const i of list) { const p = shore.part[i]; if (lowest.has(p) && lowest.get(p) === undefined && better(i, found.get(p))) found.set(p, i); }
        for (const [p, i] of found) lowest.set(p, i);
      }
      for (const [, i] of [...lowest].sort((a, b) => a[0] - b[0])) plantNodes.push(i);
    }
    // routing prefers runs that fall toward the plant: climbing costs lift stations, so uphill length is weighted
    const sewerWeight = terrainOn
      ? (e, from, to) => trenchWeight(e) * (1 + 25 * Math.max(0, (elev[from] - elev[to]) / e.len))
      : trenchWeight;
    const { d, parent, pedge, src } = dijkstra(graph, plantNodes, (e, from, to, i) => (round.has(i) ? Infinity : sewerWeight(e, from, to)));
    const order = leavesFirst(d);
    return { plantNodes, d, parent, pedge, src, order };
  };
  let sewerRoute = routeSewers();
  const sewerPlantPos = sewerRoute.plantNodes.map((n) => graph.nodes[n].pos);

  // ---- water: elevated tanks per pressure zone, treatment plant at the perimeter, looped mains
  const water = (() => {
    // a tank stands as tall as the design pressure needs where it stands; past the limit its zone is pumped
    const towerHeightAt = (i) => Math.min(WATER.headM / headG(i), WATER.maxTowerHeight);
    const pumpedAt = (i) => WATER.headM / headG(i) > WATER.maxTowerHeight;
    const k = Math.max(1, Math.ceil(population / WATER.zonePopulation));
    const start = loadNodes.length ? loadNodes.reduce((m, i) => (dist(graph.nodes[i].pos, centre) < dist(graph.nodes[m].pos, centre) ? i : m), loadNodes[0]) : 0;
    // on terrain a tank moves to the highest ground near its site, so the zone below it is fed by gravity
    const highGround = (n, taken = null) => {
      if (!terrainOn) return n;
      let best = -1;
      for (const [i] of nodeHash.near(graph.nodes[n].pos, WATER.tankSearch, Math.ceil(WATER.tankSearch / nodeHash.cell) + 1)) {
        if (taken && taken.includes(i)) continue;
        if (best < 0 || elev[i] > elev[best]) best = i;
      }
      return best < 0 ? n : best;
    };
    let towerNodes = farthestPoints(graph, loadNodes.length ? loadNodes : [start], k, start).map((n) => highGround(n));
    towerNodes = [...new Set(towerNodes)];
    let { d, parent, pedge, src } = dijkstra(graph, towerNodes, trenchWeight);
    // static pressure head (m) at a node from its zone's tank; the tank's elevation counts, and a tank on a hill is
    // built only as tall as its zone needs (the median customer still gets the design head)
    let tankHeight = [];
    const sizeTanks = () => {
      tankHeight = towerNodes.map((t) => towerHeightAt(t));
      if (!zoned) return;
      // zoneNeed: the grade line that gives every customer of the zone its minimum head (the highest customer's, on
      // terrain; under wards the customer whose ward asks for the most head)
      const zoneElevs = towerNodes.map(() => []), zoneNeed = towerNodes.map(() => -Infinity);
      for (const i of loadNodes) if (src[i] >= 0) { zoneElevs[src[i]].push(elev[i]); zoneNeed[src[i]] = Math.max(zoneNeed[src[i]], minHeadAt(i) + elev[i]); }
      towerNodes.forEach((t, zi) => {
        const z = zoneElevs[zi].sort((a, b) => a - b); if (!z.length) return;
        const median = z[z.length >> 1], towerHeight = towerHeightAt(t);
        // the median customer gets the design head, and the highest customer still gets the minimum; a tank that would
        // have to stand taller than the design height to manage that is pumped (up to the tall-tank limit)
        tankHeight[zi] = clamp(Math.max(towerHeight - (elev[t] - median), zoneNeed[zi] - elev[t]), terrainOn ? 10 : 0, Math.max(towerHeight, WATER.maxTowerHeight));
      });
    };
    sizeTanks();
    const staticHead = (i) => (src[i] < 0 ? 0 : elev[towerNodes[src[i]]] + tankHeight[src[i]] - elev[i]);
    // static head at every node with pressure-reducing valves placed along the forest: where a run has dropped so far
    // below its tank that the head passes the limit, a valve resets the hydraulic grade line to the design head and
    // the nodes below it see that instead; a branch that climbs again out of a basin can still run short, which the
    // zone loop fixes with a tank of its own
    const outletAt = (i) => Math.min(towerHeightAt(i), maxHeadAt(i));
    const prvHeads = () => {
      const heads = new Float64Array(N), prvList = [];
      for (let i = 0; i < N; i++) heads[i] = src[i] >= 0 ? staticHead(i) : towerHeightAt(i);
      if (!zoned) return { heads, prvs: prvList };
      const kids = new Map();
      for (let i = 0; i < N; i++) if (parent[i] >= 0) (kids.get(parent[i]) ?? kids.set(parent[i], []).get(parent[i])).push(i);
      // the grade line the customers downstream of each node need (the highest one's ground plus its minimum head), so
      // a valve's set point can be chosen to keep them served
      const subNeed = new Float64Array(N).fill(-Infinity);
      for (const u of leavesFirst(d)) { subNeed[u] = Math.max(subNeed[u], bAt[u] ? minHeadAt(u) + elev[u] : -Infinity); if (parent[u] >= 0) subNeed[parent[u]] = Math.max(subNeed[parent[u]], subNeed[u]); }
      for (const t of towerNodes) {
        const stack = [[t, Infinity]]; // [node, hydraulic grade line (absolute) after the last valve upstream]
        while (stack.length) {
          const [u, hgl] = stack.pop();
          let h = hgl;
          if (h !== Infinity) heads[u] = Math.min(heads[u], h - elev[u]);
          if (heads[u] > maxHeadAt(u) + 1e-9) {
            // set point: the design head, raised as far as the limit allows when the run climbs again below the valve
            const need = Number.isFinite(subNeed[u]) ? subNeed[u] - elev[u] + 0.01 : 0;
            const outletHead = outletAt(u), out = clamp(Math.max(outletHead, need), outletHead, maxHeadAt(u));
            prvList.push({ node: u, pos: graph.nodes[u].pos, inletHeadM: heads[u], outletHeadM: out }); heads[u] = out; h = elev[u] + out;
          }
          for (const v of kids.get(u) ?? []) stack.push([v, h]);
        }
      }
      return { heads, prvs: prvList };
    };
    for (let iter = 0; iter < 48; iter++) {
      if (terrainOn) {
        // each tank climbs to the highest customer of the zone it ended up serving (a hill in the zone beats the rim)
        let moved = false;
        const top = new Int32Array(towerNodes.length).fill(-1);
        for (const i of loadNodes) { const z = src[i]; if (z >= 0 && (top[z] < 0 || elev[i] > elev[top[z]])) top[z] = i; }
        towerNodes = towerNodes.map((t, z) => (top[z] >= 0 && elev[top[z]] > elev[t] + 1 && !towerNodes.includes(top[z]) ? (moved = true, top[z]) : t));
        if (moved) { ({ d, parent, pedge, src } = dijkstra(graph, towerNodes, trenchWeight)); sizeTanks(); }
      }
      const zp = new Float64Array(towerNodes.length);
      for (const i of loadNodes) if (src[i] >= 0) zp[src[i]] += resAt[i];
      const far = new Int32Array(towerNodes.length).fill(-1), farD = new Float64Array(towerNodes.length).fill(-1);
      for (const i of loadNodes) { const z = src[i]; if (z >= 0 && d[i] > farD[z]) { farD[z] = d[i]; far[z] = i; } }
      const extra = [];
      for (let z = 0; z < towerNodes.length; z++) if (zp[z] > 2 * WATER.zonePopulation && farD[z] > 300) extra.push(highGround(far[z], towerNodes));
      if (zoned) {
        // ground too high for its tank (or a ward that asks for more head than its tank gives): a new tank on the
        // highest starved node serves the high zone. Under wards a node no tank could serve is left to the check.
        const { heads } = prvHeads();
        if (!headsVary) {
          let hi = -1;
          for (const i of loadNodes) if (heads[i] < minHeadAt(i) - 1e-6 && (hi < 0 || elev[i] > elev[hi])) hi = i;
          if (hi >= 0) extra.push(hi); // a tank of its own at the highest starved customer: nothing else is sure to reach it
        } else {
          // under wards the starved customers sit in patches all over the plan: each zone with any gets a tank at its
          // neediest one (highest grade line needed), so the patches are served in a few rounds rather than one by one
          const worst = new Int32Array(towerNodes.length).fill(-1);
          for (const i of loadNodes) {
            if (pumpedAt(i) || heads[i] >= minHeadAt(i) - 1e-6 || src[i] < 0) continue; // a pumped ward's pumps make up the head
            const z = src[i], w = worst[z];
            if (w < 0 || minHeadAt(i) + elev[i] > minHeadAt(w) + elev[w]) worst[z] = i;
          }
          for (const i of worst) if (i >= 0) extra.push(i);
        }
      }
      const fresh = [...new Set(extra)].filter((n) => !towerNodes.includes(n));
      if (!fresh.length) break;
      towerNodes = [...towerNodes, ...fresh];
      ({ d, parent, pedge, src } = dijkstra(graph, towerNodes, trenchWeight));
      sizeTanks();
    }
    const order = leavesFirst(d);
    const demand = new Float64Array(N); // m³/s average
    const mains = new Map(); // edge index → main
    const zoneDemand = new Float64Array(towerNodes.length), zonePop = new Float64Array(towerNodes.length);
    for (const u of order) {
      demand[u] += (resAt[u] * WATER.perCapitaLpd + jobsAt[u] * WATER.perJobLpd) / 86400 / 1000;
      if (parent[u] < 0) { zoneDemand[src[u]] = demand[u]; zonePop[src[u]] += resAt[u]; continue; }
      zonePop[src[u]] += resAt[u];
      const peak = demand[u] * WATER.peakHour, e = graph.edges[pedge[u]];
      if (e.bedUnder && !(demand[u] > 0)) continue; // nobody is served beyond this crossing
      const need = Math.sqrt((4 * peak) / (Math.PI * WATER.designVelocity));
      const D = Math.max(WATER.minMain, pickDiameter(WATER.diameters, need));
      mains.set(pedge[u], { edge: pedge[u], a: u, b: parent[u], tree: [u, parent[u]], length: e.len, diameter: D, flow: peak, distFlow: peak, velocity: peak / (Math.PI * D * D / 4), depth: WATER.cover, kind: 'distribution', zone: src[u] });
      demand[parent[u]] += demand[u];
    }
    // loop mains: every remaining street gets a 150 mm main so no zone dead-ends
    // (a loop is a spare way round, not worth a crossing under a river: only the mains that feed someone make one)
    graph.edges.forEach((e, i) => { if (!mains.has(i) && e.kind !== 'service' && !e.bedUnder) mains.set(i, { edge: i, a: e.a, b: e.b, length: e.len, diameter: WATER.minMain, flow: 0, velocity: 0, depth: WATER.cover, kind: 'loop', zone: -1 }); });
    // treatment plant: perimeter site farthest from the sewer plants, trunk mains to every tower
    const plantNode = siteCandidates.reduce((m, i) => {
      const dm = Math.min(...sewerPlantPos.map((P) => dist(graph.nodes[i].pos, P))), db = Math.min(...sewerPlantPos.map((P) => dist(graph.nodes[m].pos, P)));
      return dm > db ? i : m;
    }, siteCandidates[0]);
    const trunk = dijkstra(graph, [plantNode], cableWeight);
    const trunkFlow = new Map();
    towerNodes.forEach((t, zi) => {
      for (let u = t; trunk.parent[u] >= 0; u = trunk.parent[u]) trunkFlow.set(trunk.pedge[u], (trunkFlow.get(trunk.pedge[u]) ?? 0) + zoneDemand[zi] * WATER.maxDay);
    });
    const trunkMains = [];
    for (const [ei, flow] of trunkFlow) {
      const e = graph.edges[ei], cur = mains.get(ei);
      const need = Math.sqrt((4 * flow) / (Math.PI * 2.0));
      // more than the largest pipe can carry at 2 m/s runs as parallel barrels in the same trench
      const Dmax = WATER.diameters[WATER.diameters.length - 1];
      const barrels = Math.max(1, Math.ceil((need * need) / (Dmax * Dmax)));
      const D = Math.max(0.3, pickDiameter(WATER.diameters, need / Math.sqrt(barrels)), cur?.diameter ?? 0);
      const a = trunk.parent[e.a] === e.b ? e.b : e.a, b = a === e.a ? e.b : e.a; // flow runs away from the plant
      const m = { edge: ei, a, b, tree: cur?.tree ?? null, distFlow: cur?.distFlow ?? 0, length: e.len, diameter: D, barrels, flow: Math.max(flow, cur?.flow ?? 0), velocity: 0, depth: WATER.cover, kind: 'trunk', zone: cur?.zone ?? -1 };
      m.velocity = m.flow / (barrels * Math.PI * m.diameter * m.diameter / 4);
      mains.set(ei, m); trunkMains.push(m);
    }
    const towers = towerNodes.map((n, zi) => ({ node: n, pos: graph.nodes[n].pos, elev: elev[n], height: tankHeight[zi], pumped: pumpedAt(n) || tankHeight[zi] > towerHeightAt(n) + 1e-9, storageM3: zoneDemand[zi] * 86400, served: Math.round(zonePop[zi]), demandM3Day: zoneDemand[zi] * 86400 }));
    // static head per node (m of water) with the pressure-reducing valves in place
    const { heads: nodeHeadM, prvs } = prvHeads();
    const nodeHead = new Float64Array(N);
    for (const m of mains.values()) { nodeHead[m.a] = (1000 * G0 * headG(m.a) * nodeHeadM[m.a]) / 1e5; nodeHead[m.b] = (1000 * G0 * headG(m.b) * nodeHeadM[m.b]) / 1e5; } // bar, static
    const plant = { node: plantNode, pos: graph.nodes[plantNode].pos, capacityM3Day: zoneDemand.reduce((s, x) => s + x, 0) * 86400 * WATER.maxDay };
    // the design tank height: one figure for the world, the tallest where wards differ
    const towerHeight = headsVary ? towerNodes.reduce((m, t) => Math.max(m, towerHeightAt(t)), 0) : towerHeightAt(0);
    const pumped = headsVary ? towerNodes.some((t) => pumpedAt(t)) : pumpedAt(0);
    return { towers, plant, mains: [...mains.values()], nodeHead, nodeHeadM, prvs, towerHeight, pumped };
  })();

  // ---- power: plant, substations sized to their zones, feeders, transmission
  const power = (() => {
    const rating = POWER.substationMVA[base] ?? 60;
    const loadAt = new Float64Array(N);
    for (let i = 0; i < N; i++) loadAt[i] = ((resAt[i] * POWER.kWPerResident + jobsAt[i] * POWER.kWPerJob) * POWER.peakFactor) / 1000 / POWER.powerFactor; // MVA
    const peakMVA = loadAt.reduce((s, x) => s + x, 0);
    const start = loadNodes.length ? loadNodes.reduce((m, i) => (loadAt[i] > loadAt[m] ? i : m), loadNodes[0]) : 0;
    let subs = farthestPoints(graph, loadNodes.length ? loadNodes : [start], Math.max(1, Math.ceil(peakMVA / (rating * POWER.loadingLimit))), start);
    let forest, zoneLoad;
    for (let iter = 0; iter < 64; iter++) {
      forest = dijkstra(graph, subs, cableWeight);
      zoneLoad = new Float64Array(subs.length);
      for (let i = 0; i < N; i++) if (forest.src[i] >= 0) zoneLoad[forest.src[i]] += loadAt[i];
      // split every overloaded zone at its farthest loaded node (a zone of one node gets transformer banks instead)
      const far = new Int32Array(subs.length).fill(-1), farD = new Float64Array(subs.length).fill(-1), count = new Int32Array(subs.length);
      for (const i of loadNodes) { const z = forest.src[i]; if (z < 0) continue; count[z]++; if (forest.d[i] > farD[z]) { farD[z] = forest.d[i]; far[z] = i; } }
      const splits = [];
      for (let z = 0; z < subs.length; z++) if (zoneLoad[z] > rating && count[z] >= 2 && farD[z] > 0) splits.push(far[z]);
      if (!splits.length) break;
      subs = [...subs, ...splits];
    }
    const order = leavesFirst(forest.d);
    const edgeLoad = new Float64Array(N);
    const feeders = [];
    for (const u of order) {
      edgeLoad[u] += loadAt[u];
      if (forest.parent[u] < 0 || edgeLoad[u] <= 0) continue;
      const e = graph.edges[forest.pedge[u]];
      feeders.push({ edge: forest.pedge[u], a: u, b: forest.parent[u], length: e.len, loadMVA: edgeLoad[u], classMVA: pickDiameter(POWER.feederClassesMVA, edgeLoad[u]), depth: POWER.cableDepth, kV: POWER.distributionKV, substation: forest.src[u] });
      edgeLoad[forest.parent[u]] += edgeLoad[u];
    }
    const substations = subs.map((n, i) => {
      const banks = Math.max(1, Math.ceil(zoneLoad[i] / rating)); // a dense core node may need several transformers on one site
      return { node: n, pos: graph.nodes[n].pos, ratingMVA: rating * banks, banks, loadMVA: zoneLoad[i], kV: `${POWER.transmissionKV}/${POWER.distributionKV}` };
    });
    // plant: central core for arcologies and alien cities, perimeter otherwise
    const plantNode = arcology || base === 'alien'
      ? nearestNode(centre)
      : siteCandidates.reduce((m, i) => {
        const score = (n) => Math.min(dist(graph.nodes[n].pos, water.plant.pos), ...sewerPlantPos.map((P) => dist(graph.nodes[n].pos, P)));
        return score(i) > score(m) ? i : m;
      }, siteCandidates[0]);
    const peakMW = peakMVA * POWER.powerFactor;
    const plantKind = arcology || base === 'alien' ? 'core reactor' : 'power station';
    // ley (magic): every substation taps its nearest nexus and the lines balance the rest; the plant is built only for
    // what the ley cannot deliver, and its taps feed the street transmission as the plant does. With nothing tapped
    // (flux 0, say) the grid is the realistic one, byte for byte.
    const ley = layout.meta.magic?.ley ? buildLey(layout, { substations, powerFactor: POWER.powerFactor, nearestNode }) : null;
    const leyFed = !!ley?.taps.length;
    const plants = leyFed
      ? (ley.plantMW > 0 ? [{ node: plantNode, pos: graph.nodes[plantNode].pos, capacityMW: ley.plantMW, kind: plantKind }] : [])
      : [{ node: plantNode, pos: graph.nodes[plantNode].pos, capacityMW: Math.ceil((peakMW * 1.25) / 50) * 50, kind: plantKind }];
    // a second injection point (grid intertie) on the far side, so one trench never isolates the whole city
    if (!leyFed && substations.length >= 2 && siteCandidates.length > 1) {
      const far = siteCandidates.reduce((m, i) => (dist(graph.nodes[i].pos, graph.nodes[plantNode].pos) > dist(graph.nodes[m].pos, graph.nodes[plantNode].pos) ? i : m), siteCandidates[0]);
      if (far !== plantNode) plants.push({ node: far, pos: graph.nodes[far].pos, capacityMW: Math.ceil((peakMW * 0.6) / 50) * 50, kind: 'grid intertie' });
    }
    const sources = leyFed ? [...new Set([...plants.map((p) => p.node), ...ley.taps.map((t) => t.node)])] : plants.map((p) => p.node);
    // transmission: logical lines between the plant and substations, each realised along street edges.
    // Start from the shortest-path tree (lines share corridors toward the plant), then add backup lines
    // until no single line strands more than N1_TARGET of the people, as a meshed 110 kV grid would.
    const subIndexOf = new Map(subs.map((n, i) => [n, i]));
    const zonePeople = new Float64Array(subs.length);
    for (let i = 0; i < N; i++) if (forest.src[i] >= 0) zonePeople[forest.src[i]] += resAt[i];
    const totalPeople = Math.max(1, zonePeople.reduce((a, b) => a + b, 0));
    const lines = []; // { from, to, edges[], length }  from/to are graph nodes (plant or substation)
    const tx = dijkstra(graph, sources, cableWeight);
    const pathEdges = (res, fromNode) => { const out = []; for (let u = fromNode; res.parent[u] >= 0; u = res.parent[u]) out.push(res.pedge[u]); return out; };
    const addLine = (from, to, edges) => { if (from === to || !edges.length) return; lines.push({ from, to, edges, length: edges.reduce((s, ei) => s + graph.edges[ei].len, 0) }); };
    // tree lines: each substation to the nearest plant/substation up its tree path
    for (const sst of substations) {
      const edges = [];
      let u = sst.node;
      while (tx.parent[u] >= 0) { edges.push(tx.pedge[u]); u = tx.parent[u]; if (subIndexOf.has(u) && u !== sst.node) break; }
      addLine(u, sst.node, edges);
    }
    const N1_TARGET = 0.2;
    const strandedBy = (skipSet) => {
      const adjL = new Map(); const link = (x, y) => (adjL.get(x) ?? adjL.set(x, []).get(x)).push(y);
      lines.forEach((l, i) => { if (skipSet.has(i)) return; link(l.from, l.to); link(l.to, l.from); });
      const seen = new Set(sources), st = [...sources];
      while (st.length) { const u = st.pop(); for (const v of adjL.get(u) ?? []) if (!seen.has(v)) { seen.add(v); st.push(v); } }
      return seen;
    };
    for (let iter = 0; iter < 24 && lines.length; iter++) {
      // worst corridor: the set of lines sharing one street edge
      const edgeLines = new Map();
      lines.forEach((l, i) => { for (const ei of l.edges) (edgeLines.get(ei) ?? edgeLines.set(ei, new Set()).get(ei)).add(i); });
      let worstSet = null, worstShare = 0;
      const seenKey = new Set();
      for (const set of edgeLines.values()) {
        const key = [...set].sort((x, y) => x - y).join(','); if (seenKey.has(key)) continue; seenKey.add(key);
        const seen = strandedBy(set); let lost = 0; subs.forEach((n, i) => { if (!seen.has(n)) lost += zonePeople[i]; });
        const sh = lost / totalPeople; if (sh > worstShare) { worstShare = sh; worstSet = set; }
      }
      if (worstShare <= N1_TARGET || !worstSet) break;
      const seen = strandedBy(worstSet);
      // tie the island to a substation that still has a path (substation-to-substation meshing); a source only as a last resort,
      // because every line out of a source shares that source's own trench
      const island = subs.filter((n) => !seen.has(n)), reachedSubs = subs.filter((n) => seen.has(n));
      const mainland = reachedSubs.length ? reachedSubs : [...sources];
      // candidate pairs nearest first; skip pairs already linked, and skip paths that cannot avoid the worst corridor
      const linked = new Set(lines.map((l) => `${Math.min(l.from, l.to)}-${Math.max(l.from, l.to)}`));
      const pairs = [];
      for (const a of island) for (const b of mainland) if (!linked.has(`${Math.min(a, b)}-${Math.max(a, b)}`)) pairs.push([a, b, dist(graph.nodes[a].pos, graph.nodes[b].pos)]);
      pairs.sort((x, y) => x[2] - y[2]);
      const corridorEdges = new Set(); edgeLines.forEach((set, ei) => { if ([...set].sort((x, y) => x - y).join(',') === [...worstSet].sort((x, y) => x - y).join(',')) corridorEdges.add(graph.edges[ei]); });
      const busy = new Set(); for (const l of lines) for (const ei of l.edges) busy.add(graph.edges[ei]);
      let added = false;
      for (const [a, b] of pairs.slice(0, 6)) {
        const res = dijkstra(graph, [b], (e) => (corridorEdges.has(e) || tooDeep(e) ? Infinity : busy.has(e) ? cableWeight(e) * 8 : cableWeight(e)));
        if (!Number.isFinite(res.d[a])) continue;
        addLine(b, a, pathEdges(res, a)); added = true; break;
      }
      if (!added) break; // no backup can avoid the worst trench: the score will say so
    }
    const transmission = [];
    const seenEdge = new Map();
    lines.forEach((l, li) => {
      for (const ei of l.edges) {
        if (seenEdge.has(ei)) { transmission[seenEdge.get(ei)].lines.push(li); continue; }
        const e = graph.edges[ei];
        // orient from the end nearer the line's source
        const a = dist(graph.nodes[e.a].pos, graph.nodes[l.from].pos) <= dist(graph.nodes[e.b].pos, graph.nodes[l.from].pos) ? e.a : e.b, b = a === e.a ? e.b : e.a;
        seenEdge.set(ei, transmission.length);
        transmission.push({ edge: ei, a, b, length: e.len, kV: POWER.transmissionKV, depth: POWER.transmissionDepth, line: li, lines: [li] });
      }
    });
    // N-1 is scored per corridor: one dig cuts every line sharing that trench
    const strandedSet = (skipSet) => {
      const adjL = new Map(); const link = (x, y) => (adjL.get(x) ?? adjL.set(x, []).get(x)).push(y);
      lines.forEach((l, i) => { if (skipSet.has(i)) return; link(l.from, l.to); link(l.to, l.from); });
      const seen = new Set(sources), st = [...sources];
      while (st.length) { const u = st.pop(); for (const v of adjL.get(u) ?? []) if (!seen.has(v)) { seen.add(v); st.push(v); } }
      let lost = 0; subs.forEach((n, i) => { if (!seen.has(n)) lost += zonePeople[i]; });
      return lost / totalPeople;
    };
    const corridorCache = new Map();
    for (const t of transmission) {
      const key = t.lines.slice().sort((x, y) => x - y).join(',');
      if (!corridorCache.has(key)) corridorCache.set(key, strandedSet(new Set(t.lines)));
      t.n1 = corridorCache.get(key);
    }
    const n1 = transmission.length ? Math.max(...transmission.map((t) => t.n1)) : 0;
    const nodeFeeder = new Int32Array(N).fill(-1);
    for (let i = 0; i < N; i++) if (forest.src[i] >= 0) nodeFeeder[i] = forest.src[i];
    return { plants, sources, substations, feeders, transmission, lines, n1Transmission: n1, nodeFeeder, peakMW, peakMVA, ley };
  })();
  const ley = power.ley;
  delete power.ley;

  // ---- sewer depths, once the water mains and power cables are laid: a sewer passes under every one it crosses,
  // where streets meet and wherever their slots in the street cross it (Ten States Standards 8.6.2: 18 in between a
  // sewer and a water main), so its crown there is at least their bottom + the larger clearance.
  // Pipe sizes do not depend on depth, so a first pass sizes them; the crossings are then found with each pipe's
  // own width, as points along each pipe, and the second pass starts each run deep enough that its crown, falling
  // along the pipe, is below every point it must clear.
  const inBed = beds.length ? graph.adj.map((list) => list.some((i) => graph.edges[i].bedUnder > 0)) : null;
  const sizeSewers = (coverAt, crossAt = () => null, limitAt = () => SEWER.maxDepth) => {
    const { plantNodes, d, parent, pedge, src, order } = sewerRoute;
    const avgFlow = new Float64Array(N), popUp = new Float64Array(N), nodeDepth = new Float64Array(N);
    const pipes = [], liftStations = [], byUp = new Int32Array(N).fill(-1);
    const maxUpD = new Float64Array(N), pumped = inBed ? new Uint8Array(N) : null; // pumped: the runs of a pumped crossing
    for (const u of order) {
      avgFlow[u] += (resAt[u] * SEWER.perCapitaLpd + jobsAt[u] * SEWER.perJobLpd) / 86400 / 1000; // m³/s
      popUp[u] += resAt[u] + jobsAt[u] * 0.3;
      if (parent[u] < 0) continue; // plant
      if (avgFlow[u] <= 0) continue; // nothing upstream: no sewer here
      const p = parent[u], e = graph.edges[pedge[u]];
      const peak = avgFlow[u] * harmon(popUp[u]);
      let D = maxUpD[u] || SEWER.diameters[0];
      const gu = gOf(u); // the pipe answers to gravity where it starts
      for (const cand of SEWER.diameters) { if (cand < D) continue; D = cand; if (sewerCapacity(cand, sewerMinSlope(cand, gu), gu) >= peak) break; }
      const slope = sewerMinSlope(D, gu);
      const rise = elev[p] - elev[u]; // ground rises (+) or falls (−) toward the plant
      // the crown falls at least slope × length + rise along the run, so a crossing at fraction f is cleared when the
      // run starts at its depth less that fall to it
      const pts = crossAt(u) ?? [], fallTo = slope * e.len + rise;
      const crossAll = pts.reduce((m, [, req]) => Math.max(m, req), 0);
      let crossUp = pts.reduce((m, [f, req]) => Math.max(m, req - fallTo * f), 0), crossDown = 0;
      // where the ground drops away along the run, a crossing far down it would start the run deeper than the limit:
      // both ends go to the deepest crossing instead, and the straight run between them clears every one
      const limit = limitAt(u);
      if (crossUp > limit) crossUp = crossDown = crossAll;
      let upDepth = Math.max(coverAt(u), nodeDepth[u], crossUp);
      let lift = false, forceMain = false, pipeSlope = slope;
      // depth at the downstream end for a gravity run at the minimum slope, never shallower than the cover
      const downFor = (ud) => Math.max(coverAt(p), crossDown, ud + slope * e.len + rise);
      // a sewer about to run under a river or lake is lifted on the bank if it would have to be lifted out in the bed,
      // and pumped all the way across if even then it would come too deep before the far bank
      const across = (depth, mark) => {
        let v = u;
        for (let k = 0; k < 400 && parent[v] >= 0 && (v === u || inBed[v]); k++) {
          if (mark) pumped[v] = 1;
          const q = parent[v], x = graph.edges[pedge[v]], fall = slope * x.len + elev[q] - elev[v];
          const start = (crossAt(v) ?? []).reduce((m, [f, req]) => Math.max(m, req - fall * f), 0);
          depth = Math.max(coverAt(q), nodeDepth[q], Math.max(depth, start) + fall); v = q;
          if (!mark && depth > SEWER.maxDepth) return true;
        }
        return false;
      };
      const base = Math.max(coverAt(u), crossUp), bank = inBed && !pumped[u] && !inBed[u] && inBed[p], early = bank && upDepth > base + 0.5 && across(upDepth);
      if (bank && across(base)) across(base, true);
      if (early || pumped?.[u] || Math.max(upDepth, downFor(upDepth)) > limit) {
        if (!pumped?.[u] || !inBed[u]) { lift = true; liftStations.push({ node: u, pos: graph.nodes[u].pos, fromDepth: upDepth, flow: peak }); }
        upDepth = Math.max(coverAt(u), crossUp);
        // a run too long (or too uphill) to stay above the limit even from minimum cover is pumped: a force main at constant cover
        if (pumped?.[u] || downFor(upDepth) > limit) { forceMain = true; pipeSlope = 0; }
      }
      let downDepth;
      if (forceMain) { upDepth = Math.max(coverAt(u), coverAt(p), crossAll); downDepth = upDepth; }
      else {
        downDepth = downFor(upDepth);
        // the actual fall of the invert, steeper than the minimum where the ground drops
        const fall = ((elev[u] - upDepth) - (elev[p] - downDepth)) / e.len;
        pipeSlope = Math.abs(fall - slope) < 1e-9 ? slope : fall;
      }
      nodeDepth[u] = upDepth;
      nodeDepth[p] = Math.max(nodeDepth[p], downDepth);
      avgFlow[p] += avgFlow[u]; popUp[p] += popUp[u];
      maxUpD[p] = Math.max(maxUpD[p], D);
      byUp[u] = pipes.length;
      const pipe = { up: u, down: p, edge: pedge[u], length: e.len, diameter: D, slope: pipeSlope, upDepth, downDepth, flow: peak, avgFlow: avgFlow[u], lift, forceMain, plant: src[u] };
      if (e.bridge) pipe.bridge = true;
      pipes.push(pipe);
    }
    const plants = plantNodes.map((n, i) => ({ node: n, pos: graph.nodes[n].pos, flowM3Day: avgFlow[n] * 86400, depth: nodeDepth[n], served: Math.round(popUp[n]) }));
    // manholes at junctions and ends of runs
    const inDeg = new Int32Array(N); for (const p of pipes) inDeg[p.down]++;
    const manholes = [];
    for (const p of pipes) if (inDeg[p.up] !== 1 || graph.nodes[p.up].deg !== 2) manholes.push({ node: p.up, pos: graph.nodes[p.up].pos, depth: p.upDepth });
    return { plants, pipes, liftStations, manholes, nodeDepth, byUp };
  };
  let stuck = [];
  const laySewers = () => {
    stuck = [];
    const draft = sizeSewers(() => SEWER.minCover);
    // on a slope two streets that share plan position off their junction stand at different heights, so a cable or main at
    // its usual depth can meet another street's: the lower one goes under (and all of them go under the beds)
    if (terrainOn) diveUnder(graph, layout, beds[0] ?? null, { mains: water.mains, feeders: power.feeders, transmission: power.transmission, sewerSizes: new Map(draft.pipes.map((p) => [p.edge, p.diameter])) }, carriedEdge);
    const ceilings = new Map(); // node u → the deepest crown its pipe may have to pass over what lies too deep to pass under
    const crossings = new Map(); // node u → [[fraction along its pipe, crown needed there], …]
    {
      const route = [];
      for (let u = 0; u < N; u++) {
        const p = sewerRoute.parent[u];
        if (p < 0 || carriedEdge(graph.edges[sewerRoute.pedge[u]])) continue;
        const k = draft.byUp[u];
        route.push(streetElement(graph, 'sewer', sewerRoute.pedge[u], u, p, k >= 0 ? draft.pipes[k].diameter : 0, [0, 0], [0, 0]));
      }
      const sewerSizes = new Map(route.map((el) => [el.edge, el.width]));
      const layers = [{ name: 'sewer', kind: 'street', clearance: LAYER_RULES.clearance.sewer, elements: route },
        ...networkLayers(graph, { mains: water.mains.filter((m) => !carriedEdge(graph.edges[m.edge])), feeders: power.feeders.filter((f) => !carriedEdge(graph.edges[f.edge])), transmission: power.transmission.filter((f) => !carriedEdge(graph.edges[f.edge])), sewerSizes }), ...beds];
      crownPoints(layout, graph, layers, 0).forEach((all, k) => {
      // a main or cable on its way under a deep bed lies too deep to pass below: the sewer passes over it, by the same
      // clearance (Illinois 35 IAC 604.1440: 18 in from the main to the sewer, the main below where it cannot be above)
      // Once it passes over one, it does so wherever they meet, and it passes over whatever would hold it below that one too.
      let limit = SEWER.maxDepth, pts = all;
      for (let again = true; again;) {
        again = false;
        for (const p of pts) {
          if (!(p[1] > limit) || p[3] === 'riverbed') continue;
          const same = pts.filter((x) => x[3] === p[3] && x[4] === p[4]), ceiling = same.reduce((m, x) => Math.min(m, x[2]), Infinity) - route[k].width;
          if (ceiling < SEWER.minCover) continue;
          limit = Math.min(limit, ceiling); pts = pts.filter((x) => !same.includes(x)); again = true; break;
        }
      }
      if (limit < SEWER.maxDepth) {
        ceilings.set(route[k].a, limit);
        if (pts.some((p) => p[1] > limit)) stuck.push(route[k].edge); // no depth between what it passes under and what it passes over
      }
      if (pts.length) crossings.set(route[k].a, pts);
    });
      // a street too narrow to keep the main 10 ft from the sewer: the sewer runs 18 in below the main along it
      const mainOn = new Map(water.mains.map((m) => [m.edge, m]));
      for (const el of route) {
        const m = mainOn.get(el.edge);
        if (!m || !el.width) continue;
        const wd = (m.barrels ?? 1) * m.diameter, apart = streetSlot('water', graph.edges[el.edge].w, wd, el.width) - wd / 2 - el.width / 2;
        if (apart >= LAYER_RULES.waterSewerApart - 1e-9) continue;
        const need = m.depth + m.diameter + LAYER_RULES.waterAboveSewer;
        const pts = crossings.get(el.a) ?? []; pts.push([0, need], [1, need]); crossings.set(el.a, pts);
      }
    }
    return sizeSewers(() => SEWER.minCover, (u) => crossings.get(u), (u) => ceilings.get(u) ?? SEWER.maxDepth);
  };
  let sewer = laySewers();
  // a run that still comes out deeper than the limit (under a river the mains and cables pass between the bed and the
  // sewer; on a very steep street a neighbour's cable can), or that finds no depth between them, is given up as well: the sewers are routed again without it,
  // until none is left
  for (let again = true; again && terrainOn;) {
    again = false;
    const deep = sewer.pipes.filter((p) => Math.max(p.upDepth, p.downDepth) > SEWER.maxDepth + 1e-9).map((p) => p.edge);
    for (const i of [...deep, ...stuck]) if (!round.has(i)) { round.add(i); again = true; }
    if (again) { sewerRoute = routeSewers(); sewer = laySewers(); }
  }

  // ---- utility tunnels under every boulevard of an arcology
  // A tunnel that passes under a building (the long corridors that join the plan's pieces cross terraces) runs below
  // its foundation by the foundation clearance, as the metro does.
  const utilidors = (() => {
    if (!arcology) return [];
    const bedNeed = new Map();
    if (beds.length) { const own = graph.edges.map((_, i) => i).filter((i) => carriedEdge(graph.edges[i])); tunnelNeeds(graph, layout, beds[0], own, UTILIDOR.width).forEach((d, k) => bedNeed.set(own[k], d)); }
    if (terrainOn) { // on a slope, below each building's own foundation by height
      const own = graph.edges.map((_, i) => i).filter((i) => carriedEdge(graph.edges[i])), el = own.map((i) => streetElement(graph, 'utilidor', i, graph.edges[i].a, graph.edges[i].b, UTILIDOR.width, [0, 0], [0, 0]));
      crownNeeds(layout, graph, [{ name: 'utilidor', kind: 'street', clearance: LAYER_RULES.clearance.utilidor, elements: el }, foundationLayer(layout)], 0).forEach(([a, b], k) => bedNeed.set(own[k], Math.max(bedNeed.get(own[k]) ?? 0, a, b)));
    }
    const bHash = new PointHash(80);
    let maxHalfDiag = 0;
    layout.buildings.forEach((b, i) => { bHash.add(b.pos, i); maxHalfDiag = Math.max(maxHalfDiag, Math.sqrt(b.w * b.w + b.d * b.d) / 2); });
    const reach = UTILIDOR.width / 2 + maxHalfDiag, rings = Math.ceil(reach / 80) + 1;
    return graph.edges.map((e, i) => ({ e, i })).filter(({ e }) => carriedEdge(e)).map(({ e, i }) => {
      const A = graph.nodes[e.a].pos, B = graph.nodes[e.b].pos;
      let depth = Math.max(UTILIDOR.depth, bedNeed.get(i) ?? 0);
      const steps = Math.max(1, Math.ceil(e.len / (sphere ? 50 : 80))), seen = new Set(); // (a sphere's arc is longer than its chord)
      for (let k = 0; k <= steps; k++) {
        for (const [bi] of bHash.near(onGround(layout, add(A, scale3(sub(B, A), k / steps))), 80 + reach, rings)) {
          if (seen.has(bi)) continue; seen.add(bi);
          if (!terrainOn && footprintMeets(layout, A, B, layout.buildings[bi], UTILIDOR.width / 2)) depth = Math.max(depth, foundationDepth(layout.buildings[bi]) + LAYER_RULES.clearance.foundation);
        }
      }
      return { edge: i, a: e.a, b: e.b, length: e.len, width: UTILIDOR.width, height: UTILIDOR.height, depth, carries: ['water', 'power', 'sewer', 'data', 'heat'] };
    });
  })();

  // ---- lift-station wet wells: a pit from the street down below the incoming sewer. It sits on the sewer it pumps
  // from, at its node or slid along one of its pipes (in steps of half a well, up to 30 m; further only where nothing nearer is clear), at the first place that
  // clears the shallow layers (other sewers, water, cables, utility tunnels, foundations); where none does, at the
  // place that comes closest, and the clearance rule says so. A station whose sewer runs in a utility tunnel is a pump
  // chamber of the tunnel.
  if (sewer.liftStations.length) {
    const shallow = [...networkLayers(graph, { pipes: sewer.pipes, mains: water.mains, feeders: power.feeders, transmission: power.transmission, utilidors }), foundationLayer(layout), ...beds];
    const step = LAYER_RULES.lift.size / 2, cands = [], aside = [], stepped = [], sideOf = (v, u) => { const s0 = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]]; return scale3(s0, 1 / (len3(s0) || 1)); };
    const tunnelOn = new Map(utilidors.map((u) => [u.edge, u]));
    const pipesAt = new Map(), dirsOf = new Map(); // node → its sewers; station → the ways they leave its node
    for (const p of sewer.pipes) for (const n of [p.up, p.down]) (pipesAt.get(n) ?? pipesAt.set(n, []).get(n)).push(p);
    sewer.liftStations.forEach((ls, i) => {
      const P = graph.nodes[ls.node].pos, own = (pipesAt.get(ls.node) ?? []).slice().sort((x, y) => (x.up === ls.node ? 0 : 1) - (y.up === ls.node ? 0 : 1) || x.edge - y.edge);
      const dirs = own.map((q) => { const o = graph.nodes[q.up === ls.node ? q.down : q.up].pos, v = sub(o, P), l = len3(v) || 1; return { v: scale3(v, 1 / l), max: Math.min(30, l) }; });
      dirsOf.set(i, dirs);
      const axis = dirs[0]?.v ?? [1, 0, 0];
      if (own.length && own.every((q) => tunnelOn.has(q.edge))) ls.well = { chamber: Math.min(...own.map((q) => tunnelOn.get(q.edge).depth)) };
      cands.push({ i, k: 0, pos: P, axis });
      for (const d of dirs) for (let k = step; k <= d.max + 1e-9; k += step) cands.push({ i, k, pos: add(P, scale3(d.v, k)), axis: d.v });
      // where the sewer itself lies under a river, the well stands on the bank beside it, at the end of a side inlet (120 m at most; the nearest place that is clear)
      if (beds.length) for (let k = 2 * step; k <= 120; k += 2 * step) for (const d of dirs) for (const s of [1, -1]) aside.push({ i, k, aside: true, pos: ground()(add(P, [-d.v[2] * s * k, 0, d.v[0] * s * k])), axis: d.v });
      // last, stepped off the pipe's centre line by up to half a well (it still stands over its own sewer): a narrow
      // street's cable leaves no room on the centre line. Taken only where it comes closer than every place on it.
      const up = sphere ? P : [0, 1, 0];
      for (const d of dirs) {
        const side = sideOf(d.v, up);
        for (let k = 0; k <= d.max + 1e-9; k += step) for (const o of [0.5, -0.5, 1, -1, 1.5, -1.5]) stepped.push({ i, k, pos: add(add(P, scale3(d.v, k)), scale3(side, o)), axis: d.v });
      }
    });
    const liftOf = (c) => ({ ...sewer.liftStations[c.i], well: { ...sewer.liftStations[c.i].well, pos: c.pos, axis: c.axis, ...(c.along ? { along: c.along } : null), ...(c.aside ? { aside: true } : null) } });
    const best = new Map(); // station → [candidate, how far short of its clearances]
    const place = (cs) => {
      const layer = networkLayers(graph, { pipes: sewer.pipes, liftStations: cs.map(liftOf) }).find((L) => L.name === 'lift');
      const short = new Float64Array(cs.length);
      for (const c of layerClearance(layout, graph, [layer, ...shallow], { keep: Infinity, focus: new Set([0]) }).conflicts) { const k = c.layers[0] === 'lift' ? c.elements[0] : c.elements[1]; short[k] = Math.max(short[k], c.need - c.gap); }
      cs.forEach((c, j) => { const b = best.get(c.i); if (b === undefined || short[j] < b[1] - 1e-9) best.set(c.i, [c, short[j]]); });
    };
    // a round only looks at the stations the rounds before it left short (a later place is taken only where it is closer)
    const stillShort = (cs) => { const l = cs.filter((c) => best.get(c.i)[1] > 0); if (l.length) place(l); };
    place(cands); stillShort(aside); stillShort(stepped);
    // where nothing on its own pipes is clear, on along the sewers they lead to, nearest first
    const farther = [];
    for (const [i, [, short]] of best) {
      if (!(short > 0)) continue;
      const from = sewer.liftStations[i].node, seen = new Set([from]);
      let front = [{ node: from, gone: 0, along: [] }];
      while (front.length) {
        front.sort((x, y) => x.gone - y.gone || x.node - y.node);
        const { node, gone, along } = front.shift();
        for (const q of (pipesAt.get(node) ?? []).slice().sort((x, y) => x.edge - y.edge)) {
          const far = q.up === node ? q.down : q.up;
          if (seen.has(far)) continue; seen.add(far);
          const S = graph.nodes[node].pos, v = sub(graph.nodes[far].pos, S), l = len3(v) || 1, side = sideOf(v, sphere ? S : [0, 1, 0]), path = [...along, q.edge];
          if (along.length) for (let k = step / 2; k <= Math.min(l, WELL_REACH - gone); k += step) for (const o of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) farther.push({ i, k: gone + k, pos: add(add(S, scale3(v, k / l)), scale3(side, o)), axis: scale3(v, 1 / l), along: path });
          if (gone + l < WELL_REACH) front.push({ node: far, gone: gone + l, along: path });
        }
      }
    }
    if (farther.length) place(farther);
    for (const [i, [c]] of best) sewer.liftStations[i].well = { ...liftOf(c).well, shift: c.k };
    // Where many pipes crowd a node (a spoke that zigzags along a crest of the plate lies folded over itself; at a hub many
    // streets meet) no place over its sewers is clear, or only one where another station's well stands. There the station
    // stands off its node, mostly 3 to 9 m, in the carriageway beside its sewers: at the nearest place clear of everything,
    // the other wells included, looking eight ways. An inlet leads to it, under all it meets, falling as a sewer must; the
    // well keeps its whole sump below the inlet's end, which may come in by no more than a sump's depth under the sewer.
    const groundHeight = (X) => (sphere ? len3(X) - meta.world.Rs : X[1]);
    const movable = (i) => sewer.liftStations[i].well.chamber === undefined && dirsOf.get(i).length > 0, moving = new Set([...best].filter(([i, [, short]]) => short > 0 && movable(i)).map(([i]) => i));
    const sharing = () => { // pairs of stations whose wells share ground, by the later one
      const lifts = networkLayers(graph, { pipes: sewer.pipes, liftStations: sewer.liftStations }).filter((l) => l.name === 'lift');
      return layerClearance(layout, graph, lifts, { keep: Infinity }).conflicts.map((c) => c.elements).sort((x, y) => x[1] - y[1] || x[0] - y[0]);
    };
    for (const [a, b] of sharing()) { const c = movable(b) ? b : a; if (!moving.has(a) && !moving.has(b) && movable(c)) moving.add(c); }
    const standOff = (i) => {
      const ls = sewer.liftStations[i], P = graph.nodes[ls.node].pos;
      const rest = networkLayers(graph, { pipes: sewer.pipes, liftStations: sewer.liftStations }).filter((l) => l.name !== 'sewer')
        .map((l) => ({ ...l, name: `other ${l.name}`, elements: l.elements.filter((el) => !moving.has(el.lift)) })); // (one still to move is not in the way)
      const against = [...shallow, ...rest], tries = [], deepest = ls.fromDepth + LAYER_RULES.lift.sump;
      const { v } = dirsOf.get(i)[0], side = sideOf(v, sphere ? P : [0, 1, 0]);
      const ways = [[0, 1], [0, -1], [-1, 0], [-1, 1], [-1, -1], [1, 1], [1, -1], [1, 0]].map(([on, off]) => norm3(add(scale3(v, on), scale3(side, off))));
      for (let k = 2 * step; k <= INLET_REACH; k += 2 * step) for (const way of ways) tries.push({ ...ls, k, well: { pos: ground()(onGround(layout, add(P, scale3(way, k)))), axis: way, aside: true, inlet: [ls.fromDepth, deepest] } }); // (as deep as it may come to be)
      const wells = networkLayers(graph, { pipes: sewer.pipes, liftStations: tries }).find((l) => l.name === 'lift');
      const taken = new Set(layerClearance(layout, graph, [wells, ...against], { keep: Infinity, focus: new Set([0]) }).conflicts.map((x) => x.elements[x.layers.indexOf('lift')]));
      const open = tries.filter((_, j) => !taken.has(j)), inlets = { name: 'inlet', kind: 'segment', clearance: LAYER_RULES.clearance.inlet, elements: liftInlets(graph, sewer.pipes, open) };
      const needs = crownNeeds(layout, graph, [inlets, ...against], 0);
      for (const [j, t] of open.entries()) {
        const to = t.well.pos, inlet = inletEnds(ls.fromDepth, needs[j], sewerMinSlope(inlets.elements[j].width, gOf(ls.node)) * dist(P, to), groundHeight(to) - groundHeight(P));
        if (inlet[1] > deepest) continue;
        ls.well = { ...t.well, inlet, shift: t.k }; moving.delete(i);
        return;
      }
    };
    for (let todo = [...moving].sort((x, y) => x - y); todo.length;) {
      todo.forEach(standOff);
      if (!moving.size) break;
      // one still finds no place: a well that shares its ground moves too, after it
      const added = [...new Set(sharing().filter(([a, b]) => moving.has(a) !== moving.has(b)).map(([a, b]) => (moving.has(a) ? b : a)))].filter((i) => movable(i) && !sewer.liftStations[i].well.inlet);
      todo = added.length ? [...[...moving].sort((x, y) => x - y), ...added] : [];
      for (const i of added) moving.add(i);
    }
  }

  // ---- transit: stations at the strongest building of each district, tunnels along an MST of street paths
  const transit = (() => {
    if (town) return { stations: [], tunnels: [], depth: null };
    const byDistrict = new Map();
    for (const b of layout.buildings) { const cur = byDistrict.get(b.district); if (!cur || b.amp > cur.amp) byDistrict.set(b.district, b); }
    const counts = new Map(); for (const b of layout.buildings) counts.set(b.district, (counts.get(b.district) ?? 0) + 1);
    const cands = [...byDistrict.values()].filter((b) => (counts.get(b.district) ?? 0) >= 0.01 * layout.buildings.length).sort((x, y) => y.amp - x.amp);
    const stations = [];
    for (const b of cands) {
      if (stations.length >= TRANSIT.maxStations) break;
      const node = nearestNode(b.pos);
      if (stations.some((s) => dist(s.pos, graph.nodes[node].pos) < TRANSIT.minSpacing)) continue;
      stations.push({ node, pos: graph.nodes[node].pos, district: b.district, name: `District ${b.district} station` });
    }
    // a city with only a few districts still needs a line: add stops by farthest-point sampling of the busiest streets
    if (stations.length < Math.min(4, Math.ceil(meta.world.extent / 700)) && loadNodes.length) {
      const busy = loadNodes.slice().sort((x, y) => (resAt[y] + jobsAt[y]) - (resAt[x] + jobsAt[x])).slice(0, Math.max(50, loadNodes.length >> 3));
      const startNode = stations.length ? stations[0].node : busy[0];
      for (const n of farthestPoints(graph, busy, 12, startNode)) {
        if (stations.some((s) => dist(s.pos, graph.nodes[n].pos) < TRANSIT.minSpacing * 1.4)) continue;
        if (dist(graph.nodes[n].pos, centre) > meta.world.extent * 0.92) continue;
        stations.push({ node: n, pos: graph.nodes[n].pos, district: -1, name: `Station ${stations.length + 1}` });
        if (stations.length >= TRANSIT.maxStations) break;
      }
    }
    if (stations.length < 2) return { stations: [], tunnels: [], depth: null };
    // pairwise street-path lengths (service corridors cost five times their length), MST, union of paths
    const corridorCost = (e) => (e.kind === 'corridor' || e.kind === 'service' ? e.len * 5 : e.len);
    const paths = stations.map((s) => dijkstra(graph, [s.node], corridorCost));
    const inTree = new Set([0]), edgesUsed = new Map();
    while (inTree.size < stations.length) {
      let best = null;
      for (const i of inTree) for (let j = 0; j < stations.length; j++) {
        if (inTree.has(j)) continue;
        const L = paths[i].d[stations[j].node];
        if (Number.isFinite(L) && (!best || L < best[2])) best = [i, j, L];
      }
      if (!best) break;
      inTree.add(best[1]);
      for (let u = stations[best[1]].node; paths[best[0]].parent[u] >= 0; u = paths[best[0]].parent[u]) {
        const ei = paths[best[0]].pedge[u];
        if (!edgesUsed.has(ei)) edgesUsed.set(ei, { a: paths[best[0]].parent[u], b: u, line: `${best[0]}-${best[1]}` });
      }
    }
    // depth: below every foundation whose footprint reaches the corridor, searched along the whole segment
    const bCell = 80, bHash = new PointHash(bCell);
    let maxHalfDiag = 0;
    layout.buildings.forEach((b, i) => { bHash.add(b.pos, i); maxHalfDiag = Math.max(maxHalfDiag, DM.hypot(b.w, b.d) / 2); });
    const reach = TRANSIT.corridor + maxHalfDiag;
    const rings = Math.ceil(reach / bCell) + 1;
    let depth = TRANSIT.minDepth;
    const tunnels = [];
    for (const [ei, t] of edgesUsed) {
      const e = graph.edges[ei], A = graph.nodes[t.a].pos, B = graph.nodes[t.b].pos;
      const ab = sub(B, A), L2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
      const seenB = new Set(), near = [];
      const steps = Math.max(1, Math.ceil(e.len / bCell));
      for (let k = 0; k <= steps; k++) {
        const S = add(A, scale3(ab, k / steps));
        for (const [bi] of bHash.near(S, bCell + reach, rings)) {
          if (seenB.has(bi)) continue; seenB.add(bi);
          const b = layout.buildings[bi], ap = sub(b.pos, A), tt = clamp((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / L2, 0, 1);
          if (len3(sub(ap, scale3(ab, tt))) <= TRANSIT.corridor + DM.hypot(b.w, b.d) / 2) near.push(bi);
        }
      }
      let need = TRANSIT.minDepth;
      for (const bi of near) need = Math.max(need, foundationDepth(layout.buildings[bi]) + TRANSIT.clearance + TRANSIT.diameter / 2);
      depth = Math.max(depth, need);
      tunnels.push({ edge: ei, a: t.a, b: t.b, length: e.len, line: t.line, depth: need, diameter: TRANSIT.diameter, nearBuildings: near });
    }
    // stations: a box along the line through the station's node, from a concourse above the bore to the bore's floor
    const tunnelAt = new Map();
    for (const t of tunnels) for (const n of [t.a, t.b]) (tunnelAt.get(n) ?? tunnelAt.set(n, []).get(n)).push(t);
    for (const st of stations) {
      const ts = (tunnelAt.get(st.node) ?? []).slice().sort((x, y) => x.edge - y.edge);
      if (!ts.length) continue;
      const out = (t) => { const o = graph.nodes[t.a === st.node ? t.b : t.a].pos, P = graph.nodes[st.node].pos, v = sub(o, P), l = len3(v) || 1; return scale3(v, 1 / l); };
      let axis = out(ts[0]);
      if (ts.length > 1) { const w = out(ts[1]), through = sub(axis, w); if (len3(through) > 1e-6) axis = scale3(through, 1 / len3(through)); }
      st.box = { axis, offset: 0, center: st.pos, length: TRANSIT.stationLength, width: TRANSIT.stationWidth, top: 0, bottom: 0 };
    }
    // the tunnels and the station boxes clear every layer above them (the street utilities, utility tunnels and
    // foundations), by the larger clearance: the network's one depth is the deepest any of them asks
    // a station's box may sit anywhere along its line within half its length of the node: it takes the place that
    // asks the least depth (then the smallest shift, then the shift back along its axis)
    {
      const above = [...networkLayers(graph, { pipes: sewer.pipes, mains: water.mains, feeders: power.feeders, transmission: power.transmission, utilidors, liftStations: sewer.liftStations }), foundationLayer(layout), ...beds];
      const route = tunnels.map((t) => streetElement(graph, 'metro', t.edge, t.a, t.b, TRANSIT.diameter, [0, 0], [0, 0]));
      for (const [na, nb] of crownNeeds(layout, graph, [{ name: 'metro', kind: 'street', clearance: LAYER_RULES.clearance.metro, elements: route }, ...above], 0)) depth = Math.max(depth, na + TRANSIT.diameter / 2, nb + TRANSIT.diameter / 2);
      const shifts = [];
      for (let k = -TRANSIT.stationLength / 2; k <= TRANSIT.stationLength / 2 + 1e-9; k += TRANSIT.stationLength / 12) shifts.push(Math.round(k * 100) / 100);
      const cands = [];
      stations.forEach((st, i) => { if (st.box) for (const k of shifts) cands.push({ i, k, el: { station: i, pos: add(st.pos, scale3(st.box.axis, k)), axis: st.box.axis, length: st.box.length, width: st.box.width, top: 0, bottom: 0 } }); });
      if (cands.length) {
        const needs = crownNeeds(layout, graph, [{ name: 'station', kind: 'box', clearance: LAYER_RULES.clearance.station, elements: cands.map((c) => c.el) }, ...above], 0);
        const best = new Map();
        cands.forEach((c, j) => {
          const need = Math.max(needs[j][0], needs[j][1]), b = best.get(c.i);
          if (!b || need < b.need - 1e-9 || (Math.abs(need - b.need) <= 1e-9 && (Math.abs(c.k) < Math.abs(b.k) - 1e-9 || (Math.abs(Math.abs(c.k) - Math.abs(b.k)) <= 1e-9 && c.k < b.k)))) best.set(c.i, { need, k: c.k, pos: c.el.pos });
        });
        for (const [i, b] of best) {
          Object.assign(stations[i].box, { offset: b.k, center: b.pos });
          depth = Math.max(depth, b.need + LAYER_RULES.stationConcourse + TRANSIT.diameter / 2);
        }
      }
    }
    // one line depth per network keeps the profile continuous
    for (const t of tunnels) t.depth = depth;
    for (const st of stations) if (st.box) { st.box.top = depth - TRANSIT.diameter / 2 - LAYER_RULES.stationConcourse; st.box.bottom = depth + TRANSIT.diameter / 2; }
    for (const s of stations) s.depth = depth;
    return { stations, tunnels, depth };
  })();

  // ---- the underworld (Phase 7c), when asked for, and the clearance rule over every layer, in every city
  const uw = meta.magic?.underworld ?? null;
  let underworld = null, layerSummary = null;
  const above = [...networkLayers(graph, { pipes: sewer.pipes, mains: water.mains, feeders: power.feeders, transmission: power.transmission, utilidors, liftStations: sewer.liftStations }), foundationLayer(layout), ...beds];
  const [metro, station] = networkLayers(graph, { tunnels: transit.tunnels, stations: transit.stations });
  if (uw) underworld = {};
  if (uw?.catacombs) underworld.catacombs = buildCatacombs(layout, uw.catacombs, { graph, nearestNode, dijkstra, above, metro, station });
  const all = [...above, metro, station, ...(underworld?.catacombs ? [catacombLayer(graph, underworld.catacombs.galleries)] : [])];
  if (uw?.deeps) {
    underworld.deeps = buildDeeps(layout, uw.deeps, octaveBelow(meta), { graph, ground, above: all, tunnelEdges: transit.tunnels.map((t) => t.edge) });
    all.push(...deepLayers(underworld.deeps));
  }
  layerSummary = layerClearance(layout, graph, all);

  // ---- stats and checks
  const km = (arr, f = (x) => x.length) => arr.reduce((s, x) => s + f(x), 0) / 1000;
  const waterDemandM3Day = water.towers.reduce((s, t) => s + t.demandM3Day, 0);
  const maxSewerDepth = sewer.pipes.reduce((m, p) => Math.max(m, p.upDepth, p.downDepth), 0);
  const minSlopeRatio = sewer.pipes.filter((p) => !p.forceMain).reduce((m, p) => Math.min(m, p.slope / sewerMinSlope(p.diameter, gOf(p.up))), Infinity);
  const maxVel = water.mains.reduce((m, x) => Math.max(m, x.velocity), 0);
  let minHead = Infinity, maxHead = -Infinity;
  for (const i of loadNodes) { minHead = Math.min(minHead, water.nodeHeadM[i]); maxHead = Math.max(maxHead, water.nodeHeadM[i]); }
  if (!Number.isFinite(minHead)) { minHead = maxHead = water.towerHeight; }
  const maxSubLoad = power.substations.reduce((m, s) => Math.max(m, s.loadMVA / s.ratingMVA), 0);
  let minTunnelClear = Infinity;
  for (const t of transit.tunnels) for (const bi of t.nearBuildings) minTunnelClear = Math.min(minTunnelClear, t.depth - TRANSIT.diameter / 2 - foundationDepth(layout.buildings[bi]));
  const trench = sewer.pipes.reduce((s, p) => s + p.length * (p.diameter + 0.6) * (p.upDepth + p.downDepth) / 2, 0)
    + water.mains.reduce((s, m) => s + m.length * ((m.barrels ?? 1) * m.diameter + 0.6) * m.depth, 0)
    + power.feeders.reduce((s, f) => s + f.length * 0.6 * f.depth, 0)
    + transit.tunnels.reduce((s, t) => s + t.length * Math.PI * DM.pow(t.diameter / 2, 2), 0)
    + utilidors.reduce((s, u) => s + u.length * u.width * u.height, 0);
  const stats = {
    nodes: N, edges: graph.edges.length, connectors: graph.connectors,
    served: laterals.length, buildings: layout.buildings.length,
    population: Math.round(population), jobs: Math.round(jobs),
    sewerKm: km(sewer.pipes), liftStations: sewer.liftStations.length, treatmentPlants: sewer.plants.length, manholes: sewer.manholes.length,
    forceMains: sewer.pipes.filter((p) => p.forceMain).length,
    maxSewerDepth, sewerFlowM3Day: sewer.plants.reduce((s, p) => s + p.flowM3Day, 0),
    waterKm: km(water.mains), towers: water.towers.length, towerHeight: water.towerHeight, pumped: water.pumped, waterDemandM3Day, maxVelocity: maxVel,
    prvs: water.prvs.length, minStaticHeadM: minHead, maxStaticHeadM: maxHead, bridgeUtilities: sewer.pipes.filter((p) => p.bridge).length,
    powerKm: km(power.feeders) + km(power.transmission), transmissionKm: km(power.transmission), substations: power.substations.length, peakMW: power.peakMW, maxSubstationLoad: maxSubLoad,
    transitKm: km(transit.tunnels), stations: transit.stations.length, tunnelDepth: transit.depth, minTunnelClearance: Number.isFinite(minTunnelClear) ? minTunnelClear : null,
    utilidorKm: km(utilidors), excavationM3: trench,
  };
  layout.infraMs = Date.now() - t0;
  const checks = [];
  const check = (id, label, value, status, basis) => checks.push({ id, label, value, status, basis });
  // the gravity the networks were built for: the world's, a ward's over everything, or a range by ward
  let gLabel = `${g} g`;
  if (wg.on) { const gs = graph.nodes.map((_, i) => gOf(i)), lo = gs.reduce((a, b) => Math.min(a, b), Infinity), hi = gs.reduce((a, b) => Math.max(a, b), -Infinity); gLabel = lo === hi ? `${lo} g` : `${+lo.toFixed(3)} to ${+hi.toFixed(3)} g by ward`; }
  check('service', 'Buildings with water, sewer and power', `${laterals.length} of ${layout.buildings.length}`, laterals.length === layout.buildings.length ? 'pass' : 'fail', 'Each building connects to the nearest street node');
  check('sewer-slope', 'Sewer slope vs. self-cleansing minimum', `${(minSlopeRatio * 100).toFixed(0)}% of minimum or more`, minSlopeRatio >= 1 - 1e-9 ? 'pass' : 'fail', `Ten-State slopes ÷ g (${gLabel}): 0.40 % at 200 mm on Earth`);
  check('sewer-depth', 'Deepest sewer', `${maxSewerDepth.toFixed(1)} m, ${sewer.liftStations.length} lift station${sewer.liftStations.length === 1 ? '' : 's'}${stats.forceMains ? `, ${stats.forceMains} force main${stats.forceMains === 1 ? '' : 's'}` : ''}`, maxSewerDepth <= SEWER.maxDepth + 1e-6 ? 'pass' : 'fail', `Runs deeper than ${SEWER.maxDepth} m get a lift station; runs too long for gravity are pumped`);
  check('water-velocity', 'Fastest water main', `${maxVel.toFixed(2)} m/s`, maxVel <= WATER.maxVelocity ? 'pass' : 'fail', 'Sized for 1.5 m/s at peak hour; 2.5 m/s limit');
  check('water-pressure', 'Tank height for 3.4 bar', `${water.towerHeight.toFixed(0)} m${water.pumped ? ' + pumps' : ''}`, water.pumped ? 'warn' : 'pass', 'h = P/(ρ g): the same pressure needs taller tanks at low gravity');
  if (zoned) {
    // pressures, not heads: under wards the same head is a different pressure from node to node
    const zones = `${water.towers.length} zone${water.towers.length === 1 ? '' : 's'}, ${water.prvs.length} PRV${water.prvs.length === 1 ? '' : 's'}`;
    if (!headsVary) {
      const gh = headG(0), minHeadM = WATER.minHeadM / gh, maxHeadM = WATER.maxHeadM / gh, kPa = (h) => (G0 * gh * h).toFixed(0);
      check('pressure-zones', 'Static pressure across the terrain', `${kPa(minHead)}–${kPa(maxHead)} kPa, ${zones}`,
        minHead >= minHeadM - 1e-6 && maxHead <= maxHeadM + 1e-6 ? 'pass' : 'fail', `Tanks on the high ground; a zone splits below ${kPa(minHeadM)} kPa, a valve drops anything above ${kPa(maxHeadM)} kPa`);
    } else {
      let lo = Infinity, hi = -Infinity, out = 0;
      // a node in a ward too light for any tank (one that needs more than the tallest tank) is pumped: its minimum is
      // the pumps' to meet, as the water-pressure check says; its maximum still holds
      const pumpedNode = (i) => WATER.headM / headG(i) > WATER.maxTowerHeight;
      for (const i of loadNodes) {
        const h = water.nodeHeadM[i], kPa = G0 * headG(i) * h;
        lo = Math.min(lo, kPa); hi = Math.max(hi, kPa);
        if ((h < minHeadAt(i) - 1e-6 && !pumpedNode(i)) || h > maxHeadAt(i) + 1e-6) out++;
      }
      check('pressure-zones', `Static pressure across the ${terrainOn ? 'terrain and the ' : ''}wards`, `${lo.toFixed(0)}–${hi.toFixed(0)} kPa, ${zones}${out ? `, ${out} node${out === 1 ? '' : 's'} outside the limits` : ''}`,
        out ? 'fail' : 'pass', `Each node by its ward's gravity and pressure: a zone splits below ${(G0 * WATER.minHeadM).toFixed(0)} kPa, a valve drops anything above ${(G0 * WATER.maxHeadM).toFixed(0)} kPa`);
    }
  }
  if (terrainOn) {
    const gravityPipes = sewer.pipes.filter((p) => !p.forceMain);
    const falling = gravityPipes.filter((p) => (elev[p.up] - p.upDepth) - (elev[p.down] - p.downDepth) >= sewerMinSlope(p.diameter, gOf(p.up)) * p.length - 1e-6).length;
    check('sewer-gravity', 'Sewers falling on the heightfield', `${falling} of ${gravityPipes.length} gravity runs`, falling === gravityPipes.length ? 'pass' : 'fail', 'Invert out = invert in − slope × length, checked against ground elevation at both manholes');
  }
  check('grid-n1', 'Worst transmission corridor', `${(power.n1Transmission * 100).toFixed(0)} % of people stranded`,
    power.n1Transmission <= 0.2 + 1e-9 ? 'pass' : power.substations.length < 3 ? 'info' : 'warn', 'Backup lines added until one trench strands no more than 20 %; arcologies with few corridors may not get there');
  if (ley) {
    const need = ley.demandMW * LEY.plantMargin, ratio = need > 0 ? ley.supplyMW / need : Infinity;
    const worst = ley.lines.reduce((m, l) => Math.max(m, l.capacityMW > 0 ? l.loadMW / l.capacityMW : l.loadMW > 1e-9 ? Infinity : 0), 0);
    check('ley-supply', 'Ley supply vs. peak demand', `${ley.supplyMW.toFixed(0)} MW from ${ley.nexuses.length} nexus${ley.nexuses.length === 1 ? '' : 'es'} for ${ley.demandMW.toFixed(0)} MW peak: ${Number.isFinite(ratio) ? ratio.toFixed(2) : '∞'} × (with the 25 % margin)${ley.undeliveredMW > 1e-6 ? `; ${ley.undeliveredMW.toFixed(0)} MW undelivered, a ${ley.plantMW} MW plant covers it` : ''}`,
      ratio >= 1 - 1e-9 ? 'pass' : 'warn', `${ley.flux} W/m² × ∫S² dA over each nexus's cell; below 1 the plant is built for the shortfall, so this never fails`);
    check('ley-line-load', 'Busiest ley line', `${(worst * 100).toFixed(0)} % of capacity, ${ley.lines.length} line${ley.lines.length === 1 ? '' : 's'}`, worst <= 1 + 1e-9 ? 'pass' : 'fail',
      `Gabriel lines between nexuses, each up to ${layout.meta.magic.ley.lineFactor} × its weaker end's output`);
    const lost = ley.n1.kind === 'nexus' ? 'the strongest nexus' : ley.n1.kind === 'line' ? `the busiest ley line (${ley.n1.index + 1})` : 'a nexus (there are none)';
    check('ley-n1', 'Worst ley loss', `${(ley.n1.share * 100).toFixed(0)} % of people stranded by losing ${lost}`, ley.n1.share <= LEY.n1Warn + 1e-9 ? 'pass' : 'warn',
      'The strongest nexus or the busiest line lost, the rest rebalanced; what the plant cannot cover is stranded, people in proportion to load');
  }
  check('substation-load', 'Most loaded substation', `${(maxSubLoad * 100).toFixed(0)}% of rating`, maxSubLoad <= 1 ? 'pass' : 'fail', `Zones split until every substation is under its ${POWER.substationMVA[base] ?? 60} MVA rating`);
  if (transit.tunnels.length) {
    check('tunnel-clearance', 'Tunnel clearance under foundations', `${minTunnelClear.toFixed(1)} m`, minTunnelClear >= TRANSIT.clearance - 1e-6 ? 'pass' : 'fail', `Piles ≈ 2 m + 10 % of height; ${TRANSIT.clearance} m clearance (Singapore case histories 4.5–9 m)`);
    check('station-spacing', 'Metro stations', `${transit.stations.length} at ≥ ${TRANSIT.minSpacing} m`, 'pass', 'Urban heavy-rail spacing is about 1 km');
  } else {
    check('tunnel-clearance', 'Metro', town ? 'none (town)' : 'none', 'info', 'Towns do not get a metro');
  }
  if (meta.shell) checks.push(gateCheck(graph, meta));
  checks.push(separationCheck(waterSewerPairs(graph, sewer.pipes, water.mains, carriedEdge)));
  checks.push(layerCheck(layerSummary));
  if (underworld) {
    if (underworld.catacombs) checks.push(egressCheck(underworld.catacombs));
    if (underworld.deeps) checks.push(deepAccessCheck(underworld.deeps));
    const c = underworld.catacombs;
    if (c) stats.catacombs = { km: c.km, galleries: c.galleries.length, entrances: c.entrances.length, seeds: c.seeds, skipped: c.skipped.metro + c.skipped.bridge + (c.skipped.long ?? 0) };
    const dp = underworld?.deeps;
    if (dp) stats.deeps = dp.reason ? { reason: dp.reason } : { hz: dp.hz, km: dp.km, depth: dp.depth, shafts: dp.shafts.length, pieces: dp.pieces };
  }
  layout.infraToOBJ = infraToOBJ;
  if (ley) stats.ley = { nexuses: ley.nexuses.length, lines: ley.lines.length, supplyMW: ley.supplyMW, demandMW: ley.demandMW, undeliveredMW: ley.undeliveredMW, plantMW: ley.plantMW };
  return { graph, laterals, sewer, water, power, transit, utilidors, stats, checks, ...(ley ? { ley } : null), ...(beds.length ? { beds: beds[0] } : null),
    ...(underworld ? { underworld } : null), ...(underworld || beds.length ? { layers: layerSummary.layers, layerConflicts: { count: layerSummary.conflictCount, pairs: layerSummary.pairs, byPair: layerSummary.byPair, worst: layerSummary.conflicts } } : null) };
}

// Does a strip from A to B, `half` to either side, pass under any building? The buildings are held in a grid by the
// cells their bounding circles touch, so a query reads only the cells along the strip.
const WELL_REACH = 90; // m: how far along its own sewers a lift station may stand from its node
const INLET_REACH = 120; // m: how far off its node a lift station may stand, at the end of an inlet
const LINK_REACH = 400; // m: how far a stray piece looks for a link that keeps off the buildings
// The depths of an inlet's crown at its station's node and at its well, each below its own ground: in with the sewer
// (`from`), under everything it meets (`needs` at either end, from `crownNeeds`), and lower at the well by `fall`, over
// ground that is `rise` higher there.
export function inletEnds(from, needs, fall, rise) {
  const start = Math.max(from, needs[0]);
  return [start, Math.max(start + fall + rise, needs[1], SEWER.minCover)];
}
// a long street on a sphere is a chord that sinks below the ground: the ground over a point of it
const onGround = (layout, X) => (layout.meta.plate === 'sphere' ? scale3(norm3(X), layout.meta.world.Rs) : X);
function footprintTest(layout, half) {
  const cell = 30, sphere = layout.meta.plate === 'sphere', grid = new Map(), flat = (P) => (sphere ? P : [P[0], 0, P[2]]);
  const key = (x, y, z) => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096), at = (v) => Math.floor(v / cell);
  layout.buildings.forEach((b, bi) => {
    // (a quarter cell more, since the strip is sampled every half cell)
    const C = flat(b.pos), r = Math.sqrt(b.w * b.w + b.d * b.d) / 2 + half + cell / 4;
    for (let x = at(C[0] - r); x <= at(C[0] + r); x++) for (let y = sphere ? at(C[1] - r) : 0; y <= (sphere ? at(C[1] + r) : 0); y++) for (let z = at(C[2] - r); z <= at(C[2] + r); z++) {
      const k = key(x, y, z), l = grid.get(k); if (l) l.push(bi); else grid.set(k, [bi]);
    }
  });
  return (P, Q) => {
    const A = flat(P), B = flat(Q), n = Math.max(1, Math.ceil(dist(A, B) / (cell / (sphere ? 3 : 2))));
    let last = null;
    for (let i = 0; i <= n; i++) {
      const X = onGround(layout, add(A, scale3(sub(B, A), i / n))), k = key(at(X[0]), sphere ? at(X[1]) : 0, at(X[2]));
      if (k === last) continue; last = k;
      if ((grid.get(k) ?? []).some((bi) => footprintMeets(layout, P, Q, layout.buildings[bi], half))) return true;
    }
    return false;
  };
}

// ---------------------------------------------------------------- export helpers
// Does a band of half-width `half` along the street segment AB pass over a building's footprint (in plan)?
function footprintMeets(layout, A, B, b, half) {
  const sphere = layout.meta.plate === 'sphere', plan = (P) => (sphere ? P : [P[0], 0, P[2]]);
  const up = sphere ? norm3(b.pos) : [0, 1, 0], f = norm3(sub(b.fwd, scale3(up, b.fwd[0] * up[0] + b.fwd[1] * up[1] + b.fwd[2] * up[2])));
  const r = norm3([f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]]);
  return segBox(plan(A), plan(B), { C: plan(b.pos), f, r, hf: b.w / 2, hr: b.d / 2 })[0] < half - 1e-9;
}

// Underground position of a node at a given depth (toward the centre on a sphere).
export function underground(layout, P, depth) {
  const up = layout.meta.plate === 'sphere' ? norm3(P) : [0, 1, 0];
  return sub(P, scale3(up, depth));
}

// OBJ line elements for the networks (appended by the engine's toOBJ when layout.infra exists)
export function infraToOBJ(layout, startIndex) {
  const I = layout.infra, lines = [];
  let vi = startIndex;
  const nodes = I.graph.nodes;
  const emit = (name, segs) => {
    if (!segs.length) return;
    lines.push(`o ${name}`);
    for (const [A, B] of segs) {
      lines.push(`v ${A.map((x) => x.toFixed(3)).join(' ')}`, `v ${B.map((x) => x.toFixed(3)).join(' ')}`, `l ${vi} ${vi + 1}`);
      vi += 2;
    }
  };
  emit('sewer_pipes', I.sewer.pipes.map((p) => [underground(layout, nodes[p.up].pos, p.upDepth), underground(layout, nodes[p.down].pos, p.downDepth)]));
  emit('water_mains', I.water.mains.map((m) => [underground(layout, nodes[m.a].pos, m.depth), underground(layout, nodes[m.b].pos, m.depth)]));
  emit('power_feeders', I.power.feeders.map((f) => [underground(layout, nodes[f.a].pos, f.depth), underground(layout, nodes[f.b].pos, f.depth)]));
  emit('power_transmission', I.power.transmission.map((f) => [underground(layout, nodes[f.a].pos, f.depth), underground(layout, nodes[f.b].pos, f.depth)]));
  emit('transit_tunnels', I.transit.tunnels.map((t) => [underground(layout, nodes[t.a].pos, t.depth), underground(layout, nodes[t.b].pos, t.depth)]));
  emit('utility_tunnels', I.utilidors.map((u) => [underground(layout, nodes[u.a].pos, u.depth), underground(layout, nodes[u.b].pos, u.depth)]));
  return { text: lines.join('\n'), nextIndex: vi };
}
