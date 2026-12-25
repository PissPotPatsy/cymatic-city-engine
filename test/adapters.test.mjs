// Phase 8: the adapters for Echoes of the Shattered Octave (src/adapters/octave.js).
// Set OCTAVE_REPO to a checkout of PissPotPatsy/echoes-of-the-shattered-octave to run the game's own mod validator too.
import { test } from 'node:test';
import { ENGINE_VERSION } from '../src/cymatic-engine.js';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { generateCity } from '../src/cymatic-engine.js';
import { cityOf } from '../src/query.js';
import { toOctaveGrid, octaveGridFile, toOctaveMod, octaveDungeon, rle, unrle, _raster, OCTAVE_GRID_PRESETS } from '../src/adapters/octave.js';

const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const PROFILE = { frequency: 528, fundamentalHz: 48, seed: 1, preset: 'city' }; // Sol-Luminary, as the game made it
const UNDER = { ley: true, underworld: { catacombs: true, deeps: true } };
let plan = null, city = null;
const planOf = () => (plan ??= generateCity(PROFILE));
const cityUnder = () => (city ??= cityOf({ ...PROFILE, magic: UNDER }));

test('run-length rows: the game\'s coding round-trips', () => {
  for (const s of ['', '.', '...', ',.,', '###.,..=', 'H'.repeat(40), 'HH.HHHHHHHHHHHH']) assert.equal(unrle(rle(s)), s);
  assert.equal(rle('###.,..='), '3#.,2.=');
  assert.throws(() => rle('1111'), /digits/);
});

test('the raster is Pillow\'s: 80 recorded shapes, pixel for pixel', () => {
  // test/fixtures/pillow-shapes.json: what Pillow 13 ImageDraw set for 40 random polygons and 40 random lines,
  // some starting off the image (the game's map scripts drew with it)
  const F = JSON.parse(readFileSync(new URL('./fixtures/pillow-shapes.json', import.meta.url), 'utf8')), N = F.n;
  const differ = (L, px) => { const want = new Set(px); let d = 0; for (let c = 0; c < N * N; c++) if (!!L[c] !== want.has(c)) d++; return d; };
  F.polys.forEach((p, k) => { const L = new Uint8Array(N * N); _raster.fillPoly(L, N, N, p.pts); assert.equal(differ(L, p.px), 0, `polygon ${k}`); });
  F.lines.forEach((l, k) => { const L = new Uint8Array(N * N); _raster.fillSegment(L, N, N, l.a[0], l.a[1], l.b[0], l.b[1], l.w); assert.equal(differ(L, l.px), 0, `line ${k} (width ${l.w})`); });
});

test('the Umbral Tiers\' grid comes back from its profile: the same cells the game\'s Python cut gives', () => {
  const g = toOctaveGrid(planOf(), { preset: 'tiers92' });
  assert.equal(g.w, 160); assert.equal(g.h, 226); assert.equal(g.key, '.,=#Hr');
  assert.ok(g.rows.every((r) => r.length === 160 && /^[.,=#Hr]+$/.test(r)));
  // tools/maps/tiers92.py on today's 528 Hz plan prints these counts (docs/phase8-measurements/octave-compact-plan.mjs)
  assert.deepEqual(g.counts, { '#': 4105, '.': 17299, ',': 8129, '=': 2792, H: 3803, r: 32 });
  assert.equal(hash(g.rows.join('\n')), 'de4a4e44212eaa0b');
  assert.deepEqual(toOctaveGrid(planOf(), { preset: 'tiers92' }).rows, g.rows, 'same plan, same grid');
  const file = octaveGridFile(g, { name: 'HEIGHTS92_GRID' });
  const mod = { exports: {} }; new Function('module', 'window', file)(mod, undefined); // eslint-disable-line no-new-func
  assert.deepEqual(mod.exports.rows.map(unrle), g.rows, 'the written file loads as the game loads it');
  assert.throws(() => octaveGridFile(g, { name: 'bad-name' }), /upper case/);
  assert.throws(() => toOctaveGrid(planOf(), { preset: 'nope' }), /Unknown grid preset/);
  assert.ok(OCTAVE_GRID_PRESETS.wall100.order[1] === 'street', 'Null-Watch puts streets before houses');
});

// The game's rules for a mod map (docs/mods.md and js/mods.js), as far as an adapter can break them
function checkMap(m) {
  assert.match(m.id, /^[a-z][a-z0-9_]{0,23}$/);
  assert.ok(m.name.length >= 1 && m.name.length <= 40 && !/[<>&`\\]/.test(m.name), m.name);
  assert.equal(m.w, 40); assert.equal(m.h, 40); assert.equal(m.rows.length, 40);
  const all = m.rows.join('');
  assert.ok(m.rows.every((r) => r.length === 40 && /^[.1DSX]+$/.test(r)));
  assert.equal(all.split('S').length - 1, 1, 'exactly one start'); assert.equal(all.split('X').length - 1, 1, 'exactly one exit');
  assert.ok(m.rows[0] === '1'.repeat(40) && m.rows[39] === '1'.repeat(40) && m.rows.every((r) => r[0] === '1' && r[39] === '1'), 'rock all round');
  // the exit is reached from the start through open cells, and every open cell is
  const open = (i, j) => m.rows[j][i] !== '1', seen = new Set(), q = [];
  const s = all.indexOf('S'); q.push([s % 40, Math.floor(s / 40)]); seen.add(s);
  while (q.length) { const [i, j] = q.shift(); for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (open(a, b) && !seen.has(b * 40 + a)) { seen.add(b * 40 + a); q.push([a, b]); } }
  assert.ok(seen.has(all.indexOf('X')), 'the way out is reachable');
  assert.equal(seen.size, [...all].filter((c) => c !== '1').length, 'no open cell is cut off');
  assert.ok(m.entities.length <= 80);
  for (const e of m.entities) { const ch = m.rows[Math.floor(e.y)][Math.floor(e.x)]; assert.ok(ch === '.' || ch === 'S', `${e.sprite} stands on open floor`); }
  assert.ok(['t_stone', 't_flag'].includes(m.floor) && ['t_stone', 'c_rock'].includes(m.ceil));
}

test('the catacombs and deeps under Sol-Luminary as a mod the game accepts', () => {
  const { mod, stats } = toOctaveMod(cityUnder(), { id: 'under_sol_luminary', cityName: 'Sol-Luminary' });
  assert.equal(mod.schemaVersion, 1); assert.equal(mod.id, 'under_sol_luminary'); assert.equal(mod.maps.length, 3);
  assert.deepEqual(stats.map((s) => s.kind), ['catacombs', 'catacombs', 'deeps']);
  mod.maps.forEach(checkMap);
  assert.equal(new Set(mod.maps.map((m) => m.id)).size, 3);
  assert.ok(stats.every((s) => s.open >= 100), 'each dungeon has passages to walk');
  assert.equal(hash(JSON.stringify(mod).replace(`Engine ${ENGINE_VERSION}`, 'Engine 1.7.9')), '2a2adc0a6373aa12'); // the text names the engine's version; recorded with 1.7.9's
  const repo = process.env.OCTAVE_REPO;
  if (repo && existsSync(join(repo, 'js', 'mods.js'))) {
    const MODS = createRequire(import.meta.url)(join(repo, 'js', 'mods.js'));
    const r = MODS.validate(JSON.stringify(mod));
    assert.ok(r.ok, r.errors.join('; ')); assert.deepEqual(r.warnings, []);
  }
});

// The game's own collision (js/game.js solidAt, js/maps.js deco): a player reaches 0.24 of a cell each way against walls,
// and every prop is solid, stopping it within 0.35 + 0.22 of a cell of its centre; the way out is a door that takes
// you out. Walked on a grid of a twentieth of a cell. Returns whether the way out is reached and the cells walked.
function walkMap(m) {
  const N = 20, W = m.w * N, wall = (i, j) => m.rows[j][i] === '1' || m.rows[j][i] === 'X';
  const solid = (x, y) => [[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]].some(([a, b]) => wall(Math.floor(x + a), Math.floor(y + b))) || m.entities.some((e) => (x - e.x) ** 2 + (y - e.y) ** 2 < 0.57 ** 2);
  const all = m.rows.join(''), s = all.indexOf('S'), x = all.indexOf('X'), seen = new Uint8Array(W * m.h * N), cells = new Set();
  const q = [(Math.floor(s / m.w) + 0.5) * N * W + (s % m.w + 0.5) * N]; seen[q[0]] = 1;
  while (q.length) {
    const c = q.pop(), i = c % W, j = (c - i) / W; cells.add(Math.floor(j / N) * m.w + Math.floor(i / N));
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = (j + b) * W + i + a; if (!seen[n] && !solid((i + a) / N, (j + b) / N)) { seen[n] = 1; q.push(n); } }
  }
  const out = [1, -1, m.w, -m.w].some((k) => cells.has(x + k)), stood = new Set(m.entities.map((e) => Math.floor(e.y) * m.w + Math.floor(e.x)));
  return { out, missed: [...all].flatMap((c, k) => ((c === '.' || c === 'S') && !stood.has(k) && !cells.has(k) ? [k] : [])) };
}

test('a dungeon can be walked in the game: solid props never close a passage, and the way out hides nothing behind it (Phase 8 review, 1)', () => {
  const { mod } = toOctaveMod(cityUnder(), { id: 'under_sol_luminary', cityName: 'Sol-Luminary' });
  const town = toOctaveMod(cityOf({ frequency: 300, preset: 'town', magic: UNDER }), { id: 'under_a_town' }).mod;
  for (const m of [...mod.maps, ...town.maps]) {
    const w = walkMap(m);
    assert.ok(w.out, `${m.name}: the way out is walked to`);
    assert.deepEqual(w.missed, [], `${m.name}: every open cell is walked to`);
    assert.ok(m.entities.some((e) => e.sprite === 'lamp'), 'still lit');
  }
});

test('a dungeon\'s exit stays reachable when the stair is cut off: a red test of the reach rule', () => {
  const u = cityUnder().infra.underworld, at = u.catacombs.entrances[0].pos;
  const d = octaveDungeon(cityUnder().infra, { kind: 'catacombs', at, id: 'x', name: 'x' });
  if (d) checkMap(d.map);
  // break the rule: open a cell no passage reaches, and the check says so
  const m = JSON.parse(JSON.stringify(d.map)); const row = m.rows[2].split(''); row[2] = '.'; m.rows[2] = row.join('');
  if (m.rows[2][3] === '1' && m.rows[3][2] === '1') assert.throws(() => checkMap(m), /cut off/);
});

test('a dungeon on a plan drawn by hand: out by the nearest stair, rock behind it, and two dungeons never share ground (Phase 8 review)', () => {
  // one straight gallery along x with stairs at 0, 10, 30, 200 and 239 m, and a separate one 20 m to the side
  const at = (x, z = 0) => ({ pos: [x, 0, z] });
  const infra = { graph: { nodes: [at(-60, 1), at(400, 1), at(-30, 21), at(30, 21)] }, underworld: { catacombs: { width: 2, galleries: [{ a: 0, b: 1 }, { a: 2, b: 3 }], entrances: [at(0), at(10), at(30), at(200), at(239)] } } };
  const { map, stats } = octaveDungeon(infra, { at: [0, 0, 0], others: [[30, 0, 0], [10, 0, 0], [200, 0, 0]], id: 'x', name: 'x' });
  checkMap(map);
  const row = map.rows.findIndex((r) => r.includes('S')), s = map.rows[row].indexOf('S'), x = map.rows[row].indexOf('X');
  assert.deepEqual([stats.exit, x - s], ['stair', 5], 'the nearest stair, 10 m along');
  assert.ok(map.rows.every((r) => /^1*$/.test(r.slice(x + 1))), 'what lies only behind the way out is rock');
  assert.match(map.rows[row + 10], /^1+$/, 'and so is a gallery the stair does not reach');
  assert.deepEqual(walkMap(map).missed, []);
  const { stats: two } = toOctaveMod({ layout: { meta: { plate: 'circle', frequency: 100, engine: '0' } }, infra }, { id: 'by_hand', deeps: 0 });
  const X = two.map((d) => infra.underworld.catacombs.entrances[d.stair].pos[0]);
  assert.equal(two.length, 2); assert.ok(Math.abs(X[0] - X[1]) >= 80, `stairs at ${X}`);
});

test('mod settings are refused when the game would refuse them', () => {
  assert.throws(() => toOctaveMod(cityUnder(), { id: 'X1' }), /mod id/);
  assert.throws(() => toOctaveMod(cityUnder(), { id: 'ok_id', catacombs: 3, deeps: 1 }), /at most 3 maps/);
  assert.throws(() => toOctaveMod(cityOf({ frequency: 432, preset: 'town' }), { id: 'no_under' }), /No dungeon/);
});

test('what the game would refuse is refused here, by name; every dungeon keeps its own name (Phase 8 review)', () => {
  const c = cityOf({ frequency: 300, preset: 'town', magic: UNDER }), mod = (o) => toOctaveMod(c, { id: 'a_town', ...o }).mod;
  assert.throws(() => mod({ catacombs: -1, deeps: 4 }), /whole numbers/); // was a mod of 4 maps
  assert.throws(() => mod({ catacombs: 1.5 }), /whole numbers/);
  assert.throws(() => mod({ catacombs: 0, deeps: 0 }), /at least one/);
  assert.throws(() => mod({ version: '1' }), /version/);
  for (const cityName of ['', '<>', 'javascript: x']) assert.throws(() => mod({ cityName }), /cannot show this city name/);
  assert.throws(() => mod({ name: '<>' }), /cannot show this mod name/);
  // a long name gives way to the stair's number (they were three dungeons of one name), no character is cut in two,
  // and marks that turn the text round are left out
  const long = mod({ cityName: 'The Drowned Conservatory of Saint Cecilia' }).maps.map((m) => m.name);
  assert.equal(new Set(long).size, 3, long.join(' | '));
  assert.ok(long.every((n) => n.length <= 40 && /(stair|shaft) \d+$/.test(n)), long.join(' | '));
  assert.ok(mod({ cityName: `x${'\u{1F3F0}'.repeat(30)}` }).maps.every((m) => !/[\ud800-\udbff](?![\udc00-\udfff])/.test(m.name)));
  assert.ok(!/\u202e/.test(JSON.stringify(mod({ cityName: 'Port\u202e Cantabile' }))));
  // a chord is not one note, and a city whose deeps were refused says why
  assert.match(toOctaveMod(cityOf({ chord: [300, 375], preset: 'town', magic: UNDER }), { id: 'a_chord' }).mod.description, /its chord \(300 \+ 375 Hz\)/);
  assert.throws(() => toOctaveMod(cityOf({ frequency: 60, preset: 'town', magic: { underworld: { deeps: true } } }), { id: 'no_deeps' }), /No dungeon: no deeps, as 30 Hz/);
});

test('a grid\'s key says what each class becomes, and a window or size that means nothing is refused (Phase 8 review)', () => {
  const g0 = toOctaveGrid(planOf(), { window: [-1.1, 1.1, -1.1, 1.1], w: 60, h: 60 }), g = toOctaveGrid(planOf(), { window: [-1.1, 1.1, -1.1, 1.1], w: 60, h: 60, key: 'abcdef' });
  assert.equal(g.key, 'abcdef');
  assert.ok(g.rows.every((r) => /^[a-f]+$/.test(r)), 'the rows are written in the key given'); // they kept '.,=#H'
  const to = { '.': 'a', ',': 'b', '=': 'c', '#': 'd', H: 'e' };
  g.rows.forEach((r, j) => [...r].forEach((ch, i) => { const rim = ((i + 0.5) / 60 * 2.2 - 1.1) ** 2 + ((j + 0.5) / 60 * 2.2 - 1.1) ** 2 > 1; assert.equal(ch, rim ? 'f' : to[g0.rows[j][i]]); }));
  assert.deepEqual(toOctaveGrid(planOf(), { preset: 'tiers92', key: '.,=#Hr' }).rows, toOctaveGrid(planOf(), { preset: 'tiers92' }).rows, 'the preset\'s own key changes nothing');
  for (const key of ['abc', 'aabcd', 'abcd5', 'ab de']) assert.throws(() => toOctaveGrid(planOf(), { w: 9, h: 9, key }), /A key is/);
  for (const window of [[1, -1, -1, 1], [0, 0, -1, 1], [NaN, 1, -1, 1]]) assert.throws(() => toOctaveGrid(planOf(), { window, w: 9, h: 9 }), /A window is/);
  for (const [w, h] of [[20.5, 20], [1e5, 1e5]]) assert.throws(() => toOctaveGrid(planOf(), { w, h }), /whole number of cells/);
  // a window off the plate and a plan with nothing on it are grids of gulf, not errors
  assert.deepEqual(toOctaveGrid(planOf(), { window: [3, 4, 3, 4], w: 5, h: 5 }).counts, { '.': 25 });
  assert.deepEqual(toOctaveGrid({ ...planOf(), roads: [], buildings: [] }, { w: 5, h: 5 }).counts, { '.': 25 });
  assert.equal(octaveGridFile(g, { name: 'A', note: 'one\nalert(1)' }).split('\n')[0].endsWith('one alert(1)'), true, 'a note stays a comment');
});

test('the rock outside a square plate is outside its square, not a circle in it (Phase 8 review)', () => {
  const g = toOctaveGrid(generateCity({ frequency: 300, plate: 'square', preset: 'town' }), { window: [-1.2, 1.2, -1.2, 1.2], w: 48, h: 48, key: 'abcdef' });
  g.rows.forEach((r, j) => [...r].forEach((ch, i) => { const x = Math.abs((i + 0.5) / 48 * 2.4 - 1.2), y = Math.abs((j + 0.5) / 48 * 2.4 - 1.2); assert.equal(ch === 'f', Math.max(x, y) > 1, `cell ${i}, ${j}`); }));
});

test('a city on a sphere is refused: its two halves would be laid over each other (Phase 8 review)', async () => {
  const { toResonanceZone } = await import('../src/adapters/resonance.js');
  const c = cityOf({ frequency: 432, plate: 'sphere', preset: 'town', magic: UNDER });
  assert.throws(() => toOctaveGrid(c.layout, { w: 9, h: 9 }), /sphere/);
  assert.throws(() => toOctaveMod(c, { id: 'a_sphere' }), /sphere/);
  assert.throws(() => toResonanceZone(c.layout), /sphere/);
});

test('Resonance: no house stands on a street and no street runs through a kept place, by exact distances; sizes are checked (Phase 8 review)', async () => {
  const { toResonanceZone } = await import('../src/adapters/resonance.js');
  // the distance from a segment to a box, sampled every pixel or finer
  const gap = ([a, b], r) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])) + 1; let m = Infinity; for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n; m = Math.min(m, Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - y, 0, y - r[3]))); } return m; };
  const keepOut = [{ rect: [1170, 930, 1830, 1370] }, { rect: [810, 840, 1230, 1110] }, { rect: [600, 400, 640, 1400] }, { road: [[1500, 260], [1500, 1120]], width: 40 }];
  for (const [p, pxPerM] of [[{ frequency: 90, preset: 'town' }, 4], [{ frequency: 300, preset: 'town' }, 3.5]]) {
    const z = toResonanceZone(generateCity(p), { pxPerM, keepOut, houses: { min: 150, max: 320, count: 40 } });
    assert.ok(z.houses.length > 5, JSON.stringify(z.stats));
    for (const h of z.houses) {
      const b = [h.x - h.w / 2, h.baseY - 100, h.x + h.w / 2, h.baseY + 30];
      for (const r of z.roads) assert.ok(gap(r.pts, b) >= r.width / 2, `${JSON.stringify(p)}: the house at ${h.x}, ${h.baseY} stands ${(r.width / 2 - gap(r.pts, b)).toFixed(0)} px into a street`);
      assert.ok(gap(keepOut[3].road, b) >= 20, 'nor on a kept street');
    }
    for (const r of z.roads) for (const k of keepOut) if (k.rect) assert.ok(gap(r.pts, [k.rect[0] + 1, k.rect[1] + 1, k.rect[2] - 1, k.rect[3] - 1]) > 0, `${JSON.stringify(p)}: a street through the kept place ${k.rect}`);
  }
  const L = generateCity({ frequency: 300, preset: 'town' });
  assert.throws(() => toResonanceZone(L, { houses: { min: 0 } }), /house widths/); // never returned
  assert.throws(() => toResonanceZone(L, { houses: { min: 300, max: 200 } }), /house widths/);
  assert.throws(() => toResonanceZone(L, { pxPerM: 0 }), /pxPerM/);
  assert.deepEqual(toResonanceZone({ ...L, roads: [], buildings: [], trees: [] }).stats, { roads: 0, houses: 0, lamps: 0, trees: 0, pxPerM: 5 });
});

test('Resonance: Oakhaven\'s master plan keeps off what the zone keeps, and nothing overlaps', async () => {
  const { toResonanceZone } = await import('../src/adapters/resonance.js');
  const L = generateCity({ frequency: 174, fundamentalHz: 48, seed: 1, preset: 'city' });
  const keepOut = [{ rect: [1170, 930, 1830, 1370] }, { rect: [810, 840, 1230, 1110] }, { road: [[1500, 260], [1500, 1120]], width: 118 }];
  const opts = { size: [3000, 2200], origin: [1500, 1150], pxPerM: 3.5, bounds: [250, 420, 2750, 2030], keepOut, houses: { min: 150 } };
  const z = toResonanceZone(L, opts);
  assert.ok(z.roads.length > 50 && z.houses.length >= 3, JSON.stringify(z.stats));
  assert.deepEqual(toResonanceZone(L, opts), z, 'same plan, same zone');
  assert.equal(hash(JSON.stringify(z)), 'a7d8dddf7d47e45c');
  const box = (h) => [h.x - h.w / 2, h.baseY - 100, h.x + h.w / 2, h.baseY + 30];
  const meet = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  z.houses.forEach((h, i) => {
    const b = box(h);
    assert.ok(b[0] >= 250 && b[2] <= 2750 && b[1] >= 420 && b[3] <= 2030, 'inside the bounds');
    for (const k of keepOut.filter((k) => k.rect)) assert.ok(!meet(b, k.rect), `house ${i} is clear of a kept place`);
    z.houses.forEach((o, j) => { if (j > i) assert.ok(!meet(b, box(o)), `houses ${i} and ${j} do not overlap`); });
  });
  for (const r of z.roads) for (const [x, y] of r.pts) assert.ok(x >= 250 && x <= 2750 && y >= 420 && y <= 2030, 'streets are clipped to the bounds');
});
