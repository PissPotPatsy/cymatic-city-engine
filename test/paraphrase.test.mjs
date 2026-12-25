// Looser English (Phase 9i): ask(city, text, { paraphrase: true }) reads synonyms, plurals, filler and word order round
// the same templates. Every paraphrase gives the query of its plain form; anything unknown, or that could mean two
// things, is refused with the closest questions. Off unless asked for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityOf, ask, query, agentTools, ASK_EXAMPLES, ASK_MAGIC_EXAMPLES } from '../src/query.js';
import { paraphrase } from '../src/paraphrase.js';
import { run } from '../bin/cymatic.mjs';

const CITY = cityOf({ frequency: 432 });
const TOWN = cityOf({ frequency: 432, preset: 'town', magic: { wards: [{ where: { polarity: 1 }, gravity: 0.5 }], ley: true, underworld: { catacombs: true, deeps: true } } });
const loose = (c, t) => ask(c, t, { paraphrase: true });

// [city, plain form, paraphrases of it]: every template of ask() is here
const SUITE = [
  [CITY, 'which districts lose water if tank 3 fails', ['If tank 3 fails, which districts lose water?', 'Which neighbourhoods go without water when the third water tower breaks?', 'What districts are cut off from water if water tank #3 goes down', 'which districts would run dry if tank three broke down']],
  [CITY, 'which districts lose power if substation 2 fails', ['When the second substation fails, which districts lose electricity?', 'districts without power after a failure of substation 2', 'Which quarters go dark if substation no. 2 goes offline?']],
  [CITY, 'which districts lose sewer service if sewage treatment plant 1 fails', ['If sewage works 1 shuts down, what districts lose their sewerage?']],
  [CITY, 'which districts lose water if the water plant 1 fails', ['which districts lose water if treatment plant 1 breaks down?', 'If plant 1 fails, which districts lose water?']],
  [CITY, 'which districts lose transit if metro station 2 fails', ['Which districts lose the metro when subway stop 2 is closed?']],
  [TOWN, 'what falls if ward 1 fails', ['If ward 1 breaks, what collapses?', 'Which buildings would come down if the first ward failed?']],
  [TOWN, 'which nexus feeds the core', ['The core zone gets its power from which nexus?', 'The core is fed by which ley nexus?']],
  [TOWN, 'which nexus feeds district 4', ['Which nexus does district 4 get its power from?', 'district four: which nexus powers it?']],
  [TOWN, 'what is the busiest ley line', ['Which ley line is the busiest?', 'show me the most heavily loaded leyline']],
  [TOWN, 'how deep are the catacombs', ['What is the depth of the catacombs?', 'Catacombs: how extensive are they?', 'how long do the catacombs run']],
  [TOWN, 'how deep are the deeps', ['How far down do the deeps go?', 'what depth are the deep roads at?']],
  [CITY, 'how many buildings are over 20 floors', ['How many buildings have got more than 20 storeys?', 'Count the buildings taller than twenty floors', 'number of buildings exceeding 20 stories', 'Buildings above 20 floors: how many are there?']],
  [CITY, 'how many buildings are at least 10 floors', ['How many buildings have 10 or more floors?', 'How many buildings are 10 floors or taller?', 'count buildings of no fewer than ten storeys']],
  [CITY, 'how many buildings are under 30 m tall', ['What number of buildings is shorter than 30 metres?', 'How many buildings stand less than 30 meters high?']],
  [CITY, 'how many buildings are at most 5 floors', ['how many buildings have up to 5 floors', 'number of buildings with no more than five storeys']],
  [CITY, 'what is the tallest building', ["What's the highest building?", 'Which building is the tallest?', 'Show me the tallest building in the city, please', 'How tall is the tallest building?']],
  [CITY, 'what is the shortest building', ['which building is shortest']],
  [CITY, 'which district has the most residents', ['Which is the most populated district?', 'What district do the most people live in?', 'the district with the largest population', 'Which neighbourhood has the highest number of inhabitants?']],
  [CITY, 'which district has the fewest jobs', ['district with the lowest number of jobs?', 'Which district has got the least workers?']],
  [CITY, 'which district has the most buildings', ['Where is the district with the most buildings?']],
  [CITY, 'how many people live in district 4', ['How many residents does district 4 have?', "What's district 4's population?", 'In district four, how many people live there?', 'number of inhabitants in district 4']],
  [CITY, 'how many lift stations are there', ['Number of lift stations?', 'count the sewage pumping stations', 'Lift stations: how many do we have?']],
  [CITY, 'how many substations are there', ['How many electrical substations does the city have?']],
  [CITY, 'how many tanks are there', ['Count the water towers', 'what is the total number of water tanks']],
  [CITY, 'how many metro stations are there', ['How many subway stops are there?', 'number of metro stations in the city']],
  [CITY, 'how many treatment plants are there', ['How many sewage works are there?']],
  [CITY, 'how many pipes are there', ['count the sewer pipes']],
  [TOWN, 'how many nexuses are there', ['count the nexuses', 'what is the number of ley nexuses?']],
  [TOWN, 'how many ley lines are there', ['number of leylines']],
  [TOWN, 'how many wards are there', ['Wards: how many?']],
  [CITY, 'what is the busiest street', ['Which road has the most traffic?', 'Which street is busiest?', 'the road with the heaviest traffic']],
  [CITY, 'what is the most congested street', ['Which road is the most jammed?', 'street with the worst congestion']],
  [CITY, 'where would a new metro station pay off', ['Where should we build another subway station?', 'What is the best place for a new metro stop?', 'Where should an extra metro station be placed?']],
];
const COUNT_BUILDINGS = { from: 'buildings', aggregate: { count: 'count' } };
// the four refusals that opened this stage
const COUNTS = ['how many buildings are there', 'count the buildings', 'what is the number of buildings', 'buildings: how many?'];

test('at least forty paraphrases, over every template, give the query and the rows of the plain form', () => {
  let n = 0;
  for (const [c, plain, others] of SUITE) {
    const want = ask(c, plain);
    for (const text of others) {
      const got = loose(c, text);
      assert.deepEqual(got.understood, want.understood, text); assert.deepEqual(got.rows, want.rows, text); assert.equal(got.answer, want.answer, text);
      assert.ok(typeof got.readAs === 'string' && got.readAs.length > 5, `${text}: says how it was read`);
      assert.deepEqual(ask(c, got.readAs).understood, want.understood, `${text}: read as "${got.readAs}", itself a plain question`);
      assert.throws(() => ask(c, text), /didn't understand/, `${text}: refused without the option`);
      n++;
    }
  }
  assert.ok(n >= 40, `${n} paraphrases`);
});

test('the four refusals that opened this stage are answered, and only with the option', () => {
  for (const text of COUNTS) {
    assert.throws(() => ask(CITY, text), /didn't understand/, text);
    const r = loose(CITY, text);
    assert.deepEqual(r.understood, COUNT_BUILDINGS, text);
    assert.equal(r.rows[0].count, CITY.layout.buildings.length); assert.deepEqual(r.rows, query(CITY, r.understood).rows);
    assert.equal(r.answer, `${CITY.layout.buildings.length.toLocaleString('en-US')} buildings.`);
  }
});

test('plain questions answer the same with the option on', () => {
  for (const [c, list] of [[CITY, ASK_EXAMPLES], [TOWN, ASK_MAGIC_EXAMPLES], [CITY, SUITE.filter((x) => x[0] === CITY).map((x) => x[1])], [TOWN, SUITE.filter((x) => x[0] === TOWN).map((x) => x[1])]]) {
    for (const q of list) { const { readAs, ...r } = loose(c, q); assert.deepEqual(r, ask(c, q), q); assert.ok(readAs); }
  }
  // and what a plain question gets wrong it still gets told: the same message, not a guess
  assert.throws(() => loose(CITY, 'how many people live in district 999'), /no district 999/);
  assert.throws(() => loose(CITY, 'residents of district 999: how many?'), /no district 999/);
  assert.throws(() => loose(CITY, 'if tank 99 breaks which districts lose water'), /no tank 99/);
  // off is off, however it is spelled
  for (const o of [undefined, {}, { paraphrase: false }]) assert.throws(() => ask(CITY, 'count the buildings', o), /didn't understand/);
});

// each of these has a word, a number or a second meaning the templates cannot carry
const REFUSED = [
  'What is the meaning of the plate?', 'hello', '', 'buildings', 'district 4',
  'How many buildings are not over 20 floors?',                  // a negation
  'How many buildings are between 10 and 20 floors?',            // two thresholds
  'How many buildings are over 20 floors in district 4?',        // a second condition
  'How many buildings are over 20?',                             // 20 what?
  'How many buildings have 20 floors?',                          // no comparison: exactly, or at least?
  'How many districts have over 20 buildings?',
  'What is the tallest building in district 4?',
  'What is the second tallest building?',
  'How many people live in districts 4 and 5?',
  'How many people live in the 4th district?',                   // ids count from 0, ordinals from 1
  'How many people work in district 4?',                         // jobs, not residents
  'How many people live in the city?',
  'How many people lose power if substation 2 fails?',           // people, not districts
  'Which districts keep water if tank 3 fails?',                 // the opposite
  'Which districts do not lose water if tank 3 fails?',
  'Which districts lose water if tank 3 or tank 4 fails?',       // the plain parser takes this for tank 4
  'Which districts lose water if tanks 3 and 4 fail?',
  'Which districts lose power if tank 3 fails?',                 // a tank carries no power
  'Which districts lose water if some tank breaks?', 'Which districts lose power if a substation fails?',             // which one?
  'Which ley line carries the most power?',                      // load, or share of capacity?
  'Which nexus does district 4 feed?',                           // the wrong way round
  'Which districts fail if tank 3 loses water?', 'If tank 3 loses water, which districts fail?', 'What fails if ward 1 falls?',
  'Where are the metro stations placed?', 'Where was the new metro station built?', 'Where is the next metro station?', // the ones there are
  'How many tall buildings are there?', 'How many wards fail?', 'How many metro stations are in district 4?', 'Which districts lose power before substation 2 fails?',
  'Where is the metro station?', 'Where should a new substation go, next to the metro?',
  'How many water treatment plants are there?',                  // the templates count sewage plants
  'How many power stations are there?', 'How many water pipes are there?',
  'What is the busiest metro station?', 'Which is the emptiest street?', 'How deep is the metro?',
  'how many buildings will there be in 2050', 'Is district 4 the most populated district?',
];
// two readings, both sensible: say which they are
const AMBIGUOUS = [
  ['Which is the biggest district?', [/most residents/, /most buildings/]],
  ['What is the biggest building?', [/tallest building/]],
  ['What is the tallest tower?', [/tallest building/]],
  ['Number of stations?', [/metro stations/, /lift stations/]],
  ['count the plants', [/treatment plants/]],
  ['count the towers', [/tanks/, /buildings/]],
];
test('at least twenty questions stay refused, each with the closest questions offered', () => {
  assert.ok(REFUSED.length >= 20);
  for (const c of [CITY, TOWN]) for (const text of REFUSED) {
    let e = null; try { const r = loose(c, text); assert.fail(`"${text}" was answered: ${JSON.stringify(r.understood)}`); } catch (x) { e = x; }
    if (e instanceof assert.AssertionError) throw e;
    assert.match(e.message, /didn't understand|could mean/, text);
    assert.ok(Array.isArray(e.closest) && e.closest.length >= 1 && e.closest.length <= 3, `${text}: ${JSON.stringify(e.closest)}`);
    for (const q of e.closest) assert.ok(e.message.includes(q), `${text}: the message offers "${q}"`);
  }
  // the offer is near the question, not a fixed list
  const closest = (t) => { try { loose(CITY, t); } catch (e) { return e.closest.join(' | '); } return ''; };
  assert.match(closest('What is the busiest metro station?'), /busiest street/i);
  assert.match(closest('Which districts keep water if tank 3 fails?'), /districts lose water/i);
  assert.match(closest('How many people work in district 4?'), /district 4/i);
});

test('a question with two readings is refused by naming them', () => {
  for (const [text, readings] of AMBIGUOUS) {
    let e = null; try { loose(CITY, text); } catch (x) { e = x; }
    assert.ok(e, `"${text}" was answered`); assert.match(e.message, /could mean/, text);
    for (const re of readings) assert.match(e.closest.join(' | '), re, text);
  }
});

test('the reader is pure text to text, and never reads one question two ways', () => {
  for (const [, , others] of SUITE) for (const t of others) assert.deepEqual(paraphrase(t), paraphrase(t));
  // every offer is a question ask() itself takes
  for (const text of [...REFUSED, ...AMBIGUOUS.map((x) => x[0])]) for (const q of paraphrase(text).closest ?? []) {
    const c = /ward|nexus|ley|catacomb|deeps/i.test(q) ? TOWN : CITY;
    try { loose(c, q); } catch (e) { assert.doesNotMatch(e.message, /didn't understand|could mean/, `"${text}" was offered "${q}"`); }
  }
});

test('the agent tool and the command line pass the option on, and show the reading', () => {
  const tool = agentTools().find((t) => t.name === 'ask_city'), state = { city: CITY };
  assert.equal(tool.input_schema.properties.loose.type, 'boolean'); assert.ok(!tool.input_schema.required.includes('loose'));
  assert.throws(() => tool.run({ question: 'count the buildings' }, state), /didn't understand/);
  const r = tool.run({ question: 'count the buildings', loose: true }, state);
  assert.deepEqual(r.understood, COUNT_BUILDINGS); assert.match(r.readAs, /how many buildings/i);
  assert.ok(!('readAs' in tool.run({ question: 'What is the tallest building?' }, state)));
  const lines = [], io = { log: (s) => lines.push(s) };
  assert.throws(() => run(['ask', '-f', '300', '--preset', 'town', 'count the buildings'], io), /didn't understand/);
  run(['ask', '-f', '300', '--preset', 'town', '--loose', 'count the buildings'], io);
  assert.match(lines[0], /buildings\.\n\(read as "how many buildings are there"\)\n\(understood as \{"from":"buildings"/i);
  assert.throws(() => run(['summary', '-f', '300', '--preset', 'town', '--loose'], io), /--loose belongs to ask/);
});
