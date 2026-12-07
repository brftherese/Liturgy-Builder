import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGloriaRubric, parseCreedRubric, parseReadings } from '../server/ibreviary-parser.js';
import { dayFor, propersFor } from '../server/liturgy-data.js';
import { translateChain } from '../server/translation.js';

const fixture = name => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
test('ported iBreviary fixture rubrics and readings are parsed offline', () => {
  assert.equal(parseGloriaRubric(fixture('2026-12-25_en_antiphons.html')), true);
  assert.equal(parseCreedRubric(fixture('2026-12-25_en_readings.html')), true);
  const readings = parseReadings(fixture('2026-12-25_en_readings.html'));
  assert.ok(readings.firstReading.commentary || readings.firstReading.body);
});
test('calendar rubrics and Mass choice match the requested dates', async () => {
  assert.deepEqual((await dayFor('2026-12-13')).rubrics, { gloria:false, creed:true });
  assert.equal((await dayFor('2026-12-25')).massChoiceRequired, true);
  assert.deepEqual((await dayFor('2026-12-08')).rubrics, { gloria:true, creed:true });
  const p = await propersFor('2026-12-13');
  assert.equal(p.items.find(x => x.title === 'Gradual').incipit, 'Fuit homo');
  assert.match(p.items.find(x => x.title === 'Introit').text, /Rejoice in the Lord always/);
});
test('translation chain order is stored, Missal, Douay, then AI', async () => {
  const common = { latin:'Gaudete in Domino semper Dominus prope est' };
  assert.equal((await translateChain(common, { stored:{text:'stored',status:'reviewed'}, generate:async()=>{throw Error('AI');} })).source, 'stored');
  assert.equal((await translateChain(common, { missal:{latin:'Gaudete in Domino semper Dominus prope est',english:'Missal'}, generate:async()=>{throw Error('AI');} })).source, 'missal');
  assert.equal((await translateChain({latin:'not a psalm',citation:'Ps 1:1'}, { generate:async()=> 'AI' })).source, 'ai');
});
