// "Or" groups and joins for query() (Phase 9j). Pure: schema and rows in, rows out; no city, no models.
//   any:  [cond | [cond, …], …]     a row passes when one entry holds; a list inside is an "and"
//   join: [{ with, on | by, as?, keep? }]  rows of another collection beside each row, their fields named `with.field`
import { DM } from './detmath.js';
void DM; // no mathematics here; every stage the page inlines carries this import (test/detmath.test.mjs)

// Which fields name a row of which collection. Joins follow these links, from either end, and nothing else.
export const QUERY_LINKS = {
  buildings: { district: 'districts', substation: 'substations', nexus: 'nexuses', ward: 'wards' },
  districts: { landmark: 'buildings' },
  substations: { nexus: 'nexuses' },
  stations: { district: 'districts' },
  leyLines: { a: 'nexuses', b: 'nexuses' },
  galleries: { edge: 'streets' },
};
// the field a collection's rows are named by
const keyOf = (coll) => (coll === 'districts' ? 'district' : 'index');
export const linkText = () => Object.entries(QUERY_LINKS).flatMap(([from, l]) => Object.entries(l).map(([f, to]) => `${from}.${f} → ${to}`)).join(', ');

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
// → [[cond, …], …], one inner list per alternative
export function readAny(any) {
  if (!Array.isArray(any)) throw new Error('`any` is a list of conditions, or of lists of conditions');
  if (!any.length) throw new Error('`any` needs at least one condition (nothing would pass an empty one)');
  return any.map((g) => {
    const group = Array.isArray(g) ? g : [g];
    if (!group.length) throw new Error('`any` holds an empty list: every row would pass it');
    for (const c of group) if (!isObject(c)) throw new Error(`\`any\`: each entry is a condition { field, op, value } or a list of them (got ${JSON.stringify(c)})`);
    return group;
  });
}

const JOIN_KEYS = ['with', 'on', 'by', 'as', 'keep'];
// → [{ coll, as, left, right, keep }]: rows of `coll` whose field `right` equals the row's own `left`
export function readJoins(join, from, collections) {
  const list = isObject(join) && 'with' in join ? [join] : join;
  if (!Array.isArray(list)) throw new Error('`join` is a list: [{ with: collection, on: field }]');
  if (!list.length) throw new Error('`join` needs at least one collection');
  const names = new Set([from]);
  return list.map((j) => {
    if (!isObject(j)) throw new Error('`join`: each entry is { with, on } or { with, by }, with an optional `as` and `keep`');
    for (const k of Object.keys(j)) if (!JOIN_KEYS.includes(k)) throw new Error(`\`join\`: unknown key "${k}" (${JOIN_KEYS.join(', ')})`);
    const coll = j.with;
    if (!collections.includes(coll)) throw new Error(`Unknown collection "${coll}". Collections: ${collections.join(', ')}`);
    if ((j.on === undefined) === (j.by === undefined)) throw new Error(`\`join\` with ${coll} needs \`on\` (the field of ${from} that names a row of ${coll}) or \`by\` (the field of ${coll} that names a row of ${from})${j.on === undefined ? '' : ', not both'}`);
    // the link lives in the collection whose field names the other's row
    const [holder, target, field] = j.on !== undefined ? [from, coll, j.on] : [coll, from, j.by];
    if (QUERY_LINKS[holder]?.[field] !== target) {
      const good = Object.entries(QUERY_LINKS[holder] ?? {}).filter(([, to]) => to === target).map(([f]) => f);
      const back = Object.entries(QUERY_LINKS[target] ?? {}).filter(([, to]) => to === holder).map(([f]) => f);
      throw new Error(good.length ? `${holder}: "${field}" does not name a row of ${target}; ${good.map((f) => `"${f}"`).join(' and ')} ${good.length === 1 ? 'does' : 'do'}`
        : back.length ? `${holder}: "${field}" does not name a row of ${target}; join them by ${target}' "${back[0]}" from the other end (\`${j.on !== undefined ? 'by' : 'on'}\`)`
          : `${holder} and ${target} have no link by "${field}". Links: ${linkText()}`);
    }
    const as = j.as ?? coll;
    if (typeof as !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(as)) throw new Error('`join`: `as` is a name of letters, digits and _');
    if (names.has(as)) throw new Error(`\`join\`: "${as}" is there twice; name one of them with \`as\``);
    names.add(as);
    return { coll, as, left: j.on ?? keyOf(from), right: j.on !== undefined ? keyOf(coll) : j.by, keep: j.keep === true };
  });
}
// Rows of `from` (in order) beside their partners (in order). A missing link (null) has no partner. A row without
// one is left out, or kept with nulls when the join says `keep`.
export function joinRows(rows, j, partners, fields) {
  const by = new Map();
  for (const p of partners) { const k = p[j.right]; (by.get(k) ?? by.set(k, []).get(k)).push(p); }
  const name = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [`${j.as}.${k}`, v]));
  const none = j.keep ? Object.fromEntries((partners.length ? Object.keys(partners[0]) : Object.keys(fields)).map((k) => [`${j.as}.${k}`, null])) : null;
  const named = new Map();
  const out = [];
  for (const r of rows) {
    const got = by.get(r[j.left]) ?? []; // one side of a link is always a row's own number, so two missing links never meet
    if (!got.length) { if (none) out.push({ ...r, ...none }); continue; }
    for (const p of got) { let n = named.get(p); if (!n) named.set(p, (n = name(p))); out.push({ ...r, ...n }); }
  }
  return out;
}

// ---------------------------------------------------------------- the chords a search tries
// vary.chord: true (two and three voices) or a list of those sizes; null when chords are not searched.
export function chordSizes(v) {
  if (v === undefined || v === null || v === false) return null;
  if (v === true) return [2, 3];
  if (!Array.isArray(v) || !v.length || !v.every((n) => n === 2 || n === 3)) throw new Error(`vary.chord is true, or a list of 2 and 3: the sizes of chord to try (got ${JSON.stringify(v)})`);
  return [...new Set(v)].sort();
}
export const distinctVoices = (hz) => hz.every((f, i) => hz.every((g, j) => j <= i || Math.abs(f - g) >= 0.01 * Math.min(f, g)));
// Draw chords from single frequencies (one per plate mode): `draws` tries, no set of modes twice, lowest voice first.
export function drawChords(singles, sizes, draws, rng) {
  const out = [], seen = new Set();
  for (let i = 0; i < draws; i++) {
    const n = Math.min(sizes[Math.floor(rng() * sizes.length)], singles.length), picked = new Set();
    for (let guard = 0; picked.size < n && guard < 20; guard++) picked.add(Math.floor(rng() * singles.length));
    if (picked.size < n || !sizes.includes(n)) continue;
    const voices = [...picked].map((k) => singles[k]).sort((a, b) => a.profile.frequency - b.profile.frequency);
    const key = [...picked].sort((a, b) => a - b).join(',');
    if (seen.has(key) || !distinctVoices(voices.map((x) => x.profile.frequency))) continue;
    seen.add(key); out.push(voices);
  }
  return out;
}
