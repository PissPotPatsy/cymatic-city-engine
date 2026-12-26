import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toGLB } from '../src/export.js';
import { zipStore, crc32, fieldPreview, generateCity } from '../src/cymatic-engine.js';

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
});

test('zipStore writes an archive that Python zipfile validates and reads back', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zip-'));
  const path = join(dir, 'a.zip');
  writeFileSync(path, zipStore([{ name: 'city.obj', text: 'v 0 0 0\n' }, { name: 'notes/ré.txt', text: 'hé' }]));
  const out = execFileSync('python3', ['-c',
    'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip()); print(z.read("notes/ré.txt").decode())', path]).toString();
  assert.equal(out.trim(), 'None\nhé');
});

test('fieldPreview reproduces the field the city was built from', () => {
  const params = { plate: 'circle', preset: 'town', frequency: 432 };
  const L = generateCity(params), F = fieldPreview(params);
  for (const [u, v] of [[0.1, 0.2], [-0.5, 0.3], [0.7, -0.1]]) {
    assert.ok(Math.abs(L.field.at(u, v).S - F.at(u, v).S) < 1e-12);
  }
});

// GODOT=/path/to/Godot_v4.6.2 runs Godot's own importer on an export (Phase 6's open check, done in Phase 8d)
test('Godot imports a city: every building and street arrives as a mesh', { skip: process.env.GODOT ? false : 'set GODOT to a Godot 4.3 or later' }, () => {
  const file = join(mkdtempSync(join(tmpdir(), 'godot-')), 'town.glb'), L = generateCity({ frequency: 432, preset: 'town' });
  writeFileSync(file, toGLB(L));
  const out = execFileSync(process.env.GODOT, ['--headless', '--script', fileURLToPath(new URL('../scripts/godot/check_import.gd', import.meta.url)), '--', file], { encoding: 'utf8', timeout: 120000 });
  const [, meshes] = out.match(/town\.glb: OK \| \d+ nodes, (\d+) meshes/);
  assert.ok(+meshes >= L.buildings.length, out);
});
