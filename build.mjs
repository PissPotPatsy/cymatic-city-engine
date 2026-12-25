// Inlines the engine into the viewer: once as text (for the Web Worker) and once as module code.
//
// Every module of src/ (adapters aside: they serve other games, not the page) goes in, in the order its imports ask
// for, each in its own scope so that helpers of the same name do not meet. What a module hands out is what the other
// modules import from it plus what the page itself uses (PAGE below), so a new module needs no change here unless the
// page calls it directly. The engine alone stays at the top level.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
const src = (name) => readFileSync(new URL(`./src/${name}`, import.meta.url), 'utf8');

// names the page (src/viewer.html) or its worker uses directly, by module
const PAGE = {
  'detmath.js': ['DM'],
  'ley.js': ['LEY'],
  'layers.js': ['LAYER_RULES', 'foundationDepth'],
  'infrastructure.js': ['buildInfrastructure', 'infraToOBJ', 'underground', 'TRANSIT', 'POWER', 'WATER', 'SEWER'],
  'simulation.js': ['simulate', 'cityAt', 'buildCity', 'addYear', 'flows', 'impact', 'resilience', 'PEAK_HOUR'],
  'people.js': ['people', 'TRAFFIC', 'LAND'],
  'voices.js': ['eraVoices'],
  'hydrology.js': ['riverRibbon', 'ringTriangles'],
  'earthworks.js': ['gradedGround', 'wallMesh'],
  'levels.js': ['LEVELS', 'cityLevels', 'layersAt', 'heightLayer', 'HEIGHT_CLASSES'],
  'query.js': ['cityOf', 'query', 'ask', 'suggest', 'search', 'metricsOf', 'satisfies', 'METRICS', 'COLLECTIONS', 'QUERY_OPS', 'ASK_EXAMPLES'],
  'export.js': ['toGLB', 'toGLTF', 'toGeoJSON', 'toCityJSON', 'geoProjector', 'EXPORT_COLORS'],
};
// the page has its own ask() (the worker messenger), so the English front end is askCity there
const RENAME = { 'query.js': { ask: 'askCity' } };
const TOP = 'cymatic-engine.js'; // not scoped: the page uses many of its names

const IMPORT = /^import \{([^}]*)\} from '\.\/([\w-]+\.js)';.*$/gm;
const modules = new Map();
for (const name of readdirSync(new URL('./src/', import.meta.url)).filter((n) => n.endsWith('.js')).sort()) {
  const text = src(name);
  if (/<\/script/i.test(text)) throw new Error(`src/${name} must not contain a closing script tag`);
  const imports = [...text.matchAll(IMPORT)].map(([, names, from]) => ({ from, names: names.split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [a, b] = x.split(/\s+as\s+/); return [a, b ?? a]; }) }));
  const seen = (text.match(/^import /gm) ?? []).length;
  if (seen !== imports.length) throw new Error(`src/${name} has an import this build cannot read (one line each, named, from './…')`);
  modules.set(name, { name, imports, out: new Set(PAGE[name] ?? []), code: text.replace(/^import .*$/gm, '').replace(/^export \{.*\};?$/gm, '').replace(/^export /gm, '') });
}
for (const m of modules.values()) for (const { from, names } of m.imports) {
  if (!modules.has(from)) throw new Error(`src/${m.name} imports from ./${from}, which is not there`);
  for (const [name] of names) modules.get(from).out.add(name);
}
// imports before importers
const order = [], state = new Map();
const visit = (name, path = []) => {
  if (state.get(name) === 'done') return;
  if (state.get(name) === 'open') throw new Error(`The modules of src/ import each other in a circle: ${[...path, name].join(' → ')}`);
  state.set(name, 'open'); for (const { from } of modules.get(name).imports) visit(from, [...path, name]);
  state.set(name, 'done'); order.push(name);
};
for (const name of modules.keys()) visit(name);

const scoped = ({ name, imports, out, code }) => {
  const alias = imports.flatMap((i) => i.names).filter(([a, b]) => a !== b).map(([a, b]) => `const ${b} = ${a};`).join(' ');
  const names = [...out].sort();
  const bind = names.map((n) => (RENAME[name]?.[n] ? `${n}: ${RENAME[name][n]}` : n)).join(', ');
  return `const { ${bind} } = (() => {\n${alias}\n${code}\nreturn { ${names.join(', ')} };\n})();\n`;
};
const bundle = order.map((n) => (n === TOP ? modules.get(n).code : scoped(modules.get(n)))).join('\n');

const out = src('viewer.html')
  .replace('@@ENGINE_TEXT@@', () => bundle)
  .replace('/*@@ENGINE@@*/', () => bundle);
mkdirSync(new URL('./dist/', import.meta.url), { recursive: true });
// artifact page (the host adds doctype, charset and viewport) and a standalone copy that opens anywhere
writeFileSync(new URL('./dist/cymatic-city.html', import.meta.url), out);
const standalone = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body style="margin:0">${out}</body></html>`;
writeFileSync(new URL('./dist/cymatic-city-standalone.html', import.meta.url), standalone);
console.log(`dist/cymatic-city.html ${(out.length / 1024).toFixed(1)} KB (+ standalone copy), ${order.length} modules: ${order.map((n) => n.replace('.js', '')).join(' ')}`);
