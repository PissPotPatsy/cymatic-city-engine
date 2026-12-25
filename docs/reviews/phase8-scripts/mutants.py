# Mutation driver of the Phase 8 review. Run it on a scratch copy of the repository, never on a worktree:
#   python3 mutants.py <copy> [names…]
# Each mutant replaces one exact string, runs whole test files, and is undone before the next.
import subprocess, sys, time

R = sys.argv[1].rstrip('/') + '/'
L, I, U, E, O, Z, B = 'src/layers.js', 'src/infrastructure.js', 'src/underworld.js', 'src/cymatic-engine.js', 'src/adapters/octave.js', 'src/adapters/resonance.js', 'bin/cymatic.mjs'
M = [
    # 1.7.9
    ('A1', L, "ls.fromDepth + D + LAYER_RULES.lift.sump)", "ls.fromDepth + D)", ['layers']),
    ('A2', L, "(a === 'sewer' && b === 'lift' && (A.a === B.node || A.b === B.node)) || (a === 'lift' && b === 'sewer' && (B.a === A.node || B.b === A.node))", "(a === 'sewer' && b === 'lift') || (a === 'lift' && b === 'sewer')", ['layers']),
    ('A3', L, "visit(li, ei, lj, ej, [[0, same ? 0 : 1], [1, same ? 1 : 0]], { edge: A.edge })", "visit(li, ei, lj, ej, [[0, 0], [1, 1]], { edge: A.edge })", ['layers']),
    ('A4', I, "pts.push([0, need], [1, need]);", "pts.push([1, need]);", ['layers']),
    ('A5', I, "if (b === undefined || short[j] < short[b] - 1e-9) best.set(c.i, j);", "if (b === undefined) best.set(c.i, j);", ['layers']),
    ('A6', I, "Math.max(m, req - fallTo * f), 0), crossDown", "Math.max(m, req), 0), crossDown", ['layers', 'time']),
    ('A7', U, "(run.len >= D.minSegment || run.shaft)", "(run.len >= D.minSegment)", ['deeps']),
    ('A8', E, " && (slim == null || slim <= w.slendernessLimit + 1e-6) && !(arc", " && !(arc", ['wards']),
    ('A9', E, " && !(arc && steps && steps[i] > w.terraceLimit + 1e-6);", ";", ['wards']),
    ('A10', I, "utilidors, liftStations: sewer.liftStations }), foundationLayer(layout)];\n      const route", "utilidors }), foundationLayer(layout)];\n      const route", ['layers']),
    ('A11', 'src/export.js', "? Math.max(m, x.floor) : m), 0)", "? Math.min(m, x.floor) : m), 99)", ['formats']),
    ('A12', U, "  if (within(d)) for (const si of [...chosen]) {", "  if (false) for (const si of [...chosen]) {", ['deeps']),
    # Phase 8
    ('B1', O, "street: 90 }", "street: 110 }", ['adapters']),
    ('B2', O, "ch = vr >= vs ?", "ch = vr > vs ?", ['adapters']),
    ('B3', O, "square ? Math.max(Math.abs(nx), Math.abs(ny)) > 1 :", "false ? 0 :", ['adapters']),
    ('B4', O, "dist[p[1] * MAP_N + p[0]] - dist[q[1] * MAP_N + q[0]]", "dist[q[1] * MAP_N + q[0]] - dist[p[1] * MAP_N + p[0]]", ['adapters']),
    ('B5', O, "      if (chosen.some((q) => Math.abs(q[0] - t.p[0]) < MAP_N * CELL && Math.abs(q[2] - t.p[2]) < MAP_N * CELL)) continue;\n", "", ['adapters']),
    ('B6', O, "Math.max(width / 2, 0.75 * CELL)", "width / 2", ['adapters']),
    ('B7', O, "[[1, 0, 0], [0, 1, 90], [-1, 0, 180], [0, -1, 270]]", "[[1, 0, 0], [0, 1, 270], [-1, 0, 180], [0, -1, 90]]", ['adapters']),
    ('B8', O, "for (let c = 0; c < open.length; c++) if (dist[c] < 0) open[c] = 0;", "", ['adapters']),
    ('B9', Z, "taken.some((t) => rectsMeet(room, t))", "taken.some((t) => rectsMeet(box, t))", ['adapters']),
    ('B10', Z, "< 380 * 380", "< 80 * 80", ['adapters']),
    ('B11', B, "cityName: a.flags.cityName })", "})", ['adapters', 'cli']),
    ('B12', B, "w: a.flags.cells[0], h: a.flags.cells[1]", "w: a.flags.cells[1], h: a.flags.cells[0]", ['adapters', 'cli']),
    # on this review's own fixes
    ('F1', O, "free[c] = 0; free[exit] = 0;", "free[c] = 0;", ['adapters']),
    ('F2', O, "else if (walk[c] < 0) open[c] = 0;", "", ['adapters']),
    ('F3', I, "Math.max(coverAt(p), crossDown, ud +", "Math.max(coverAt(p), ud +", ['terrain']),
    ('F4', I, "Math.max(m, p.upDepth, p.downDepth), 0);", "Math.max(m, p.downDepth), 0);", ['terrain']),
    ('F5', Z, " || [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].some(([x, y]) => segDist(x, y, a[0], a[1], b[0], b[1]) < d)", "", ['adapters']),
]
want = set(sys.argv[2:])
for name, f, a, b, tests in M:
    if want and name not in want:
        continue
    src = open(R + f).read()
    if src.count(a) != 1:
        print(name, 'PATTERN FOUND', src.count(a), 'TIMES', flush=True)
        continue
    open(R + f, 'w').write(src.replace(a, b))
    t, res = time.time(), 'SURVIVED'
    try:
        for x in tests:
            r = subprocess.run(['node', '--test', f'test/{x}.test.mjs'], cwd=R, capture_output=True, text=True)
            bad = [l[:120] for l in r.stdout.split('\n') if l.startswith('not ok')]
            if bad:
                res = f'CAUGHT by {x}: {bad[0]}'
                break
    finally:
        open(R + f, 'w').write(src)
    print(name, res, f'{time.time() - t:.0f}s', flush=True)
