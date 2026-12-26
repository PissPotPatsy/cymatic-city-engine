#!/usr/bin/env node
// Headless command line for the Cymatic City Engine.
//
// Built for agents and scripts as much as people: every command prints a short summary by default
// (headline numbers and only the checks that did not pass), never the geometry. A profile is the identity of a
// city, so pass the profile around and regenerate instead of passing layouts.
//
//   cymatic summary  -f 432                         headline stats + checks that did not pass (the default command)
//   cymatic summary  profile.json --infra --people  add network and commute summaries
//   cymatic checks   '{"frequency":432,"plate":"square"}'
//   cymatic levels   -f 432 [--depth 20]            every level and layer, or what lies at a depth
//   cymatic metrics  -f 432 population metroShare meanCommuteMin
//   cymatic query    -f 432 --q '{"from":"districts","orderBy":[{"field":"residents","dir":"desc"}],"limit":3}'
//   cymatic ask      -f 432 "which districts lose water if tower 1 fails"
//   cymatic generate -f 432 --out city.glb [--infra] [--year 80 --horizon 100]
//                    (.glb .gltf .geojson .city.json .obj .json; GeoJSON needs --origin lat,lon)
//   cymatic generate -f 174 --out oakhaven.forge-place.json    a window of the city for the Forge (cymatic help)
//   cymatic tools                                    the agent tools and their sizes
//
// A profile is a JSON string, a path to a .json file, or shorthand flags (-f/--frequency, --chord 432,540, --shell-chord 648,
// --plate, --preset, --seed, --Q, --terrain, --rivers, --earthworks, --gravity, --material, --fantasy). Flags override the JSON.
// --json prints machine-readable output instead of text. Exit code 1 on error, 2 when a check fails and --strict.
import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateCity, fieldPreview, toJSON, toOBJ, ENGINE_VERSION } from '../src/cymatic-engine.js';
import { cityAt } from '../src/simulation.js';
import { gradedGround } from '../src/earthworks.js';
import { toGLB, toGLTF, toGeoJSON, toCityJSON } from '../src/export.js';
import { cityOf, query, ask, metricsOf, agentTools, METRICS } from '../src/query.js';
import { cityLevels, layersAt } from '../src/levels.js';
import { toOctaveGrid, planRadius, octaveGridFile, toOctaveMod, OCTAVE_GRID_PRESETS } from '../src/adapters/octave.js';
import { toForgePlace, FORGE_HOUSES } from '../src/adapters/forge.js';

const COMMANDS = ['summary', 'checks', 'levels', 'metrics', 'query', 'ask', 'generate', 'export', 'tools', 'help'];
// file formats by extension, longest first (so city.city.json is CityJSON, not plain JSON)
const FORMATS = [['.forge-place.json', 'forge-place'], ['.octave-mod.json', 'octave-mod'], ['.octave-grid.js', 'octave-grid'], ['.city.json', 'cityjson'], ['.geojson', 'geojson'], ['.gltf', 'gltf'], ['.glb', 'glb'], ['.obj', 'obj'], ['.json', 'json']];
export const formatOf = (file) => FORMATS.find(([ext]) => file.toLowerCase().endsWith(ext))?.[1] ?? null;

export function parseArgs(argv, readStdin = () => readFileSync(0, 'utf8')) {
  const out = { command: 'summary', profile: {}, positional: [], flags: {} };
  const args = [...argv];
  if (args.length && COMMANDS.includes(args[0])) out.command = args.shift();
  const num = (v, name) => { const x = Number(v); if (!Number.isFinite(x) || !String(v).trim()) throw new Error(`--${name} needs a number, got "${v}"`); return x; };
  const shorthand = {}, traffic = {}, land = {}; // --signals, --parking and --trips add to the profile's own traffic key, --rivers and --earthworks to its terrain
  while (args.length) {
    const a = args.shift();
    const val = () => { if (!args.length) throw new Error(`${a} needs a value`); return args.shift(); };
    const voices = (name) => val().split(',').map((s) => { const [hz, w] = s.split(':'); return w === undefined ? num(hz, name) : { hz: num(hz, name), weight: num(w, name) }; });
    switch (a) {
      case '-f': case '--frequency': shorthand.frequency = num(val(), 'frequency'); break;
      case '--chord': shorthand.chord = voices('chord'); break;
      case '--shell-chord': shorthand.shellChord = voices('shell-chord'); break;
      case '--plate': shorthand.plate = val(); break;
      case '--preset': shorthand.preset = val(); break;
      case '--seed': shorthand.seed = num(val(), 'seed'); break;
      case '--Q': case '-Q': shorthand.Q = num(val(), 'Q'); break;
      case '--gravity': shorthand.gravity = num(val(), 'gravity'); break;
      case '--material': shorthand.material = val(); break;
      case '--terrain': shorthand.terrain = val(); break;
      case '--rivers': land.rivers = true; break;
      case '--earthworks': land.earthworks = true; break;
      case '--fantasy': shorthand.enforce = false; break;
      case '--depth': out.flags.depth = num(val(), 'depth'); break;
      case '--signals': traffic.signals = true; break;
      case '--parking': traffic.parking = true; break;
      case '--trips': traffic.trips = val(); break;
      case '--value-growth': out.valueGrowth = true; break;
      case '--year': out.flags.year = num(val(), 'year'); break;
      case '--horizon': out.flags.horizon = num(val(), 'horizon'); break;
      case '--format': out.flags.format = val().toLowerCase(); break;
      case '--instanced': out.flags.instanced = true; break;
      case '--paint': out.flags.paint = val(); break;
      case '--no-trees': out.flags.noTrees = true; break;
      case '--origin': { const parts = val().split(','); if (parts.length !== 2) throw new Error('--origin needs "latitude,longitude", for example --origin 45.07,7.69'); out.flags.origin = parts.map((v) => num(v, 'origin')); break; }
      case '--bearing': out.flags.bearing = num(val(), 'bearing'); break;
      case '--grid': out.flags.grid = val(); break;
      case '--window': { const parts = val().split(',').map((v) => num(v, 'window')); if (parts.length !== 4) throw new Error('--window needs x0,x1,y0,y1 in city radii, for example --window -0.48,0.48,-0.4,0.95'); out.flags.window = parts; break; }
      case '--cells': { const parts = val().split(',').map((v) => num(v, 'cells')); if (parts.length !== 2) throw new Error('--cells needs w,h, for example --cells 160,226'); out.flags.cells = parts; break; }
      case '--centre': { const parts = val().split(',').map((v) => num(v, 'centre')); if (parts.length !== 2) throw new Error('--centre needs x,z on the plan in metres, for example --centre -845,42'); out.flags.centre = parts; break; }
      case '--size': { const parts = val().split(',').map((v) => num(v, 'size')); if (parts.length !== 2) throw new Error('--size needs w,d in metres, for example --size 160,160'); out.flags.size = parts; break; }
      case '--scale': out.flags.scale = num(val(), 'scale'); break;
      case '--houses': out.flags.houses = val().split(','); break;
      case '--key': out.flags.key = val(); break;
      case '--name': out.flags.name = val(); break;
      case '--mod-id': out.flags.modId = val(); break;
      case '--city-name': out.flags.cityName = val(); break;
      case '--loose': out.flags.loose = true; break;
      case '--q': out.flags.q = val(); break;
      case '--out': case '-o': out.flags.out = val(); break;
      case '--infra': out.flags.infra = true; break;
      case '--people': out.flags.people = true; break;
      case '--json': out.flags.json = true; break;
      case '--strict': out.flags.strict = true; break;
      case '--all': out.flags.all = true; break;
      case '-h': case '--help': out.command = 'help'; break;
      default:
        if (a !== '-' && a.startsWith('-') && !/^-\d/.test(a)) throw new Error(`Unknown option ${a} (cymatic help)`);
        out.positional.push(a);
    }
  }
  // the first positional is a profile when it looks like one: JSON, a .json file, or - for standard input
  const first = out.positional[0];
  if (first !== undefined && (first === '-' || first.trim().startsWith('{') || /\.json$/i.test(first))) {
    out.positional.shift();
    const text = first === '-' ? readStdin() : first.trim().startsWith('{') ? first : readFileSync(first, 'utf8');
    let p;
    try { p = JSON.parse(text); } catch (e) { throw new Error(`Profile is not valid JSON: ${e.message}`); }
    // a saved profile may wrap the input as { input, engine, theme }
    out.profile = p && typeof p === 'object' && p.input && typeof p.input === 'object' ? { ...p.input } : { ...p };
  }
  Object.assign(out.profile, shorthand);
  if (Object.keys(traffic).length) out.profile.traffic = { ...(out.profile.traffic ?? {}), ...traffic };
  if (out.valueGrowth) out.profile.growth = { ...(out.profile.growth ?? {}), valueFeedback: out.profile.growth?.valueFeedback || true };
  delete out.valueGrowth;
  if (Object.keys(traffic).length && (out.command === 'summary' || out.command === 'checks')) out.flags.people = true; // asked for traffic: show it
  if (Object.keys(land).length) { const t = out.profile.terrain; out.profile.terrain = { ...(typeof t === 'string' ? { mode: t } : t), ...land }; }
  if (out.profile.frequency === undefined && out.profile.chord === undefined) out.profile.frequency = 432;
  return out;
}

const r1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : x);
const fmt = (x) => (typeof x === 'number' ? (Math.abs(x) >= 1000 ? Math.round(x).toLocaleString('en-US') : String(r1(x))) : String(x));
const notPassing = (checks) => checks.filter((c) => c.status !== 'pass' && c.status !== 'info');

export function summarize(city, flags = {}) {
  const L = city.layout, m = L.meta, s = L.stats;
  const out = {
    engine: ENGINE_VERSION,
    input: { ...(m.chord && m.chord.length > 1 ? { chord: m.chord.map((v) => v.hz) } : { frequency: m.frequency, note: m.note }), ...(m.shellChord ? { shellChord: m.shellChord.map((v) => v.hz) } : null) },
    plate: m.plate, preset: m.preset, seed: m.seed, dominant: m.dominant ?? null,
    stats: { buildings: s.buildings, population: s.population, jobs: s.jobs, districts: s.districts, tallestM: s.maxHeight, streetKm: r1(s.roadLengthKm), densityPerHa: r1(s.densityPerHa), greenPct: r1((s.greenShare ?? 0) * 100) },
    checks: { total: L.checks.length, notPassing: (flags.all ? L.checks : notPassing(L.checks)).map(({ id, status, value }) => ({ id, status, value })) },
  };
  // the land: absent without rivers and earthworks
  const T = s.terrain ?? {};
  if (T.rivers) out.rivers = { rivers: T.rivers.rivers, lakes: T.rivers.lakes, riverKm: r1(T.rivers.riverKm), bridges: T.rivers.crossings };
  if (T.earthworks) out.earthworks = { cutM3: Math.round(T.earthworks.cutM3), fillM3: Math.round(T.earthworks.fillM3), wallKm: r1(T.earthworks.wallKm), rampKm: r1(T.earthworks.rampKm) };
  // wards: what the city holds only by magic (absent when no ward resolves)
  if (s.wards) out.wards = { count: s.wards.count, buildings: s.wards.buildings, residents: s.wards.residents, dependent: s.wards.dependent, dependentResidents: s.wards.dependentResidents };
  if (L.gates) out.gates = L.gates.length; // a megastructure with a shell chord
  if (flags.infra || flags.people) {
    const I = city.infra.stats;
    out.infra = { liftStations: I.liftStations, substations: I.substations, metroStations: I.stations, waterTanks: I.towers, excavationMm3: r1(I.excavationM3 / 1e6) };
    const ic = city.infra.checks ?? [];
    out.infra.checks = { total: ic.length, notPassing: (flags.all ? ic : notPassing(ic)).map(({ id, status, value }) => ({ id, status, value })) };
  }
  if (flags.people) {
    const P = city.people.stats;
    out.people = { meanCommuteMin: r1(P.meanTripMin), modeShare: Object.fromEntries(Object.entries(P.modeShare ?? {}).map(([k, v]) => [k, Math.round(v * 1000) / 1000])), congestedKm: r1(P.congestedKm) };
    if (P.trips) out.people.trips = { perDay: Math.round(P.trips.perDay), meanMin: r1(P.trips.meanMin), carShare: Math.round(P.trips.modeShare.car * 1000) / 1000, peakHour: P.trips.peakHour };
    if (P.signals) out.people.signals = { count: P.signals.count, meanDelaySec: r1(P.signals.meanDelaySec), worstDelaySec: r1(P.signals.worstDelaySec) };
    if (P.parking) out.people.parking = { spaces: P.parking.spaces, fullPct: r1(100 * P.parking.occupancy), searchMin: r1(P.parking.meanSearchMin), cellsOver: P.parking.overCells };
    if (L.meta.traffic) { const pc = city.people.checks; out.people.checks = { total: pc.length, notPassing: (flags.all ? pc : notPassing(pc)).map(({ id, status, value }) => ({ id, status, value })) }; }
  }
  return out;
}

function summaryText(S) {
  const lines = [];
  const what = S.input.chord ? `chord ${S.input.chord.join(' + ')} Hz` : `${S.input.frequency} Hz (${S.input.note})`, shell = S.input.shellChord ? ` · shell ${S.input.shellChord.join(' + ')} Hz, ${S.gates} gates` : '';
  lines.push(`${what}${shell} · ${S.plate} · ${S.preset} · seed ${S.seed} · engine ${S.engine}`);
  lines.push(Object.entries(S.stats).map(([k, v]) => `${k} ${fmt(v)}`).join(' · '));
  const checkLine = (label, c) => {
    if (!c.notPassing.length) return `${label}: all ${c.total} pass`;
    return `${label}: ${c.notPassing.length}/${c.total} not passing\n` + c.notPassing.map((x) => `  ${x.status.padEnd(4)} ${x.id} = ${x.value}`).join('\n');
  };
  if (S.wards) lines.push(`wards ${S.wards.count} · buildings ${fmt(S.wards.buildings)} · residents ${fmt(S.wards.residents)} · dependent ${fmt(S.wards.dependent)} (${fmt(S.wards.dependentResidents)} residents)`);
  for (const k of ['rivers', 'earthworks']) if (S[k]) lines.push(`${k === 'rivers' ? 'water' : k} ${Object.entries(S[k]).map(([n, v]) => `${n} ${fmt(v)}`).join(' · ')}`);
  lines.push(checkLine('checks', S.checks));
  if (S.infra) {
    const { checks, ...rest } = S.infra;
    lines.push('infra ' + Object.entries(rest).map(([k, v]) => `${k} ${fmt(v)}`).join(' · '));
    lines.push(checkLine('infra checks', checks));
  }
  if (S.people) lines.push(`people meanCommuteMin ${fmt(S.people.meanCommuteMin)} · congestedKm ${fmt(S.people.congestedKm)} · modes ${Object.entries(S.people.modeShare).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(' ')}`);
  for (const k of ['trips', 'signals', 'parking']) if (S.people?.[k]) lines.push(`${k} ` + Object.entries(S.people[k]).map(([n, v]) => `${n} ${fmt(v)}`).join(' · '));
  if (S.people?.checks) lines.push(checkLine('people checks', S.people.checks));
  return lines.join('\n');
}

const HELP = `cymatic <command> [profile] [options]   (Cymatic City Engine ${ENGINE_VERSION})

commands
  summary   headline stats and checks that did not pass (default)   --infra --people --all
  checks    every check with its value and basis   --infra adds the networks' checks
  levels    every level and layer from the skyline to the deeps, with its band of heights and its count
            --depth D: what lies D metres under the street
  metrics   named metrics: ${Object.keys(METRICS).join(', ')}
  query     structured query: --q '<json>'   (see src/query.js FIELDS)
  ask       plain-English question (template parser)   --loose reads synonyms and other word orders of the same questions
  generate  --out file.glb | .gltf | .geojson | .city.json | .obj | .json | .octave-grid.js | .octave-mod.json
            | .forge-place.json
            (export is the same command)
            --infra adds the networks; --format names the format when the extension does not
            glTF: --paint zone|era, --instanced (EXT_mesh_gpu_instancing), --no-trees
            GeoJSON: --origin lat,lon (required), --bearing degrees clockwise from north
            Octave grid (Echoes of the Shattered Octave): --grid tiers92|wall100, or --window x0,x1,y0,y1 --cells w,h;
              --key (six characters), --name CONSTANT
            Octave mod: --mod-id id --city-name "Name"; the profile turns on magic.underworld
            Forge place (a window of the city as data for the Forge's places/; no mesh): --name id, --city-name "Name",
              --size w,d (metres, 40 to 200 each; default 160,160), --centre x,z (on the plan, in metres; default the
              best of the 16 most built-up windows on a street: most houses, a lit crossing counting as three), --scale
              (metres of the place per metre of the city, 0.35 to 1; default 1; a town's plots want 0.5 or more),
              --houses name,… (default all: ${FORGE_HOUSES.join(', ')})
  tools     agent tool names, descriptions and schema sizes

time        --year Y [--horizon H] works with every city command: the city as it stood Y years into a growth
            that completes the plan at H years (--horizon, else the profile's horizon, else 100)

            a profile that carries "year" (saved from the page while a year of growth was shown) is built at that year
streams     a profile of - is read from standard input; --out - with --format writes the file to standard output
            (the one-line report then goes to standard error)

profile     JSON string or file.json, or -f/--frequency, --chord 432,540[:w] (one to six voices), --plate circle|square|sphere,
            --shell-chord 648[:w],… (a megastructure's outer shell follows its own chord),
            --preset town|city|megastructure|alien, --seed, --Q, --gravity, --material, --terrain flat|relief|valleys, --fantasy
land        --rivers (rain gathers into rivers and lakes), --earthworks (streets graded, retaining walls); both need --terrain
traffic     --signals (signals, turns), --parking (spaces by zone, search time), --trips all (school, shopping, leisure
            and other beside the commute); summary and checks then show the people stage too
growth      --value-growth: with --year, land value shares the densification order with the wave
output      text by default; --json for machine-readable; --strict exits 2 when any check fails (with --infra, the networks' too)`;

// flags that only mean something to `generate`, and the formats each applies to
const EXPORT_FLAGS = { out: ['--out', null], format: ['--format', null], grid: ['--grid', ['octave-grid']], window: ['--window', ['octave-grid']], cells: ['--cells', ['octave-grid']], key: ['--key', ['octave-grid']], name: ['--name', ['octave-grid', 'forge-place']], centre: ['--centre', ['forge-place']], size: ['--size', ['forge-place']], scale: ['--scale', ['forge-place']], houses: ['--houses', ['forge-place']], modId: ['--mod-id', ['octave-mod']], cityName: ['--city-name', ['octave-mod', 'forge-place']], origin: ['--origin', ['geojson']], bearing: ['--bearing', ['geojson']], paint: ['--paint', ['glb', 'gltf']], instanced: ['--instanced', ['glb', 'gltf']], noTrees: ['--no-trees', ['glb', 'gltf']] };
const FORMAT_NAMES = { 'forge-place': 'a Forge place', 'octave-grid': 'an Octave grid', 'octave-mod': 'an Octave mod', glb: 'glTF', gltf: 'glTF', geojson: 'GeoJSON', cityjson: 'CityJSON', obj: 'OBJ', json: 'JSON' };

// io.log prints a line; io.write puts file bytes on standard output (--out -); io.note reports beside them;
// io.stdin reads a profile given as -
export function run(argv, io = {}) {
  const log = io.log ?? ((s) => process.stdout.write(s + '\n')), note = io.note ?? ((s) => process.stderr.write(s + '\n'));
  const a = parseArgs(argv, io.stdin), json = !!a.flags.json;
  const print = (obj, text, to = log) => to(json ? JSON.stringify(obj) : text ?? JSON.stringify(obj, null, 2));
  const exporting = a.command === 'generate' || a.command === 'export';
  if (!exporting) for (const [key, [flag]] of Object.entries(EXPORT_FLAGS)) if (a.flags[key] !== undefined) throw new Error(`${flag} belongs to generate; ${a.command} does not write a file`);
  switch (a.command) {
    case 'help': log(HELP); return 0;
    case 'tools': {
      const tools = agentTools().map(({ name, description, input_schema }) => ({ name, description, schemaBytes: JSON.stringify(input_schema).length }));
      print(tools, tools.map((t) => `${t.name} (${t.schemaBytes} B schema)\n  ${t.description.slice(0, 160)}${t.description.length > 160 ? '…' : ''}`).join('\n'));
      return 0;
    }
  }
  if (a.flags.loose && a.command !== 'ask') throw new Error(`--loose belongs to ask, not ${a.command}`);
  if (a.positional.length && a.command !== 'ask' && a.command !== 'metrics') throw new Error(`Unexpected argument "${a.positional[0]}" (cymatic help)`);
  // The year: --year, else the profile's own (a year of growth saved from the page names itself). The horizon the
  // same way, else 100.
  const year = a.flags.year ?? a.profile.year, horizon = a.flags.horizon ?? a.profile.horizon ?? 100;
  if (year !== undefined && typeof year !== 'number') throw new Error(`The profile's year must be a number (got ${JSON.stringify(year)})`);
  if (year === undefined && a.flags.horizon !== undefined) throw new Error('--horizon sets the growth a --year is measured in; give --year too');
  if (year !== undefined && typeof horizon !== 'number') throw new Error(`The profile's horizon must be a number of years (got ${JSON.stringify(horizon)})`);
  let wholeRadius = null, when = null;
  const build = () => {
    const { year: _y, horizon: _h, ...planProfile } = a.profile; // the year is applied below, where the flag can win
    const plan = cityOf(generateCity(planProfile));
    if (year === undefined) return plan;
    const frame = cityAt(plan.layout, { year, horizon });
    when = { year: frame.year, horizon };
    wholeRadius = planRadius(plan.layout);
    return cityOf(frame.layout); // a frame is a complete city with its networks
  };
  if (a.command === 'metrics') {
    const names = a.positional.length ? a.positional : ['population', 'jobs', 'failingChecks'];
    const r = metricsOf(a.profile, names, year === undefined ? {} : { city: build() }); // without a year, only the stages the metrics need are built
    print(r, Object.entries(r).map(([k, v]) => `${k} ${fmt(v)}`).join('\n'));
    return 0;
  }
  const city = build();
  const withInfra = !!(a.flags.infra || a.flags.people), withTraffic = !!(a.flags.people && city.layout.meta.traffic);
  // --strict judges every check the command looked at: the plan's, and the networks' when they were asked for
  const failing = () => [...city.layout.checks, ...(withInfra ? city.infra.checks ?? [] : []), ...(withTraffic ? city.people.checks : [])].some((c) => c.status === 'fail');
  switch (a.command) {
    case 'summary': {
      const S = summarize(city, a.flags);
      if (when) Object.assign(S, when);
      print(S, summaryText(S) + (when ? `\nyear ${when.year} of ${when.horizon}` : ''));
      break;
    }
    case 'checks': {
      const rows = [...city.layout.checks, ...(withInfra ? city.infra.checks ?? [] : []), ...(withTraffic ? city.people.checks : [])].map(({ id, label, value, status, basis }) => ({ id, status, value, label, basis }));
      print(rows, rows.map((c) => `${c.status.padEnd(4)} ${c.id} = ${c.value}  (${c.basis})`).join('\n'));
      break;
    }
    case 'levels': {
      const lv = cityLevels(city.layout, city.infra), d = a.flags.depth;
      if (d !== undefined) { const hit = layersAt(lv, d); print(hit, hit.length ? hit.map((x) => `${x.label} (${x.level})`).join('\n') : `nothing at ${d} m`); break; }
      const m = (x) => `${x > 0 ? '+' : ''}${fmt(x)}`;
      print(lv, lv.map((l) => `${l.label}  ${m(l.top)} to ${m(l.bottom)} m\n${l.layers.map((x) => `  ${x.label.padEnd(22)} ${String(x.count).padStart(7)}  ${m(x.top)} to ${m(x.bottom)} m`).join('\n')}`).join('\n'));
      break;
    }
    case 'query': {
      if (!a.flags.q) throw new Error('query needs --q \'{"from": "...", ...}\'');
      let q; try { q = JSON.parse(a.flags.q); } catch (e) { throw new Error(`--q is not valid JSON: ${e.message}`); }
      const r = query(city, q);
      const out = { count: r.count, total: r.total, rows: r.rows.slice(0, 200), failure: r.failure ?? null };
      print(out, `${r.count} of ${r.total} match; showing ${out.rows.length}\n` + out.rows.map((row) => JSON.stringify(row)).join('\n'));
      break;
    }
    case 'ask': {
      const question = a.positional.join(' ');
      if (!question) throw new Error('ask needs a question');
      const r = ask(city, question, { paraphrase: !!a.flags.loose });
      const out = { answer: r.answer, ...(r.readAs ? { readAs: r.readAs } : null), understood: r.understood, rows: (r.rows ?? []).slice(0, 50) };
      print(out, `${r.answer}${r.readAs ? `\n(read as "${r.readAs}")` : ''}\n(understood as ${JSON.stringify(r.understood)})`);
      break;
    }
    case 'generate': case 'export': {
      const file = a.flags.out;
      if (!file) throw new Error(`${a.command} needs --out <file> (.glb .gltf .geojson .city.json .obj .json), or --out - with --format for standard output`);
      const toStdout = file === '-';
      // the extension names the format; anything else is refused rather than written as JSON under another name
      const format = a.flags.format ?? (toStdout ? null : formatOf(file));
      if (!FORMATS.some(([, f]) => f === format)) throw new Error(a.flags.format ? `--format must be one of ${FORMATS.map(([, f]) => f).join(', ')} (got "${a.flags.format}")` : toStdout ? `--out - writes to standard output and needs --format (${FORMATS.map(([, f]) => f).join(', ')})` : `"${file}" has no format this command writes (${FORMATS.map(([ext]) => ext).join(' ')}); name one with --format`);
      if (toStdout && format === 'gltf') throw new Error('glTF as .gltf is two files (the document and its .bin), so it cannot go to standard output; use --format glb');
      // a flag that would change nothing in this format is a mistake worth hearing about
      for (const [key, [flag, formats]] of Object.entries(EXPORT_FLAGS)) if (formats && a.flags[key] !== undefined && !formats.includes(format)) throw new Error(`${flag} applies to ${[...new Set(formats.map((f) => FORMAT_NAMES[f]))].join(' and ')} only; this file is ${FORMAT_NAMES[format]}`);
      if (a.flags.infra) void city.infra; // attaches layout.infra and its OBJ writer
      // --infra decides whether the networks are written, for a year of growth as for the plan
      let layout = city.layout;
      if (!a.flags.infra && (layout.infra || layout.infraToOBJ)) { const { infra: _i, infraToOBJ: _o, ...rest } = layout; layout = rest; }
      const common = { infra: !!a.flags.infra };
      const written = [];
      const write = (name, body) => {
        if (toStdout) (io.write ?? ((b) => process.stdout.write(b)))(typeof body === 'string' ? body : Buffer.from(body.buffer, body.byteOffset, body.byteLength));
        else writeFileSync(name, body);
        written.push({ file: toStdout ? '(standard output)' : name, bytes: typeof body === 'string' ? Buffer.byteLength(body) : body.length });
      };
      let laid = null; // what a Forge place holds: only a window of the city
      if (format === 'forge-place') {
        for (const [key, flag] of [['infra', '--infra'], ['people', '--people']]) if (a.flags[key]) throw new Error(`a Forge place is what stands on the ground: ${flag} has nothing to add to it`);
        const { place, stats } = toForgePlace(city.layout, { name: a.flags.name, cityName: a.flags.cityName, centre: a.flags.centre, size: a.flags.size, scale: a.flags.scale, houses: a.flags.houses });
        write(file, JSON.stringify(place, null, 1) + '\n'); laid = stats;
      } else if (format === 'octave-grid') {
        if (!a.flags.grid && !a.flags.window) throw new Error(`an Octave grid needs --grid ${Object.keys(OCTAVE_GRID_PRESETS).join('|')} or --window x0,x1,y0,y1 with --cells w,h`);
        if (a.flags.window && !a.flags.cells) throw new Error('--window needs --cells w,h');
        const g = toOctaveGrid(city.layout, { ...(a.flags.grid ? { preset: a.flags.grid } : {}), ...(a.flags.window ? { window: a.flags.window, w: a.flags.cells[0], h: a.flags.cells[1] } : {}), ...(a.flags.key ? { key: a.flags.key } : {}), ...(when ? { radius: wholeRadius } : {}) });
        write(file, octaveGridFile(g, { name: a.flags.name ?? 'CYMATIC_GRID', note: `${city.layout.meta.frequency} Hz, engine ${city.layout.meta.engine}${when ? `, year ${when.year} of ${when.horizon}` : ''}.` }));
      } else if (format === 'octave-mod') {
        if (!a.flags.modId) throw new Error('an Octave mod needs --mod-id (3-24 characters: a-z, 0-9, _), and --city-name for its titles');
        if (!city.layout.meta.magic?.underworld && !a.profile.magic?.underworld) throw new Error('an Octave mod is the city\'s catacombs and deeps: the profile needs "magic": { "underworld": { "catacombs": true, "deeps": true } }');
        write(file, JSON.stringify(toOctaveMod(city, { id: a.flags.modId, cityName: a.flags.cityName }).mod, null, 2) + '\n');
      } else if (format === 'json') write(file, toJSON(layout));
      else if (format === 'obj') write(file, toOBJ(layout));
      else if (format === 'geojson') {
        if (!a.flags.origin) throw new Error('GeoJSON places the city on the Earth: give --origin latitude,longitude (and --bearing if plan-north is not north)');
        write(file, toGeoJSON(layout, { ...common, origin: a.flags.origin, bearing: a.flags.bearing ?? 0 }));
      } else if (format === 'cityjson') write(file, toCityJSON(layout));
      else {
        // the ground under a terrain city comes from the same field the city was built on
        let elevation;
        if (layout.meta.plate !== 'sphere' && (layout.meta.terrain?.mode ?? 'flat') !== 'flat') { const F = fieldPreview(a.profile); elevation = gradedGround(layout, (x, z) => F.terrain.z(...F.toNorm([x, 0, z]))); }
        const opts = { ...common, paint: a.flags.paint ?? 'zone', instanced: !!a.flags.instanced, trees: !a.flags.noTrees, elevation };
        if (format === 'glb') write(file, toGLB(layout, opts));
        else {
          const binFile = file.replace(/\.[^./\\]*$/, '') + '.bin';
          const { json, bin } = toGLTF(layout, { ...opts, binName: basename(binFile) });
          write(file, json); if (bin.length) write(binFile, bin);
        }
      }
      const out = { wrote: written[0].file, bytes: written[0].bytes, format, buildings: layout.buildings.length };
      if (written[1]) out.also = written[1];
      if (when) Object.assign(out, when);
      if (laid) out.place = laid;
      if (laid && !laid.houses) out.note = laid.plots.tooSmall ? `no house fits: at this scale all ${laid.plots.tooSmall} whole plots of the window are smaller than the Forge's houses; give a larger --scale` : 'no house stands: no plot is whole in this window';
      if (a.flags.instanced && (format === 'glb' || format === 'gltf')) out.note = 'instanced: per-building extras are not written, and importers without EXT_mesh_gpu_instancing show one unit mesh per group';
      // when the file itself is on standard output, the report goes beside it, not into it
      print(out, `wrote ${out.wrote} (${fmt(out.bytes)} bytes${written[1] ? ` + ${written[1].file}, ${fmt(written[1].bytes)} bytes` : ''}) · ${format} · ${laid ? `${laid.houses} houses on ${laid.plots.built} of ${laid.plots.inWindow} plots, ${laid.streets.laidM} m of street, round ${laid.window.centre.join(', ')} on the plan` : `${fmt(out.buildings)} buildings`}${when ? ` · year ${when.year} of ${when.horizon}` : ''}${out.note ? ` · ${out.note}` : ''}`, toStdout ? note : log);
      break;
    }
  }
  return a.flags.strict && failing() ? 2 : 0;
}

// Run only when this file is the program (not when a test imports it). Comparing real paths as file URLs holds
// through npm's bin links, any link name, and Windows paths.
export function isMain(metaUrl, argv1 = process.argv[1]) {
  try { return !!argv1 && metaUrl === pathToFileURL(realpathSync(argv1)).href; } catch { return false; }
}

if (isMain(import.meta.url)) {
  try { process.exitCode = run(process.argv.slice(2)); }
  catch (e) { process.stderr.write(`cymatic: ${e.message}\n`); process.exitCode = 1; }
}
