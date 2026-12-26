// Traffic beyond the plain commute (Phase 9): signals and turns, parking, every trip purpose, and the profile's
// `traffic` and `growth` keys. All of it is off unless asked for; people() keeps its own loop for the plain commute
// and comes here only when a key is on. Plain numbers in, plain numbers out; the only import is the exact math.
//
// The street graph is expanded into turn movements at junctions: a route is a chain of directed street links and
// pays the turn and the signal between one link and the next, which a node-by-node shortest path cannot do.
// Sources and every tabulation: docs/research-notes/trips_parking_signals.md.
import { DM } from './detmath.js';

export const SIGNALS = {
  cycleMin: 60, cycleMax: 120,     // s: shortest cycle of the HCM quick method; four-leg cycles should generally stay within 120 s (FHWA Signal Timing Manual, ch. 6)
  lostPerPhase: 4,                 // s per phase (HCM default, FHWA STM §3.3.3)
  satFlow: 1800,                   // veh/h per lane of green (FHWA STM §3.4.3)
  minGreen: 7,                     // s: through phase of an arterial at 40 mph or less (FHWA STM table 5-3)
  volumeRatio: 0.3,                // a junction of four or more ways earns a signal when one of its streets is over this v/c (a design choice: MUTCD warrants count vehicles, none uses v/c)
  arterials: ['boulevard', 'ring', 'wall'], // a signal stands where three or more arterial legs meet
  rightTurnSec: 5, leftTurnSec: 10, // turn penalties: left costs two standard turns, right one (Rodrigue); the 5 s is a design choice
  maxSaturation: 0.95,             // Webster's delay is evaluated up to here; past it the queue grows for `overHours`
  overHours: 1,
  maxPasses: 12,                   // passes of the assignment while an approach is still over `maxSaturation`; an easy city stops at people()'s three
};
export const PARKING = {
  // spaces per 1,000 sq ft of non-residential floor, and per dwelling (Fairfax County VA, Parking Reimagined, as proposed):
  // small premises 3, large ones 2 at 70 % by a station and 60 % in a transit-oriented centre; flats 1.3, at the same shares
  jobSpacesPerKsf: { residential: 3, green: 3, mixed: 1.4, core: 1.2 },
  dwellingSpaces: { residential: 1.3, green: 1.3, mixed: 0.91, core: 0.78 },
  visitorSpaces: 0.2,              // of a dwelling's spaces, those a visitor may take
  personsPerDwelling: 2.4,         // US NHTS 2022, table 2-6
  m2PerJob: 15, netToGross: 0.7,   // the engine's own floor rule, to turn jobs back into gross floor
  poolM: 400,                      // m: drivers share the spaces of one cell this wide
  passSeconds: 1.8,                // s to pass one space while searching, so 1.8 / (1 − occupancy) (Arnott & Williams 2016, who find it a third of the simulated time at 5/6 full)
  fullSearchMin: 8.1,              // min: average of 16 cruising studies (Shoup 2007: about eight); taking it for a cell that is just full is a design choice
  freeOccupancy: 0.85,             // Shoup's target; the commute's fixed 8 min already covers a search up to here
};
// US NHTS 2022. rate: trips per person per day (table 4-5; the commute's own rate is TRAFFIC.commuters). occupancy:
// table 5-2, person-miles per vehicle-mile (shopping 1.53 and errands 1.60 by their trips; school and other take the all-purpose 1.52). medianKm,
// hours (start hour, % of weekday trips), homeward (share of trips that go home, before and after noon) and parked
// (share of the cars driven there that stand there at each hour): tabulated from the public-use trip file.
export const TRIPS = {
  commute: { rate: null, occupancy: null, medianKm: 12.14, to: 'jobs', homeward: [0.04, 0.82],
    hours: [0.34, 0.04, 0.22, 0.13, 1.28, 5.42, 8.47, 13.72, 9.76, 3.46, 2.2, 2.32, 2.76, 2.8, 4.6, 7.6, 10.23, 10.03, 5.63, 2.76, 1.76, 1.49, 1.94, 1.05],
    parked: [0.006, 0.006, 0.004, 0, 0.003, 0.037, 0.147, 0.367, 0.608, 0.724, 0.757, 0.772, 0.743, 0.747, 0.705, 0.597, 0.42, 0.221, 0.13, 0.092, 0.069, 0.051, 0.03, 0.012] },
  shopping: { rate: 0.80, occupancy: 1.57, medianKm: 5.67, to: 'jobs', homeward: [0.23, 0.36],
    hours: [0.01, 0.04, 0.11, 0, 0.22, 0.26, 1.61, 8.01, 6.25, 5.54, 7.68, 8.41, 8.41, 6.93, 9.48, 10.49, 8.38, 6.71, 4.58, 3.26, 1.8, 1.24, 0.29, 0.31],
    parked: [0, 0, 0, 0, 0, 0.001, 0.002, 0.011, 0.038, 0.051, 0.074, 0.081, 0.072, 0.075, 0.081, 0.07, 0.049, 0.038, 0.032, 0.018, 0.011, 0.008, 0.006, 0.001] },
  school: { rate: 0.26, occupancy: 1.52, medianKm: 5.72, to: 'residents', homeward: [0.04, 0.80],
    hours: [0, 0.04, 0, 0, 0.07, 0.24, 5.78, 22.93, 11.61, 2.73, 2.03, 1.53, 1.49, 2.39, 11.89, 18.63, 6.1, 4.1, 3.44, 1.64, 1.96, 1.09, 0.13, 0.17],
    parked: [0, 0, 0, 0, 0, 0.007, 0.014, 0.106, 0.325, 0.4, 0.484, 0.486, 0.457, 0.394, 0.323, 0.232, 0.195, 0.099, 0.123, 0.149, 0.068, 0.013, 0.002, 0] },
  social: { rate: 0.67, occupancy: 1.99, medianKm: 7.14, to: 'both', homeward: [0.29, 0.41],
    hours: [0.15, 0.18, 0.11, 0.09, 0.52, 0.85, 1.84, 3.37, 4.07, 4.66, 6.55, 6.22, 5.9, 6.35, 5.56, 7.08, 8.07, 11.38, 9.03, 6.7, 5.1, 3.28, 1.23, 1.67],
    parked: [0.007, 0.004, 0.003, 0, 0.001, 0.008, 0.017, 0.027, 0.04, 0.065, 0.083, 0.092, 0.116, 0.126, 0.084, 0.077, 0.094, 0.123, 0.14, 0.126, 0.081, 0.041, 0.021, 0.009] },
  other: { rate: 0.13, occupancy: 1.52, medianKm: 12.31, to: 'jobs', homeward: [0.16, 0.54],
    hours: [0.72, 0, 0.42, 0, 1.55, 1.42, 5.25, 6.44, 6.81, 7.63, 6.77, 6.15, 6.94, 6.67, 7.88, 7.14, 7.95, 6.2, 4.03, 3.23, 2.58, 2.27, 0.8, 1.16],
    parked: [0.008, 0.008, 0.008, 0, 0, 0.027, 0.061, 0.092, 0.185, 0.269, 0.313, 0.341, 0.325, 0.295, 0.277, 0.229, 0.169, 0.131, 0.084, 0.074, 0.043, 0.02, 0.028, 0.016] },
};

// ---------------------------------------------------------------- the profile's keys
const shown = (v) => { const s = typeof v === 'string' ? JSON.stringify(v) : typeof v === 'object' && v ? JSON.stringify(v) : String(v); return s.length > 60 ? `${s.slice(0, 57)}…` : s; };
const isPlain = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const within = (v, lo, hi, name, unit) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Error(`${name} must be a number from ${lo} to ${hi}${unit} (got ${shown(v)})`); return v; };
const known = (o, keys, name) => { for (const k of Object.keys(o)) if (!keys.includes(k)) throw new Error(`${name}: unknown key "${k}" (${keys.join(', ')})`); };

// What `traffic` turns on, or null when it turns nothing on. The result reads back as itself.
export function resolveTraffic(t) {
  if (t == null) return null;
  if (!isPlain(t)) throw new Error(`traffic must be an object: { signals, parking, trips } (got ${shown(t)})`);
  known(t, ['signals', 'parking', 'trips'], 'traffic');
  const out = {};
  if (t.signals != null && t.signals !== false) {
    const s = t.signals;
    if (s !== true && !isPlain(s)) throw new Error(`traffic.signals is true or { cycleMin, cycleMax } in seconds (got ${shown(s)})`);
    if (s !== true) known(s, ['cycleMin', 'cycleMax'], 'traffic.signals');
    const lo = within(s.cycleMin ?? Math.min(SIGNALS.cycleMin, s.cycleMax ?? Infinity), 30, 300, 'traffic.signals.cycleMin', ' s'), hi = within(s.cycleMax ?? Math.max(SIGNALS.cycleMax, lo), 30, 300, 'traffic.signals.cycleMax', ' s');
    if (lo > hi) throw new Error(`traffic.signals.cycleMin (${lo} s) is over traffic.signals.cycleMax (${hi} s)`);
    out.signals = { cycleMin: lo, cycleMax: hi };
  }
  if (t.parking != null && t.parking !== false) {
    const p = t.parking;
    if (p !== true && !isPlain(p)) throw new Error(`traffic.parking is true or { supply } (got ${shown(p)})`);
    if (p !== true) known(p, ['supply'], 'traffic.parking');
    out.parking = { supply: within(p.supply ?? 1, 0, 10, 'traffic.parking.supply', '') };
  }
  if (t.trips != null) {
    if (t.trips !== 'commute' && t.trips !== 'all') throw new Error(`traffic.trips is "commute" or "all" (got ${shown(t.trips)})`);
    if (t.trips === 'all') out.trips = 'all';
  }
  return Object.keys(out).length ? out : null;
}
export function resolveGrowth(g) {
  if (g == null) return null;
  if (!isPlain(g)) throw new Error(`growth must be an object: { valueFeedback } (got ${shown(g)})`);
  known(g, ['valueFeedback'], 'growth');
  const v = g.valueFeedback;
  if (v == null || v === false || v === 0) return null;
  if (v === true) return { valueFeedback: 0.5 };
  return { valueFeedback: within(v, 0, 1, 'growth.valueFeedback', ', or true for 0.5') };
}

// What growth follows when land value feeds back: the wave's amplitude mixed with land value. Value is first put on
// the amplitude's own scale (the best lot by value takes the highest amplitude, and so on down), so `share` is a
// true share and the city as a whole grows no faster or slower.
export function blendValue(amp, value, share) {
  const down = Array.from(amp).sort((a, b) => b - a), out = new Array(amp.length);
  Array.from(value, (v, i) => i).sort((a, b) => value[b] - value[a] || a - b).forEach((i, r) => { out[i] = (1 - share) * amp[i] + share * down[r]; });
  return out;
}

// ---------------------------------------------------------------- Webster (1958)
// The cycle that keeps delay least, for lost time L (s) and the sum Y of the phases' critical flow ratios.
export function websterCycle(lost, Y, lo = SIGNALS.cycleMin, hi = SIGNALS.cycleMax) {
  const best = Y < 1 ? (1.5 * lost + 5) / (1 - Y) : Infinity;
  return Math.max(2 * lost, Math.min(hi, Math.max(lo, best))); // never a cycle that is mostly lost time
}
// Mean delay (s per vehicle) of an approach: cycle (s), green share λ, flow and saturation flow (veh/h).
// d = C(1−λ)²/2(1−λx) + x²/2q(1−x) − 0.65 (C/q²)^⅓ x^(2+5λ), with q in veh/s and x = q/λs. The formula runs off to
// infinity at x = 1; over `maxSaturation` the approach adds the queue that builds up for `overHours`.
export function websterDelay(cycle, green, flow, satFlow) {
  if (!(flow > 0)) return (cycle * (1 - green) * (1 - green)) / 2;
  if (!(green > 0)) return cycle / 2 + 3600 * SIGNALS.overHours;
  const over = flow / (green * satFlow), x = Math.min(over, SIGNALS.maxSaturation), q = (x * green * satFlow) / 3600;
  const d = (cycle * (1 - green) * (1 - green)) / (2 * (1 - green * x)) + (x * x) / (2 * q * (1 - x)) - 0.65 * DM.pow(cycle / (q * q), 1 / 3) * DM.pow(x, 2 + 5 * green);
  return d + (over - x) * 1800 * SIGNALS.overHours; // half the overload, over the time it lasts
}

// ---------------------------------------------------------------- junctions
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.sqrt(dot(a, a)) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// The way a driver turns from heading `into` to heading `out` (unit vectors, `up` out of the ground): 0 straight
// on (within 45°), 1 right, 2 left. East is +x, south +z, and traffic keeps to the right.
export function turnKind(into, out, up) {
  if (dot(into, out) >= Math.SQRT1_2) return 0;
  const c = [into[1] * out[2] - into[2] * out[1], into[2] * out[0] - into[0] * out[2], into[0] * out[1] - into[1] * out[0]];
  return dot(c, up) > 0 ? 2 : 1;
}
// Legs that face each other (within 45° of straight) share a phase; a leg without a partner has its own.
export function phasesOf(dirs) {
  const pairs = [], phase = new Array(dirs.length).fill(-1);
  for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) { const d = dot(dirs[i], dirs[j]); if (d <= -Math.SQRT1_2) pairs.push([d, i, j]); }
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  let n = 0;
  for (const [, i, j] of pairs) if (phase[i] < 0 && phase[j] < 0) { phase[i] = phase[j] = n++; }
  for (let i = 0; i < dirs.length; i++) if (phase[i] < 0) phase[i] = n++;
  return { phase, count: n };
}
// Time one signal: `legs` are its approaches { flow, sat (veh/h), phase }. Greens follow the critical flow ratios,
// no phase under the minimum green.
export function timeSignal(legs, phases, opts = SIGNALS) {
  const y = new Array(phases).fill(0);
  for (const l of legs) y[l.phase] = Math.max(y[l.phase], l.flow / l.sat);
  const Y = y.reduce((s, v) => s + v, 0), lost = phases * SIGNALS.lostPerPhase;
  const cycle = websterCycle(lost, Y, opts.cycleMin, opts.cycleMax), effective = cycle - lost;
  const least = Math.min(SIGNALS.minGreen, effective / phases), green = new Array(phases).fill(-1);
  // phases that would fall under the minimum take it, and the rest share what is left by their flows
  for (;;) {
    let left = effective, sum = 0, open = 0;
    for (let i = 0; i < phases; i++) if (green[i] >= 0) left -= green[i]; else { sum += y[i]; open++; }
    let short = false;
    for (let i = 0; i < phases; i++) if (green[i] < 0 && (sum > 0 ? (left * y[i]) / sum : left / open) < least - 1e-9) { green[i] = least; short = true; }
    if (short) continue;
    for (let i = 0; i < phases; i++) if (green[i] < 0) green[i] = sum > 0 ? (left * y[i]) / sum : left / open;
    break;
  }
  const delay = legs.map((l) => websterDelay(cycle, green[l.phase] / cycle, l.flow, l.sat));
  const total = legs.reduce((s, l) => s + l.flow, 0);
  return { cycle, Y, green, delay, flow: total, meanDelay: total > 0 ? legs.reduce((s, l, i) => s + l.flow * delay[i], 0) / total : delay.reduce((s, d) => s + d, 0) / Math.max(1, delay.length),
    saturation: legs.reduce((m, l) => Math.max(m, l.flow / (l.sat * (green[l.phase] / cycle))), 0) };
}

// ---------------------------------------------------------------- routes that pay for their turns
// Arc 2e runs along edge e from a to b, arc 2e + 1 back. Runs of street between junctions are links; link l ^ 1 is
// the same run the other way. A route is a chain of links, so the search is over links, and leaving link i for
// link j costs the turn between them and the signal at the end of i.
export function turnNetwork(graph, layout) {
  const { nodes, edges, adj } = graph, N = nodes.length, sphere = layout.meta.plate === 'sphere';
  const up = (n) => (sphere ? unit(nodes[n].pos) : [0, 1, 0]);
  const end = new Uint8Array(N); for (let i = 0; i < N; i++) if (adj[i].length !== 2) end[i] = 1;
  const linkOf = new Int32Array(2 * edges.length).fill(-1), linkArcs = [], from = [], to = [];
  const step = (ei, u) => (edges[ei].a === u ? 2 * ei : 2 * ei + 1), headOf = (a) => (a & 1 ? edges[a >> 1].a : edges[a >> 1].b);
  const trace = (s) => {
    for (const ei of adj[s]) {
      let a = step(ei, s); if (linkOf[a] >= 0) continue;
      const arcs = [a]; let v = headOf(a);
      while (!end[v]) { const e2 = adj[v][0] === a >> 1 ? adj[v][1] : adj[v][0]; a = step(e2, v); arcs.push(a); v = headOf(a); }
      const l = linkArcs.length, back = arcs.map((x) => x ^ 1).reverse();
      linkArcs.push(arcs, back); from.push(s, v); to.push(v, s);
      for (const x of arcs) linkOf[x] = l; for (const x of back) linkOf[x] = l + 1;
    }
  };
  for (let s = 0; s < N; s++) if (end[s]) trace(s);
  // a closed ring that meets nothing has no junction to start from: its lowest node stands in for one
  for (let s = 0; s < N; s++) if (!end[s] && linkOf[2 * adj[s][0]] < 0 && linkOf[2 * adj[s][0] + 1] < 0) { end[s] = 1; trace(s); }
  const M = linkArcs.length, first = new Int32Array(M + 1); for (let l = 0; l < M; l++) first[l + 1] = first[l] + linkArcs[l].length;
  const arcs = new Int32Array(first[M]); linkArcs.forEach((a, l) => arcs.set(a, first[l]));
  // where a node sits inside a link: the link it is on and how many of its arcs come before it
  const onLink = new Int32Array(N).fill(-1), onPos = new Int32Array(N);
  for (let l = 0; l < M; l += 2) for (let k = 1; k < linkArcs[l].length; k++) { const v = headOf(linkArcs[l][k - 1]); onLink[v] = l; onPos[v] = k; }
  const dirOf = (a) => { const e = edges[a >> 1], A = nodes[a & 1 ? e.b : e.a].pos, B = nodes[a & 1 ? e.a : e.b].pos; return unit([B[0] - A[0], B[1] - A[1], B[2] - A[2]]); };
  const outOf = Array.from({ length: N }, () => []), intoOf = Array.from({ length: N }, () => []);
  for (let l = 0; l < M; l++) { outOf[from[l]].push(l); intoOf[to[l]].push(l); }
  // movements: from each link to every link that leaves its end, except straight back
  const moveFirst = new Int32Array(M + 1), moveTo = [], moveKind = [];
  for (let l = 0; l < M; l++) {
    const v = to[l], u = up(v), into = dirOf(linkArcs[l][linkArcs[l].length - 1]), choice = outOf[v].length > 2;
    for (const j of outOf[v]) if (j !== (l ^ 1)) { moveTo.push(j); moveKind.push(choice ? turnKind(into, dirOf(linkArcs[j][0]), u) : 0); }
    moveFirst[l + 1] = moveTo.length;
  }
  return { N, M, arcs, first, from, to, end, onLink, onPos, outOf, intoOf, dirOf, linkArcs, moveFirst, moveTo: Int32Array.from(moveTo), moveKind: Uint8Array.from(moveKind), km: Float64Array.from(edges, (e) => e.len / 1000) };
}
// Running totals of a per-edge quantity along every link: before[first[l] + k + l] is the sum over its first k arcs.
function alongLinks(net, perEdge) {
  const before = new Float64Array(net.arcs.length + net.M);
  for (let l = 0; l < net.M; l++) { const o = net.first[l] + l; for (let k = 0; k < net.first[l + 1] - net.first[l]; k++) before[o + k + 1] = before[o + k] + perEdge[net.arcs[net.first[l] + k] >> 1]; }
  return before;
}
// costs: minutes per edge, plus what each movement pays: `turnMin` by kind and `linkDelay` at the end of a link
export function turnCosts(net, edgeMin, linkDelay = null, turnMin = [0, 0, 0]) {
  return { min: alongLinks(net, edgeMin), km: alongLinks(net, net.km), linkDelay: linkDelay ?? new Float64Array(net.M), turnMin };
}
// Quickest routes from one street node to all others. Returns the time and distance to every node and what is
// needed to load flow back along the routes (see loadRoutes).
export function turnRoutes(net, cost, origin) {
  const { M, N, first, to, moveFirst, moveTo, moveKind, onLink, onPos, end, intoOf } = net, { min, km, linkDelay, turnMin } = cost;
  const len = (l) => first[l + 1] - first[l], base = (l) => first[l] + l;
  const entry = new Float64Array(M).fill(Infinity), entryKm = new Float64Array(M), par = new Int32Array(M).fill(-1); // when a route enters a link, and from which
  const label = new Float64Array(M).fill(Infinity), labelKm = new Float64Array(M), started = new Uint8Array(M), done = new Uint8Array(M); // when it reaches the link's end
  const order = [], hk = [], hv = [];
  const push = (k, v) => { let i = hk.length; hk.push(k); hv.push(v); while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; };
  const pop = () => {
    const v0 = hv[0], k = hk.pop(), v = hv.pop(), n = hk.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; } hk[i] = k; hv[i] = v; }
    return v0;
  };
  const oL = onLink[origin], oK = onPos[origin];
  const start = (l, k) => { const b = base(l), n = b + len(l); label[l] = min[n] - min[b + k]; labelKm[l] = km[n] - km[b + k]; started[l] = 1; push(label[l], l); };
  if (end[origin]) for (const l of net.outOf[origin]) { entry[l] = 0; start(l, 0); }
  else { start(oL, oK); start(oL + 1, len(oL) - oK); }
  while (hk.length) {
    const i = pop(); if (done[i]) continue;
    done[i] = 1; order.push(i);
    const t = label[i] + linkDelay[i], d = labelKm[i];
    for (let m = moveFirst[i]; m < moveFirst[i + 1]; m++) {
      const j = moveTo[m], c = t + turnMin[moveKind[m]];
      if (c < entry[j]) {
        entry[j] = c; entryKm[j] = d; par[j] = i;
        const b = base(j), n = b + len(j), l = c + min[n];
        if (l < label[j]) { label[j] = l; labelKm[j] = d + km[n]; started[j] = 0; push(l, j); }
      }
    }
  }
  const time = new Float64Array(N).fill(Infinity), dist = new Float64Array(N), via = new Int32Array(N).fill(-1);
  for (let v = 0; v < N; v++) {
    if (v === origin) { time[v] = 0; continue; }
    if (end[v]) { for (const l of intoOf[v]) if (label[l] < time[v]) { time[v] = label[l]; dist[v] = labelKm[l]; via[v] = l; } continue; }
    const f = onLink[v], g = f + 1, k = onPos[v], kb = len(f) - k, bf = base(f), bg = base(g);
    if (entry[f] + min[bf + k] < time[v]) { time[v] = entry[f] + min[bf + k]; dist[v] = entryKm[f] + km[bf + k]; via[v] = f; }
    if (entry[g] + min[bg + kb] < time[v]) { time[v] = entry[g] + min[bg + kb]; dist[v] = entryKm[g] + km[bg + kb]; via[v] = g; }
    if (f === oL) { // on the origin's own run: straight along it
      const b = k > oK ? bf : bg, p = k > oK ? oK : len(f) - oK, q = k > oK ? k : kb;
      if (min[b + q] - min[b + p] <= time[v]) { time[v] = min[b + q] - min[b + p]; dist[v] = km[b + q] - km[b + p]; via[v] = -2; }
    }
  }
  return { origin, time, dist, via, par, started, order: Int32Array.from(order) };
}
// Send `amount` to each destination node along the routes, adding to `run` (one difference array over every
// link's arcs, see arcLoads).
export function loadRoutes(net, routes, dests, amounts, run) {
  const { first, onLink, onPos, end } = net, { origin, via, par, started, order } = routes, len = (l) => first[l + 1] - first[l];
  const whole = new Float64Array(net.M); // flow that uses a link to its end
  const add = (l, a, b, q) => { run[first[l] + l + a] += q; run[first[l] + l + b] -= q; };
  const oL = onLink[origin], oK = onPos[origin];
  dests.forEach((v, i) => {
    const q = amounts[i]; if (!(q > 0) || v === origin || via[v] === -1) return;
    if (end[v]) whole[via[v]] += q;
    else if (via[v] === -2) { if (onPos[v] > oK) add(oL, oK, onPos[v], q); else add(oL + 1, len(oL) - oK, len(oL) - onPos[v], q); }
    else { const l = via[v]; add(l, 0, l === onLink[v] ? onPos[v] : len(l) - onPos[v], q); if (par[l] >= 0) whole[par[l]] += q; }
  });
  for (let n = order.length - 1; n >= 0; n--) {
    const l = order[n], q = whole[l]; if (!(q > 0)) continue;
    if (!started[l]) { add(l, 0, len(l), q); whole[par[l]] += q; }
    else add(l, end[origin] ? 0 : l === oL ? oK : len(l) - oK, len(l), q);
  }
}
export const emptyRun = (net) => new Float64Array(net.arcs.length + net.M);
export function arcLoads(net, run, arcCount) {
  const out = new Float64Array(arcCount);
  for (let l = 0; l < net.M; l++) { let s = 0; const o = net.first[l] + l; for (let k = 0; k < net.first[l + 1] - net.first[l]; k++) { s += run[o + k]; out[net.arcs[net.first[l] + k]] += s; } }
  return out;
}

// ---------------------------------------------------------------- signals on the map
const LOCAL = new Set(['service', 'corridor']);
// Which junctions earn a signal: three or more arterial legs, or four or more ways with one over the v/c limit.
export function signalWarrant(graph, node, vc) {
  const legs = graph.adj[node].filter((ei) => !LOCAL.has(graph.edges[ei].kind));
  if (legs.length >= 3 && legs.filter((ei) => SIGNALS.arterials.includes(graph.edges[ei].kind)).length >= 3) return 'arterial';
  if (legs.length >= 4 && legs.some((ei) => vc[ei] > SIGNALS.volumeRatio)) return 'volume';
  return null;
}
function placeSignals(graph, net, vc, have) {
  let added = 0;
  graph.adj.forEach((a, node) => {
    if (a.length < 3 || have.has(node)) return;
    const reason = signalWarrant(graph, node, vc); if (!reason) return;
    const into = net.intoOf[node], dirs = into.map((l) => { const d = net.dirOf(net.linkArcs[l][net.linkArcs[l].length - 1]); return [-d[0], -d[1], -d[2]]; });
    const { phase, count } = phasesOf(dirs);
    have.set(node, { node, reason, into, phase, phases: count }); added++;
  });
  return added;
}
function runSignals(graph, net, have, arcFlow, lanes, opts, linkDelay) {
  linkDelay.fill(0);
  for (const s of have.values()) {
    const legs = s.into.map((l, i) => { const a = net.linkArcs[l][net.linkArcs[l].length - 1]; return { flow: arcFlow[a], sat: SIGNALS.satFlow * Math.max(1, lanes[a >> 1] / 2), phase: s.phase[i], edge: a >> 1 }; });
    s.legs = legs; s.timing = timeSignal(legs, s.phases, opts);
    s.into.forEach((l, i) => { linkDelay[l] = s.timing.delay[i] / 60; });
  }
}

// ---------------------------------------------------------------- parking
const KSF = 10.7639104 / 1000; // thousand square feet in a square metre
// Spaces a lot must have under the ratios: its own, for residents, and those open to anyone who arrives.
export function lotSpaces(zone, residents, jobs, supply = 1) {
  const floor = ((jobs * PARKING.m2PerJob) / PARKING.netToGross) * KSF, homes = residents / PARKING.personsPerDwelling;
  const home = homes * (PARKING.dwellingSpaces[zone] ?? PARKING.dwellingSpaces.residential), visitors = Math.min(home, homes * PARKING.visitorSpaces);
  return { reserved: Math.round(supply * (home - visitors)), open: Math.round(supply * (floor * (PARKING.jobSpacesPerKsf[zone] ?? PARKING.jobSpacesPerKsf.residential) + visitors)) };
}
// Minutes to find a space where `r` cars stand (or want to) per space. Each space is free with probability 1 − r, so
// 1/(1 − r) are passed; a full cell costs the measured average, and one wanted r times over is tried r times.
export function searchMinutes(r) {
  const full = PARKING.fullSearchMin;
  return r < 1 ? Math.min(full, PARKING.passSeconds / 60 / (1 - r)) : full * r;
}
// The part of that search the commute's fixed time at the ends does not already hold.
export const extraSearch = (r) => Math.max(0, searchMinutes(r) - searchMinutes(PARKING.freeOccupancy));
function parkingSupply(layout, infra, supply) {
  const { nodes } = infra.graph, B = layout.buildings, poolOf = new Int32Array(nodes.length).fill(-1), index = new Map(), pools = [];
  const lots = { open: new Int32Array(B.length), reserved: new Int32Array(B.length), pool: new Int32Array(B.length).fill(-1) };
  for (const l of infra.laterals) {
    const s = lotSpaces(B[l.building].zone, l.residents, l.jobs, supply), P = nodes[l.node].pos;
    if (poolOf[l.node] < 0) {
      const c = PARKING.poolM, cell = P.map((x) => Math.floor(x / c)), key = (layout.meta.plate === 'sphere' ? cell : [cell[0], cell[2]]).join(',');
      if (!index.has(key)) { index.set(key, pools.length); pools.push({ lots: 0, open: 0, reserved: 0, sum: [0, 0, 0] }); }
      poolOf[l.node] = index.get(key);
    }
    const p = pools[poolOf[l.node]];
    lots.open[l.building] = s.open; lots.reserved[l.building] = s.reserved; lots.pool[l.building] = poolOf[l.node];
    p.lots++; p.open += s.open; p.reserved += s.reserved; for (let k = 0; k < 3; k++) p.sum[k] += B[l.building].pos[k];
  }
  return { lots, pools, poolOf };
}

// Shares of walking, metro and car for one pair. Walking falls with distance; the rest choose between metro and car
// by time (the commute's own model). Minutes of extra search weigh on the car alone, and what they take from it goes
// to the metro and to walking in proportion to their odds.
// `km` is the distance on foot.
export function modeSplit(T, km, carMin, metroMin, extra = 0) {
  const walk = 1 / (1 + DM.exp((km - T.walkHalfKm) / T.walkSlopeKm)), has = metroMin < Infinity;
  if (!(extra > 0)) { const metro = has ? (1 - walk) / (1 + DM.exp(T.logitPerMin * (metroMin - carMin))) : 0; return [walk, metro, 1 - walk - metro]; }
  const m = has ? DM.exp(-T.logitPerMin * (metroMin - carMin)) : 0, c = DM.exp(-T.logitPerMin * extra);
  const w = (walk * (1 + m)) / (c + m), sum = w + 1 - walk, ride = (1 - walk) / sum;
  return [w / sum, (ride * m) / (c + m), (ride * c) / (c + m)];
}

// ---------------------------------------------------------------- the assignment
const PURPOSES = Object.keys(TRIPS);
// Destination choice, mode split, parking and routes for every purpose asked for; the shape of people()'s own loop
// (all-or-nothing on current times, averaged by successive averages) with the extensions in place. `m` brings what
// people() has already built: { layout, infra, T (its tunables), origins, originCommuters, originResidents, jobsAt,
// resAt, metro, lanes, capacity, freeMin, bpr, sample, rngOf, iterations, maxPasses, options,
// onProgress }.
export function assignTrips(m) {
  const { T, origins, options } = m, graph = m.infra.graph, N = graph.nodes.length, E = graph.edges.length;
  const net = turnNetwork(graph, m.layout), names = options.trips === 'all' ? PURPOSES : ['commute'], all = names.length > 1;
  const sig = options.signals ?? null, park = options.parking ? parkingSupply(m.layout, m.infra, options.parking.supply) : null;
  const turnMin = sig ? [0, SIGNALS.rightTurnSec / 60, SIGNALS.leftTurnSec / 60] : [0, 0, 0];
  const both = m.jobsAt.map((x, i) => x + m.resAt[i]), noon = (h) => (h < 12 ? 0 : 1);
  const P = names.map((name, p) => {
    const S = TRIPS[name], commute = name === 'commute', pull = S.to === 'jobs' ? m.jobsAt : S.to === 'residents' ? m.resAt : both;
    const nodes = []; for (let i = 0; i < N; i++) if (pull[i] > 0) nodes.push(i);
    const total = S.hours.reduce((s, x) => s + x, 0), top = Math.max(...S.hours);
    // vehicles of one hour per vehicle of the day's count: the commute counts commuters and keeps TRAFFIC.peakShare
    const hourShare = commute ? (all ? S.hours.map((x) => (T.peakShare * x) / top) : new Array(24).fill(T.peakShare)) : S.hours.map((x) => x / total);
    const homeward = (h) => (all ? S.homeward[noon(h)] : 0);
    const out = commute ? 1 : hourShare.reduce((s, x, h) => s + x * (1 - homeward(h)), 0); // share that goes there, not home
    return { name, commute, pull, nodes, decay: (T.decayKm * S.medianKm) / TRIPS.commute.medianKm, occupancy: S.occupancy ?? T.occupancy, hourShare, homeward, out, parked: S.parked,
      due: commute ? m.originCommuters : m.originResidents.map((r) => r * S.rate), picks: new Array(origins.length).fill(null), foot: new Array(origins.length).fill(null), rng: m.rngOf(p), arc: new Float64Array(2 * E) };
  });
  const edgeMin = Float64Array.from(m.freeMin), linkDelay = new Float64Array(net.M), access = new Float64Array(N), signals = new Map();
  let hour = all ? -1 : 7, parkHour = -1, od = null, extra = null, occupancy = null, demand = null;
  const at = (h) => { // directed flow in one hour, veh/h
    const f = new Float64Array(2 * E);
    for (const p of P) { const s = p.hourShare[h], w = p.homeward(h); for (let a = 0; a < f.length; a++) f[a] += s * ((1 - w) * p.arc[a] + w * p.arc[a ^ 1]); }
    return f;
  };
  const undirected = (f) => { const x = new Float64Array(E); for (let e = 0; e < E; e++) x[e] = f[2 * e] + f[2 * e + 1]; return x; };
  let arcFlow = null, flow = null;

  // one pass: routes from every origin on the current times, destinations (drawn once), parking, mode split, loads
  const pass = (it, turns) => {
    const cost = turnCosts(net, edgeMin, turns ? linkDelay : null, turns ? turnMin : [0, 0, 0]), trees = new Array(origins.length).fill(null);
    od = P.map(() => []);
    origins.forEach((o, k) => {
      const R = turnRoutes(net, cost, o); trees[k] = R;
      // access, destinations and walking go by the plain streets: a turn or a signal lengthens a drive, not the city
      if (!it || !sig) { let acc = 0; for (const j of P[0].nodes) if (R.time[j] < Infinity) acc += m.jobsAt[j] * DM.exp(-R.dist[j] / T.decayKm); access[o] = acc; }
      P.forEach((p, pi) => {
        if (!(p.due[k] > 0)) return;
        const weight = (j) => (R.time[j] < Infinity ? p.pull[j] * DM.exp(-R.dist[j] / p.decay) : 0);
        if (!p.picks[k]) p.picks[k] = m.sample(p.nodes.map(weight), Math.min(48, p.nodes.length), p.rng).map((i) => p.nodes[i]);
        if (!it || !sig) p.foot[k] = p.picks[k].map((j) => R.dist[j]);
        const foot = p.foot[k], w = p.picks[k].map((j, i) => (R.time[j] < Infinity ? p.pull[j] * DM.exp(-foot[i] / p.decay) : 0)), sum = w.reduce((s, x) => s + x, 0);
        if (!(sum > 0)) return;
        p.picks[k].forEach((j, i) => {
          const trips = (p.due[k] * w[i]) / sum; if (!(trips > 0)) return;
          let metroMin = Infinity; const M = m.metro;
          if (M && M.nearest[o] >= 0 && M.nearest[j] >= 0 && M.nearest[o] !== M.nearest[j]) {
            const tunnel = M.D[M.nearest[o]][M.nearest[j]];
            if (Number.isFinite(tunnel)) metroMin = ((M.walk[o] + M.walk[j]) / 1000 / T.walkSpeedKmh) * 60 + T.metroWaitMin + (tunnel / 1000 / T.metroSpeedKmh) * 60;
          }
          od[pi].push({ k, j, trips, foot: foot[i], km: R.dist[j], carMin: R.time[j] + T.carFixedMin, metroMin });
        });
      });
      if (!park) trees[k] = { ...R, time: null, dist: null };
      else { R.time = null; R.dist = null; }
      m.onProgress(it, k + 1, origins.length);
    });
    if (park) solveParking();
    // split and load
    const runs = P.map(() => emptyRun(net));
    P.forEach((p, pi) => {
      let k0 = -1, dests = [], cars = [];
      const flush = () => { if (dests.length) loadRoutes(net, trees[k0], dests, cars, runs[pi]); dests = []; cars = []; };
      for (const r of od[pi]) {
        if (r.k !== k0) { flush(); k0 = r.k; }
        r.extra = park ? extra[park.poolOf[r.j]] ?? 0 : 0;
        [r.walk, r.metro, r.car] = modeSplit(T, r.foot, r.carMin, r.metroMin, r.extra);
        dests.push(r.j); cars.push((r.trips * r.car) / p.occupancy);
      }
      flush();
    });
    return runs.map((run) => arcLoads(net, run, 2 * E));
  };
  // Where drivers look for a space, supply and search settle: more search means fewer cars, so each cell has one
  // balance point, found by bisection.
  const solveParking = () => {
    const n = park.pools.length, by = Array.from({ length: n }, () => []);
    const share = (p, h) => (p.out * p.parked[h]) / p.occupancy;
    if (parkHour < 0) {
      const sum = P.map((p, pi) => od[pi].reduce((s, r) => s + r.trips * modeSplit(T, r.foot, r.carMin, r.metroMin)[2], 0));
      let best = -1; for (let h = 0; h < 24; h++) { const d = P.reduce((s, p, pi) => s + sum[pi] * share(p, h), 0); if (d > best) { best = d; parkHour = h; } }
    }
    P.forEach((p, pi) => { const s = share(p, parkHour); for (const r of od[pi]) { const z = park.poolOf[r.j]; if (z >= 0) by[z].push([r, s]); } });
    extra = new Float64Array(n); occupancy = new Float64Array(n); demand = new Float64Array(n);
    for (let z = 0; z < n; z++) {
      const spaces = Math.max(1, park.pools[z].open), want = (x) => by[z].reduce((s, [r, f]) => s + f * r.trips * modeSplit(T, r.foot, r.carMin, r.metroMin, x)[2], 0);
      demand[z] = want(0);
      let lo = 0, hi = demand[z] / spaces;
      if (extraSearch(hi) > 0) for (let i = 0; i < 40; i++) { const r = (lo + hi) / 2; if (want(extraSearch(r)) > r * spaces) lo = r; else hi = r; }
      occupancy[z] = hi; extra[z] = extraSearch(hi);
    }
  };
  const settle = () => {
    if (hour < 0) { // the busiest hour for cars, over every purpose
      const day = P.map((p, pi) => od[pi].reduce((s, r) => s + (r.trips * r.car) / p.occupancy, 0));
      let best = -1; for (let h = 0; h < 24; h++) { const v = P.reduce((s, p, pi) => s + day[pi] * p.hourShare[h], 0); if (v > best) { best = v; hour = h; } }
    }
    arcFlow = at(hour); flow = undirected(arcFlow);
  };
  const vcNow = () => flow.map((f, e) => f / m.capacity[e]);

  // signals are placed on the city's traffic before it had any: one plain pass draws the destinations and shows it
  if (sig) { pass(0, false).forEach((x, i) => { P[i].arc = x; }); settle(); placeSignals(graph, net, vcNow(), signals); runSignals(graph, net, signals, arcFlow, m.lanes, sig, linkDelay); }
  // three passes settle a city whose streets are easy; full junctions send traffic back and forth and need more
  const full = () => sig && [...signals.values()].some((s) => s.timing.saturation > SIGNALS.maxSaturation);
  let passes = 0;
  for (let it = 1; it <= m.iterations || (it <= m.maxPasses && full()); it++) {
    passes = it;
    const loads = pass(it, true), a = 1 / it;
    P.forEach((p, i) => { for (let x = 0; x < p.arc.length; x++) p.arc[x] = (1 - a) * p.arc[x] + a * loads[i][x]; });
    settle();
    for (let e = 0; e < E; e++) edgeMin[e] = m.bpr(graph.edges[e], flow[e]);
    // rerouted traffic can earn a junction its signal; none is taken away
    if (sig) { placeSignals(graph, net, vcNow(), signals); runSignals(graph, net, signals, arcFlow, m.lanes, sig, linkDelay); }
  }

  // ---- what came of it
  const zero = () => ({ trips: 0, km: 0, min: 0, walk: 0, metro: 0, car: 0, carKm: 0, vehicles: 0 });
  const sums = P.map((p, pi) => {
    const s = zero(); s.byOrigin = new Float64Array(origins.length);
    for (const r of od[pi]) {
      s.trips += r.trips; s.byOrigin[r.k] += r.trips; s.km += r.trips * (r.walk * r.foot + (1 - r.walk) * r.km); s.walk += r.trips * r.walk; s.metro += r.trips * r.metro; s.car += r.trips * r.car; s.carKm += r.trips * r.car * r.km;
      s.min += r.trips * (r.walk * (r.foot / T.walkSpeedKmh) * 60 + (r.metro > 0 ? r.metro * r.metroMin : 0) + r.car * (r.carMin + r.extra));
      s.vehicles += (r.trips * r.car) / p.occupancy;
    }
    return s;
  });
  const result = { flow, edgeMin, access, commute: sums[0], hour, net, peakVehicles: P.reduce((s, p, i) => s + sums[i].vehicles * p.hourShare[hour], 0),
    metroTrips: P.reduce((s, p, i) => s + (p.commute ? 1 : 0.5) * sums[i].metro, 0) }; // others count both ways, so half of them one way
  if (all) {
    const byPurpose = {}, byHour = {}, days = P.map((p) => (p.commute ? p.hourShare.reduce((s, x) => s + x, 0) : 1)); // trips a day per trip counted
    const sum = (f) => P.reduce((s, p, i) => s + days[i] * f(sums[i]), 0), trips = sum((s) => s.trips);
    P.forEach((p, i) => {
      const s = sums[i], n = Math.max(1e-12, s.trips);
      byPurpose[p.name] = { perDay: s.trips * days[i], meanKm: s.km / n, meanMin: s.min / n, modeShare: { walk: s.walk / n, metro: s.metro / n, car: s.car / n }, vehiclesPerDay: s.vehicles * days[i], occupancy: p.occupancy, decayKm: p.decay };
      byHour[p.name] = p.hourShare.map((x) => x * s.trips);
    });
    const n = Math.max(1e-12, trips);
    result.trips = { perDay: trips, meanKm: sum((s) => s.km) / n, meanMin: sum((s) => s.min) / n, modeShare: { walk: sum((s) => s.walk) / n, metro: sum((s) => s.metro) / n, car: sum((s) => s.car) / n }, peakHour: hour,
      byPurpose, byHour, vehiclesByHour: Array.from({ length: 24 }, (_, h) => P.reduce((s, p, i) => s + sums[i].vehicles * p.hourShare[h], 0)),
      due: Object.fromEntries(P.map((p) => [p.name, Float64Array.from(p.due)])), assigned: Object.fromEntries(P.map((p, i) => [p.name, sums[i].byOrigin])) };
  }
  if (sig) result.signals = signalReport(graph, signals, arcFlow, vcNow(), sums, P, hour, passes, sig);
  if (park) result.parking = parkingReport(m.layout, park, { occupancy, demand, extra, hour: parkHour });
  return result;
}

function signalReport(graph, signals, arcFlow, vc, sums, P, hour, passes, opts) {
  const E = graph.edges.length, delay = new Float64Array(E), weight = new Float64Array(E);
  let served = 0, seconds = 0;
  const junctions = [...signals.values()].sort((a, b) => a.node - b.node).map((s) => {
    const t = s.timing; served += t.flow; seconds += t.flow * t.meanDelay;
    s.legs.forEach((l, i) => { delay[l.edge] += l.flow * t.delay[i]; weight[l.edge] += l.flow; });
    return { node: s.node, pos: graph.nodes[s.node].pos, reason: s.reason, legs: s.legs.map((l, i) => ({ edge: l.edge, phase: l.phase, flow: l.flow, delay: t.delay[i] })), phases: s.phases, cycle: t.cycle, greens: t.green, Y: t.Y, flow: t.flow, delay: t.meanDelay, saturation: t.saturation };
  });
  for (let e = 0; e < E; e++) { const f = arcFlow[2 * e] + arcFlow[2 * e + 1]; delay[e] = f > 0 ? delay[e] / f : 0; }
  // the rule again, from the final flows: every junction that earns a signal has one
  let unmet = 0; graph.adj.forEach((a, n) => { if (a.length >= 3 && !signals.has(n) && signalWarrant(graph, n, vc)) unmet++; });
  const cars = P.reduce((s, p, i) => s + sums[i].vehicles * p.hourShare[hour], 0);
  const over = junctions.filter((j) => j.saturation > 1).length, count = junctions.length;
  const stats = { count, arterial: junctions.filter((j) => j.reason === 'arterial').length, volume: junctions.filter((j) => j.reason === 'volume').length, unmet, meanDelaySec: served > 0 ? seconds / served : 0, delayHours: seconds / 3600,
    delayPerCarSec: cars > 0 ? seconds / cars : 0, meanCycle: count ? junctions.reduce((s, j) => s + j.cycle, 0) / count : 0, worstDelaySec: junctions.reduce((m, j) => Math.max(m, j.delay), 0), worstSaturation: junctions.reduce((m, j) => Math.max(m, j.saturation), 0), over, passes };
  const checks = [
    { id: 'signals', label: 'Junctions that need a signal', value: `${count} signal${count === 1 ? '' : 's'}: ${stats.arterial} where arterials meet, ${stats.volume} by volume${unmet ? `; ${unmet} junctions still without one` : ''}`, status: unmet ? 'fail' : 'pass', basis: `Three or more arterial legs (${SIGNALS.arterials.join(', ')}), or four or more ways with a street over v/c ${SIGNALS.volumeRatio} at the peak: this engine's rule, not a MUTCD warrant` },
    { id: 'signal-delay', label: 'Delay at the signals', value: count ? `${stats.meanDelaySec.toFixed(0)} s a car, ${stats.worstDelaySec.toFixed(0)} s at the worst; ${over} over capacity` : 'no signals', status: !count ? 'info' : stats.meanDelaySec <= 55 && over === 0 ? 'pass' : stats.meanDelaySec <= 80 && over <= 0.1 * count ? 'warn' : 'fail', basis: `Webster (1958) with a ${opts.cycleMin}–${opts.cycleMax} s cycle from the critical flows and ${SIGNALS.lostPerPhase} s lost a phase; level of service D ends at 55 s, E at 80 s (HCM)` },
  ];
  return { hour, junctions, edgeDelay: delay, stats, checks };
}
function parkingReport(layout, park, { occupancy, demand, extra, hour }) {
  const { lots, pools } = park, byZone = {};
  layout.buildings.forEach((b, i) => { const z = byZone[b.zone] ??= { lots: 0, open: 0, reserved: 0 }; z.lots++; z.open += lots.open[i]; z.reserved += lots.reserved[i]; });
  const cells = pools.map((p, i) => ({ lots: p.lots, open: p.open, reserved: p.reserved, wanted: demand[i], parked: occupancy[i] * Math.max(1, p.open), occupancy: occupancy[i], searchMin: searchMinutes(occupancy[i]), extraMin: extra[i], pos: p.sum.map((x) => x / p.lots) }));
  const open = cells.reduce((s, c) => s + c.open, 0), parked = cells.reduce((s, c) => s + c.parked, 0), wanted = cells.reduce((s, c) => s + c.wanted, 0);
  const full = cells.filter((c) => c.occupancy > PARKING.freeOccupancy), over = cells.filter((c) => c.occupancy > 1), overShare = parked > 0 ? over.reduce((s, c) => s + c.parked, 0) / parked : 0;
  const stats = { spaces: open, reserved: cells.reduce((s, c) => s + c.reserved, 0), wanted, parked, occupancy: open > 0 ? parked / open : 0, meanSearchMin: parked > 0 ? cells.reduce((s, c) => s + c.parked * c.searchMin, 0) / parked : 0, fullCells: full.length, overCells: over.length, cells: cells.length, hour, movedCars: wanted - parked };
  const checks = [{ id: 'parking', label: 'Parking where car trips end', value: `${Math.round(open).toLocaleString('en-US')} spaces, ${(100 * stats.occupancy).toFixed(0)} % full at ${hour}:00; ${stats.meanSearchMin.toFixed(1)} min to find one, ${over.length} of ${cells.length} cells over capacity`,
    status: stats.occupancy <= PARKING.freeOccupancy && overShare <= 0.1 ? 'pass' : overShare <= 0.5 ? 'warn' : 'fail', basis: "Spaces by zone from floor area (Fairfax County's proposed ratios); at most 85 % full overall (Shoup), and no more than a tenth of the cars where demand outruns the spaces" }];
  return { hour, open: lots.open, reserved: lots.reserved, cell: lots.pool, occupancy: Float64Array.from(lots.pool, (c) => (c >= 0 ? cells[c].occupancy : 0)), cells, byZone, stats, checks };
}
