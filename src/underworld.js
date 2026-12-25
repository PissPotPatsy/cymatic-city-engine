// The underworld (Phase 7c): catacombs under the streets, between the utilities and the metro.
// Galleries run under every street within `reach` metres (along streets) of a seed: each ley nexus when the ley is
// on, else each landmark, else each district's strongest building (decision 15, call C). A gallery's crown is
// 1 m below the deepest utility in its street's cross-section and below everything else it shares plan position
// with (junction crossings, utility tunnels, foundations); its floor must clear any metro tunnel's crown by 2 m, or that street is left out
// and counted. Entrances stand at the seeds and wherever needed so that no point of a gallery is more than
// `egress` metres along galleries from one (decision 16).
//
// Pure: plain data in, plain data out. Depths are metres below the local ground.
import { DM } from './detmath.js';
import { LAYER_RULES, streetElement, crownNeeds, overlaps, segSeg, groundsOf, groundAt } from './layers.js';

const ceilCm = (x) => Math.ceil(x * 100 - 1e-6) / 100;

// ctx: { graph, nearestNode(P) → node, dijkstra(graph, sources) → { d }, above: the layers above (network layers and
// foundations), metro: the metro layer or null }
export function buildCatacombs(layout, spec, ctx) {
  const { graph, nearestNode, dijkstra } = ctx, C = LAYER_RULES.catacomb;
  const reach = spec.reach ?? C.reach, egress = spec.egress ?? C.egress;
  // seeds
  const ley = layout.meta.magic?.ley;
  let seedKind, seedPos;
  if (ley && ley.nexuses.length) { seedKind = 'nexus'; seedPos = ley.nexuses.map((x) => x.pos); }
  else if (layout.buildings.some((b) => b.landmark)) { seedKind = 'landmark'; seedPos = layout.buildings.filter((b) => b.landmark).map((b) => b.pos); }
  else {
    seedKind = 'district';
    const best = new Map();
    layout.buildings.forEach((b, i) => { if (b.district == null || b.district < 0) return; const c = best.get(b.district); if (c == null || b.amp > layout.buildings[c].amp) best.set(b.district, i); });
    seedPos = [...best.keys()].sort((a, b) => a - b).map((k) => layout.buildings[best.get(k)].pos);
  }
  const seeds = [...new Set(seedPos.map((P) => nearestNode(P)))].sort((a, b) => a - b);
  // the streets within reach of a seed (both ends)
  const { d } = dijkstra(graph, seeds);
  const skipped = { bridge: 0, metro: 0, metroM: 0 };
  const cand = [];
  graph.edges.forEach((e, ei) => {
    if (!(d[e.a] <= reach && d[e.b] <= reach)) return;
    if (e.bridge) { skipped.bridge++; return; } // a street over water has nothing under it
    if (e.len > 2 * egress) { skipped.long = (skipped.long ?? 0) + 1; return; } // entrances stand at street corners: none could be near enough to its middle
    cand.push(ei);
  });
  // crowns: below every layer above that the gallery shares plan position with, by the larger clearance
  const els = cand.map((ei) => streetElement(graph, 'catacomb', ei, graph.edges[ei].a, graph.edges[ei].b, C.width, [0, 0], [0, 0]));
  const target = { name: 'catacomb', kind: 'street', clearance: LAYER_RULES.clearance.catacomb, elements: els };
  const needs = crownNeeds(layout, graph, [target, ...ctx.above], 0);
  // and below the deepest utility on its own street, whatever slot it is in: the catacombs are a stratum under the
  // street's utilities, not beside them
  const deepest = new Map();
  for (const L of ctx.above) {
    if (L.kind !== 'street') continue;
    const clear = Math.max(LAYER_RULES.clearance.catacomb, L.clearance);
    for (const el of L.elements) deepest.set(el.edge, Math.max(deepest.get(el.edge) ?? 0, el.bottom[0] + clear, el.bottom[1] + clear));
  }
  els.forEach((el, k) => {
    const crown = ceilCm(Math.max(LAYER_RULES.clearance.catacomb, needs[k][0], needs[k][1], deepest.get(el.edge) ?? 0));
    el.top = [crown, crown]; el.bottom = [ceilCm(crown + C.height), ceilCm(crown + C.height)];
  });
  // the metro below: a gallery whose floor does not clear a tunnel crown it meets by the larger clearance is left out
  const out = new Uint8Array(els.length);
  // (the tunnels and the station boxes)
  for (const M of [ctx.metro, ctx.station]) {
    if (!M || !M.elements.length) continue;
    const lay = [target, M], need = Math.max(target.clearance, M.clearance);
    const Z = groundsOf(layout, graph, lay);
    overlaps(layout, graph, lay, (li, ei, lj, ej, at) => {
      if (li !== 0 && lj !== 0) return;
      const [k, m, flip] = li === 0 ? [ei, ej, false] : [ej, ei, true];
      const T = M.elements[m];
      for (const pair of at) {
        const [u, v] = flip ? [pair[1], pair[0]] : pair;
        // the tunnel's crown, below the gallery's own ground
        const crownM = (Array.isArray(T.top) ? T.top[0] + (T.top[1] - T.top[0]) * v : T.top) + (Z ? groundAt(Z[0][k], u) - groundAt(Z[1][m], v) : 0);
        if (crownM - els[k].bottom[0] < need - 1e-6) out[k] = 1;
      }
    });
  }
  const galleries = [];
  els.forEach((el, k) => {
    const e = graph.edges[el.edge];
    if (out[k]) { skipped.metro++; skipped.metroM += e.len; return; }
    galleries.push({ edge: el.edge, a: el.a, b: el.b, length: e.len, crown: el.top[0], floor: el.bottom[0] });
  });
  skipped.metroM = Math.round(skipped.metroM * 10) / 10;
  const entrances = placeEntrances(graph, galleries, seeds, egress);
  return {
    seeds: seedKind, seedNodes: seeds, reach, egress, width: C.width, height: C.height,
    galleries, entrances: entrances.nodes.map((n) => ({ node: n, pos: graph.nodes[n].pos, seed: seeds.includes(n) })),
    skipped, km: galleries.reduce((s, g) => s + g.length, 0) / 1000, farthestM: entrances.farthest,
  };
}

// Distances along the galleries from a set of entrances (Dijkstra on the gallery graph). With `d` (the distances
// from other entrances) and `adj`, it lowers `d` in place to take in the new entrances, touching only what they
// bring nearer: the same numbers as a search from every entrance at once.
const galleryAdj = (galleries) => {
  const adj = new Map();
  const link = (u, v, w) => (adj.get(u) ?? adj.set(u, []).get(u)).push([v, w]);
  for (const g of galleries) { link(g.a, g.b, g.length); link(g.b, g.a, g.length); }
  return adj;
};
export function galleryDistances(galleries, entranceNodes, d = new Map(), adj = galleryAdj(galleries)) {
  const done = new Set();
  const heap = [];
  const push = (k, n) => { heap.push([k, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] < heap[i][0] || (heap[p][0] === heap[i][0] && heap[p][1] <= heap[i][1])) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; const less = (x, y) => heap[x][0] < heap[y][0] || (heap[x][0] === heap[y][0] && heap[x][1] < heap[y][1]); if (l < heap.length && less(l, m)) m = l; if (r < heap.length && less(r, m)) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  for (const n of entranceNodes) if (adj.has(n)) { d.set(n, 0); push(0, n); }
  while (heap.length) {
    const [k, u] = pop();
    if (done.has(u) || k > d.get(u)) continue; done.add(u);
    for (const [v, w] of adj.get(u)) { const nk = k + w; if (!(d.get(v) <= nk)) { d.set(v, nk); push(nk, v); } }
  }
  return d;
}
// The farthest point of each gallery from an entrance, along galleries (Infinity where none is reachable).
export function farthestPoint(g, d) {
  const da = d.get(g.a) ?? Infinity, db = d.get(g.b) ?? Infinity;
  if (!Number.isFinite(da) && !Number.isFinite(db)) return Infinity;
  if (Math.abs(da - db) >= g.length) return Math.max(da, db);
  return (da + db + g.length) / 2;
}

// Entrances at the seeds that have galleries, then, while some point is farther than `egress`, one at the farther
// end of the worst gallery (ties to the lower node); a piece with no entrance gets one at its lowest node.
function placeEntrances(graph, galleries, seeds, egress) {
  const nodes = new Set();
  const onGallery = new Set(); for (const g of galleries) { onGallery.add(g.a); onGallery.add(g.b); }
  for (const s of seeds) if (onGallery.has(s)) nodes.add(s);
  const adj = galleryAdj(galleries), d = galleryDistances(galleries, [...nodes].sort((a, b) => a - b), new Map(), adj);
  for (let guard = 0; guard <= onGallery.size; guard++) {
    let worst = null, wf = -1;
    for (const g of galleries) {
      const f = farthestPoint(g, d);
      if (f > wf + 1e-9 || (Math.abs(f - wf) <= 1e-9 && worst && g.edge < worst.edge)) { wf = f; worst = g; }
    }
    if (!worst || wf <= egress + 1e-9) return { nodes: [...nodes].sort((a, b) => a - b), farthest: Math.max(0, wf) };
    let n;
    if (!Number.isFinite(wf)) { // an unreached piece: its lowest node
      const piece = new Set([worst.a]), stack = [worst.a];
      const adj = new Map(); for (const g of galleries) { (adj.get(g.a) ?? adj.set(g.a, []).get(g.a)).push(g.b); (adj.get(g.b) ?? adj.set(g.b, []).get(g.b)).push(g.a); }
      while (stack.length) { const u = stack.pop(); for (const v of adj.get(u)) if (!piece.has(v)) { piece.add(v); stack.push(v); } }
      n = Math.min(...piece);
    } else {
      const da = d.get(worst.a) ?? Infinity, db = d.get(worst.b) ?? Infinity;
      n = da > db || (da === db && worst.a < worst.b) ? worst.a : worst.b;
    }
    nodes.add(n);
    galleryDistances(galleries, [n], d, adj);
  }
  throw new Error('entrance placement did not converge');
}

// The catacomb layer for the registry.
export const catacombLayer = (graph, galleries) => ({
  name: 'catacomb', kind: 'street', clearance: LAYER_RULES.clearance.catacomb,
  elements: galleries.map((g) => streetElement(graph, 'catacomb', g.edge, g.a, g.b, LAYER_RULES.catacomb.width, [g.crown, g.crown], [g.floor, g.floor])),
});

// The `catacomb-egress` check: the farthest point of any gallery from an entrance, along galleries.
export function egressCheck(c) {
  const ok = c.farthestM <= c.egress + 1e-9;
  return {
    id: 'catacomb-egress', label: 'Catacomb egress',
    value: c.galleries.length ? `${c.entrances.length} entrance${c.entrances.length === 1 ? '' : 's'} for ${c.km.toFixed(1)} km of galleries; farthest point ${c.farthestM.toFixed(0)} m from one` : 'no galleries',
    status: ok ? 'pass' : 'fail', basis: `Every point of a gallery within ${c.egress} m, along galleries, of an entrance`,
  };
}

// ---------------------------------------------------------------- the deeps (Phase 7d)
// Deep roads on the nodal lines of the octave below (decision 17), level, `clearance.deep` below the deepest thing
// above them; shafts down from streets that carry no metro tunnel (decision 18), in a strip of the street's
// cross-section that nothing else occupies, so that every point of the deeps is within `access` metres of one.
// octave: the engine's `octaveBelow(meta)`; ctx: { graph, above: every layer above (networks, foundations, metro,
// stations, catacombs) }.
export function buildDeeps(layout, spec, octave, ctx) {
  const D = LAYER_RULES.deep, G = ctx.graph, access = spec.access ?? D.access;
  const base = { hz: octave.hz, width: D.width, height: D.height, access, roads: [], shafts: [], pieces: 0, km: 0, farthestM: 0, skipped: { short: 0, unreached: 0, unreachedKm: 0 } };
  if (octave.reason) return { ...base, depth: null, reason: octave.reason };
  // level: below the deepest thing above, by the deeps' clearance (or the other layer's, if larger)
  let deepest = 0;
  for (const L of ctx.above) for (const el of L.elements) {
    const b = Array.isArray(el.bottom) ? Math.max(el.bottom[0], el.bottom[1]) : el.bottom;
    if (b + Math.max(LAYER_RULES.clearance.deep, L.clearance) > deepest) deepest = b + Math.max(LAYER_RULES.clearance.deep, L.clearance);
  }
  let top = ceilCm(deepest), bottom = ceilCm(top + D.height);
  // chain the contour's pieces into polylines, then keep vertices at least `minSegment` apart
  const key = (P) => `${Math.round(P[0] * 1000)},${Math.round(P[1] * 1000)},${Math.round(P[2] * 1000)}`;
  const pts = new Map(), adj = new Map();
  const id = (P) => { const k = key(P); if (!pts.has(k)) { pts.set(k, P); adj.set(k, []); } return k; };
  octave.segs.forEach(([A, B], i) => { const a = id(A), b = id(B); if (a === b) return; adj.get(a).push([b, i]); adj.get(b).push([a, i]); });
  const used = new Uint8Array(octave.segs.length), lines = [];
  const walk = (start) => {
    const line = [start];
    let cur = start;
    for (;;) {
      const next = adj.get(cur).find(([, i]) => !used[i]);
      if (!next) break;
      used[next[1]] = 1; cur = next[0]; line.push(cur);
    }
    return line;
  };
  const keys = [...adj.keys()].sort();
  for (const k of keys) if (adj.get(k).length !== 2) while (adj.get(k).some(([, i]) => !used[i])) lines.push(walk(k)); // open ends and branch points first
  for (const k of keys) while (adj.get(k).some(([, i]) => !used[i])) lines.push(walk(k)); // then the loops
  const d3 = (A, B) => { const x = A[0] - B[0], y = A[1] - B[1], z = A[2] - B[2]; return Math.sqrt(x * x + y * y + z * z); };
  const roads = [];
  for (const line of lines) {
    const P = line.map((k) => pts.get(k));
    const kept = [P[0]];
    for (let i = 1; i < P.length - 1; i++) if (d3(P[i], kept[kept.length - 1]) >= D.minSegment) kept.push(P[i]);
    const last = P[P.length - 1];
    if (d3(last, kept[kept.length - 1]) < D.minSegment && kept.length > 1) kept.pop();
    if (d3(last, kept[kept.length - 1]) < D.minSegment) { base.skipped.short++; continue; } // a whole piece under 20 m
    kept.push(last);
    for (let i = 0; i + 1 < kept.length; i++) roads.push({ a: kept[i], b: kept[i + 1], length: d3(kept[i], kept[i + 1]) });
  }
  // on a slope the deeps lie below the ground over them, which is not the ground of what they pass under: deep enough
  // for every one of those too
  const lift = (layout.meta.terrain?.mode ?? 'flat') === 'flat' ? null : ctx.ground();
  if (lift) {
    const el = roads.map((r) => ({ from: lift(r.a), to: lift(r.b), width: D.width, top: 0, bottom: 0 }));
    for (const [a, b] of crownNeeds(layout, G, [{ name: 'deep', kind: 'segment', clearance: LAYER_RULES.clearance.deep, elements: el }, ...ctx.above], 0)) top = Math.max(top, ceilCm(Math.max(a, b)));
    bottom = ceilCm(top + D.height);
  }
  // the deep road graph: vertices shared by key
  const vId = new Map(), vPos = [];
  const v = (P) => { const k = key(P); if (!vId.has(k)) { vId.set(k, vPos.length); vPos.push(P); } return vId.get(k); };
  for (const r of roads) { r.u = v(r.a); r.w = v(r.b); }
  // shaft sites: where a deep road passes under a street edge without a metro tunnel or a bridge, the shaft stands in
  // the widest free strip of that street's cross-section that is still over the deep road
  const tunnelEdge = new Set((ctx.tunnelEdges ?? []));
  const sphere = layout.meta.plate === 'sphere', plan = (P) => (sphere ? P : [P[0], 0, P[2]]);
  const onEdge = new Map(); // edge → street elements above, for the free strips
  for (const L of ctx.above) if (L.kind === 'street') for (const el of L.elements) (onEdge.get(el.edge) ?? onEdge.set(el.edge, []).get(el.edge)).push(el);
  const cell = 100, eHash = new Map(), hk = (x, z) => `${x},${z}`;
  G.edges.forEach((e, ei) => {
    if (e.bridge || tunnelEdge.has(ei)) return;
    const A = G.nodes[e.a].pos, B = G.nodes[e.b].pos;
    for (let x = Math.floor(Math.min(A[0], B[0]) / cell); x <= Math.floor(Math.max(A[0], B[0]) / cell); x++) for (let z = Math.floor(Math.min(A[2], B[2]) / cell); z <= Math.floor(Math.max(A[2], B[2]) / cell); z++) (eHash.get(hk(x, z)) ?? eHash.set(hk(x, z), []).get(hk(x, z))).push(ei);
  });
  const sites = [], half = D.shaft / 2;
  roads.forEach((r, ri) => {
    const seen = new Set();
    for (let x = Math.floor(Math.min(r.a[0], r.b[0]) / cell); x <= Math.floor(Math.max(r.a[0], r.b[0]) / cell); x++) for (let z = Math.floor(Math.min(r.a[2], r.b[2]) / cell); z <= Math.floor(Math.max(r.a[2], r.b[2]) / cell); z++) for (const ei of eHash.get(hk(x, z)) ?? []) {
      if (seen.has(ei)) continue; seen.add(ei);
      const e = G.edges[ei], A = plan(G.nodes[e.a].pos), B = plan(G.nodes[e.b].pos), Ra = plan(r.a), Rb = plan(r.b);
      const h = e.w / 2;
      const [dist, t, s] = segSeg(A, B, Ra, Rb);
      if (dist > h || t < 0.05 || t > 0.95) continue; // the deep road passes under the street, away from its ends
      const along = sub3(B, A), alen = Math.sqrt(dot3(along, along)), dirS = scale3(along, 1 / alen);
      const up = sphere ? unit3(G.nodes[e.a].pos) : [0, 1, 0], right = unit3(cross3(along, up));
      const deepDir = unit3(sub3(Rb, Ra)), c = dot3(deepDir, right);
      const X = add3(Ra, scale3(sub3(Rb, Ra), s)), oX = dot3(sub3(X, A), right); // the deep road's centre line, across the street
      // the free strips across the street: [-w/2, w/2] less every element on it, each widened by half a shaft
      const taken = (onEdge.get(ei) ?? []).map((el) => [el.offset - el.width / 2 - half, el.offset + el.width / 2 + half]).sort((p, q) => p[0] - q[0]);
      let lo = -h + half, best = null;
      // in a free stretch [a, b] of shaft-centre positions, the one nearest the deep road
      const consider = (a, b) => { if (b < a) return; const o = Math.max(a, Math.min(b, oX)); if (best === null || Math.abs(o - oX) < Math.abs(best - oX) - 1e-9 || (Math.abs(Math.abs(o - oX) - Math.abs(best - oX)) <= 1e-9 && o < best)) best = o; };
      for (const [a, b] of taken) { consider(lo, Math.min(a, h - half)); lo = Math.max(lo, b); }
      consider(lo, h - half);
      if (best === null) continue;
      let P, sr;
      if (Math.abs(c) >= 0.2) { // across the street: slide along the deep road to that offset, staying on its centre line
        const k = (best - oX) / c; P = add3(X, scale3(deepDir, k)); sr = s + k / r.length;
      } else { // along the street: step across to the strip, within the road's width
        if (Math.abs(best - oX) > D.width / 2 - half) continue;
        P = add3(X, scale3(right, best - oX)); sr = s;
      }
      const tt = dot3(sub3(P, A), dirS) / alen;
      if (tt < 0.05 || tt > 0.95 || sr < 0 || sr > 1) continue;
      sites.push({ road: ri, s: sr, edge: ei, pos: P, axis: dirS });
    }
  });
  // validate each site against every layer above: a shaft passes through all of them, so it may share no plan
  // position with any
  const cand = { name: 'shaft', kind: 'box', clearance: LAYER_RULES.clearance.shaft, elements: sites.map((x) => ({ pos: lift ? lift(x.pos) : x.pos, axis: x.axis, length: D.shaft, width: D.shaft, top: 0, bottom })) };
  const bad = new Uint8Array(sites.length);
  overlaps(layout, G, [cand, ...ctx.above], (li, ei, lj, ej) => { if (li === 0) bad[ei] = 1; else if (lj === 0) bad[ej] = 1; }, new Set([0]));
  const ok = sites.map((x, i) => ({ ...x, i })).filter((x) => !bad[x.i]);
  // split the roads at the sites: each site becomes a vertex of the deep graph
  const byRoad = new Map();
  for (const x of ok) (byRoad.get(x.road) ?? byRoad.set(x.road, []).get(x.road)).push(x);
  const edges = []; // [u, w, length]
  const siteNode = new Map();
  roads.forEach((r, ri) => {
    const list = (byRoad.get(ri) ?? []).slice().sort((p, q) => p.s - q.s || p.i - q.i);
    let prev = r.u, prevS = 0;
    for (const x of list) {
      const n = vPos.length; vPos.push(x.pos); siteNode.set(x.i, n);
      edges.push([prev, n, (x.s - prevS) * r.length]); prev = n; prevS = x.s;
    }
    edges.push([prev, r.w, (1 - prevS) * r.length]);
  });
  // pieces
  const nAdj = vPos.map(() => []);
  edges.forEach(([u, w, l], k) => { nAdj[u].push([w, l, k]); nAdj[w].push([u, l, k]); });
  const piece = new Int32Array(vPos.length).fill(-1);
  let pieces = 0;
  for (let s0 = 0; s0 < vPos.length; s0++) {
    if (piece[s0] >= 0 || !nAdj[s0].length) continue;
    const stack = [s0]; piece[s0] = pieces;
    while (stack.length) { const u = stack.pop(); for (const [w] of nAdj[u]) if (piece[w] < 0) { piece[w] = pieces; stack.push(w); } }
    pieces++;
  }
  // a piece with no possible shaft is left out and counted
  const reachable = new Uint8Array(pieces);
  for (const n of siteNode.values()) reachable[piece[n]] = 1;
  // shafts: greedy, as for the catacomb entrances: while some point is farther than `access` (or a piece has none),
  // the site nearest the worst point along the deeps
  const chosen = new Set();
  const dist = (sources) => {
    const d = new Float64Array(vPos.length).fill(Infinity), heap = [];
    const push = (k, n) => { heap.push([k, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] < k || (heap[p][0] === k && heap[p][1] <= n)) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { const a = 2 * i + 1, b = a + 1; let m = i; const less = (x, y) => heap[x][0] < heap[y][0] || (heap[x][0] === heap[y][0] && heap[x][1] < heap[y][1]); if (a < heap.length && less(a, m)) m = a; if (b < heap.length && less(b, m)) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
    for (const s0 of sources) { d[s0] = 0; push(0, s0); }
    while (heap.length) { const [k, u] = pop(); if (k > d[u]) continue; for (const [w, l] of nAdj[u]) if (k + l < d[w]) { d[w] = k + l; push(k + l, w); } }
    return d;
  };
  const far = (d, [u, w, l]) => { const a = d[u], b = d[w]; if (!Number.isFinite(a) && !Number.isFinite(b)) return Infinity; if (Math.abs(a - b) >= l) return Math.max(a, b); return (a + b + l) / 2; };
  const siteList = [...siteNode.entries()].sort((p, q) => p[0] - q[0]);
  // a stretch that is beyond `access` even with a shaft at every site is out of reach of any shaft: the greedy
  // leaves it alone (it is trimmed below), so shafts go only where they bring some stretch within reach
  const dAll = dist(siteList.map(([, n]) => n));
  // (a zero-length joint, where a site sits on a road's end, is no stretch of its own)
  const hopeless = edges.map((e) => e[2] <= 1e-9 || !reachable[piece[e[0]]] || far(dAll, e) > access + 1e-9);
  let d = dist([]), farthest = 0;
  for (let guard = 0; guard <= siteList.length; guard++) {
    let worst = -1, wf = -1;
    edges.forEach((e, k) => { if (hopeless[k]) return; const f = far(d, e); if (f > wf + 1e-9) { wf = f; worst = k; } });
    farthest = Math.max(0, wf);
    if (worst < 0 || wf <= access + 1e-9) break;
    const [u, w] = edges[worst], from = d[u] >= d[w] || !Number.isFinite(d[u]) ? u : w;
    const dd = dist([from]);
    let pick = null;
    for (const [si, n] of siteList) if (!chosen.has(si) && Number.isFinite(dd[n]) && (!pick || dd[n] < pick[1] - 1e-9)) pick = [si, dd[n]];
    if (!pick) { hopeless[worst] = true; continue; } // cannot happen while every site would reach it; kept as a guard
    chosen.add(pick[0]);
    d = dist([...chosen].map((si) => siteNode.get(si)));
  }
  // the greedy inches toward a far stretch, so an early shaft can end up serving nothing: in the order they were
  // chosen, drop each shaft without which every stretch in reach stays in reach
  const within = (dd) => edges.every((e, k) => hopeless[k] || far(dd, e) <= access + 1e-9);
  if (within(d)) for (const si of [...chosen]) {
    chosen.delete(si);
    const dd = dist([...chosen].map((x) => siteNode.get(x)));
    if (within(dd)) d = dd; else chosen.add(si);
  }
  // what no shaft can bring within `access` is left out and counted: whole pieces with no street to sink a shaft
  // from, and stretches too far along the deeps from every shaft there is
  let unreachedKm = 0, unreached = 0;
  for (let p = 0; p < pieces; p++) if (!reachable[p]) unreached++;
  const roadsOut = [];
  // the vertices a shaft opens into: its site, and a road's end where the site sits on it (a zero-length joint)
  const shaftNodes = new Set([...chosen].map((si) => siteNode.get(si)));
  for (let grew = true; grew;) { grew = false; for (const [u, w, l] of edges) if (l <= 1e-9 && shaftNodes.has(u) !== shaftNodes.has(w)) { shaftNodes.add(u); shaftNodes.add(w); grew = true; } }
  farthest = 0; // from here: the farthest point of what is kept
  roads.forEach((r, ri) => {
    const pc = piece[r.u];
    if (!reachable[pc]) { unreachedKm += r.length / 1000; return; }
    // the road's pieces between its sites: keep those whose farthest point is within reach
    const list = (byRoad.get(ri) ?? []).slice().sort((p, q) => p.s - q.s || p.i - q.i);
    const stops = [[0, r.u, r.a], ...list.map((x) => [x.s, siteNode.get(x.i), x.pos]), [1, r.w, r.b]];
    const keep = [];
    for (let k = 0; k + 1 < stops.length; k++) {
      const [s0, n0, P0] = stops[k], [s1, n1, P1] = stops[k + 1], len = (s1 - s0) * r.length;
      if (len <= 1e-9) continue;
      const f = far(d, [n0, n1, len]);
      keep.push({ in: f <= access + 1e-9, f, a: P0, b: P1, len, shaft: shaftNodes.has(n0) || shaftNodes.has(n1) });
    }
    // a road kept whole stays one segment; a trimmed one keeps its reachable stretches of 20 m or more
    if (keep.every((x) => x.in)) { for (const x of keep) farthest = Math.max(farthest, x.f); roadsOut.push({ a: r.a, b: r.b, length: r.length, piece: pc }); return; }
    let run = null;
    // a run shorter than a segment is dropped, unless a shaft opens into it
    const flush = () => { if (run && (run.len >= D.minSegment || run.shaft)) roadsOut.push({ a: run.a, b: run.b, length: run.len, piece: pc }); else if (run) unreachedKm += run.len / 1000; run = null; };
    for (const x of keep) {
      if (!x.in) { flush(); unreachedKm += x.len / 1000; continue; }
      farthest = Math.max(farthest, x.f);
      run = run ? { a: run.a, b: x.b, len: run.len + x.len, shaft: run.shaft || x.shaft } : { a: x.a, b: x.b, len: x.len, shaft: x.shaft };
    }
    flush();
  });
  if (lift) for (const r of roadsOut) { const z = [r.a, r.b].map(lift); r.a = z[0]; r.b = z[1]; }
  const shafts = [...chosen].sort((p, q) => p - q).map((si) => { const x = sites[si]; return { pos: lift ? lift(x.pos) : x.pos, axis: x.axis, top: 0, bottom, edge: x.edge, size: D.shaft }; });

  return {
    ...base, depth: top, top, bottom, roads: roadsOut, shafts, pieces: new Set(roadsOut.map((r) => r.piece)).size, km: roadsOut.reduce((s0, r) => s0 + r.length, 0) / 1000, farthestM: farthest,
    skipped: { short: base.skipped.short, unreached, unreachedKm: Math.round(unreachedKm * 100) / 100 },
    sites: ok.length,
  };
}

const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit3 = (a) => { const l = Math.sqrt(dot3(a, a)); return l > 0 ? scale3(a, 1 / l) : [0, 1, 0]; };

// The deeps' layers for the registry: the roads (free segments) and the shafts (boxes).
export const deepLayers = (deeps) => [
  { name: 'deep', kind: 'segment', clearance: LAYER_RULES.clearance.deep, elements: deeps.roads.map((r) => ({ from: r.a, to: r.b, width: deeps.width, top: deeps.top, bottom: deeps.bottom })) },
  { name: 'shaft', kind: 'box', clearance: LAYER_RULES.clearance.shaft, elements: deeps.shafts.map((s) => ({ pos: s.pos, axis: s.axis, length: s.size, width: s.size, top: s.top, bottom: s.bottom })) },
];

// The `deep-access` check.
export function deepAccessCheck(dp) {
  if (dp.reason) return { id: 'deep-access', label: 'Access to the deeps', value: `no deeps: ${dp.reason}`, status: 'info', basis: 'The deeps follow the octave below; a plate driven near its lowest mode has none' };
  const ok = dp.farthestM <= dp.access + 1e-9 && (dp.roads.length === 0 || dp.shafts.length > 0);
  return {
    id: 'deep-access', label: 'Access to the deeps',
    value: `${dp.shafts.length} shaft${dp.shafts.length === 1 ? '' : 's'} for ${dp.km.toFixed(1)} km of deep road in ${dp.pieces} piece${dp.pieces === 1 ? '' : 's'}; farthest point ${dp.farthestM.toFixed(0)} m from one${dp.skipped.unreachedKm > 0 ? `; ${dp.skipped.unreachedKm.toFixed(1)} km left out, out of reach of any shaft${dp.skipped.unreached ? ` (${dp.skipped.unreached} whole piece${dp.skipped.unreached === 1 ? '' : 's'})` : ''}` : ''}`,
    status: ok ? 'pass' : 'fail', basis: `Every point of the deeps within ${dp.access} m, along the deeps, of a shaft, and a shaft in every piece; shafts rise to streets without a metro tunnel, clear of every layer`,
  };
}
