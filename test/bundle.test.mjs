// The page bundle: build.mjs puts every module of src/ in its own scope, in the order of its imports, and hands out the
// names other modules import plus the ones the page uses. A name the page uses that no module hands out is undefined
// there while every Node test passes (1.7.0: flows() called wardGravity, which the networks scope did not export).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

const topNames = (bundle) => { // what the bundle declares at its top level
  const names = new Set(); let inScope = false;
  for (const line of bundle.split('\n')) {
    const open = line.match(/^const \{ ([^}]*) \} = \(\(\) => \{/);
    if (open) { for (const n of open[1].split(',')) names.add(n.trim().split(/\s*:\s*/).pop()); inScope = !/\}\)\(\);\s*$/.test(line); continue; }
    if (inScope) { if (/^\}\)\(\);\s*$/.test(line)) inScope = false; continue; }
    const m = line.match(/^(?:async )?(?:function\*?|const|let|class) ([A-Za-z_$][\w$]*)/);
    if (m) { names.add(m[1]); if (/^const [A-Z]/.test(line)) for (const [, n] of line.matchAll(/, ([A-Z][A-Z_\d]+) = /g)) names.add(n); } // const A = 1, B = 2;
  }
  return names;
};
const bundled = () => { execFileSync(process.execPath, ['build.mjs'], { cwd: new URL('.', root) }); const html = read('dist/cymatic-city.html'), i = html.indexOf('const { DM } = (() =>'); return html.slice(i, html.indexOf('</script>', i)); };

test('every name the page uses from a module, and every name a module imports, is handed out by the bundle', () => {
  const names = topNames(bundled()), viewer = read('src/viewer.html').replace(/^\s*\/\/.*$/gm, ''), missing = [];
  const script = viewer.slice(viewer.indexOf('<script type="module">')), own = new Set([...script.matchAll(/(?:function\*?|const|let|class|,|\(|\{)\s*([A-Za-z_$][\w$]*)\s*(?==[^=>]|=>|\(|,|\)|\})/g)].map((m) => m[1]));
  for (const file of readdirSync(new URL('src/', root)).filter((f) => f.endsWith('.js'))) {
    const text = read(`src/${file}`);
    for (const [, list] of text.matchAll(/^import \{([^}]*)\} from/gm)) for (const n of list.split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) if (!names.has(n)) missing.push(`${file} imports ${n}`);
    // an exported constant or function the page calls or reads by its bare name
    for (const [, n] of text.matchAll(/^export (?:const|function\*?|let|class) ([A-Za-z_$][\w$]*)/gm)) if (!names.has(n) && new RegExp(`(?<![\\w$.'"\`-])${n}${/^[A-Z][A-Z_\d]+$/.test(n) ? '(?![\\w$])' : '(?:\\(|\\.|\\[)'}`).test(script) && !own.has(n)) missing.push(`the page uses ${n} from ${file}`);
  }
  assert.deepEqual(missing, []);
});

// The bundle and the viewer's own script share one top-level scope on the page: a name both declare is a
// SyntaxError there, and the page never starts (1.7.4: the viewer's layer chips and the engine's layer rules were
// both LAYERS; only the browser tests saw it, as a timeout).
test('no name the bundle declares at the top level is declared again by the viewer', () => {
  const viewer = read('src/viewer.html'), names = topNames(bundled());
  const own = new Set();
  for (const [, n] of viewer.matchAll(/^(?:async )?(?:function\*?|const|let|class) ([A-Za-z_$][\w$]*)/gm)) own.add(n);
  for (const [, list] of viewer.matchAll(/^(?:const|let) \{ ([^}]*) \} =/gm)) for (const n of list.split(',')) own.add(n.trim().split(/\s*:\s*/).pop());
  const clash = [...own].filter((n) => names.has(n)).sort();
  assert.ok(names.size > 100 && own.size > 50, `${names.size} bundle names, ${own.size} viewer names`);
  assert.deepEqual(clash, []);
});

test('the built page code runs every stage, on a warded city and with the extensions on', () => {
  execFileSync(process.execPath, ['build.mjs'], { cwd: new URL('.', root) });
  const html = read('dist/cymatic-city.html');
  const i = html.indexOf('const { DM } = (() =>'), j = html.indexOf('</script>', i);
  assert.ok(i > 0 && j > i, 'bundle found');
  const code = html.slice(i, j).split('\n').filter((l) => !/^\s*(import|export)\b/.test(l)).join('\n');
  const run = new Function(`${code}
    const L = generateCity({ frequency: 300, preset: 'town', magic: { wards: [{ where: { polarity: 1 }, gravity: 0.5, height: 2 }] } });
    const I = buildInfrastructure(L);
    const f = flows(L, I, 8), r = impact(L, I, { kind: 'ward', index: 0 }), y = cityAt(L, { year: 30 });
    const X = generateCity({ frequency: 300, preset: 'town', traffic: { signals: true, parking: true, trips: 'all' }, growth: { valueFeedback: true } }), XI = buildInfrastructure(X), P = people(X, XI);
    X.infra = XI;
    return { levels: cityLevels(X, XI).length, trips: P.allTrips.perDay, grown: simulate(X, { years: 40, keyframes: 2 }).keyframes.length, asked: askCity(cityOf(X), 'What levels does the city have?').answer, wards: L.wards.length, pressure: f.water.minPressure, summary: r.summary, year: y.layout.meta.year };`);
  const out = run();
  assert.equal(out.wards, 1);
  assert.ok(out.levels >= 5 && out.trips > 0 && out.grown === 2); assert.match(out.asked, /levels/);
  assert.ok(out.pressure > 0);
  assert.match(out.summary, /^Ward 1 fails/);
  assert.equal(out.year, 30);
});
