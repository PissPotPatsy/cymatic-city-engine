// Shell and interior (Phase 9h): on a megastructure, `shellChord` gives the outer shell a chord of its own. A wall
// stands between the two parts, a street runs along each side of it, and the two street networks meet only at the
// gates through it. This module holds the geometry of that wall, the composite field, the clipping and joining of
// streets, and the check. Pure and plain: no city is built here.
import { DM } from './detmath.js';

export const SHELL = {
  ratio: 0.7,        // where the wall stands, in plate radii (half-widths on a square plate): about half the plate each side
  gateSpacing: 150,  // m between gates at least, along the wall
  gateReach: 400,    // m between gates at most: nobody at the wall is over 200 m from one
  ringStep: 30,      // m, the longest straight piece of the streets along the wall (the perimeter's own step)
  minCells: 3,       // rows of cells that must fit on each side of the wall, or the profile is refused
  groundBlend: 0.4,  // plate radii over which the ground passes from one chord's relief to the other's
};
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };

// ---------------------------------------------------------------- where the wall is
// `half` is the plate coordinate of the rim: 1 on the disk, 0.5 on the square.
const halfOf = (shape) => (shape === 'square' ? 0.5 : 1);
// how far out a plate point is: 0 at the centre, 1 at the rim
export const rhoOf = (shape, u, v) => (shape === 'square' ? 2 * Math.max(Math.abs(u), Math.abs(v)) : Math.sqrt(u * u + v * v));
export const partAt = (shell, u, v) => (rhoOf(shell.shape, u, v) < shell.middle ? 'interior' : 'shell');
// The wall of a megastructure: `inner` and `outer` are the centre lines of the streets along it, in plate radii.
// The masonry between them is too thin for a cell and too thick to walk through.
export function shellGeometry(shape, extent, preset) {
  const w = preset.widths.boulevard, thick = Math.max(12, 0.7 * preset.lot), half = (w + thick) / 2 / extent;
  const inner = SHELL.ratio - half, outer = SHELL.ratio + half;
  const least = SHELL.minCells * preset.lot + w, rim = 0.98 - preset.widths.wall / 2 / extent;
  if (inner * extent < least || (rim - outer) * extent < least) {
    const need = Math.ceil(Math.max((least + (w + thick) / 2) / SHELL.ratio, (least + (w + thick + preset.widths.wall) / 2) / (0.98 - SHELL.ratio)));
    throw new Error(`shellChord needs a megastructure with a radius of about ${need} m or more: at ${Math.round(extent)} m there is no room for ${SHELL.minCells} rows of cells on each side of the wall`);
  }
  return { shape, extent, inner, outer, middle: SHELL.ratio, width: w, thickness: thick };
}

// ---------------------------------------------------------------- the field
// Inside the wall the plate moves with the interior's chord, outside it with the shell's (each already scaled to its
// own peak on its own side); across the wall one passes into the other. `blend` widens that passage, for the ground.
export function shellField(shell, inner, outer, blend = shell.outer - shell.inner) {
  let k = 1;
  const lo = shell.middle - blend / 2;
  function raw(u, v) {
    const t = smooth((rhoOf(shell.shape, u, v) - lo) / blend);
    let S = 0, Q = 0;
    for (const [w, f] of [[1 - t, inner], [t, outer]]) if (w > 0) { const x = f.at(u, v); S += w * x.S; Q += w * Math.sqrt(Math.max(0, x.A * x.A - x.S * x.S)); }
    return [S, Q];
  }
  return {
    raw,
    setScale(s) { k = s; },
    at(u, v) { const [S, Q] = raw(u, v); return { S: S * k, A: DM.hypot(S, Q) * k }; },
    S(u, v) { return raw(u, v)[0] * k; },
  };
}
// ---------------------------------------------------------------- the streets along the wall
// A place on the wall as a share of the way round it, 0 to 1, and back.
export function along(shape, u, v) {
  if (shape !== 'square') { const a = DM.atan2(v, u); return (a < 0 ? a + TAU : a) / TAU; }
  const m = Math.max(Math.abs(u), Math.abs(v)) || 1, x = u / m, z = v / m;
  if (z <= -1) return (x + 1) / 8;
  if (x >= 1) return (3 + z) / 8;
  if (z >= 1) return (5 - x) / 8;
  return (7 - z) / 8;
}
export function placeOn(shape, s, rho) {
  const h = halfOf(shape) * rho;
  if (shape !== 'square') return [h * DM.cos(TAU * s), h * DM.sin(TAU * s)];
  const q = 8 * (s - Math.floor(s));
  if (q < 2) return [h * (q - 1), -h];
  if (q < 4) return [h, h * (q - 3)];
  if (q < 6) return [h * (5 - q), h];
  return [-h, h * (7 - q)];
}
const wayRound = (shell, rho) => (shell.shape === 'square' ? 8 : TAU) * rho * shell.extent;

// Cut streets at the wall: a part keeps what lies on its own side, and a street that runs into the wall ends
// exactly on the street along it. Returns the kept streets and the plate points where they meet the wall's street.
export function clipToPart(shell, part, roads, toNorm, toWorld) {
  const edge = part === 'interior' ? shell.inner : shell.outer, sign = part === 'interior' ? 1 : -1;
  const outside = (u, v) => sign * (rhoOf(shell.shape, u, v) - edge) > 0;
  const kept = [], meets = [];
  for (const r of roads) {
    const a = toNorm(r.a), b = toNorm(r.b), ao = outside(a[0], a[1]), bo = outside(b[0], b[1]);
    if (ao && bo) continue;
    if (!ao && !bo) { kept.push({ ...r, part }); continue; }
    // halve the piece until the crossing is found; 40 halvings of a few metres are exact to the last bit that matters
    let t0 = 0, t1 = 1;
    const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (let i = 0; i < 40; i++) { const t = (t0 + t1) / 2, [u, v] = at(t); if (outside(u, v) === ao) t0 = t; else t1 = t; }
    const s = along(shell.shape, ...at((t0 + t1) / 2)), P = toWorld(...placeOn(shell.shape, s, edge));
    meets.push(s);
    kept.push(ao ? { ...r, a: P, part } : { ...r, b: P, part });
  }
  return { roads: kept, meets };
}

// Gates go where the interior's streets already reach the wall, no closer than `gateSpacing`, and wherever that
// leaves a stretch longer than `gateReach` more are put evenly into it. Places are shares of the way round.
export function placeGates(shell, meets) {
  const round = wayRound(shell, shell.inner), min = SHELL.gateSpacing / round, max = SHELL.gateReach / round;
  const picked = [];
  for (const s of [...meets].sort((a, b) => a - b)) {
    if (picked.length && (s - picked[picked.length - 1] < min || s + min > picked[0] + 1)) continue;
    picked.push(s);
  }
  if (!picked.length) picked.push(0);
  const out = [];
  picked.forEach((s, i) => {
    const next = i + 1 < picked.length ? picked[i + 1] : picked[0] + 1, gap = next - s;
    out.push(s);
    const more = Math.ceil(gap / max - 1e-9);
    for (let k = 1; k < more; k++) { const x = s + (gap * k) / more; out.push(x >= 1 ? x - 1 : x); }
  });
  return out.sort((a, b) => a - b);
}
// the longest stretch of wall between two gates, in metres
export function longestGap(shell, places) {
  const s = [...places].sort((a, b) => a - b), round = wayRound(shell, shell.inner);
  return s.reduce((m, x, i) => Math.max(m, (i ? x - s[i - 1] : x + 1 - s[s.length - 1]) * round), 0);
}
// The street along one side of the wall: straight pieces no longer than `ringStep`, with a vertex at every gate and
// at every street that ends on it, so the street graph joins them exactly. `eraOf` names the voice of a piece.
export function wallStreet(shell, part, places, eraOf, toWorld) {
  const rho = part === 'interior' ? shell.inner : shell.outer, round = wayRound(shell, rho), tiny = 1e-9;
  const marks = new Set(places.map((s) => (s >= 1 ? s - 1 : s)));
  const n = Math.max(12, Math.ceil(round / SHELL.ringStep)), steps = shell.shape === 'square' ? 4 * Math.ceil(n / 4) : n; // corners are vertices
  for (let i = 0; i < steps; i++) marks.add(i / steps);
  const s = [...marks].sort((a, b) => a - b).filter((x, i, all) => i === 0 || x - all[i - 1] > tiny), out = [];
  for (let i = 0; i < s.length; i++) {
    const a = s[i], b = i + 1 < s.length ? s[i + 1] : s[0] + 1, [u, v] = placeOn(shell.shape, (a + b) / 2, rho);
    out.push({ a: toWorld(...placeOn(shell.shape, a, rho)), b: toWorld(...placeOn(shell.shape, i + 1 < s.length ? b : s[0], rho)), w: shell.width, kind: 'boulevard', era: eraOf(u, v), part });
  }
  return out;
}
export function gateStreets(shell, places, eraOf, toWorld) {
  return places.map((s, i) => ({
    a: toWorld(...placeOn(shell.shape, s, shell.inner)), b: toWorld(...placeOn(shell.shape, s, shell.outer)),
    w: shell.width, kind: 'boulevard', era: eraOf(...placeOn(shell.shape, s, shell.outer)), part: 'shell', gate: i,
  }));
}
// the gates as the layout lists them, read off their streets (after the ground has lifted those)
export const gateList = (roads) => roads.filter((r) => r.gate != null).map((r) => ({
  index: r.gate, inside: r.a, outside: r.b, pos: [0, 1, 2].map((i) => (r.a[i] + r.b[i]) / 2),
  length: DM.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1], r.b[2] - r.a[2]), width: r.w,
})).sort((a, b) => a.index - b.index);

// ---------------------------------------------------------------- checks
// The plan's: how the wall is pierced. The longest stretch is measured between the gates, not taken from the rule.
export function wallCheck(s) {
  return {
    id: 'shell-wall', label: 'Gates in the shell wall', value: `${s.gates} gates, ${s.longestGap.toFixed(0)} m apart at most`,
    status: s.gates >= 2 && s.longestGap <= SHELL.gateReach + 1 ? 'pass' : 'fail',
    basis: `A gate at least every ${SHELL.gateReach} m along the wall, so nobody at it is over ${SHELL.gateReach / 2} m from one, and two or more so that one can close`,
  };
}
// The part a street node stands in, by its place in the plan.
export function nodeParts(nodes, meta) {
  const s = meta.shell, k = halfOf(s.shape) / meta.world.extent;
  return nodes.map((n) => partAt(s, n.pos[0] * k, n.pos[2] * k));
}
// The networks': shell and interior are one connected graph, and only through the gates. Read off the street graph
// the pipes, cables and tunnels follow, its own connectors included.
export function gateCheck(graph, meta) {
  const part = nodeParts(graph.nodes, meta), n = graph.nodes.length;
  const count = (use) => {
    const up = Int32Array.from({ length: n }, (_, i) => i), find = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    for (const e of graph.edges) if (use(e)) up[find(e.a)] = find(e.b);
    let c = 0; for (let i = 0; i < n; i++) if (find(i) === i) c++;
    return c;
  };
  const gates = new Set(), stray = graph.edges.filter((e) => { if (e.gate != null) { gates.add(e.gate); return false; } return part[e.a] !== part[e.b]; }).length;
  const joined = count(() => true), apart = count((e) => e.gate == null), both = part.includes('shell') && part.includes('interior');
  const label = 'Shell and interior joined through gates', basis = 'The street graph with its gates is one piece, and without them the wall keeps shell and interior apart; every network follows these streets';
  if (!both) return { id: 'shell-gates', label, value: `only the ${part.includes('shell') ? 'shell' : 'interior'} is built`, status: joined === 1 ? 'info' : 'fail', basis };
  return {
    id: 'shell-gates', label, value: `${joined} network${joined === 1 ? '' : 's'} through ${gates.size} gate${gates.size === 1 ? '' : 's'}, ${apart} without${stray ? `; ${stray} street${stray === 1 ? '' : 's'} through the wall elsewhere` : ''}`,
    status: joined === 1 && stray === 0 && gates.size > 0 ? 'pass' : 'fail', basis,
  };
}
