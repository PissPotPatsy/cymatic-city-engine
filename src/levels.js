// The levels of a city (Phase 9l): everything it is made of, from the skyline to the deeps, as an ordered list of
// levels, each with its layers, how many pieces each layer has, and the band of heights it occupies.
// Heights are metres above the ground at each piece's own spot: a tower 80 m tall is [80, 0], a pipe 2 m down is
// [-2, -2.3]. A reader of the city: it computes nothing new and changes nothing.
import { LAYER_RULES, foundationDepth, liftWells, liftInlets } from './layers.js';

// Height classes: 12 m is four storeys, where fire codes start to ask for lifts and second stairs; 35 m is the usual
// floor of a high-rise and 150 m of a skyscraper (CTBUH, Emporis).
export const HEIGHT_CLASSES = [['skyscrapers', 150], ['highrise', 35], ['midrise', 12], ['lowrise', 0]];
export const heightLayer = (h) => HEIGHT_CLASSES.find(([, from]) => h >= from)[0];

const standing = (h) => [h, 0], down = (top, bottom) => [-top, -bottom];
const ofClass = (id) => (L) => L.buildings.filter((b) => heightLayer(b.h) === id);
const galleryFloors = (c) => { const m = new Map(); for (const g of c.galleries) for (const n of [g.a, g.b]) m.set(n, Math.max(m.get(n) ?? 0, g.floor)); return m; };

// Each layer: id, label, what it is, its records (from the layout and, when built, the networks), and each record's
// band [top, bottom]. `network` marks layers that need the networks.
const layer = (id, label, doc, records, band, network = true) => ({ id, label, doc, records, band, network });
export const LEVELS = [
  { id: 'sky', label: 'Skyline', layers: [
    layer('skyscrapers', 'Skyscrapers', 'buildings of 150 m and over', ofClass('skyscrapers'), (b) => standing(b.h), false),
    layer('highrise', 'High-rises', 'buildings of 35 to 150 m', ofClass('highrise'), (b) => standing(b.h), false),
  ] },
  { id: 'rooftops', label: 'Rooftops', layers: [
    layer('midrise', 'Mid-rise buildings', 'buildings of 12 to 35 m', ofClass('midrise'), (b) => standing(b.h), false),
    layer('lowrise', 'Low buildings', 'buildings under 12 m', ofClass('lowrise'), (b) => standing(b.h), false),
  ] },
  { id: 'street', label: 'Street level', layers: [
    layer('streets', 'Streets, bridges', 'every street piece', (L) => L.roads, () => [0, 0], false),
    layer('gates', 'Gates in the wall', 'where a street passes from the shell to the interior', (L) => L.gates ?? [], () => [0, 0], false),
    layer('walls', 'Retaining walls', 'where a street is cut into the ground or raised on fill', (L) => L.earthworks?.walls ?? [], (w) => (w.kind === 'cut' ? [0, -w.height] : [w.height, 0]), false),
    layer('rivers', 'Rivers', 'from their springs to the rim', (L) => L.rivers ?? [], (r) => down(0, Math.max(...r.depths)), false),
    layer('lakes', 'Lakes', 'hollows filled to the lip', (L) => L.lakes ?? [], (l) => down(0, l.depth), false),
    layer('trees', 'Trees', 'parks and street trees', (L) => L.trees, () => [0, 0], false),
    layer('waterworks', 'Water works, tanks', 'the treatment plant and the elevated tanks', (L, I) => [{ height: 0 }, ...I.water.towers], (t) => standing(t.height)),
    layer('powerworks', 'Power stations', 'plants and substations', (L, I) => [...I.power.plants, ...I.power.substations], () => [0, 0]),
    layer('sewageworks', 'Sewage works', 'where the trunk sewers end', (L, I) => I.sewer.plants, () => [0, 0]),
    layer('nexuses', 'Ley nexuses', 'where the plate gives its power', (L, I) => (I.ley ? L.meta.magic?.ley?.nexuses ?? [] : []), () => [0, 0]),
    layer('leylines', 'Ley lines', 'power between nexuses', (L, I) => I.ley?.lines ?? [], () => [3, 3]),
  ] },
  { id: 'shallow', label: 'Cables and mains', layers: [
    layer('power', 'Power cables', '11 kV feeders in ducts', (L, I) => I.power.feeders, (f) => down(f.depth, f.depth + LAYER_RULES.duct.power.height)),
    layer('service', 'Service lines', 'each building to its street', (L, I) => I.laterals, () => down(1, 1)),
    layer('transmission', 'Transmission cables', '110 kV and up', (L, I) => I.power.transmission, (f) => down(f.depth, f.depth + LAYER_RULES.duct.transmission.height)),
    layer('water', 'Water mains', 'trunk, distribution and loop mains', (L, I) => I.water.mains, (m) => down(m.depth, m.depth + m.diameter)),
  ] },
  { id: 'sewers', label: 'Sewers', layers: [
    layer('sewers', 'Sewer pipes', 'gravity sewers and force mains', (L, I) => I.sewer.pipes, (p) => down(Math.min(p.upDepth, p.downDepth), Math.max(p.upDepth, p.downDepth) + p.diameter)),
    layer('manholes', 'Manholes', 'from the street to the sewer', (L, I) => I.sewer.manholes, (m) => down(0, m.depth)),
    layer('lifts', 'Lift stations', 'wet wells that pump sewage up', (L, I) => liftWells(I.graph, I.sewer.pipes, I.sewer.liftStations), (w) => down(w.top, w.bottom)),
    layer('inlets', 'Lift station inlets', 'from the sewer to a well that stands off it', (L, I) => liftInlets(I.graph, I.sewer.pipes, I.sewer.liftStations), (p) => down(Math.min(...p.top), Math.max(...p.bottom))),
  ] },
  { id: 'foundations', label: 'Foundations', layers: [
    layer('foundations', 'Foundations', 'under every building', (L) => L.buildings, (b) => down(0, foundationDepth(b)), false),
  ] },
  { id: 'tunnels', label: 'Utility tunnels', layers: [
    layer('utilidors', 'Utility tunnels', 'walk-through tunnels that carry the pipes and cables', (L, I) => I.utilidors, (u) => down(u.depth, u.depth + u.height)),
  ] },
  { id: 'catacombs', label: 'Catacombs', layers: [
    layer('galleries', 'Catacomb galleries', 'between the utilities and the metro', (L, I) => I.underworld?.catacombs?.galleries ?? [], (g) => down(g.crown, g.floor)),
    layer('entrances', 'Catacomb entrances', 'stairs from the street', (L, I) => { const c = I.underworld?.catacombs; if (!c) return []; const f = galleryFloors(c); return c.entrances.map((e) => f.get(e.node) ?? 0); }, (floor) => down(0, floor)),
  ] },
  { id: 'metro', label: 'Metro', layers: [
    layer('metro', 'Metro tunnels', 'under the streets, below everything they pass', (L, I) => I.transit.tunnels, (t) => down(t.depth - t.diameter / 2, t.depth + t.diameter / 2)),
    layer('stations', 'Metro stations', 'station boxes', (L, I) => I.transit.stations, (s) => (s.box ? down(s.box.top, s.box.bottom) : down(s.depth, s.depth))),
  ] },
  { id: 'deeps', label: 'Deeps', layers: [
    layer('deeproads', 'Deep roads', 'on the octave below', (L, I) => I.underworld?.deeps?.roads.map(() => I.underworld.deeps) ?? [], (d) => down(d.top, d.bottom)),
    layer('shafts', 'Shafts', 'from the street to the deeps', (L, I) => I.underworld?.deeps?.shafts ?? [], (s) => down(s.top, s.bottom)),
  ] },
];

const cm = (x) => Math.round(x * 100) / 100 || 0; // centimetres, and no −0

// The levels this city has, sky first: [{ id, label, top, bottom, count, layers: [{ id, label, doc, count, top,
// bottom }] }]. Without `infra`, only what the plan alone knows. A layer with nothing in it is not listed.
export function cityLevels(layout, infra = null) {
  const out = [];
  for (const L of LEVELS) {
    const layers = [];
    for (const { id, label, doc, records, band, network } of L.layers) {
      if (network && !infra) continue;
      const list = records(layout, infra);
      if (!list.length) continue;
      let top = -Infinity, bottom = Infinity;
      for (const r of list) { const [t, b] = band(r); if (t > top) top = t; if (b < bottom) bottom = b; }
      layers.push({ id, label, doc, count: list.length, top: cm(top), bottom: cm(bottom) });
    }
    if (layers.length) out.push({ id: L.id, label: L.label, top: Math.max(...layers.map((x) => x.top)), bottom: Math.min(...layers.map((x) => x.bottom)), count: layers.reduce((s, x) => s + x.count, 0), layers });
  }
  return out;
}

// What a drill `depth` metres under the street could meet somewhere in the city (negative: above it): the layers
// whose band holds that depth, sky first.
export const layersAt = (levels, depth) => levels.flatMap((l) => l.layers.filter((x) => -depth <= x.top && -depth >= x.bottom).map((x) => ({ ...x, level: l.id })));
