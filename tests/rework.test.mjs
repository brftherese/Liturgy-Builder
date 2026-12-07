import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { JSDOM } from 'jsdom';
import { propersFor } from '../server/liturgy-data.js';
import { parseAntiphonAndCollect, parseCommunionAntiphonAndPrayer, parseReadings, parseGloriaRubric, parseCreedRubric, parseCelebrationTitle } from '../server/ibreviary-parser.js';

test('every Sunday in the requested calendar range has a mapped proper', async () => {
  for (let d = new Date('2026-11-29T12:00:00Z'); d <= new Date('2027-11-21T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 7)) {
    const date = d.toISOString().slice(0, 10);
    const result = await propersFor(date);
    assert.ok(result.key, date);
    assert.ok(result.items.length, date);
  }
});

test('Christmas offers its four Masses: night and day from jgabc, the vigil and dawn from the OCM', async () => {
  await assert.rejects(() => propersFor('2026-12-25'), /four Masses/);
  assert.equal((await propersFor('2026-12-25', 'night')).key, 'Nativity Mass at Midnight');
  assert.equal((await propersFor('2026-12-25', 'day')).key, 'Nativity Mass at Day');
  assert.equal((await propersFor('2026-12-25', 'dawn')).key, 'christmas-dawn');
  assert.equal((await propersFor('2026-12-25', 'vigil')).key, 'christmas-vigil');
});

test('mass-booklet parser agrees on all captured raw iBreviary pages', async (t) => {
  const source = '/home/ftherese/mass-booklet/lib/ibreviary-parser.ts';
  if (!fsSync.existsSync(source)) return t.skip(`skipped: ${source} is absent`);
  const out = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'ibreviary-parser-')), 'parser.mjs');
  try { execFileSync('npx', ['--no-install', 'esbuild', source, '--format=esm', '--platform=node', `--outfile=${out}`], { stdio: 'ignore' }); }
  catch { return t.skip('skipped: mass-booklet parser exists but npx esbuild could not build it'); }
  globalThis.document = new JSDOM('').window.document;
  globalThis.DOMParser = globalThis.document.defaultView.DOMParser;
  const theirs = await import(`file://${out}`);
  for (const lang of ['la', 'en']) for (const date of ['2026-12-13', '2027-02-14', '2026-12-25', '2026-09-06']) {
    const dir = new URL('./fixtures/ibreviary/', import.meta.url);
    const html = async page => fs.readFile(new URL(`${date}_${lang}_${page}.html`, dir), 'utf8');
    const [antiphons, communion, readings, breviary] = await Promise.all([html('antiphons'), html('communion'), html('readings'), html('breviary')]);
    assert.deepEqual(parseAntiphonAndCollect(antiphons), theirs.parseAntiphonAndCollect(antiphons), `${date} ${lang} antiphons`);
    assert.deepEqual(parseCommunionAntiphonAndPrayer(communion), theirs.parseCommunionAntiphonAndPrayer(communion), `${date} ${lang} communion`);
    assert.deepEqual(parseReadings(readings), theirs.parseReadings(readings), `${date} ${lang} readings`);
    assert.deepEqual(parseGloriaRubric(antiphons), theirs.parseGloriaRubric(antiphons), `${date} ${lang} Gloria`);
    assert.deepEqual(parseCreedRubric(readings), theirs.parseCreedRubric(readings), `${date} ${lang} Creed`);
    assert.deepEqual(parseCelebrationTitle(breviary), theirs.parseCelebrationTitle(breviary), `${date} ${lang} title`);
  }
});
