// Signals and turns (Phase 9d): Webster's delay against numbers worked by hand, the routes that pay for their turns
// against a search written another way, a test grid timed by hand, and off meaning off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCity, toJSON } from '../src/cymatic-engine.js';
import { cityOf } from '../src/query.js';
import { people, TRAFFIC, freeFlowMinutes } from '../src/people.js';
import { SIGNALS, resolveTraffic, websterCycle, websterDelay, timeSignal, turnKind, phasesOf, turnNetwork, turnCosts, turnRoutes, loadRoutes, emptyRun, arcLoads, signalWarrant } from '../src/traffic.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, expected ${b}`);
const cache = new Map();
const city = (o) => { const k = JSON.stringify(o); if (!cache.has(k)) cache.set(k, cityOf(o)); return cache.get(k); };
const TOWN = { frequency: 432, preset: 'town' }, SQUARE = { frequency: 540, plate: 'square', preset: 'town' };

// A bare city: nodes, streets and the people and jobs at them, enough for people().
function bare(points, streets, lots) {
  const nodes = points.map((p) => ({ pos: [p[0], 0, p[1]], deg: 0, elev: 0 })), adj = nodes.map(() => []);
  const edges = streets.map(([a, b, kind = 'boulevard', w = 30], i) => { adj[a].push(i); adj[b].push(i); return { a, b, kind, w, len: Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]) }; });
  const buildings = lots.map(([n]) => ({ pos: nodes[n].pos, zone: 'mixed', amp: 0.5, w: 20, d: 20, h: 10, floors: 3 }));
  return { layout: { meta: { plate: 'circle', seed: 1 }, buildings }, infra: { graph: { nodes, edges, adj }, laterals: lots.map(([n, residents, jobs], building) => ({ building, node: n, length: 0, residents, jobs })), transit: { stations: [], tunnels: [] } } };
}

test("Webster's delay equals the formula worked by hand", () => {
  // C 60 s, half green, 600 veh/h on 1,800: x = 2/3, q = 1/6 veh/s
  //   60 × 0.25 / (2 × 2/3) = 11.25;  (4/9) / (2 × 1/6 × 1/3) = 4;  0.65 × 2160^⅓ × (2/3)^4.5 = 1.3552
  close(websterDelay(60, 0.5, 600, 1800), 13.8948, 5e-4, 'C 60');
  // no traffic: half the red's square over the cycle, 60 × 0.5² / 2
  close(websterDelay(60, 0.5, 0, 1800), 7.5, 1e-12, 'empty approach');
  // over capacity it stays finite and grows by half the overload over the hour: 0.1 more is 180 s more
  close(websterDelay(60, 0.5, 1080, 1800) - websterDelay(60, 0.5, 990, 1800), 180, 1e-6, 'overload');
  let last = 0; for (let q = 100; q < 2000; q += 20) { const d = websterDelay(60, 0.5, q, 1800); assert.ok(d > last, `delay rises with flow (${q})`); last = d; }
});

test('the cycle is (1.5 L + 5) / (1 − Y), held between its limits', () => {
  close(websterCycle(8, 0.75), 68, 1e-9); // 17 / 0.25
  assert.equal(websterCycle(8, 0.2), 60, '21 s is under the shortest cycle');
  assert.equal(websterCycle(8, 0.95), 120, '340 s is over the longest');
  assert.equal(websterCycle(8, 1.2), 120, 'more than the junction can carry');
  close(websterCycle(8, 0.5, 30, 90), 34, 1e-9);
});

test('a junction timed by hand: cycle, greens and the delay of each approach', () => {
  // two phases, two lanes in (3,600 veh/h of green): critical 900 and 1,800 veh/h, so y = 0.25 and 0.5, Y = 0.75,
  // C = 17 / 0.25 = 68 s, 60 s of green split 20 and 40; both critical approaches run at x = 0.85
  const legs = [{ flow: 900, sat: 3600, phase: 0 }, { flow: 1800, sat: 3600, phase: 1 }, { flow: 450, sat: 3600, phase: 0 }, { flow: 600, sat: 3600, phase: 1 }];
  const t = timeSignal(legs, 2);
  close(t.cycle, 68, 1e-9); close(t.green[0], 20, 1e-9); close(t.green[1], 40, 1e-9);
  close(t.delay[0], 28.4182, 1e-3, 'north'); close(t.delay[1], 14.4594, 1e-3, 'east');
  close(t.saturation, 0.85, 1e-9);
  close(t.meanDelay, (900 * t.delay[0] + 1800 * t.delay[1] + 450 * t.delay[2] + 600 * t.delay[3]) / 3750, 1e-9);
  // a side street with almost nobody still gets its minimum green, and the greens still fill the cycle
  const q = timeSignal([{ flow: 1000, sat: 3600, phase: 0 }, { flow: 5, sat: 1800, phase: 1 }, { flow: 0, sat: 1800, phase: 2 }], 3);
  assert.equal(q.cycle, 60); assert.equal(q.green[1], SIGNALS.minGreen); assert.equal(q.green[2], SIGNALS.minGreen); close(q.green[0], 60 - 12 - 14, 1e-9);
});

test('turns: east is +x, south +z, traffic keeps right; facing legs share a phase', () => {
  const E = [1, 0, 0], N = [0, 0, -1], S = [0, 0, 1], W = [-1, 0, 0], up = [0, 1, 0];
  assert.equal(turnKind(E, E, up), 0); assert.equal(turnKind(E, N, up), 2, 'east to north is a left'); assert.equal(turnKind(E, S, up), 1);
  assert.equal(turnKind(N, W, up), 2); assert.equal(turnKind(N, E, up), 1);
  assert.deepEqual(phasesOf([E, N, W, S]), { phase: [0, 1, 0, 1], count: 2 });
  assert.deepEqual(phasesOf([E, W, S]), { phase: [0, 0, 1], count: 2 }, 'the stem of a T has its own phase');
});

test('routes with turn costs are the quickest: equal to a search over every directed street, on random costs', () => {
  let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  for (const o of [TOWN, SQUARE]) {
    const c = city(o), G = c.infra.graph, net = turnNetwork(G, c.layout), E = G.edges.length;
    const edgeMin = Float64Array.from(G.edges, (e) => freeFlowMinutes(e) * (0.5 + rnd())), delay = Float64Array.from({ length: net.M }, () => (rnd() < 0.3 ? rnd() : 0)), turn = [0, 0.3, 0.9];
    const lastArc = (l) => net.linkArcs[l].at(-1), delayAt = new Float64Array(2 * E); for (let l = 0; l < net.M; l++) delayAt[lastArc(l)] = delay[l];
    const cost = turnCosts(net, edgeMin, delay, turn);
    const head = (a) => (a & 1 ? G.edges[a >> 1].a : G.edges[a >> 1].b), tail = (a) => head(a ^ 1);
    const dir = (a) => { const A = G.nodes[tail(a)].pos, B = G.nodes[head(a)].pos, d = B.map((x, i) => x - A[i]), l = Math.hypot(...d); return d.map((x) => x / l); };
    const out = G.adj.map((es, v) => es.map((e) => (G.edges[e].a === v ? 2 * e : 2 * e + 1)));
    for (let r = 0; r < 6; r++) {
      const s = Math.floor(rnd() * G.nodes.length);
      // Bellman-Ford by queue over directed streets, no junction shortcuts
      const t = new Float64Array(2 * E).fill(Infinity), queue = [];
      for (const a of out[s]) { t[a] = edgeMin[a >> 1]; queue.push(a); }
      for (let i = 0; i < queue.length; i++) { const a = queue[i], v = head(a); for (const b of out[v]) { if (b === (a ^ 1)) continue; const kind = G.adj[v].length > 2 ? turnKind(dir(a), dir(b), [0, 1, 0]) : 0, x = t[a] + delayAt[a] + turn[kind] + edgeMin[b >> 1]; if (x < t[b] - 1e-12) { t[b] = x; queue.push(b); } } }
      const R = turnRoutes(net, cost, s);
      for (let v = 0; v < G.nodes.length; v++) { const want = v === s ? 0 : Math.min(...out[v].map((a) => t[a ^ 1])); close(R.time[v], want, 1e-9, `node ${v} from ${s}`); }
      // what is loaded arrives: vehicle-kilometres are the amounts times the routes' lengths, and the last street into each node carries its cars
      const dests = [...new Set(Array.from({ length: 40 }, () => Math.floor(rnd() * G.nodes.length)))], amounts = dests.map(() => 1 + rnd()), run = emptyRun(net);
      loadRoutes(net, R, dests, amounts, run);
      const arc = arcLoads(net, run, 2 * E); let vkm = 0; for (let a = 0; a < 2 * E; a++) { assert.ok(arc[a] > -1e-9); vkm += arc[a] * G.edges[a >> 1].len / 1000; }
      close(vkm, dests.reduce((x, v, i) => x + amounts[i] * R.dist[v], 0), 1e-6, 'vehicle-km');
      const net_ = new Float64Array(G.nodes.length); for (let a = 0; a < 2 * E; a++) { net_[head(a)] += arc[a]; net_[tail(a)] -= arc[a]; }
      dests.forEach((v, i) => { if (v !== s) close(net_[v], amounts[i], 1e-9, 'what stops at a node is what was sent there'); });
    }
  }
});

test('on a test grid the delay equals Webster by hand', () => {
  // two boulevards crossing: homes west and south, work east and north, 500 m from the middle
  const { layout, infra } = bare([[0, 0], [-500, 0], [500, 0], [0, -500], [0, 500]], [[1, 0], [0, 2], [3, 0], [0, 4]], [[1, 40000, 0], [4, 20000, 0], [2, 0, 20000], [3, 0, 13000]]);
  const P = people(layout, infra, { signals: true }), J = P.signals.junctions;
  assert.equal(J.length, 1); const j = J[0];
  assert.equal(j.node, 0); assert.equal(j.reason, 'arterial'); assert.equal(j.phases, 2);
  // flows: 33,000 commuters, two thirds from the west; both jobs are 1 km away, so they split 20:13
  const pc = P.stats.modeShare.car, cars = (33000 * pc * TRAFFIC.peakShare) / TRAFFIC.occupancy, west = j.legs.find((l) => l.edge === 0), south = j.legs.find((l) => l.edge === 3);
  close(west.flow, (cars * 2) / 3, 1e-6, 'from the west'); close(south.flow, cars / 3, 1e-6, 'from the south');
  // six lanes both ways, so three in: 5,400 veh/h of green. Webster, written out again here
  const yw = west.flow / 5400, ys = south.flow / 5400, C = Math.min(120, Math.max(60, 17 / (1 - yw - ys)));
  const webster = (g, q) => { const lam = g / C, x = q / (lam * 5400), v = q / 3600; return (C * (1 - lam) ** 2) / (2 * (1 - lam * x)) + x ** 2 / (2 * v * (1 - x)) - 0.65 * Math.cbrt(C / v ** 2) * x ** (2 + 5 * lam); };
  close(j.cycle, C, 1e-9);
  close(west.delay, webster(((C - 8) * yw) / (yw + ys), west.flow), 1e-6, 'west'); close(south.delay, webster(((C - 8) * ys) / (yw + ys), south.flow), 1e-6, 'south');
  assert.ok(west.delay > 5 && south.delay > west.delay, `${west.delay} s and ${south.delay} s`);
  close(P.signals.edgeDelay[0], west.delay, 1e-9, 'a street that only runs in carries its approach\'s delay');
  // the commute pays for it: half the way in, the signal, the turn (west to north is a left, south to east a right), the rest
  const plain = people(layout, infra), wait = [[20 / 33, 0, 13 / 33, SIGNALS.leftTurnSec], [13 / 33, 0, 20 / 33, SIGNALS.rightTurnSec]].map(([a, x, b, y]) => a * x + b * y);
  close((P.stats.meanTripMin - plain.stats.meanTripMin) * 60, pc * ((2 / 3) * (west.delay + wait[0]) + (1 / 3) * (south.delay + wait[1])), 0.5, 'seconds a commuter loses');
});

test('the warrant by hand: three arterial legs, or four ways and a busy street', () => {
  const pts = [[0, 0], [-100, 0], [100, 0], [0, 100], [0, -100]], at = (kinds, busy) => { const { infra } = bare(pts.slice(0, kinds.length + 1), kinds.map((k, i) => [0, i + 1, k]), []); return signalWarrant(infra.graph, 0, kinds.map((_, i) => (i === 0 ? busy : 0))); };
  assert.equal(at(['boulevard', 'boulevard', 'wall'], 0), 'arterial', 'a T of arterials'); assert.equal(at(['boulevard', 'boulevard', 'spoke'], 1), null, 'a side street joins one');
  assert.equal(at(['boulevard', 'boulevard', 'spoke', 'spoke'], 0.31), 'volume'); assert.equal(at(['boulevard', 'boulevard', 'spoke', 'spoke'], 0.3), null);
  assert.equal(at(['boulevard', 'boulevard', 'spoke', 'service'], 1), null, 'a service road is no fourth way');
});

test('trips that go home run the other way through the junction', () => {
  const { layout, infra } = bare([[0, 0], [-500, 0], [500, 0], [0, -500], [0, 500]], [[1, 0], [0, 2], [3, 0], [0, 4]], [[1, 20000, 0], [2, 0, 12000]]);
  const P = people(layout, infra, { signals: true, trips: 'all' }), A = P.allTrips, legs = P.signals.junctions[0].legs, east = legs.find((l) => l.edge === 0).flow, west = legs.find((l) => l.edge === 1).flow;
  assert.equal(P.stats.peakHour, 7);
  // before noon 4 % of commutes go home, 23 % of shopping, 16 % of the rest, 29 % of social trips; school never leaves the homes
  let known = 0, home = 0; for (const [k, h] of [['commute', 0.04], ['shopping', 0.23], ['other', 0.16]]) { const cars = (A.byHour[k][7] * A.byPurpose[k].modeShare.car) / A.byPurpose[k].occupancy; known += cars; home += h * cars; }
  const social = east + west - known; assert.ok(social > 0 && west > 0); close(west, home + 0.29 * social, 1e-6 * (east + west), 'homeward cars');
});

test('signals stand exactly where the rule asks for them', () => {
  const c = city({ frequency: 432 }), P = people(c.layout, c.infra, { signals: true }), G = c.infra.graph, have = new Set(P.signals.junctions.map((j) => j.node));
  assert.ok(have.size >= 10, `${have.size} signals`);
  const main = new Set(['boulevard', 'ring', 'wall']);
  let arterial = 0;
  G.adj.forEach((es, v) => {
    const legs = es.filter((e) => !['service', 'corridor'].includes(G.edges[e].kind)), a = legs.filter((e) => main.has(G.edges[e].kind)).length, busy = legs.length >= 4 && legs.some((e) => P.traffic.vc[e] > 0.3);
    if (a >= 3) { arterial++; assert.ok(have.has(v), `arterials meet at ${v}`); } else if (busy) assert.ok(have.has(v), `${v} is busy`);
    if (have.has(v)) assert.ok(a >= 3 || legs.length >= 4, `${v} has a signal for no reason`);
    if (have.has(v) && a < 3) assert.equal(P.signals.junctions.find((j) => j.node === v).reason, 'volume');
  });
  assert.equal(P.stats.signals.arterial, arterial); assert.equal(P.stats.signals.unmet, 0);
  assert.equal(signalWarrant(G, G.adj.findIndex((es) => es.length === 2), new Float64Array(G.edges.length).fill(1)), null, 'a bend is not a junction');
  for (const j of P.signals.junctions) { assert.ok(j.cycle >= 60 && j.cycle <= 120); close(j.greens.reduce((s, g) => s + g, 0) + 4 * j.phases, j.cycle, 1e-9, 'greens and lost time fill the cycle'); }
  assert.equal(P.checks.find((x) => x.id === 'signals').status, 'pass');
  // the plain streets still say how far things are: signals cost drivers time and leave access and land value alone
  const plain = c.people;
  assert.ok(P.stats.meanTripMin > plain.stats.meanTripMin); assert.ok(P.stats.modeShare.car < plain.stats.modeShare.car);
  for (let i = 0; i < plain.landValue.length; i++) close(P.landValue[i], plain.landValue[i], 0.005, 'land value');
  // cars on the streets are the car trips times their routes
  let vkt = 0; G.edges.forEach((e, i) => { vkt += P.traffic.edgeFlow[i] * e.len / 1000; });
  close(vkt, (P.stats.carKm * TRAFFIC.peakShare) / TRAFFIC.occupancy, 0.01 * vkt, 'vkt');
});

test('the checks name the rule and the cycle that were used', () => {
  const { layout, infra } = bare([[0, 0], [-500, 0], [500, 0], [0, -500], [0, 500]], [[1, 0], [0, 2], [3, 0], [0, 4]], [[1, 20000, 0], [2, 0, 12000]]);
  const basis = (signals, id) => people(layout, infra, { signals }).checks.find((x) => x.id === id).basis;
  assert.match(basis({ cycleMin: 60, cycleMax: 120 }, 'signal-delay'), /a 60–120 s cycle .* 4 s lost a phase/);
  assert.match(basis({ cycleMin: 45, cycleMax: 90 }, 'signal-delay'), /a 45–90 s cycle/);
  assert.match(basis({ cycleMin: 60, cycleMax: 120 }, 'signals'), /\(boulevard, ring, wall\).* v\/c 0\.3 .*not a MUTCD warrant/);
});

test('full junctions get more passes, and the queues at them shorten', () => {
  const c = city(SQUARE), saved = TRAFFIC.laneCapacity, sat = SIGNALS.satFlow;
  assert.equal(people(c.layout, c.infra, { signals: true }).stats.signals.passes, 3, 'an easy town stops at three');
  TRAFFIC.laneCapacity = 9; SIGNALS.satFlow = 9; // the same town on lanes a two-hundredth as good
  try {
    const three = people(c.layout, c.infra, { signals: true, iterations: 3 }).stats.signals, more = people(c.layout, c.infra, { signals: true }).stats.signals;
    assert.ok(three.worstSaturation > 1 && three.passes === 3, `${three.worstSaturation}`); assert.ok(more.passes > 3 && more.passes <= SIGNALS.maxPasses);
    assert.equal(three.unmet, 0, 'a junction that rerouted traffic fills has its signal'); assert.equal(more.unmet, 0);
    assert.ok(more.worstSaturation < three.worstSaturation && more.meanDelaySec < three.meanDelaySec, `${more.meanDelaySec} s against ${three.meanDelaySec} s`);
  } finally { TRAFFIC.laneCapacity = saved; SIGNALS.satFlow = sat; }
});

test('with nothing on, the turn-by-turn router gives the plain commute', () => {
  for (const o of [TOWN, { frequency: 432 }]) {
    const c = city(o), a = c.people, b = people(c.layout, c.infra, { router: 'turns' });
    a.traffic.edgeFlow.forEach((f, i) => close(b.traffic.edgeFlow[i], f, 1e-6, `edge ${i}`));
    close(b.stats.meanTripMin, a.stats.meanTripMin, 1e-9); close(b.stats.modeShare.car, a.stats.modeShare.car, 1e-9);
  }
});

test('the profile key: validated by name, kept in meta only when it does something, read by people()', () => {
  const plain = generateCity(TOWN);
  for (const traffic of [null, {}, { signals: false }, { trips: 'commute' }, { signals: false, parking: false, trips: 'commute' }]) assert.equal(toJSON(generateCity({ ...TOWN, traffic })), toJSON(plain), JSON.stringify(traffic));
  assert.ok(!('traffic' in plain.meta));
  const L = generateCity({ ...TOWN, traffic: { signals: { cycleMin: 45 } } });
  assert.deepEqual(L.meta.traffic, { signals: { cycleMin: 45, cycleMax: 120 } });
  assert.deepEqual(resolveTraffic(L.meta.traffic), L.meta.traffic, 'reads back as itself');
  const { traffic: _t, ...rest } = L.meta; assert.deepEqual(rest, plain.meta, 'nothing else moves');
  const c = cityOf(L); assert.ok(c.people.signals); assert.ok(!people(L, c.infra, { signals: false }).signals, 'an option wins over the profile');
  for (const [traffic, says] of [['on', /traffic must be an object/], [[], /traffic must be an object/], [{ lights: true }, /unknown key "lights"/], [{ signals: 'yes' }, /traffic\.signals/], [{ signals: { cycle: 60 } }, /traffic\.signals: unknown key "cycle"/], [{ signals: { cycleMin: 'x' } }, /traffic\.signals\.cycleMin/], [{ signals: { cycleMin: 100, cycleMax: 60 } }, /cycleMin \(100 s\) is over/], [{ signals: { cycleMax: 5 } }, /traffic\.signals\.cycle/], [{ trips: true }, /traffic\.trips/], [{ parking: 3 }, /traffic\.parking/], [{ parking: { supply: -1 } }, /traffic\.parking\.supply/]]) assert.throws(() => generateCity({ ...TOWN, traffic }), says, JSON.stringify(traffic));
  // a year of growth carries the key
  assert.deepEqual(cityOf({ ...TOWN, year: 50, traffic: { signals: true } }).layout.meta.traffic, { signals: { cycleMin: 60, cycleMax: 120 } });
});
