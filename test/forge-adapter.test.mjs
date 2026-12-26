// Phase 8d: the adapter for the Forge (src/adapters/forge.js; PissPotPatsy/idtech3-nextgen-forge).
// The rules checked here are the Forge's own, ported from scripts/core/forge_place_file.gd (check, placements),
// scripts/forge/forge_landscape.gd (pad_errors) and scripts/forge/forge_paving.gd (check); its library's names and the
// sizes of the pieces used, measured in Godot 4.6.2, are recorded in test/fixtures/forge-library.json.
// Set FORGE_REPO to a checkout of the Forge to hold the recorded names to its library as it is now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { ENGINE_VERSION, generateCity } from '../src/cymatic-engine.js';
import { cityAt } from '../src/simulation.js';
import { run, formatOf } from '../bin/cymatic.mjs';
import { toForgePlace, FORGE_HOUSES } from '../src/adapters/forge.js';

const LIB = JSON.parse(readFileSync(new URL('./fixtures/forge-library.json', import.meta.url), 'utf8'));
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const OAKHAVEN = { frequency: 174, fundamentalHz: 48, seed: 1, preset: 'city' }; // as the games' places tables have it
const plans = new Map(), planOf = (p) => plans.get(JSON.stringify(p)) ?? plans.set(JSON.stringify(p), generateCity(p)).get(JSON.stringify(p));
const oakhaven = () => toForgePlace(planOf(OAKHAVEN), { name: 'oakhaven', cityName: 'Oakhaven' });

// ---------------------------------------------------------------- the Forge's rules
const isNum = (v) => typeof v === 'number' && Number.isFinite(v), isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const vec3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => isNum(x) && Math.abs(x) <= 10000);
const only = (o, keys, what) => Object.keys(o).filter((k) => !keys.includes(k)).map((k) => `${what}: unknown key '${k}'`);
const PAVING = { cobble: { row: [0.12, 0.16], len: [0.12, 0.18] }, sett: { row: [0.1, 0.12], len: [0.15, 0.23] }, flag: { row: [0.5, 0.85], len: [0.55, 1.15] } };
const PALETTE = ['stone', 'dark_stone'];

const placements = (p) => { const r = p.repeat ?? { count: 1 }; return Array.from({ length: r.count }, (_, i) => i).filter((i) => !(r.skip ?? []).includes(i)).map((i) => p.at.map((v, k) => v + (r.step?.[k] ?? 0) * i)); };
function forgeErrors(d) {
  const out = only(d, ['name', 'description', 'land', 'anchor', 'pads', 'parts', 'town', 'reflect', 'light', 'eye', 'look'], 'place');
  if (typeof d.name !== 'string' || !d.name) out.push('a place needs a name');
  if (!isObj(d.land)) out.push('a place needs its land');
  if (!(isObj(d.anchor) && d.anchor.find === 'quay' && isNum(d.anchor.deck ?? 1.4) && isNum(d.anchor.north ?? 60))) out.push('anchor');
  if (!Array.isArray(d.pads ?? [])) out.push('pads is a list'); else {
    if ((d.pads ?? []).length > 8) out.push('8 pads at most');
    for (const p of d.pads ?? []) {
      out.push(...only(p, ['at', 'size', 'yaw', 'height', 'blend'], 'pad'));
      if (!(Array.isArray(p.at) && p.at.length === 2 && p.at.every(isNum))) out.push('a pad\'s at');
      if (!(Array.isArray(p.size) && p.size.length === 2 && p.size.every((v) => isNum(v) && v >= 2 && v <= 200))) out.push('a pad\'s size is 2 to 200');
      if (!((p.blend ?? 12) >= 2 && (p.blend ?? 12) <= 40)) out.push('a pad\'s blend');
      if (!isNum(p.height ?? 0) || !isNum(p.yaw ?? 0)) out.push('a pad\'s height and yaw');
    }
  }
  let count = 0;
  for (const p of d.parts ?? []) {
    const n = `part '${p.name}'`;
    out.push(...only(p, ['name', 'at', 'yaw', 'recipe', 'params', 'repeat'], n));
    if (!vec3(p.at)) out.push(`${n}: at`);
    if (!isNum(p.yaw ?? 0)) out.push(`${n}: yaw`);
    if (typeof p.recipe === 'string') { if (!LIB.recipes.includes(p.recipe)) out.push(`${n}: no recipe '${p.recipe}' in the library`); }
    else if (isObj(p.recipe)) out.push(...inlineErrors(p.recipe, n)); else out.push(`${n}: recipe`);
    const r = p.repeat ?? { count: 1 };
    if (!(Number.isInteger(r.count) && r.count >= 1 && r.count <= 64 && (r.count === 1 || vec3(r.step)))) out.push(`${n}: repeat`); else count += placements(p).length;
  }
  if (count > 200) out.push(`${count} parts placed: a place places 200 at most`);
  if (d.light !== undefined && !isObj(d.light)) out.push('light');
  for (const k of ['eye', 'look']) if (!vec3(d[k])) out.push(k);
  return out;
}
// an inline recipe as this adapter writes one: paving in one material, nothing else
function inlineErrors(r, n) {
  const out = only(r, ['name', 'materials', 'parts'], n);
  for (const m of Object.values(r.materials ?? {})) if (!PALETTE.includes(isObj(m) ? m.base : m)) out.push(`${n}: material ${JSON.stringify(m)}`);
  for (const p of r.parts ?? []) {
    out.push(...only(p, ['name', 'paving', 'pos', 'mat'], n));
    const v = p.paving, k = PAVING[v?.kind];
    if (!k) { out.push(`${n}: paving kind`); continue; }
    out.push(...only(v, ['kind', 'size', 'wear', 'puddles', 'kerbs', 'kerb_mat', 'seed'], n));
    if (!v.size.every((s) => s >= 0.5 && s <= 200)) out.push(`${n}: paving size is 0.5 to 200`);
    if (![v.wear ?? 0, v.puddles ?? 0].every((x) => x >= 0 && x <= 1)) out.push(`${n}: wear and puddles are 0 to 1`);
    const stones = v.size[0] * v.size[1] / ((k.len[0] + k.len[1]) * (k.row[0] + k.row[1]) * 0.25);
    if (stones > 40000) out.push(`${n}: ${Math.round(stones)} stones`);
    const tris = v.size[0] * v.size[1] * (LIB.pavingTriangles[v.kind] ?? LIB.pavingTriangles.sett); // scripts/forge/recipe/forge_recipe_builder.gd MAX_TOTAL_FACES
    if (tris > LIB.pavingTriangles.most) out.push(`${n}: ${Math.round(tris)} triangles`);
    if (!vec3(p.pos) || !(p.mat in (r.materials ?? {}))) out.push(`${n}: pos and mat`);
  }
  return out;
}

// ---------------------------------------------------------------- shapes on the ground
// a box [x0, z0, x1, z1] in a recipe's own frame, placed: Godot's turn about y takes +z to (sin, cos)
const placed = ([x0, z0, x1, z1], [px, , pz], yaw) => { const a = yaw * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [px + x * c + z * s, pz - x * s + z * c]); };
const depthOf = (A, B) => { // how far two convex shapes reach into each other (separating axes); 0 or less when apart
  let least = Infinity;
  for (const P of [A, B]) P.forEach((p, i) => {
    const q = P[(i + 1) % P.length], n = [q[1] - p[1], p[0] - q[0]], l = Math.hypot(...n), on = (S) => S.map((v) => (v[0] * n[0] + v[1] * n[1]) / l), a = on(A), b = on(B);
    least = Math.min(least, Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)));
  });
  return least;
};
const paveOf = (p) => (isObj(p.recipe) ? p.recipe.parts[0].paving : null);
const footprint = (p) => { const v = paveOf(p); return placed(v ? [-v.size[0] / 2, -v.size[1] / 2, v.size[0] / 2, v.size[1] / 2] : LIB.boxes[p.recipe], p.at, p.yaw ?? 0); };
const housesOf = (d) => d.parts.filter((p) => FORGE_HOUSES.includes(p.recipe)), streetsOf = (d) => d.parts.filter(paveOf);

const CASES = [
  ['Oakhaven', OAKHAVEN, {}], ['Oakhaven at half scale', OAKHAVEN, { scale: 0.45 }], ['Oakhaven, a small window', OAKHAVEN, { size: [80, 60] }],
  ['a town', { frequency: 300, preset: 'town' }, { size: [120, 200] }], ['a town on hills, square plate', { frequency: 300, preset: 'town', plate: 'square', terrain: 'relief' }, {}],
  ['an alien city', { frequency: 300, preset: 'alien' }, {}],
];

test('a place the Forge\'s own loader takes: every rule of its check, for six windows', () => {
  for (const [what, profile, opts] of CASES) {
    const { place, stats } = toForgePlace(planOf(profile), opts);
    assert.deepEqual(forgeErrors(place), [], what);
    assert.equal(place.town, undefined, `${what}: a town key would lay the Forge's own blocks over the plan`);
    assert.ok(stats.houses >= (opts.size?.[0] < 100 ? 2 : 10) && stats.streets.laid >= 4, `${what}: a street and houses (${JSON.stringify(stats)})`);
  }
  // the check itself bites
  const { place } = oakhaven();
  const bad = JSON.parse(JSON.stringify(place)); bad.colour = 1; bad.parts[0].glb = 'x'; bad.parts.push({ name: 'x', at: [0, 0, 0], recipe: 'no_such' }); bad.pads[0].size[0] = 201;
  assert.equal(forgeErrors(bad).length, 4);
  const big = JSON.parse(JSON.stringify(place)); streetsOf(big).find((p) => paveOf(p).kind === 'sett').recipe.parts[0].paving.size = [14, 40]; assert.match(forgeErrors(big).join(), /triangles/);
});

test('Oakhaven: the same bytes from the same profile, and a recorded place', () => {
  const a = oakhaven(), b = toForgePlace(generateCity(OAKHAVEN), { name: 'oakhaven', cityName: 'Oakhaven' });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a, 'plain data');
  assert.equal(a.place.name, 'oakhaven'); assert.match(a.place.description, /Oakhaven/);
  assert.equal(hash(JSON.stringify(a.place).replace(`engine ${ENGINE_VERSION}`, 'engine 1.8.1')), 'a12dd36e0aa92ab5');
});

test('every piece named is in the Forge\'s library, and no file of any kind is named', () => {
  for (const h of FORGE_HOUSES) assert.ok(LIB.recipes.includes(h) && LIB.boxes[h], h);
  for (const [, profile, opts] of CASES) {
    const text = JSON.stringify(toForgePlace(planOf(profile), opts).place);
    assert.doesNotMatch(text, /\.(glb|gltf|obj|png|jpg|wav|ogg)|res:|user:/i, 'the Forge loads nothing it did not make');
  }
  const repo = process.env.FORGE_REPO;
  if (repo && existsSync(join(repo, 'recipes'))) assert.deepEqual(readdirSync(join(repo, 'recipes')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(repo, 'recipes', f), 'utf8')).name).sort(), LIB.recipes);
});

test('no house stands in another, in a street, in a tree or on a lamp', () => {
  for (const [what, profile, opts] of CASES) {
    const { place } = toForgePlace(planOf(profile), opts), H = housesOf(place).map(footprint), S = streetsOf(place).map(footprint);
    H.forEach((h, i) => {
      for (let j = 0; j < i; j++) assert.ok(depthOf(h, H[j]) <= 0.02, `${what}: houses ${j} and ${i} meet by ${depthOf(h, H[j]).toFixed(2)} m`);
      S.forEach((s, j) => assert.ok(depthOf(h, s) <= 0.02, `${what}: house ${i} stands ${depthOf(h, s).toFixed(2)} m into street ${j}`));
    });
    for (const p of place.parts) if (p.recipe === 'lamp_post' || p.recipe === 'tree') for (const q of [...H, ...S]) assert.ok(depthOf(footprint(p), q) <= 0.02, `${what}: a ${p.recipe} stands in a house or a street`);
  }
});

test('a plan drawn by hand: each plot is built, or says why not; a street with a doubled point is one street', () => {
  const road = (ax, az, bx, bz) => ({ a: [ax, 0, az], b: [bx, 0, bz], w: 10, kind: 'spoke' }), plot = (x, z, w = 14, d = 12, fwd = [1, 0, 0]) => ({ pos: [x, 0, z], up: [0, 1, 0], fwd, w, d, floors: 5 });
  const layout = {
    meta: { plate: 'circle', frequency: 100, engine: '0' }, trees: [{ pos: [20, 0, 30], s: 1 }, { pos: [0, 0, 2], s: 1 }],
    roads: [road(-90, 0, 0, 0), road(0, 0, 0, 0), road(0, 0, 90, 0), road(0, -90, 0, -40), road(0, -40, 0, 90)],
    buildings: [plot(20, 13), plot(23, 14), plot(-20, 1), plot(45, 13), plot(20, -14, 6, 6), plot(-20, -13)],
  };
  const { place, stats } = toForgePlace(layout, { centre: [0, 0], size: [100, 100] });
  assert.deepEqual(stats.plots, { inWindow: 6, built: 2, cutByEdge: 1, tooSmall: 1, blocked: 2, overLimit: 0 });
  assert.deepEqual([stats.houses, stats.lamps, stats.leftOut.storeys], [2, 1, 4]); assert.deepEqual(stats.trees, { inWindow: 2, placed: 1 });
  assert.equal(stats.streets.laidM, 200); assert.equal(stats.leftOut.streetM, 0);
  assert.deepEqual(forgeErrors(place), []); assert.doesNotMatch(JSON.stringify(place), /null/);
  // the house south of the street faces north to it, the one north of it south: their fronts are +z turned by the yaw
  assert.deepEqual(housesOf(place).map((p) => [Math.sign(p.at[2] - place.pads[0].at[1]), Math.abs(p.yaw ?? 0)]).sort(), [[-1, 0], [1, 180]]);
});

test('where two pieces of paving cross, one lies clear over the other: no two stones share a place', () => {
  for (const [what, profile, opts] of CASES) {
    const S = streetsOf(toForgePlace(planOf(profile), opts).place), F = S.map(footprint);
    F.forEach((f, i) => { for (let j = 0; j < i; j++) if (depthOf(f, F[j]) > 0.03) assert.ok(Math.abs(S[i].at[1] - S[j].at[1]) >= 0.05 - 1e-9, `${what}: streets ${j} and ${i} at one height`); });
  }
});

test('nothing reaches over the window\'s edge, and the levelled pad is under all of it', () => {
  for (const [what, profile, opts] of CASES) {
    const { place, stats } = toForgePlace(planOf(profile), opts), [pad] = place.pads;
    assert.equal(place.pads.length, 1); assert.deepEqual(pad.size, stats.window.size, what);
    for (const p of place.parts) for (const [x, z] of footprint(p)) assert.ok(Math.abs(x - pad.at[0]) <= pad.size[0] / 2 + 0.02 && Math.abs(z - pad.at[1]) <= pad.size[1] / 2 + 0.02, `${what}: ${p.name} at ${x.toFixed(2)}, ${z.toFixed(2)}`);
    for (const p of place.parts) assert.ok(p.at[1] >= 0 && p.at[1] <= 0.2, `${what}: ${p.name} stands on the ground`);
  }
});

test('the plan is what is laid: streets lie on the city\'s streets and houses on its plots, in real metres', () => {
  const L = planOf(OAKHAVEN), { place, stats } = oakhaven(), { centre, scale } = stats.window, [pad] = place.pads;
  assert.equal(scale, 1);
  const back = ([x, z]) => [x - pad.at[0] + centre[0], z - pad.at[1] + centre[1]];
  const near = (x, z, r) => { const dx = r.b[0] - r.a[0], dz = r.b[2] - r.a[2], t = Math.max(0, Math.min(1, ((x - r.a[0]) * dx + (z - r.a[2]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(r.a[0] + t * dx - x, r.a[2] + t * dz - z); };
  for (const p of streetsOf(place)) {
    const [w, len] = paveOf(p).size, a = p.yaw * Math.PI / 180;
    const own = Math.max(0, len / 2 - w / 2); // past this an end may only fill the corner of a bend
    for (const t of [-own, 0, own]) { const [x, z] = back([p.at[0] + Math.sin(a) * t, p.at[2] + Math.cos(a) * t]), on = L.roads.filter((r) => near(x, z, r) < 0.8); assert.ok(on.some((r) => Math.abs(r.w - w) < 0.01), `a ${w} m street at ${x}, ${z}`); }
  }
  for (const p of housesOf(place)) for (const c of footprint(p).map(back)) assert.ok(L.buildings.some((b) => { const x = c[0] - b.pos[0], z = c[1] - b.pos[2], u = x * b.fwd[0] + z * b.fwd[2], v = -x * b.fwd[2] + z * b.fwd[0]; return Math.abs(u) <= b.w / 2 + 0.03 && Math.abs(v) <= b.d / 2 + 0.03; }), `${p.recipe} at ${p.at} stands on a building's plot`);
});

test('every street and plot of the window is laid or counted as left out', () => {
  for (const [what, profile, opts] of CASES) {
    const { place, stats: s } = toForgePlace(planOf(profile), opts), p = s.plots;
    assert.equal(p.built + p.cutByEdge + p.tooSmall + p.blocked + p.overLimit, p.inWindow, what);
    assert.equal(housesOf(place).length, s.houses); assert.equal(streetsOf(place).length, s.streets.laid);
    assert.equal(s.streets.laidM + s.leftOut.streetM, s.streets.inWindowM, what); assert.ok(s.leftOut.streetM >= s.leftOut.overLimitM);
    assert.equal(s.placed, place.parts.length); assert.ok(s.streets.laidM > 0 && s.streets.laidM <= s.streets.inWindowM + 0.5, `${what}: ${JSON.stringify(s.streets)}`);
    assert.ok(s.leftOut.storeys >= 0 && s.leftOut.reliefM >= 0);
  }
  assert.ok(toForgePlace(planOf(CASES[4][1])).stats.leftOut.reliefM > 0, 'the hills are left flat, and it says so');
  // a window on a river: no key of the format is a river, so it is counted
  const wet = planOf({ frequency: 300, preset: 'town', terrain: { mode: 'relief', rivers: true } }), r = wet.rivers[0], mid = r.points[r.points.length >> 1];
  const { place, stats } = toForgePlace(wet, { centre: [mid[0], mid[2]] });
  assert.ok(stats.leftOut.waters >= 1); assert.deepEqual(forgeErrors(place), []);
  assert.equal(oakhaven().stats.leftOut.waters, 0);
});

test('the player stands in a street with houses ahead', () => {
  for (const [what, profile, opts] of CASES) {
    const { place } = toForgePlace(planOf(profile), opts), [x, , z] = place.eye, dot = [[x - 0.4, z - 0.4], [x + 0.4, z - 0.4], [x + 0.4, z + 0.4], [x - 0.4, z + 0.4]];
    assert.ok(streetsOf(place).some((p) => depthOf(dot, footprint(p)) > 0.7), `${what}: on paving`);
    const d = [place.look[0] - x, place.look[2] - z], l = Math.hypot(...d);
    assert.ok(housesOf(place).some((p) => { const v = [p.at[0] - x, p.at[2] - z]; return (v[0] * d[0] + v[1] * d[1]) / l > 5; }), `${what}: a house ahead`);
  }
});

test('a window of one\'s own is where it is put; what makes no place is refused by name', () => {
  const L = planOf(OAKHAVEN), at = oakhaven().stats.window.centre;
  const { stats } = toForgePlace(L, { centre: [at[0] + 10, at[1]], size: [100, 90] });
  assert.deepEqual(stats.window, { centre: [at[0] + 10, at[1]], size: [100, 90], scale: 1 });
  for (const size of [[20, 100], [100, 201], [100], [NaN, 100], ['100', '100'], 100, null]) assert.throws(() => toForgePlace(L, { size }), /window.*40 to 200/);
  for (const centre of [[1], ['a', 0], [0, Infinity], 0, null, '']) assert.throws(() => toForgePlace(L, { centre }), /centre/);
  for (const scale of [0, 0.1, 0.34, 1.5, NaN, '1']) assert.throws(() => toForgePlace(L, { scale }), /scale/);
  for (const name of ['', 'Oak Haven', '../x', '1a']) assert.throws(() => toForgePlace(L, { name }), /name/);
  for (const houses of [[], ['castle'], 'stone_house_a']) assert.throws(() => toForgePlace(L, { houses }), /houses/);
  assert.throws(() => toForgePlace(L, { centre: [90000, 0] }), /no street/);
  assert.ok(housesOf(toForgePlace(L, { houses: ['stone_house_a'] }).place).every((p) => p.recipe === 'stone_house_a'));
});

test('an option it does not know is refused by name, not passed over', () => {
  const L = planOf(OAKHAVEN);
  assert.throws(() => toForgePlace(L, { center: [0, 0] }), /no option "center".*centre/);
  assert.throws(() => toForgePlace(L, { cityName: {} }), /cityName/);
});

// a plan drawn by hand: streets [ax, az, bx, bz, width, kind] and plots [x, z, w, d], in metres round the middle
const drawn = (roads, plots = [], trees = []) => ({
  meta: { plate: 'circle', frequency: 100, engine: '0', preset: 'city', seed: 1 }, trees: trees.map(([x, z]) => ({ pos: [x, 0, z], s: 1 })),
  roads: roads.map(([ax, az, bx, bz, w = 6, kind = 'spoke']) => ({ a: [ax, 0, az], b: [bx, 0, bz], w, kind })),
  buildings: plots.map(([x, z, w = 7.8, d = 7.8]) => ({ pos: [x, 0, z], up: [0, 1, 0], fwd: [1, 0, 0], w, d, floors: 2 })),
});
const lattice = (n, step, from) => Array.from({ length: n * n }, (_, k) => [from + (k % n) * step, from + Math.floor(k / n) * step]);

test('200 parts at most, whatever fills the window: streets have a share, houses the rest, then lamps and trees', () => {
  const at = { centre: [0, 0], size: [200, 200] }, count = (d, r) => d.parts.filter((p) => p.recipe === r).length;
  // a small town's plan at a small scale: hundreds of pieces of street
  const crowded = toForgePlace(planOf({ frequency: 432, preset: 'town' }), { size: [200, 200], scale: 0.35 });
  assert.deepEqual(forgeErrors(crowded.place), []); assert.ok(crowded.stats.streets.laid <= 120 && crowded.stats.streets.laid > 80);
  // 38 narrow streets of 4 pieces each and one wide, of 2: the widest first, then whole streets, and what is dropped is counted
  const rows = Array.from({ length: 38 }, (_, i) => -97.5 + i * 5).flatMap((z) => [[-95, z, -50, z + 1.5], [-50, z + 1.5, 0, z], [0, z, 50, z + 1.5], [50, z + 1.5, 95, z]].map((r) => [...r, 2]));
  const short = [[-25, -96, -23, -84, 2], [-23, -84, -25, -72, 2], [-25, -72, -23, -60, 2]]; // it lies under the rows it crosses, and is dropped: they come down
  const many = toForgePlace(drawn([...short, ...rows, [98, -98, 98, 98, 3, 'ring']]), at), left = many.stats.leftOut;
  assert.equal(many.stats.streets.laid, 2 + 29 * 4); assert.equal(left.overLimitPieces, 9 * 4 + 3);
  assert.ok(streetsOf(many.place).every((p) => p.at[1] <= 0.05)); // a street's own bends alternate, no more
  assert.ok(streetsOf(many.place).some((p) => paveOf(p).size[0] === 3));
  assert.ok(Math.abs(left.overLimitM - 9 * 190 - 36) < 5, `${left.overLimitM} m`); assert.equal(many.stats.streets.laidM + left.streetM, many.stats.streets.inWindowM);
  // more plots than there is room for: nearest the middle first, the rest counted; no lamp or tree is squeezed in after
  const plots = lattice(24, 8.2, -94.3).filter(([x, z]) => Math.abs(x) > 8 && Math.abs(z) > 8), cross = [[-99, 0, 99, 0], [0, -99, 0, 99]];
  const full = toForgePlace(drawn(cross, plots, [[5, 97]]), { ...at, houses: ['timber_house_b'] }), f = full.stats;
  assert.equal(full.place.parts.length, 200); assert.deepEqual(forgeErrors(full.place), []);
  assert.equal(f.houses, 200 - f.streets.laid); assert.equal(f.plots.overLimit, plots.length - f.plots.built); assert.ok(f.plots.overLimit > 200); assert.equal(f.lamps, 0);
  const nearest = (p) => Math.hypot(p.at[0] - full.place.pads[0].at[0], p.at[2] - full.place.pads[0].at[1]); assert.ok(Math.max(...housesOf(full.place).map(nearest)) < 85);
  // more trees than there is room for
  const wood = toForgePlace(drawn(cross, [], lattice(24, 8, -92)), at);
  assert.equal(wood.place.parts.length, 200); assert.equal(count(wood.place, 'tree'), wood.stats.trees.placed); assert.ok(wood.stats.trees.inWindow > 500);
  // more crossings than lamps
  const grid = Array.from({ length: 7 }, (_, i) => -90 + i * 30).flatMap((v) => [[-99, v, 99, v, 2], [v, -99, v, 99, 2]]), lit = toForgePlace(drawn(grid), at);
  assert.equal(lit.stats.lamps, 24); assert.equal(count(lit.place, 'lamp_post'), 24);
});

test('a hub where many streets meet is laid four deep and no deeper, and the eye stands on the top of what is laid', () => {
  const hub = toForgePlace(drawn(Array.from({ length: 9 }, (_, i) => { const a = Math.PI * i / 9; return [-60 * Math.cos(a), -60 * Math.sin(a), 60 * Math.cos(a), 60 * Math.sin(a), 6]; })), { centre: [0, 0], size: [140, 140] });
  assert.deepEqual([hub.stats.streets.laid, hub.stats.leftOut.heapedPieces, hub.stats.streets.levels], [8, 10, 4]); // two halves a street, end to end
  assert.ok(streetsOf(hub.place).every((p) => p.at[1] <= 0.15));
  // the street with the houses is the narrow one, and it lies over the wide one it starts from
  const over = toForgePlace(drawn([[0, -60, 0, 60, 12, 'ring'], [-1, 0, 40, 0, 6]], [[20, 9], [30, 9], [20, -9], [30, -9]]), { centre: [0, 0], size: [140, 140] }).place;
  assert.equal(over.eye[1], 0.05);
  for (const [what, profile, opts] of CASES) {
    const { place } = toForgePlace(planOf(profile), opts), [x, y, z] = place.eye, dot = [[x - 0.01, z - 0.01], [x + 0.01, z - 0.01], [x + 0.01, z + 0.01], [x - 0.01, z + 0.01]];
    assert.equal(y, Math.max(...streetsOf(place).filter((p) => depthOf(dot, footprint(p)) > 0.015).map((p) => p.at[1])), what);
  }
});

test('a window no street fits in whole is refused, and says why', () => {
  assert.throws(() => toForgePlace(planOf({ frequency: 300, preset: 'city' }), { size: [40, 40], centre: [-2476.7986555, 80.8181818] }), /No street fits.*larger/);
  assert.throws(() => toForgePlace(drawn([[0, 0, 0, 0.5]]), {}), /No street fits/);
});

test('two cities do not share a default name, for the Forge keys its places by name', () => {
  const name = (p, year) => { const L = planOf(p); return toForgePlace(year ? cityAt(L, { year }).layout : L, { size: [200, 200] }).place.name; };
  const T = { preset: 'town' }, names = [[{ frequency: 432 }], [{ frequency: 432, ...T }], [{ chord: [432, 540], ...T }], [{ chord: [432, 648], ...T }], [{ chord: [432, { hz: 648, weight: 0.5 }], ...T }], [{ frequency: 432.54, ...T }], [{ chord: [432, 54], ...T }],
    [{ frequency: 432, ...T, seed: 2 }], [{ frequency: 432, ...T, plate: 'square' }], [{ frequency: 432, ...T, fundamentalHz: 48 }], [{ frequency: 432, ...T }, 40], [{ frequency: 432, ...T }, 60], [{ chord: [432.123, 540.456, 648.789, 720.135, 750.246, 764.357], ...T, seed: 77 }], [{ chord: [432.123, 540.456, 648.789, 720.135, 750.246, 764.357], ...T, seed: 78 }]].map((a) => name(...a));
  assert.equal(names[0], 'cymatic_432'); assert.equal(names[1], 'cymatic_432_town'); assert.equal(names[2], 'cymatic_432_540_town'); assert.equal(names[7], 'cymatic_432_town_s2');
  assert.equal(new Set(names).size, names.length, names.join(' ')); assert.ok(names.every((n) => /^[a-z][a-z0-9_]{0,47}$/.test(n)), names.join(' '));
});

test('a name of any characters is cut between them, never through one', () => {
  const said = (cityName) => toForgePlace(planOf(OAKHAVEN), { cityName }).place.description;
  assert.ok(said('x'.repeat(79) + '\u{1F3F0}\u{1F3F0}').startsWith(`${'x'.repeat(79)}\u{1F3F0}, laid`));
  for (const t of ['x'.repeat(79) + '\u{1F3F0}', '\ud83c', 'a\udff0b']) assert.doesNotMatch(said(t), /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
});

test('a city on a sphere is refused, as the other adapters refuse it', () => {
  assert.throws(() => toForgePlace(planOf({ frequency: 432, plate: 'sphere', preset: 'town' })), /sphere/);
});

test('cymatic generate --out x.forge-place.json writes the place, with a window of one\'s own', () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-')), lines = [], cli = (...a) => run(['generate', ...a], { log: (s) => lines.push(s) });
  const f = join(dir, 'oakhaven.forge-place.json'), base = ['-f', '174', '--preset', 'city', '--seed', '1', '--name', 'oakhaven', '--city-name', 'Oakhaven', '--out', f];
  assert.equal(formatOf(f), 'forge-place');
  assert.equal(cli('{"fundamentalHz":48}', ...base), 0);
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), oakhaven().place);
  assert.match(lines.at(-1), /forge-place.*19 houses.*470 m of street/);
  const { place: own } = toForgePlace(planOf(OAKHAVEN), { name: 'oakhaven', cityName: 'Oakhaven', centre: [-300, 1400], size: [120, 100], scale: 0.5, houses: ['stone_house_a', 'timber_house_b'] });
  assert.equal(cli('{"fundamentalHz":48}', ...base, '--centre', '-300,1400', '--size', '120,100', '--scale', '0.5', '--houses', 'stone_house_a,timber_house_b'), 0);
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), own);
  assert.throws(() => cli('-f', '300', '--preset', 'town', '--out', f, '--size', '120'), /--size needs/);
  assert.throws(() => cli('-f', '300', '--preset', 'town', '--out', f, '--centre', '1'), /--centre needs/);
  assert.throws(() => cli('-f', '300', '--preset', 'town', '--out', f, '--infra'), /--infra/);
  assert.throws(() => cli('-f', '300', '--preset', 'town', '--out', f, '--people'), /--people/);
  for (const v of ['0,', ',0', ' , ']) assert.throws(() => cli('-f', '300', '--preset', 'town', '--out', f, '--centre', v), /--centre needs a number/);
  assert.equal(cli('-f', '432', '--preset', 'town', '--out', f, '--scale', '0.35'), 0);
  assert.match(lines.at(-1), /no house fits/i); assert.doesNotMatch(lines.at(-2), /no house fits/i);
  assert.throws(() => cli('-f', '300', '--preset', 'town', '--out', join(dir, 'x.json'), '--scale', '0.5'), /--scale applies to a Forge place only/);
  assert.throws(() => run(['summary', '-f', '300', '--centre', '1,2']), /--centre belongs to generate/);
  const help = []; run(['help'], { log: (s) => help.push(s) }); for (const w of ['.forge-place.json', '--centre x,z', '--size w,d', '--scale', '--houses']) assert.ok(help[0].includes(w), w);
});
