// Looser English round the query templates (Phase 9i). paraphrase(text) reads a question as a bag of known words, in
// any order, and answers with the plain question it amounts to. It is a dictionary and a list of frames, not a
// language model, and it is built to refuse: a question is read only when every word of it is known, every word has a
// place in one frame, and no second frame fits. Anything else comes back unread, with the closest plain questions.
// Pure text to plain data; src/query.js answers the plain question.
import { DM } from './detmath.js';
void DM; // no mathematics here; every stage the page inlines carries this import (test/detmath.test.mjs)

// ---------------------------------------------------------------- words
const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
const ORDINALS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12 };
// plurals and verb endings; the words that only look like one stay as they are
const WHOLE = new Set(['is', 'was', 'does', 'has', 'this', 'its', 'less', 'gas', 'loss', 'us', 'works', 'deeps', 'please', 'across']);
const IRREGULAR = { goes: 'go', going: 'go', went: 'go', gone: 'go', stories: 'story', nexuses: 'nexus', nexi: 'nexus', nexus: 'nexus', people: 'people', fails: 'fail', failed: 'fail', failing: 'fail', broke: 'break', broken: 'break', lost: 'lose', losing: 'lose', living: 'live', lived: 'live', fed: 'feed', closed: 'close', closes: 'close', fell: 'fall', collapsed: 'collapse', supplied: 'supply', served: 'serve', powered: 'power', came: 'come', happened: 'happen', exceeding: 'exceed', facilities: 'facility', cities: 'city', galleries: 'gallery', supplies: 'supply', factories: 'factory' };
const stem = (w) => IRREGULAR[w] ?? (WHOLE.has(w) || w.length < 4 || !w.endsWith('s') || w.endsWith('ss') ? w : w.slice(0, -1));

// Words that carry nothing here. A word that could change the answer is not among them: it is unknown, and refuses.
const FILLER = 'a an the this that these those there here it its they them we you i our my your me us please can could would will should shall may might do does did is are was were be been being has have had get got to of in at on for from by with within which what whats who whose show tell give find name list see me stand run their any whole city town plan altogether all exactly currently right hello';
// Exceptions to "nothing": these look harmless and are not ("hello" alone names no question; "exactly" is a comparison).
const NOT_FILLER = new Set(['exactly', 'hello', 'any', 'all']);

// phrase → the concepts it may stand for (several: it is ambiguous until a frame settles it). '+' adds a concept.
const WORDS = {
  // things
  BUILDING: ['building'], DISTRICT: ['district', 'neighbourhood', 'neighborhood', 'quarter'], STREET: ['street', 'road'], ZONEWORD: ['zone'],
  TANK: ['tank', 'water tank', 'water tower', 'cistern', 'reservoir'], 'TANK|BUILDING': ['tower'],
  LIFT: ['lift station', 'pumping station', 'pump station', 'sewage lift station', 'sewage pumping station', 'sewer lift station', 'sewer pumping station'],
  SUBSTATION: ['substation', 'sub station', 'electrical substation', 'electric substation', 'power substation', 'electricity substation'],
  METRO: ['metro station', 'subway station', 'metro stop', 'subway stop', 'underground station', 'transit station'],
  'METRO|LIFT|POWERPLANT': ['station'],
  TREATMENT: ['sewage treatment plant', 'sewage plant', 'sewage works', 'sewer treatment plant', 'wastewater treatment plant', 'wastewater plant', 'sewage treatment works'],
  'TREATMENT|WATERPLANT2': ['treatment plant', 'treatment works'], // the sewage plant, unless the question is about water
  WATERPLANT: ['water treatment plant', 'water plant', 'water works', 'waterworks', 'water treatment works'],
  POWERPLANT: ['power plant', 'power station', 'generating station', 'electricity plant'],
  'TREATMENT|WATERPLANT|POWERPLANT': ['plant'],
  SEWERPIPE: ['sewer pipe', 'sewage pipe'], WATERMAIN: ['water main', 'water pipe'], 'SEWERPIPE|WATERMAIN': ['pipe'],
  FEEDER: ['feeder', 'power feeder', 'feeder cable', 'power cable'], TRANSMISSION: ['transmission line', 'power line'], METROTUNNEL: ['metro tunnel', 'subway tunnel', 'metro line', 'subway line'],
  WARD: ['ward'], NEXUS: ['nexus', 'ley nexus'], LEYLINE: ['ley line', 'leyline'],
  CATACOMB: ['catacomb'], GALLERY: ['gallery', 'catacomb gallery'], DEEPS: ['deeps', 'deep road'], SHAFT: ['shaft'],
  // people and services
  RESIDENTS: ['people', 'resident', 'inhabitant', 'citizen', 'person', 'populated', 'populous'], 'RESIDENTS+COUNT': ['population', 'number of people', 'number of resident', 'number of inhabitant'],
  JOBS: ['job', 'worker'], WORK: ['work', 'employ', 'working', 'employed'], LIVE: ['live', 'home', 'reside'],
  WATER: ['water', 'water supply', 'water service'], POWER: ['power', 'electricity', 'power supply', 'electricity supply', 'power service'],
  SEWER: ['sewer', 'sewage', 'sewerage', 'wastewater', 'sewer service', 'sewage service'], TRANSIT: ['metro', 'transit', 'subway', 'metro service', 'transit service', 'subway service'], SERVICE: ['service', 'connection'],
  // what happens
  LOSE: ['lose', 'without', 'go without', 'cut off', 'cut off from', 'run out of', 'deprived of'], 'LOSE+WATER': ['run dry', 'go dry'], 'LOSE+POWER': ['go dark', 'black out', 'blacked out'],
  FAIL: ['fail', 'failure', 'failure of', 'break', 'break down', 'go down', 'go offline', 'shut down', 'close', 'go out', 'goe out', 'stop working', 'breakdown', 'breakdown of', 'is down', 'is offline', 'is closed', 'is lost'],
  FALL: ['fall', 'fall down', 'collapse', 'come down', 'happen', 'topple'], IF: ['if', 'when', 'whenever', 'once', 'after', 'in case', 'in the event of'],
  FEED: ['feed', 'supply', 'serve', 'get power from', 'get its power from', 'draw power from', 'draw its power from', 'powered by'],
  // measures
  COUNT: ['how many', 'number of', 'the number of', 'total number of', 'count', 'count of', 'count up', 'how many are there', 'how many there are'],
  TALLEST: ['tallest'], 'TALLEST|MOST': ['highest'], SHORTEST: ['shortest'], 'SHORTEST|FEWEST': ['lowest'],
  'LARGEST|MOST': ['largest', 'biggest', 'greatest'], 'SMALLEST|FEWEST': ['smallest'],
  MOST: ['most', 'largest number of', 'highest number of', 'greatest number of', 'biggest number of'], FEWEST: ['fewest', 'least', 'smallest number of', 'lowest number of'],
  OVER: ['over', 'above', 'more than', 'greater than', 'taller than', 'higher than', 'exceed'], UNDER: ['under', 'below', 'less than', 'fewer than', 'shorter than', 'lower than'],
  ATLEAST: ['at least', 'no less than', 'not less than', 'no fewer than', 'not fewer than', 'or more', 'or taller', 'or higher'], ATMOST: ['at most', 'no more than', 'not more than', 'up to', 'no taller than', 'no higher than', 'or less', 'or fewer', 'or shorter', 'or lower'],
  FLOORS: ['floor', 'storey', 'story'], METRES: ['m', 'metre', 'meter'], TALL: ['tall', 'high', 'how tall', 'how high', 'height of', 'in height'],
  BUSIEST: ['busiest', 'most traffic', 'heaviest traffic', 'most car', 'busy most'], CONGESTED: ['most congested', 'most crowded', 'most jammed', 'most clogged', 'worst congestion', 'most congestion'],
  LOADED: ['most loaded', 'most heavily loaded', 'heaviest loaded'],
  HOWDEEP: ['how deep', 'how long', 'how extensive', 'how big', 'how far down', 'depth', 'depth of', 'extent of', 'length of'], GO: ['go'],
  // a new station
  // ("was built", "are placed" ask about the stations there are, so only the bare verb and "be built" count)
  WHERE: ['where'], BEST: ['best place', 'best site', 'best location', 'best spot'], NEW: ['new', 'another', 'extra', 'additional', 'next'], BUILD: ['build', 'put', 'place', 'add', 'locate', 'be built', 'be put', 'be placed', 'be added', 'be located'],
  PAYOFF: ['pay off', 'help most', 'help the most', 'do the most good'],
  CORE: ['core'], MIXED: ['mixed'], RESIDENTIAL: ['residential'], GREEN: ['green'],
};
const LEXICON = new Map();
let LONGEST = 1;
for (const [key, phrases] of Object.entries(WORDS)) for (const ph of phrases) {
  const words = ph.split(' ').map(stem); LONGEST = Math.max(LONGEST, words.length);
  const k = words.join(' ');
  if (LEXICON.has(k)) throw new Error(`paraphrase: "${ph}" is listed twice`); // two meanings go in one entry, as 'A|B'
  LEXICON.set(k, key.split('|').map((x) => x.split('+')));
}
const EMPTY = new Set(FILLER.split(' ').filter((w) => !NOT_FILLER.has(w)).map(stem));

// ---------------------------------------------------------------- reading the words
// Text → items: { sense: [[concept, …], …], n? } for a phrase (n is the number that names it), { qty, unit } for a
// height, or an unread word.
const NAMED = new Set(['DISTRICT', 'WARD', 'TANK', 'LIFT', 'SUBSTATION', 'METRO', 'TREATMENT', 'WATERPLANT', 'WATERPLANT2', 'POWERPLANT', 'SEWERPIPE', 'WATERMAIN', 'FEEDER', 'TRANSMISSION', 'METROTUNNEL', 'NEXUS', 'LEYLINE']);
function words(text) {
  return String(text ?? '').toLowerCase().replace(/[’`]/g, "'").replace(/\bwhat's\b/g, 'what is').replace(/\bwhere's\b/g, 'where is').replace(/\bwhich's\b/g, 'which is')
    .replace(/(\d+)'s\b/g, '$1').replace(/n't\b/g, ' not').replace(/'s\b/g, '')
    .replace(/(\d),(\d{3})\b/g, '$1$2').replace(/(?:\b(?:number|no|nr)\b\.?|#)\s*(?=\d|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b(?! (?:more|less|fewer)))/g, ' ')
    .replace(/(\d)\s*(m|metres?|meters?|floors?|storeys?)\b/g, '$1 $2').replace(/\.(?!\d)/g, ' ').replace(/[^a-z0-9.+\-\s]/g, ' ').replace(/(?<=[a-z])-(?=[a-z])/g, ' ')
    .split(/\s+/).filter(Boolean);
}
function read(text) {
  const ws = words(text), items = [], unread = [];
  for (let i = 0; i < ws.length;) {
    const w = ws[i];
    if (/^\d+(?:\.\d+)?$/.test(w) || w in NUMBERS) { items.push({ num: w in NUMBERS ? NUMBERS[w] : Number(w) }); i++; continue; }
    if (/^\d+(?:st|nd|rd|th)$/.test(w) || w in ORDINALS) { items.push({ nth: w in ORDINALS ? ORDINALS[w] : parseInt(w, 10) }); i++; continue; }
    let hit = 0;
    for (let n = Math.min(LONGEST, ws.length - i); n > 0; n--) {
      const senses = LEXICON.get(ws.slice(i, i + n).map(stem).join(' ')) ?? (n > 1 ? LEXICON.get(ws.slice(i, i + n).join(' ')) : null);
      if (senses) { items.push({ senses }); hit = n; break; }
    }
    if (!hit) { if (!EMPTY.has(stem(w)) && !EMPTY.has(w)) unread.push(w); hit = 1; }
    i += hit;
  }
  // numbers: "20 floors", "20 or more floors" are heights; "tank 3", "the 3rd tank" name one thing. An ordinal never
  // names a district: districts go by their own numbers, which start at 0.
  const out = [], unit = (x) => x?.senses?.length === 1 && (x.senses[0][0] === 'FLOORS' || x.senses[0][0] === 'METRES') ? x.senses[0][0] : null;
  const suffix = (x) => x?.senses?.length === 1 && (x.senses[0][0] === 'ATLEAST' || x.senses[0][0] === 'ATMOST');
  const nameable = (x) => x?.senses?.some((s) => NAMED.has(s[0]));
  for (let i = 0; i < items.length; i++) {
    const x = items[i], prev = out[out.length - 1];
    if (x.num !== undefined) {
      if (unit(items[i + 1])) { out.push({ qty: x.num, unit: unit(items[i + 1]) }); i++; }
      else if (suffix(items[i + 1]) && unit(items[i + 2])) { out.push(items[i + 1], { qty: x.num, unit: unit(items[i + 2]) }); i += 2; }
      else if (nameable(prev) && prev.n === undefined) prev.n = x.num;
      else unread.push(String(x.num));
    } else if (x.nth !== undefined) {
      const next = items[i + 1];
      if (nameable(next) && next.senses.every((s) => s[0] !== 'DISTRICT') && items[i + 2]?.num === undefined) { out.push({ ...next, n: x.nth }); i++; } else unread.push(`${x.nth}.`);
    } else out.push({ ...x });
  }
  return { items: out, unread };
}

// ---------------------------------------------------------------- frames
// Each frame looks at the concepts of one reading and gives the plain question, or null. `!…` is a reading that makes
// sense and has no template: alone it is refused, and beside another it makes the question ambiguous.
const ASSETS = {
  TANK: ['tank', 'water'], WATERPLANT: ['water plant', 'water'], WATERPLANT2: ['water plant', 'water'], WATERMAIN: ['water main', 'water'],
  SUBSTATION: ['substation', 'power'], POWERPLANT: ['power plant', 'power'], FEEDER: ['feeder', 'power'], TRANSMISSION: ['transmission line', 'power'],
  LIFT: ['lift station', 'sewer'], TREATMENT: ['sewage treatment plant', 'sewer'], SEWERPIPE: ['sewer pipe', 'sewer'], METRO: ['metro station', 'metro'], METROTUNNEL: ['metro tunnel', 'metro'], WARD: ['ward', null],
};
const SERVICES = { WATER: 'water', POWER: 'power', SEWER: 'sewer', TRANSIT: 'metro' };
const INVENTORY = { LIFT: 'lift stations', TANK: 'tanks', SUBSTATION: 'substations', METRO: 'metro stations', TREATMENT: 'treatment plants', SEWERPIPE: 'pipes', WARD: 'wards', NEXUS: 'nexuses', LEYLINE: 'ley lines', BUILDING: 'buildings' };
const COMPARE = { OVER: 'over', UNDER: 'under', ATLEAST: 'at least', ATMOST: 'at most' };

// `bag` maps each concept to the numbers that came with it ([undefined] for a bare one)
// `order` lists the concepts as they were said, for the few frames where who does what to whom matters
function framesOf(bag, qty, order) {
  const has = (c) => bag.has(c), found = [];
  const bare = (c) => has(c) && bag.get(c).every((n) => n === undefined);
  const named = (c) => (has(c) && bag.get(c).length === 1 && bag.get(c)[0] !== undefined ? bag.get(c)[0] : null);
  // every concept of the reading must be in the frame, and carry a number only where the frame takes one
  const only = (allowed, numbered = []) => [...bag.keys()].every((c) => (numbered.includes(c) ? named(c) !== null : allowed.includes(c) && bare(c)));
  const one = (list) => { const got = list.filter(has); return got.length === 1 ? got[0] : null; };
  const add = (q) => found.push(q);
  // is it this thing that fails? "Which districts fail if tank 3 loses water" has the same words as a question we take
  const fails = (thing) => {
    const i = order.findIndex((cs) => cs.includes(thing)), j = order.findIndex((cs) => cs.includes('FAIL'));
    return i >= 0 && j >= 0 && !order.slice(Math.min(i, j) + 1, Math.max(i, j)).some((cs) => cs.some((c) => ['IF', 'LOSE', 'DISTRICT', 'FALL'].includes(c)));
  };
  const noQty = qty.length === 0;

  const asset = one(Object.keys(ASSETS)), service = one(Object.keys(SERVICES)), services = Object.keys(SERVICES).filter(has).length;
  if (noQty && asset && has('LOSE') && fails(asset) && services <= 1 && only(['LOSE', 'FAIL', 'DISTRICT', 'IF', 'SERVICE', ...Object.keys(SERVICES)], [asset]) && has('DISTRICT')) {
    const [word, carries] = ASSETS[asset];
    if (!service || SERVICES[service] === carries) add(`which districts lose ${service ? `${SERVICES[service]} ` : ''}service if ${word} ${named(asset)} fails`);
  }
  if (noQty && has('FALL') && fails('WARD') && only(['FALL', 'FAIL', 'IF', 'BUILDING'], ['WARD'])) add(`what falls if ward ${named('WARD')} fails`);
  const zone = one(['CORE', 'MIXED', 'RESIDENTIAL', 'GREEN']);
  if (noQty && has('NEXUS') && (has('FEED') || has('POWER'))) {
    if (zone && only(['NEXUS', 'FEED', 'POWER', zone, 'ZONEWORD', 'DISTRICT', 'BUILDING'])) add(`which nexus feeds the ${zone.toLowerCase()}`);
    else if (!zone && has('DISTRICT') && only(['NEXUS', 'FEED', 'POWER'], ['DISTRICT'])) add(`which nexus feeds district ${named('DISTRICT')}`);
  }
  if (noQty && has('LEYLINE') && (has('BUSIEST') || has('LOADED')) && only(['LEYLINE', 'BUSIEST', 'LOADED'])) add('what is the busiest ley line');
  if (noQty && has('HOWDEEP') && has('DEEPS') && only(['HOWDEEP', 'DEEPS', 'GO'])) add('how deep are the deeps');
  if (noQty && has('HOWDEEP') && has('CATACOMB') && only(['HOWDEEP', 'CATACOMB', 'GO'])) add('how deep are the catacombs');
  if (noQty && has('COUNT') && has('GALLERY') && only(['COUNT', 'GALLERY', 'CATACOMB'])) add('how many catacomb galleries are there');
  if (noQty && has('COUNT') && has('SHAFT') && only(['COUNT', 'SHAFT'])) add('how many shafts are there');
  // counts by height: one comparison, one height
  const cmp = one(Object.keys(COMPARE));
  if (qty.length === 1 && cmp && has('COUNT') && has('BUILDING') && only(['COUNT', 'BUILDING', cmp, 'TALL'])) add(`how many buildings are ${COMPARE[cmp]} ${qty[0].n} ${qty[0].unit === 'FLOORS' ? 'floors' : 'm tall'}`);
  if (noQty && (has('TALLEST') !== has('SHORTEST'))) {
    const w = has('TALLEST') ? 'tallest' : 'shortest';
    if (has('BUILDING') && only(['TALLEST', 'SHORTEST', 'BUILDING', 'TALL'])) add(`what is the ${w} building`);
    if (has('TANK') && only(['TALLEST', 'SHORTEST', 'TANK', 'TALL'])) add(`!the ${w} water tank`);
  }
  if (noQty && (has('LARGEST') !== has('SMALLEST'))) {
    const big = has('LARGEST');
    if (has('BUILDING') && only(['LARGEST', 'SMALLEST', 'BUILDING'])) { add(`what is the ${big ? 'tallest' : 'shortest'} building`); add('!the most or least floor area'); }
    if (has('DISTRICT') && only(['LARGEST', 'SMALLEST', 'DISTRICT'])) for (const x of ['residents', 'buildings', 'jobs']) add(`which district has the ${big ? 'most' : 'fewest'} ${x}`);
  }
  if (noQty && (has('MOST') !== has('FEWEST')) && has('DISTRICT')) {
    const what = one(['RESIDENTS', 'JOBS', 'BUILDING']);
    if (what && only(['MOST', 'FEWEST', 'DISTRICT', what, 'WHERE', ...(what === 'RESIDENTS' ? ['LIVE', 'COUNT'] : [])])) add(`which district has the ${has('MOST') ? 'most' : 'fewest'} ${{ RESIDENTS: 'residents', JOBS: 'jobs', BUILDING: 'buildings' }[what]}`);
  }
  if (noQty && has('RESIDENTS') && has('COUNT') && has('DISTRICT') && only(['RESIDENTS', 'COUNT', 'LIVE'], ['DISTRICT'])) add(`how many people live in district ${named('DISTRICT')}`);
  if (noQty && has('COUNT')) {
    for (const [c, w] of Object.entries(INVENTORY)) if (has(c) && only(['COUNT', c])) add(`how many ${w} are there`);
    for (const [c, w] of [['WATERPLANT', 'water plants'], ['POWERPLANT', 'power plants'], ['WATERMAIN', 'water mains'], ['FEEDER', 'feeders'], ['TRANSMISSION', 'transmission lines'], ['METROTUNNEL', 'metro tunnels']]) if (has(c) && only(['COUNT', c])) add(`!the number of ${w}`);
  }
  if (noQty && has('STREET') && (has('BUSIEST') !== has('CONGESTED')) && only(['STREET', 'BUSIEST', 'CONGESTED'])) add(`what is the ${has('BUSIEST') ? 'busiest' : 'most congested'} street`);
  if (noQty && ((has('WHERE') && has('NEW') && (has('BUILD') || has('PAYOFF') || has('GO'))) || (has('BEST') && (has('NEW') || has('BUILD')))) && one(['METRO', 'LIFT', 'POWERPLANT', 'SUBSTATION'])) {
    const what = one(['METRO', 'LIFT', 'POWERPLANT', 'SUBSTATION']);
    if (only(['WHERE', 'BEST', 'NEW', 'BUILD', 'PAYOFF', 'GO', what])) add(what === 'METRO' ? 'where would a new metro station pay off' : `!where to put a new ${ASSETS[what][0]}`);
  }
  return found;
}

// ---------------------------------------------------------------- the closest plain questions
// One example of every template with the concepts it is about, for the offers a refusal makes.
const TEMPLATES = [
  ['Which districts lose water if tank 3 fails?', ['DISTRICT', 'LOSE', 'WATER', 'FAIL', 'TANK', 'IF']],
  ['Which districts lose power if substation 2 fails?', ['DISTRICT', 'LOSE', 'POWER', 'FAIL', 'SUBSTATION', 'IF']],
  ['How many buildings are over 20 floors?', ['COUNT', 'BUILDING', 'OVER', 'UNDER', 'ATLEAST', 'ATMOST', 'FLOORS', 'METRES']],
  ['What is the tallest building?', ['BUILDING', 'TALLEST', 'SHORTEST']],
  ['Which district has the most residents?', ['DISTRICT', 'MOST', 'FEWEST', 'RESIDENTS', 'JOBS']],
  ['How many people live in district 4?', ['COUNT', 'RESIDENTS', 'LIVE', 'DISTRICT#']],
  ['How many buildings are there?', ['COUNT', 'BUILDING']],
  ['How many lift stations are there?', ['COUNT', 'LIFT']],
  ['How many substations are there?', ['COUNT', 'SUBSTATION']],
  ['How many metro stations are there?', ['COUNT', 'METRO']],
  ['How many tanks are there?', ['COUNT', 'TANK']],
  ['How many treatment plants are there?', ['COUNT', 'TREATMENT', 'WATERPLANT', 'POWERPLANT']],
  ['How many pipes are there?', ['COUNT', 'SEWERPIPE', 'WATERMAIN']],
  ['What is the busiest street?', ['STREET', 'BUSIEST']],
  ['What is the most congested street?', ['STREET', 'CONGESTED']],
  ['Where would a new metro station pay off?', ['WHERE', 'BEST', 'NEW', 'BUILD', 'METRO', 'TRANSIT', 'PAYOFF']],
  ['What falls if ward 1 fails?', ['FALL', 'IF', 'WARD', 'FAIL']],
  ['Which nexus feeds the core?', ['NEXUS', 'FEED', 'CORE', 'ZONEWORD']],
  ['Which nexus feeds district 4?', ['NEXUS', 'FEED', 'DISTRICT#']],
  ['How many nexuses are there?', ['COUNT', 'NEXUS']],
  ['What is the busiest ley line?', ['LEYLINE', 'LOADED', 'MOST']],
  ['How deep are the catacombs?', ['HOWDEEP', 'CATACOMB', 'GALLERY']],
  ['How deep are the deeps?', ['HOWDEEP', 'DEEPS', 'SHAFT']],
];
function nearest(items) {
  const about = new Set(items.flatMap((x) => (x.qty !== undefined ? [x.unit] : x.senses.flatMap((s) => s.map((c) => (c === 'DISTRICT' && x.n !== undefined ? 'DISTRICT#' : c))))));
  const scored = TEMPLATES.map(([q, about2], i) => { const both = about2.filter((c) => about.has(c)).length; return { q, i, s: both ? both / Math.sqrt(about2.length) : 0 }; });
  const near = scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, 3);
  return (near.length ? near : scored.filter((x) => [0, 3, 6].includes(x.i))).map((x) => x.q);
}
const asked = (q) => `${q[0].toUpperCase()}${q.slice(1)}?`;

// ---------------------------------------------------------------- the reader
// { ok: true, question } — the plain question the text amounts to; or { ok: false, reason: 'unknown' | 'ambiguous',
// unread: [words it has no meaning for], closest: [plain questions] }.
export function paraphrase(text) {
  const { items, unread } = read(text);
  if (unread.length || !items.length) return { ok: false, reason: 'unknown', unread, closest: nearest(items) };
  let readings = [[]];
  const phrases = items.filter((x) => x.senses), qty = items.filter((x) => x.qty !== undefined).map((x) => ({ n: x.qty, unit: x.unit }));
  for (const x of phrases) { readings = readings.flatMap((r) => x.senses.map((s) => [...r, [s, x.n]])); if (readings.length > 256) return { ok: false, reason: 'unknown', unread, closest: nearest(items) }; }
  const found = new Set();
  for (const r of readings) {
    const bag = new Map();
    // a number names the first concept of its phrase; the same bare word twice says nothing new, a second number does
    for (const [concepts, n] of r) concepts.forEach((c, k) => { const v = k === 0 ? n : undefined, l = bag.get(c) ?? bag.set(c, []).get(c); if (!l.includes(v)) l.push(v); });
    for (const q of framesOf(bag, qty, r.map(([cs]) => cs))) found.add(q);
  }
  const real = [...found].filter((q) => q[0] !== '!');
  if (found.size === 1 && real.length === 1) return { ok: true, question: real[0] };
  if (found.size > 1 && real.length) return { ok: false, reason: 'ambiguous', unread, closest: real.slice(0, 3).map(asked), others: [...found].filter((q) => q[0] === '!').map((q) => q.slice(1)) };
  return { ok: false, reason: 'unknown', unread, closest: nearest(items) };
}

// The plain parser takes some questions it should not: "if tank 3 or tank 4 fails" is read as tank 4, and "lose power
// if tank 3 fails" as tank 3 losing water. With the option on, those are refused before it sees them. Returns why, or null.
export function overreach(text) {
  const t = String(text ?? '').toLowerCase().replace(/\bor (?:more|less|fewer|higher|taller|lower|shorter)\b/g, ' ').replace(/\bno (?:more|less|fewer) than\b/g, ' ').replace(/\bgo(?:es)? without\b/g, ' ');
  if (/\b(?:and|or|nor|not|except|unless|both|either|neither|but)\b|n't\b/.test(t)) return 'two things at once, or a "not"';
  if (/\b(?:if|when) (?:a|an|any|some|another|one)\b/.test(t)) return 'something without saying which one it is';
  if (/\bnexus\b.*\bdo(?:es)?\b.*\b(?:feed|supply|serve|power)\W*$/.test(t) && !/\b(?:get|draw|take)\b/.test(t)) return 'a nexus that is fed, not one that feeds';
  const { items } = read(text), of = (list) => new Set(items.flatMap((x) => (x.senses ? x.senses.flat() : [])).filter((c) => c in list));
  const assets = of(ASSETS), services = [...of(SERVICES)];
  if (services.length === 1 && assets.size && items.some((x) => x.senses?.some((s) => s[0] === 'LOSE')) && ![...assets].some((a) => ASSETS[a][1] === SERVICES[services[0]] || a === 'WARD')) return `a ${ASSETS[[...assets][0]][0]} that carries no ${SERVICES[services[0]]}`;
  return null;
}
export function refusal(r) {
  const e = new Error(r.reason === 'ambiguous'
    ? `That could mean ${r.others.length ? `${[...r.others].join(', or ')}, or ` : ''}one of: ${r.closest.join(' · ')} Ask one of them as it stands.`
    : `I didn't understand that${r.unread?.length ? ` (no meaning here for: ${r.unread.join(', ')})` : r.why ? ` (it names ${r.why})` : ''}. The closest I can answer: ${r.closest.join(' · ')}`);
  e.closest = r.closest; e.reason = r.reason;
  return e;
}
export const closestTo = (text) => nearest(read(text).items);
