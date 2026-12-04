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
import { LAYER_RULES, streetElement, crownNeeds, overlaps } from './layers.js';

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
    overlaps(layout, graph, lay, (li, ei, lj, ej, at) => {
      if (li !== 0 && lj !== 0) return;
      const [k, m, flip] = li === 0 ? [ei, ej, false] : [ej, ei, true];
      const T = M.elements[m];
      for (const pair of at) {
        const v = flip ? pair[0] : pair[1];
        const crownM = Array.isArray(T.top) ? T.top[0] + (T.top[1] - T.top[0]) * v : T.top;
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

// Distances along the galleries from a set of entrances (Dijkstra on the gallery graph).
export function galleryDistances(galleries, entranceNodes) {
  const adj = new Map();
  const link = (u, v, w) => (adj.get(u) ?? adj.set(u, []).get(u)).push([v, w]);
  for (const g of galleries) { link(g.a, g.b, g.length); link(g.b, g.a, g.length); }
  const d = new Map(), done = new Set();
  const heap = [];
  const push = (k, n) => { heap.push([k, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] < heap[i][0] || (heap[p][0] === heap[i][0] && heap[p][1] <= heap[i][1])) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; const less = (x, y) => heap[x][0] < heap[y][0] || (heap[x][0] === heap[y][0] && heap[x][1] < heap[y][1]); if (l < heap.length && less(l, m)) m = l; if (r < heap.length && less(r, m)) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  for (const n of entranceNodes) if (adj.has(n)) { d.set(n, 0); push(0, n); }
  while (heap.length) {
    const [k, u] = pop();
    if (done.has(u)) continue; done.add(u);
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
  for (let guard = 0; guard <= onGallery.size; guard++) {
    const d = galleryDistances(galleries, [...nodes].sort((a, b) => a - b));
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
