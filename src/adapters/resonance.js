// Phase 8: an adapter for Echoes of the Shattered Octave: Resonance (PissPotPatsy/echoes-of-the-shattered-octave-resonance),
// the HD-2D game whose zones are painted in canvas pixels (js/resonance/world2d.js). Pure and deterministic: plain
// data in, plain data out.
//
//   toResonanceZone(layout, opts)  the heart of a city, laid into a zone: streets as ground paint, houses at the
//                                  plan's own buildings, lamps where the streets meet, trees from the plan's trees.
//                                  Everything a zone keeps by hand (named houses, the square, gates, hedges) is
//                                  passed as keep-out shapes, and nothing is placed on them.
//
// Only a region's largest city is laid out by its note (sleeves, 2026-12-04); for Resonance that is Oakhaven.

const ROAD_KIND = { boulevard: 'cobble', ring: 'cobble', wall: 'cobble', spoke: 'dirt' };

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  const ex = ax + t * dx - px, ey = ay + t * dy - py;
  return Math.sqrt(ex * ex + ey * ey);
}
const pieceLength = (r) => { const [[ax, ay], [bx, by]] = r.pts; return Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)); };
const inRect = (x, y, r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
const rectsMeet = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

// Clip a segment to a rectangle (Liang-Barsky); null when nothing of it is inside.
function clip(ax, ay, bx, by, r) {
  let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - r[0]], [dx, r[2] - ax], [-dy, ay - r[1]], [dy, r[3] - ay]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [ax + t0 * dx, ay + t0 * dy, ax + t1 * dx, ay + t1 * dy];
}

// Does a segment come nearer than d to a rectangle? They cross, or the least distance is from an end or a corner.
function segNearRect(a, b, r, d) {
  if (clip(a[0], a[1], b[0], b[1], r)) return true;
  const off = ([x, y]) => { const ex = Math.max(r[0] - x, 0, x - r[2]), ey = Math.max(r[1] - y, 0, y - r[3]); return Math.sqrt(ex * ex + ey * ey); };
  return off(a) < d || off(b) < d || [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].some(([x, y]) => segDist(x, y, a[0], a[1], b[0], b[1]) < d);
}

/*
 * opts:
 *   size: [W, H]          the zone in pixels (Oakhaven is 3000 × 2200)
 *   origin: [x, y]        where the plan's centre falls in the zone (Oakhaven's square)
 *   centre: [x, z]        the plan point put there, in metres (default the plate's centre)
 *   pxPerM                the scale (default 5: a 50 m building is a 250-pixel house)
 *   bounds: [x0, y0, x1, y1]   where things may go (inside hedges and fences)
 *   keepOut: [{ rect: [x0, y0, x1, y1] } | { road: [[x, y], …], width }]   what the zone keeps by hand
 *   houses: { min, max, count, gap }  house widths in pixels, how many at most, and the gap kept round each
 *                         (default 170, 320, 24, 30)
 * Returns { roads: [{ pts, width, kind }], houses: [{ x, baseY, w, style, seed, plan: what in the plan placed it }], lamps: [[x, y]],
 *   trees: [{ x, y, type, size }], stats }.
 */
export function toResonanceZone(layout, opts = {}) {
  if (layout.meta.plate === 'sphere') throw new Error('A zone is flat: a city on a sphere has no plan to lay into it');
  const [W, H] = opts.size ?? [3000, 2200], [ox, oy] = opts.origin ?? [W / 2, H / 2], [cx, cz] = opts.centre ?? [0, 0];
  const s = opts.pxPerM ?? 5, B = opts.bounds ?? [0, 0, W, H];
  const hmin = opts.houses?.min ?? 170, hmax = opts.houses?.max ?? 320, hcount = opts.houses?.count ?? 24, gap = opts.houses?.gap ?? 30;
  if (!(s > 0 && s < Infinity)) throw new Error('pxPerM is a scale above 0');
  if (!(hmin >= 1 && hmax >= hmin && hmax < Infinity)) throw new Error('house widths run from min (1 pixel or more) to max');
  const toZ = (x, z) => [ox + (x - cx) * s, oy + (z - cz) * s];
  const rects = (opts.keepOut ?? []).filter((k) => k.rect).map((k) => k.rect);
  const lanes = (opts.keepOut ?? []).filter((k) => k.road);
  const onLane = (x, y, pad) => lanes.some((l) => l.road.some((p, i) => i > 0 && segDist(x, y, l.road[i - 1][0], l.road[i - 1][1], p[0], p[1]) < l.width / 2 + pad));
  const kept = (x, y, pad = 0) => rects.some((r) => inRect(x, y, [r[0] - pad, r[1] - pad, r[2] + pad, r[3] + pad]));

  // streets: the plan's segments in the zone, clipped to the bounds; none drawn through what the zone keeps
  const roads = [];
  for (const r of layout.roads) {
    const [ax, ay] = toZ(r.a[0], r.a[2]), [bx, by] = toZ(r.b[0], r.b[2]);
    const c = clip(ax, ay, bx, by, B);
    if (!c) continue;
    if (rects.some((r) => clip(c[0], c[1], c[2], c[3], r))) continue;
    const len = Math.sqrt((c[2] - c[0]) * (c[2] - c[0]) + (c[3] - c[1]) * (c[3] - c[1]));
    if (len < 4) continue;
    roads.push({ pts: [[Math.round(c[0]), Math.round(c[1])], [Math.round(c[2]), Math.round(c[3])]], width: Math.round(Math.max(36, Math.min(120, r.w * s))), kind: ROAD_KIND[r.kind] ?? 'dirt', plan: r.kind });
  }
  const nearRoad = (x, y, pad) => roads.some((r) => segDist(x, y, r.pts[0][0], r.pts[0][1], r.pts[1][0], r.pts[1][1]) < r.width / 2 + pad);

  // houses: a house stands on its collider's ground, its width and from 100 px above its base line to 30 below
  // (world2d.js: w·0.9 by wallH·0.55 + 16, centred wallH·0.22 above the base); its wall and roof rise above that and may
  // stand in front of what is behind, as the game draws by y. Houses keep a gap, and none stands on a street, a kept
  // place or outside the bounds
  const houses = [], taken = [];
  const fits = (x, y, w) => {
    const box = [x - w / 2, y - 100, x + w / 2, y + 30], room = [box[0] - gap, box[1] - gap, box[2] + gap, box[3] + gap];
    if (box[0] < B[0] || box[2] > B[2] || box[1] < B[1] || box[3] > B[3]) return null;
    if (rects.some((r) => rectsMeet(room, r)) || taken.some((t) => rectsMeet(room, t))) return null;
    if (roads.some((r) => segNearRect(r.pts[0], r.pts[1], box, r.width / 2 + 6))) return null;
    if (lanes.some((l) => l.road.some((p, i) => i > 0 && segNearRect(l.road[i - 1], p, box, l.width / 2 + 10)))) return null;
    return box;
  };
  const styleOf = (b) => (b && (b.landmark || b.zone === 'core') ? 'stone' : b && b.zone === 'mixed' ? 'lime' : 'timber');
  // first the plan's own buildings, biggest first, where the plan puts them
  const cand = layout.buildings.map((b, i) => ({ b, i, at: toZ(b.pos[0], b.pos[2]) }))
    .filter(({ at }) => inRect(at[0], at[1], B))
    .sort((p, q) => (q.b.w * q.b.d - p.b.w * p.b.d) || p.i - q.i);
  for (const { b, i, at } of cand) {
    if (houses.length >= hcount) break;
    const w = Math.round(Math.max(hmin, Math.min(hmax, Math.max(b.w, b.d) * s))), x = Math.round(at[0]), y = Math.round(at[1]);
    const box = fits(x, y, w); if (!box) continue;
    taken.push(box); houses.push({ x, baseY: y, w, style: styleOf(b), seed: 7919 * (i + 1) % 100003, plan: `building ${i}` });
  }
  // then houses fronting the plan's streets, as a town lines its roads. The plan's pieces are joined into whole
  // streets (pieces of one kind that meet end to end, two at a point); each street is walked, the broad ways and the
  // longest first, and a house stands on either side of it, clear of it.
  const pkey = (p) => `${Math.round(p[0] / 3)},${Math.round(p[1] / 3)}`, at = new Map();
  roads.forEach((r, k) => r.pts.forEach((p) => { const q = pkey(p); (at.get(q) ?? at.set(q, []).get(q)).push(k); }));
  const used = new Uint8Array(roads.length), chains = [];
  const extend = (line, k, endPt) => {
    for (;;) {
      const nb = at.get(pkey(endPt)) ?? [];
      if (nb.length !== 2) return;
      const o = nb[0] === k ? nb[1] : nb[0];
      if (used[o] || roads[o].kind !== roads[k].kind) return;
      used[o] = 1; k = o;
      const [p0, p1] = roads[o].pts, next = pkey(p0) === pkey(endPt) ? p1 : p0;
      line.push(next); endPt = next;
    }
  };
  for (let k = 0; k < roads.length; k++) {
    if (used[k]) continue;
    used[k] = 1;
    const line = [roads[k].pts[0], roads[k].pts[1]];
    extend(line, k, line[1]);
    const back = []; extend(back, k, line[0]);
    chains.push({ pts: [...back.reverse(), ...line], kind: roads[k].kind, width: roads[k].width, k });
  }
  for (const c of chains) { c.len = 0; for (let i = 1; i < c.pts.length; i++) c.len += Math.sqrt((c.pts[i][0] - c.pts[i - 1][0]) * (c.pts[i][0] - c.pts[i - 1][0]) + (c.pts[i][1] - c.pts[i - 1][1]) * (c.pts[i][1] - c.pts[i - 1][1])); }
  chains.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'cobble' ? -1 : 1) || b.len - a.len || a.k - b.k);
  const pointAt = (c, t) => { // the point t along a street, and its direction there
    let d = 0;
    for (let i = 1; i < c.pts.length; i++) {
      const [ax, ay] = c.pts[i - 1], [bx, by] = c.pts[i], L = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
      if (d + L >= t || i === c.pts.length - 1) { const f = L ? (t - d) / L : 0; return [ax + f * (bx - ax), ay + f * (by - ay), L ? (bx - ax) / L : 1, L ? (by - ay) / L : 0]; }
      d += L;
    }
  };
  chains.forEach((c, ci) => {
    const edge = Math.min(60, c.len / 2);
    for (let t = edge, n = 0; t <= c.len - edge + 0.01 && houses.length < hcount; t += 75, n++) {
      const [px, py, ux, uy] = pointAt(c, t), nx = -uy, ny = ux;
      for (const side of [1, -1]) {
        const w = hmin + ((ci * 31 + n * 17 + (side > 0 ? 5 : 11)) % 5) * Math.round((Math.min(hmax, 280) - hmin) / 4);
        // the house's middle sits off the street by half the street, a gap, and the house's own reach that way
        const reach = Math.abs(nx) * w / 2 + Math.abs(ny) * 65, off = c.width / 2 + 14 + reach;
        const x = Math.round(px + side * nx * off), y = Math.round(py + side * ny * off + 35);
        const box = fits(x, y, w); if (!box) continue;
        taken.push(box); houses.push({ x, baseY: y, w, style: c.kind === 'cobble' ? 'stone' : (ci + n) % 3 === 0 ? 'lime' : 'timber', seed: 7919 * (ci * 64 + n * 2 + (side > 0 ? 1 : 0) + 1) % 100003, plan: `street ${c.k}` });
      }
    }
  });

  // lamps: where three or more of the zone's streets meet, 380 px apart at least
  const ends = new Map(), key = (p) => `${Math.round(p[0] / 8)},${Math.round(p[1] / 8)}`;
  for (const r of roads) for (const p of r.pts) { const k = key(p); const e = ends.get(k) ?? { p, n: 0 }; e.n++; ends.set(k, e); }
  const lamps = [];
  for (const e of [...ends.values()].filter((e) => e.n >= 3).sort((a, b) => a.p[1] - b.p[1] || a.p[0] - b.p[0])) {
    const [x, y] = [Math.round(e.p[0]), Math.round(e.p[1])];
    if (!inRect(x, y, [B[0] + 40, B[1] + 40, B[2] - 40, B[3] - 40]) || kept(x, y, 30)) continue;
    if (lamps.some(([lx, ly]) => (lx - x) * (lx - x) + (ly - y) * (ly - y) < 380 * 380)) continue;
    if (taken.some((t) => inRect(x, y, [t[0] - 20, t[1] - 20, t[2] + 20, t[3] + 20]))) continue;
    lamps.push([x, y]);
    if (lamps.length >= 12) break;
  }

  // trees: the plan's trees off the streets and houses
  const trees = [];
  for (const t of layout.trees) {
    const [x, y] = toZ(t.pos[0], t.pos[2]);
    if (!inRect(x, y, [B[0] + 30, B[1] + 60, B[2] - 30, B[3] - 10]) || kept(x, y, 40) || nearRoad(x, y, 30) || onLane(x, y, 40)) continue;
    if (taken.some((b) => inRect(x, y, [b[0] - 40, b[1] - 40, b[2] + 40, b[3] + 40]))) continue;
    if (trees.some((q) => (q.x - x) * (q.x - x) + (q.y - y) * (q.y - y) < 120 * 120)) continue;
    trees.push({ x: Math.round(x), y: Math.round(y), type: t.s > 1.8 ? 'oak' : 'willow', size: Math.round(Math.max(0.75, Math.min(1.2, t.s / 1.8)) * 100) / 100 });
    if (trees.length >= 16) break;
  }
  return { roads, houses, lamps, trees, stats: { roads: roads.length, houses: houses.length, lamps: lamps.length, trees: trees.length, pxPerM: s } };
}
