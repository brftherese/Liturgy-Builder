import test from 'node:test';
import assert from 'node:assert/strict';
import { dayFor, propersFor, gabcText, searchFeasts } from '../server/liturgy-data.js';
import { parseReadings } from '../server/readings.js';
import { applyEditOperations } from '../server/edit.js';
import { segmentText } from '../server/pdf.js';
import { translateChain } from '../server/translation.js';

test('romcal supplies the observed US celebration and cycle', async () => {
  assert.equal((await dayFor('2026-12-13')).observed.name, 'Third Sunday of Advent');
  assert.equal((await dayFor('2026-12-13')).observed.cycle, 'Year B');
  assert.match((await dayFor('2026-12-08')).observed.name, /Immaculate Conception/);
  assert.match((await dayFor('2027-01-03')).observed.name, /Epiphany/);
});

test('feast search searches forward into the next year', async () => {
  const results = await searchFeasts('Easter', '2026-12-01');
  assert.ok(results.some((x) => x.date === '2027-03-28'));
});

test('Third Sunday of Advent Year B uses the B gradual and all five propers', async () => {
  const result = await propersFor('2026-12-13');
  assert.equal(result.cycle, 'Year B');
  assert.equal(result.items.find((x) => x.title === 'Gradual').id, '424');
  assert.equal(result.items.find((x) => x.title === 'Introit').incipit, 'Gaudete in Domino');
  assert.equal(result.items.length, 5);
  assert.doesNotMatch(result.items[0].latinText, /[(){}<>]/);
});

test('USCCB HTML readings parser keeps citations and text', () => {
  const parsed = parseReadings('<div class="innerblock"><h2>Third Sunday</h2></div><p>Lectionary: 92</p><h3 class="name">First Reading</h3><p class="address">Is 35:1-6a, 10</p></header><p>The desert rejoices.</p><header class="content-header">');
  assert.equal(parsed.lectionary, '92'); assert.equal(parsed.readings[0].citation, 'Is 35:1-6a, 10'); assert.match(parsed.readings[0].text, /desert rejoices/);
});

test('edit operations preserve unrelated items and ids', () => {
  const items = [{id:'k',title:'Kyrie'},{id:'g',title:'Gloria'},{id:'r',title:'Reading'}];
  const result = applyEditOperations(items, [{op:'move',id:'g',after_id:'k'}]);
  assert.deepEqual(result.map((x) => x.id), ['k','g','r']);
  assert.deepEqual(applyEditOperations(result, [{op:'move',id:'g',after_id:'r'}]).map((x) => x.id), ['k','r','g']);
});

test('plain GABC text has no notation markup', () => {
  assert.equal(gabcText({gabc:'(c4) GAu(d)dé(te)te(f.) in(g) Dó(h)mino(i).'}), 'Gaudéte in Dómino');
});

test('PDF segmentation retains headings, page-numbered propers, and stray lines', () => {
  const result = segmentText('Introit\nDominus venit p. 12\nGloria\nSSM 123\nstray line');
  const all = result.items.flatMap((item) => [item.title, item.content]);
  for (const line of ['Introit','Dominus venit p. 12','Gloria','SSM 123','stray line']) assert.ok(all.some((value) => value.includes(line)), line);
  assert.equal(result.items.find((x) => x.title === 'Introit').content, 'Dominus venit p. 12');
});

test('translation chain prefers stored text and uses AI only after a mismatch', async () => {
  const stored = await translateChain({latin:'unrelated',citation:'Ps 1: 1'}, {stored:{text:'Stored',status:'reviewed'},generate:async()=>{throw new Error('must not call AI');}});
  assert.equal(stored.text, 'Stored');
  const ai = await translateChain({latin:'not a psalm match',citation:'Ps 1: 1'}, {generate:async()=> 'AI result'});
  assert.equal(ai.text, 'AI result'); assert.equal(ai.status, 'unreviewed');
});

test('GET /api/translations/:id reads a stored translation and never makes one', async () => {
  const { routeHandlers } = await import('../server/routes.js');
  const { readTranslations } = await import('../server/liturgy-data.js');
  const h = routeHandlers({ allowAI: () => true, ip: () => 'test', generate: async () => { throw new Error('must not call AI'); } });
  const answer = (id) => new Promise((resolve) => { const res = { code: 200, status(c) { this.code = c; return this; }, json(body) { resolve({ code: this.code, body }); } }; h.getTranslation({ params: { id } }, res); });
  const missing = await answer('no-such-chant-id');
  assert.equal(missing.code, 404);
  const [id, saved] = Object.entries(readTranslations())[0] || [];
  if (id) assert.deepEqual((await answer(id)).body, { id, ...saved });
});
