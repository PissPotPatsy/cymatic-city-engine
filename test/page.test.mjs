// The page and the command line are the same engine to the bit.
// Chromium runs the same source modules as Node and must produce the same bytes at every stage; then the built
// page saves a city and `cymatic generate`, given only the profile from that save, must write the same files.
// Needs Playwright with a Chromium (not a dependency of this package): the tests skip, saying so, without it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fingerprint } from '../src/detmath.js';
import { run } from '../bin/cymatic.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
let chromium = null;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { /* optional */ }
let browser = null, server = null, base = '', why = chromium ? '' : 'Playwright is not installed';

before(async () => {
  if (!chromium) return;
  try { browser = await chromium.launch(); } catch (e) { why = `Chromium could not start (${String(e.message).split('\n')[0]})`; return; }
  const built = spawnSync(process.execPath, [join(ROOT, 'build.mjs')], { encoding: 'utf8' });
  if (built.status !== 0) throw new Error(`build failed: ${built.stderr}`);
  const types = { js: 'text/javascript', mjs: 'text/javascript', html: 'text/html', json: 'application/json' };
  server = createServer((req, res) => {
    const path = decodeURIComponent(req.url.split('?')[0]);
    if (path.includes('..')) { res.writeHead(400); return res.end(); }
    try { const body = readFileSync(join(ROOT, path)); res.writeHead(200, { 'content-type': types[path.split('.').pop()] ?? 'application/octet-stream' }); res.end(body); }
    catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await browser?.close(); server?.close(); });

// The same work as source text, so Node and the browser run exactly the same statements.
const WORK = `async (base, sha) => {
  const [D, E, I, S, P, X, Q] = await Promise.all(['detmath', 'cymatic-engine', 'infrastructure', 'simulation', 'people', 'export', 'query'].map((m) => import(base + '/src/' + m + '.js')));
  const out = { fingerprint: D.fingerprint() };
  const cities = { town: { frequency: 432, preset: 'town' }, chord: { chord: [432, 540], preset: 'town' }, relief: { frequency: 432, preset: 'town', terrain: 'relief' },
    valleys: { frequency: 528, preset: 'town', terrain: 'valleys', plate: 'square' }, sphere: { frequency: 300, preset: 'town', plate: 'sphere' }, alien: { frequency: 300, preset: 'alien', seed: 3 },
    wards: { frequency: 432, preset: 'town', magic: { wards: [{ where: { polarity: 1 }, gravity: 0.5, height: 2 }, { where: { at: [60, -40] }, pressure: 0.7 }] } },
    ley: { frequency: 432, preset: 'town', plate: 'square', magic: { ley: true } }, 'ley sphere': { frequency: 300, preset: 'town', plate: 'sphere', magic: { ley: { flux: 200 } } },
    catacombs: { frequency: 432, preset: 'town', magic: { ley: true, underworld: { catacombs: true } } },
    deeps: { frequency: 432, preset: 'town', magic: { underworld: { catacombs: true, deeps: true } } } };
  for (const [name, p] of Object.entries(cities)) {
    const L = E.generateCity(p);
    out[name + ' layout'] = await sha(E.toJSON(L));
    L.infra = I.buildInfrastructure(L);
    out[name + ' with networks'] = await sha(E.toJSON(L));
    out[name + ' obj'] = await sha(E.toOBJ(L));
    out[name + ' glb'] = await sha(X.toGLB(L, { infra: true }));
    if (p.plate !== 'sphere') { out[name + ' geojson'] = await sha(X.toGeoJSON(L, { origin: [45.07, 7.69], bearing: 30, infra: true })); out[name + ' cityjson'] = await sha(X.toCityJSON(L)); }
    if (name === 'alien') continue;
    out[name + ' year 40 of 100'] = await sha(E.toJSON(S.cityAt(L, { year: 40 }).layout));
    const people = P.people(L, L.infra);
    out[name + ' people'] = await sha(JSON.stringify([people.stats, people.checks]));
    out[name + ' flows'] = await sha(JSON.stringify(S.flows(L, L.infra, 8)));
  }
  const sim = S.simulate(E.generateCity(cities.town), { years: 60, keyframes: 3 });
  out['growth events and history'] = await sha(JSON.stringify([sim.events, sim.history]));
  const found = Q.search({ base: { preset: 'town' }, vary: { frequency: [300, 500] }, constraints: [{ metric: 'population', op: '>=', value: 1000 }], objective: { metric: 'population', goal: 'max' }, budget: 6, seed: 2 });
  out['inverse search'] = await sha(JSON.stringify([found.candidates, found.nearMisses, found.evaluated]));
  return out;
}`;
const nodeSha = async (x) => createHash('sha256').update(x).digest('hex').slice(0, 16);
const BROWSER_SHA = `async (x) => { const d = await crypto.subtle.digest('SHA-256', typeof x === 'string' ? new TextEncoder().encode(x) : x); return [...new Uint8Array(d)].map((v) => v.toString(16).padStart(2, '0')).join('').slice(0, 16); }`;

test('Chromium and Node produce the same bytes at every stage, from the math up', async (t) => {
  if (!browser) return t.skip(why);
  const mine = await (0, eval)(`(${WORK})`)(pathToFileURL(ROOT).href.replace(/\/$/, ''), nodeSha);
  const page = await browser.newPage();
  await page.goto(`${base}/test/blank.html`).catch(() => {}); // any page on the origin; a 404 still gives one
  const theirs = await page.evaluate(`(${WORK})(${JSON.stringify(base)}, ${BROWSER_SHA})`);
  await page.close();
  assert.equal(mine.fingerprint, fingerprint());
  assert.ok(Object.keys(mine).length >= 50, `${Object.keys(mine).length} outputs compared`);
  const differ = Object.keys(mine).filter((k) => mine[k] !== theirs[k]);
  assert.deepEqual(differ, [], `differs between Node ${process.version} and Chromium ${browser.version()}`);
  assert.deepEqual(theirs, mine);
});

// read a stored (uncompressed) zip
function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = {};
  for (let o = 0; dv.getUint32(o, true) === 0x04034b50;) { const size = dv.getUint32(o + 18, true), n = dv.getUint16(o + 26, true), x = dv.getUint16(o + 28, true); files[new TextDecoder().decode(bytes.subarray(o + 30, o + 30 + n))] = bytes.subarray(o + 30 + n + x, o + 30 + n + x + size); o += 30 + n + x + size; }
  return files;
}
async function openPage() {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  // the page saves through the host's download service: stand in for it and keep the bytes
  // (the bytes come back as one base64 string: an array of numbers, one per byte, is serialised element by element
  // and a few saves of a city with every layer ran the test process out of memory)
  await page.addInitScript(() => { window.claude = { use: async () => ({ save: async ({ filename, data }) => {
    const buf = new Uint8Array(await data.arrayBuffer()); let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    window.__saved = { filename, b64: btoa(s) };
  } }) }; });
  await page.goto(`${base}/dist/cymatic-city-standalone.html`);
  await page.waitForFunction(() => window.cymatic?.layout?.buildings?.length > 0 && !!window.cymatic.layout.infra, null, { timeout: 120000 });
  return { page, errors };
}
async function save(page) {
  await page.evaluate(() => { window.__saved = null; });
  await page.click('#save-model');
  await page.waitForFunction(() => window.__saved, null, { timeout: 60000 });
  return unzip(new Uint8Array(Buffer.from(await page.evaluate(() => window.__saved.b64), 'base64')));
}
// regenerate every file of a save from its profile.json alone and compare bytes
function regenerate(files, extra = []) {
  const dir = mkdtempSync(join(tmpdir(), 'page-')), profile = join(dir, 'profile.json');
  writeFileSync(profile, files['profile.json']);
  const differ = [];
  for (const [name, flags] of Object.entries({ 'layout.json': [], 'city.obj': [], 'city.glb': [], 'city.city.json': [], 'city.geojson': ['--origin', '45.07,7.69'] })) {
    if (!files[name]) continue;
    const out = join(dir, name);
    run(['generate', profile, '--infra', '--out', out, ...flags, ...extra], { log: () => {} });
    if (!Buffer.from(files[name]).equals(readFileSync(out))) differ.push(`${name} (page ${files[name].length} bytes, command line ${readFileSync(out).length})`);
  }
  return differ;
}

test('a city saved from the page is regenerated byte for byte by the command line from its profile.json', async (t) => {
  if (!browser) return t.skip(why);
  const { page, errors } = await openPage();
  const profiles = [{ frequency: 432, preset: 'town', terrain: { mode: 'relief' } }, { chord: [432, 540], preset: 'town', plate: 'square' }, { frequency: 300, preset: 'town', plate: 'sphere' },
    // the fantasy layers travel in the profile and come back from the command line (1.7.8), options and all
    { frequency: 432, preset: 'town', magic: { wards: [{ where: { polarity: 1 }, gravity: 0.5, height: 2 }], ley: { flux: 200 }, underworld: { catacombs: { reach: 200 }, deeps: { access: 600 } } } }];
  for (const p of profiles) {
    await page.evaluate((q) => window.cymatic.applyProfile(q), p);
    await page.waitForFunction((q) => { const m = window.cymatic.layout?.meta; return m && m.preset === 'town' && m.plate === (q.plate ?? 'circle') && (m.terrain?.mode ?? 'flat') === (q.terrain?.mode ?? 'flat') && (m.chord?.length ?? 1) === (q.chord?.length ?? 1) && !!m.magic === !!q.magic && !!window.cymatic.layout.infra; }, p, { timeout: 120000 });
    if (p.magic) {
      const saved = await page.evaluate(() => window.cymatic.profile());
      assert.deepEqual(saved.magic, p.magic, 'the profile the page saves carries its magic');
      const shown = await page.evaluate(() => [...document.querySelectorAll('#layer-chips button')].filter((b) => !b.hidden).map((b) => b.dataset.layer));
      for (const k of ['ley', 'catacombs', 'deeps']) assert.ok(shown.includes(k), `the ${k} chip is offered for a city that has it: ${shown}`);
    }
    await page.fill('#geo-origin', p.plate === 'sphere' ? '' : '45.07, 7.69');
    const files = await save(page);
    const want = p.plate === 'sphere' ? ['README.txt', 'city.glb', 'city.obj', 'layout.json', 'profile.json'] : ['README.txt', 'city.city.json', 'city.geojson', 'city.glb', 'city.obj', 'layout.json', 'profile.json'];
    assert.deepEqual(Object.keys(files).sort(), want, JSON.stringify(p));
    assert.deepEqual(Object.keys(JSON.parse(new TextDecoder().decode(files['layout.json']))).sort(), ['buildings', 'checks', 'infra', 'meta', 'roads', 'stats', 'trees', ...(p.magic?.wards ? ['wards'] : [])], 'layout.json holds the layout (and its wards) and nothing the page added');
    assert.deepEqual(regenerate(files), [], JSON.stringify(p));
  }
  // magic made in the Magic panel: pick a building, set the multipliers, ward its district; switch the ley on
  await page.evaluate(() => window.cymatic.applyProfile({ frequency: 432, preset: 'town' }));
  await page.waitForFunction(() => window.cymatic.layout?.meta?.preset === 'town' && !window.cymatic.layout.meta.magic && !!window.cymatic.layout.infra, null, { timeout: 120000 });
  const i = await page.evaluate(() => window.cymatic.layout.buildings.findIndex((b) => b.district >= 0));
  const d = await page.evaluate((k) => window.cymatic.layout.buildings[k].district, i);
  await page.evaluate((k) => window.cymatic.pickBuilding(k), i);
  await page.fill('#ward-gravity', '0.5'); await page.fill('#ward-height', '2');
  await page.click('#ward-district');
  await page.waitForFunction(() => window.cymatic.layout?.meta?.magic?.wards?.length === 1 && !!window.cymatic.layout.infra, null, { timeout: 120000 });
  await page.evaluate((k) => window.cymatic.pickBuilding(k), i);
  await page.fill('#ward-height', '2');
  await page.click('#ward-district'); // a second ward on the same district replaces the first
  await page.waitForFunction(() => !!window.cymatic.layout?.meta?.magic && !!window.cymatic.layout.infra, null, { timeout: 120000 });
  await page.check('#magic-ley');
  await page.waitForFunction(() => { const m = window.cymatic.layout?.meta?.magic; return m?.ley && m.wards?.length === 1 && !!window.cymatic.layout.infra; }, null, { timeout: 120000 });
  const made = await page.evaluate(() => window.cymatic.profile().magic);
  assert.deepEqual(made, { wards: [{ where: { district: d }, gravity: 0.5, height: 2 }], ley: true });
  assert.deepEqual(regenerate(await save(page)), [], 'a profile made in the Magic panel');
  assert.deepEqual(errors, []);
  await page.close();
});

test('a year of growth saved from the page names its year and horizon, and the command line rebuilds it', async (t) => {
  if (!browser) return t.skip(why);
  const { page, errors } = await openPage();
  await page.evaluate(() => window.cymatic.applyProfile({ frequency: 432, preset: 'town' }));
  await page.waitForFunction(() => window.cymatic.layout?.meta?.preset === 'town' && !!window.cymatic.layout.infra, null, { timeout: 120000 });
  await page.fill('#sim-years', '80');
  await page.click('#sim-run');
  await page.waitForFunction(() => window.cymatic.sim && !document.getElementById('timeline').hidden, null, { timeout: 180000 });
  // a middle keyframe: the town part-way through its 80 years
  await page.evaluate(() => window.cymatic.showKeyframe(2));
  await page.waitForFunction(() => window.cymatic.layout?.meta?.year !== undefined && window.cymatic.layout.meta.year < 80, null, { timeout: 60000 });
  const meta = await page.evaluate(() => window.cymatic.layout.meta);
  assert.equal(meta.horizon, 80);
  assert.equal(meta.year, 40);
  const files = await save(page), profile = JSON.parse(new TextDecoder().decode(files['profile.json']));
  assert.equal(profile.year, 40); assert.equal(profile.horizon, 80);
  assert.deepEqual(regenerate(files), []);
  // the flag still wins over the profile's year
  const dir = mkdtempSync(join(tmpdir(), 'page-')), p = join(dir, 'profile.json'), out = join(dir, 'x.json');
  writeFileSync(p, files['profile.json']);
  run(['generate', p, '--year', '60', '--out', out], { log: () => {} });
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).meta.year, 60);
  // back on the plan, the profile carries the horizon but no year, and the files name neither
  await page.click('#plan-btn');
  await page.waitForFunction(() => window.cymatic.layout?.meta?.year === undefined, null, { timeout: 60000 });
  const plan = await save(page), planProfile = JSON.parse(new TextDecoder().decode(plan['profile.json']));
  assert.equal(planProfile.year, undefined); assert.equal(planProfile.horizon, 80);
  const glb = plan['city.glb'], root = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true)))).nodes[0];
  assert.equal(root.extras.year, undefined); assert.equal(root.extras.horizon, undefined);
  assert.deepEqual(regenerate(plan), []);
  // a pasted profile with a year opens at that year, even one between the timeline's keyframes
  await page.evaluate(() => window.cymatic.applyProfile({ frequency: 432, preset: 'town', year: 33.3, horizon: 80 }));
  await page.waitForFunction(() => window.cymatic.layout?.meta?.year === 33.3, null, { timeout: 180000 });
  assert.equal(await page.evaluate(() => window.cymatic.layout.meta.horizon), 80);
  const pasted = await save(page), pastedProfile = JSON.parse(new TextDecoder().decode(pasted['profile.json']));
  assert.equal(pastedProfile.year, 33.3); assert.equal(pastedProfile.horizon, 80);
  assert.deepEqual(regenerate(pasted), [], 'the pasted year is the year the command line builds');
  // a year or horizon the command line would refuse is refused here too, before anything on screen changes
  for (const [bad, why] of [[{ year: 120 }, /outside its growth/], [{ year: 0 }, /outside its growth/], [{ year: 2, horizon: 3 }, /5 or more/], [{ year: 500, horizon: 2000 }, /at most 1000 years/], [{ year: '40' }, /must be a number/], [{ year: null }, /must be a number/]]) {
    const msg = await page.evaluate((q) => { try { window.cymatic.applyProfile({ frequency: 432, preset: 'town', ...q }); return 'applied'; } catch (e) { return e.message; } }, bad);
    assert.match(msg, why, JSON.stringify(bad));
  }
  assert.equal(await page.evaluate(() => document.getElementById('sim-years').value), '80', 'a refused paste leaves the horizon as it was');
  assert.equal(await page.evaluate(() => window.cymatic.layout.meta.year), 33.3, 'and the city on screen');
  assert.deepEqual(errors, []);
  await page.close();
  assert.ok(existsSync(out));
});

test('the Levels menu: every level listed, the ticks are what is drawn, the stack is in order, and the city is untouched', async (t) => {
  if (!browser) return t.skip(why);
  const page = await browser.newPage({ viewport: { width: 1300, height: 850 }, reducedMotion: 'reduce' }), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/dist/cymatic-city-standalone.html`);
  await page.waitForFunction(() => !!window.cymatic?.layout?.infra, null, { timeout: 120000 });
  const profile = { frequency: 432, preset: 'town', magic: { ley: true, underworld: { catacombs: true, deeps: true } } };
  await page.evaluate((p) => window.cymatic.applyProfile(p), profile);
  await page.waitForFunction(() => window.cymatic.layout?.meta?.magic?.ley && !!window.cymatic.layout.infra, null, { timeout: 120000 });
  const city = () => page.evaluate(() => { const { field, infraToOBJ, __lines, ...L } = window.cymatic.layout; return [JSON.stringify(window.cymatic.profile()), JSON.stringify([L.meta, L.roads, L.buildings, L.infra.sewer.pipes])].map((x) => { let h = 0; for (let i = 0; i < x.length; i++) h = (Math.imul(h, 31) + x.charCodeAt(i)) | 0; return `${x.length}:${h}`; }).join(' '); });
  const before = await city(), S = (f) => page.evaluate(f);
  const sorted = (a) => [...a].sort();

  // the menu lists the levels the engine finds, each with its layers
  const { cityOf } = await import('../src/query.js'), { cityLevels } = await import('../src/levels.js');
  const c = cityOf(profile), want = cityLevels(c.layout, c.infra);
  await page.click('#levels-btn');
  assert.deepEqual(await S(() => [...document.querySelectorAll('.lv')].map((e) => e.dataset.level)), want.map((l) => l.id));
  assert.deepEqual(await S(() => window.cymatic.levels.list.map((l) => [l.id, l.top, l.bottom, l.count])), want.map((l) => [l.id, l.top, l.bottom, l.count]));

  // one layer unticked goes, one level alone leaves only its layers, and stepping walks down
  await page.uncheck('#ly-trees');
  assert.ok(!(await S(() => window.cymatic.levels.visible())).includes('trees'));
  assert.equal(await S(() => document.getElementById('lv-street').indeterminate), true, 'a level partly shown is marked so');
  for (const l of want) {
    await S(`window.cymatic.levels.only('${l.id}')`);
    assert.deepEqual(sorted(await S(() => window.cymatic.levels.visible())), sorted(l.layers.map((x) => x.id)), `${l.id} alone`);
  }
  await S(`window.cymatic.levels.only('${want[0].id}')`);
  await page.click('#lv-next');
  assert.deepEqual(sorted(await S(() => window.cymatic.levels.visible())), sorted(want[1].layers.map((x) => x.id)), 'Down goes one level down');

  // all at once: every layer in view, and each level clear of the next in the order of the city
  await page.click('#lv-apart');
  await page.waitForFunction(() => window.cymatic.levels.spread === 1);
  assert.deepEqual(sorted(await S(() => window.cymatic.levels.visible())), sorted(want.flatMap((l) => l.layers.map((x) => x.id))));
  const off = await S(() => window.cymatic.levels.list.map((l) => window.cymatic.levels.offsetOf(l.layers[0].id)));
  for (let i = 1; i < want.length; i++) assert.ok(off[i - 1] + want[i - 1].bottom > off[i] + want[i].top, `${want[i - 1].id} hangs clear above ${want[i].id}`);
  assert.equal(off[want.findIndex((l) => l.id === 'street')], 0, 'the street stays where it is');
  await page.waitForFunction((n) => document.querySelectorAll('#level-tags button:not([hidden])').length === n, want.length, { timeout: 15000 }).catch(() => {}); // (they are placed by the next frame drawn)
  assert.equal(await S(() => document.querySelectorAll('#level-tags button:not([hidden])').length), want.length, 'a tag for every level');

  // back together: what was shown before, where it was before
  await page.keyboard.press('x');
  await page.waitForFunction(() => window.cymatic.levels.spread === 0);
  assert.deepEqual(sorted(await S(() => window.cymatic.levels.visible())), sorted(want[1].layers.map((x) => x.id)));
  await page.click('#lv-reset');
  assert.ok(!(await S(() => window.cymatic.levels.shown)).includes('foundations'), 'foundations and service lines start off');
  assert.equal(await city(), before, 'looking at a city changes nothing in it');
  assert.deepEqual(errors, []);
  await page.close();
});

test('the Phase 9 switches: each one sets its profile key, the city is the one Node builds, and its layers are drawn', async (t) => {
  if (!browser) return t.skip(why);
  const page = await browser.newPage({ viewport: { width: 1300, height: 850 }, reducedMotion: 'reduce' }), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/dist/cymatic-city-standalone.html`);
  await page.waitForFunction(() => !!window.cymatic?.layout?.infra, null, { timeout: 120000 });
  const load = async (p, ready) => { await page.evaluate((x) => { window.__was = window.cymatic.layout; window.cymatic.applyProfile(x); }, p); await page.waitForFunction((r) => { const L = window.cymatic.layout; return L !== window.__was && !!L.infra && new Function('L', `return ${r}`)(L); }, ready, { timeout: 180000 }); };
  const set = async (ids, ready) => { await page.evaluate((list) => { window.__was = window.cymatic.layout; for (const id of list) document.getElementById(id).click(); }, ids); await page.waitForFunction((r) => { const L = window.cymatic.layout; return L !== window.__was && !!L.infra && new Function('L', `return ${r}`)(L); }, ready, { timeout: 180000 }); };
  const { cityOf } = await import('../src/query.js'), { cityLevels } = await import('../src/levels.js');
  const same = async (what) => { // the page's profile, given to Node, is the page's city
    const { profile, parts } = await page.evaluate(() => { const L = window.cymatic.layout; return { profile: window.cymatic.profile(), parts: JSON.stringify([L.roads, L.buildings, L.rivers ?? null, L.lakes ?? null, L.earthworks ?? null, L.gates ?? null, L.infra.sewer]) }; });
    const c = cityOf(profile), L = c.layout;
    assert.ok(parts === JSON.stringify([L.roads, L.buildings, L.rivers ?? null, L.lakes ?? null, L.earthworks ?? null, L.gates ?? null, c.infra.sewer]), `${what}: the page and Node build different cities`);
    assert.deepEqual(await page.evaluate(() => window.cymatic.levels.list.map((l) => [l.id, l.count])), cityLevels(L, c.infra).map((l) => [l.id, l.count]), what);
    return profile;
  };

  // the land
  await load({ frequency: 432, preset: 'town', terrain: 'relief' }, 'L.meta.terrain.mode === "relief"');
  assert.equal(await page.isVisible('#rivers-row') || await page.evaluate(() => !document.getElementById('rivers-row').hidden), true);
  await set(['rivers'], '!!L.rivers'); await set(['earthworks'], '!!L.earthworks && !!L.rivers');
  const land = await same('rivers and earthworks');
  assert.ok(land.terrain.rivers && land.terrain.earthworks);
  const vis = await page.evaluate(() => window.cymatic.levels.visible());
  assert.ok(vis.includes('rivers') && vis.includes('lakes'), `rivers and lakes are drawn: ${vis}`);

  // a shell with a chord of its own, on a megastructure and only there
  await load({ frequency: 432, preset: 'megastructure', shellChord: [648] }, '!!L.gates');
  assert.equal(await page.inputValue('#shell-chord'), '648');
  assert.deepEqual((await same('shell')).shellChord.map((v) => v.hz ?? v), [648]);
  assert.ok((await page.evaluate(() => window.cymatic.levels.visible())).includes('gates'));

  // six voices survive the page
  const six = [300, 360, 432, 520, 624, 750];
  await load({ chord: six, preset: 'town' }, 'L.meta.chord?.length === 6');
  assert.deepEqual((await same('six voices')).chord.map((v) => v.hz ?? v), six);

  // traffic: signals, parking and every trip, run and shown
  await load({ frequency: 300, preset: 'town' }, 'L.meta.frequency === 300 && !L.meta.chord');
  for (const id of ['ext-signals', 'ext-parking', 'ext-trips']) await page.evaluate((x) => document.getElementById(x).click(), id);
  await page.waitForFunction(() => { const t = window.cymatic.profile().traffic; return t?.signals && t?.parking && t?.trips && !!window.cymatic.layout.infra; }, null, { timeout: 120000 });
  await page.click('#people-run');
  await page.waitForFunction(() => window.cymatic.people?.signals && window.cymatic.people?.parking && window.cymatic.people?.allTrips, null, { timeout: 240000 });
  const text = await page.textContent('#people-stats');
  for (const w of ['Signals', 'Parking', 'Trips a day']) assert.ok(text.includes(w), `${w} is in the figures`);
  const P = cityOf(await page.evaluate(() => window.cymatic.profile())).people;
  assert.equal(await page.evaluate(() => window.cymatic.people.signals.junctions.length), P.signals.junctions.length);
  assert.equal(await page.evaluate(() => window.cymatic.people.allTrips.perDay), P.allTrips.perDay);

  // a question in other words
  await page.fill('#ask-text', 'which building is the highest'); await page.click('#ask-run');
  await page.waitForFunction(() => /\d/.test(document.getElementById('ask-answer').textContent), null, { timeout: 60000 });
  assert.match(await page.textContent('#ask-answer'), /Read as/);
  assert.deepEqual(errors, []);
  await page.close();
});

// Phase 9 review: the bridge over a river was described by the standing water's level, which a city on dry relief has not.
test('a bridge over a river says how high its own deck is; Reset closes the cut a sphere\'s stack opened', async (t) => {
  if (!browser) return t.skip(why);
  const page = await browser.newPage({ viewport: { width: 1300, height: 850 }, reducedMotion: 'reduce' });
  await page.goto(`${base}/dist/cymatic-city-standalone.html`);
  await page.waitForFunction(() => !!window.cymatic?.layout?.infra, null, { timeout: 120000 });
  const load = async (p, ready) => { await page.evaluate((x) => { window.__was = window.cymatic.layout; window.cymatic.applyProfile(x); }, p); await page.waitForFunction((r) => { const L = window.cymatic.layout; return L !== window.__was && !!L.infra && new Function('L', `return ${r}`)(L); }, ready, { timeout: 180000 }); };
  await load({ frequency: 300, preset: 'town', terrain: { mode: 'relief', relief: 15, rivers: true } }, '!!L.rivers');
  // aim at the middle of a bridge and click it, from straight above; the first that is picked is read
  let seen = null;
  for (let i = 0; i < 25 && !seen; i++) {
    const at = await page.evaluate((k) => {
      const { layout: L, camera, controls, focusOn } = window.cymatic, r = L.roads.filter((x) => x.bridge && Math.hypot(x.a[0] - x.b[0], x.a[2] - x.b[2]) > 3)[k * 9]; if (!r) return null;
      const mid = [0, 1, 2].map((q) => (r.a[q] + r.b[q]) / 2);
      focusOn(mid, 20); camera.position.set(mid[0] + 1, mid[1] + 120, mid[2] + 1); controls.update(); camera.updateMatrixWorld();
      const v = camera.position.clone().set(...mid).project(camera), b = document.querySelector('canvas').getBoundingClientRect();
      return { x: b.left + ((v.x + 1) / 2) * b.width, y: b.top + ((1 - v.y) / 2) * b.height, deck: Math.min(r.a[1], r.b[1]) };
    }, i);
    if (!at) break;
    await page.waitForTimeout(150); await page.mouse.click(at.x, at.y); await page.waitForTimeout(100);
    const text = await page.evaluate(() => (document.getElementById('pick').hidden ? '' : document.getElementById('pick').innerText)), m = /Deck\s+([\d.,−-]+) m/.exec(text);
    if (/Bridge/i.test(text) && m) seen = { text, deck: Number(m[1].replace('−', '-').replace(',', '')), want: at.deck };
  }
  assert.ok(seen, 'no bridge could be clicked');
  assert.ok(Math.abs(seen.deck - seen.want) < 0.06, `the deck is ${seen.want} m up, the page says ${seen.deck}: ${seen.text}`);

  await load({ frequency: 432, preset: 'town', plate: 'sphere' }, 'L.meta.plate === "sphere"');
  assert.equal(await page.isChecked('#cut-on'), false);
  await page.evaluate(() => window.cymatic.levels.setApart(true));
  assert.equal(await page.isChecked('#cut-on'), true, 'a sphere is opened to show its levels');
  await page.evaluate(() => document.getElementById('lv-reset').click());
  assert.equal(await page.evaluate(() => window.cymatic.levels.apart), false);
  assert.equal(await page.isChecked('#cut-on'), false, 'Reset leaves the sphere cut open');
  await page.close();
});
