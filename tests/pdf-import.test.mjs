import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { importPdf, checkStructured } from '../server/pdf.js';

// A program laid out like Christina's Third Sunday of Advent one (2026-12-08): two-column hymn verses, chant
// headings with citations on the right.
const pdf = fs.readFileSync(new URL('./fixtures/advent3-program.pdf', import.meta.url));

test('the AI only sorts the PDF text: hymns, propers and details come back as items, anything invented is dropped', async () => {
  let asked = '';
  const generate = async (text, { job }) => { asked = text; assert.equal(job, 'pdf'); return JSON.stringify({
    metadata: { date: '2026-12-13', occasion: 'Third Sunday of Advent', celebrant: 'Fr. Francis Therese Krautter, CSJ', time: '10:00 AM' },
    items: [
      { type: 'hymn', title: 'Opening Hymn', subtitle: 'Come, Thou Long Expected Jesus', content: '', metadata: { tune: 'HYFRYDOL', pageNumber: '301' } },
      { type: 'proper', title: 'Introit', content: 'Rejoice in the Lord always; again I say, rejoice. Let your forbearance be known to all.', metadata: { reference: 'Phil 4:4-6; V Ps 85(84):2', latinContent: 'Gaudete in Domino semper: iterum dico, gaudete.' } },
      { type: 'reading', title: 'First Reading', content: '', metadata: { reference: 'Is 61:1-2a, 10-11' } },
      { type: 'hymn', title: 'Recessional Hymn', subtitle: 'O Come, O Come, Emmanuel', content: '', metadata: { pageNumber: '999', tune: 'GENEVAN 42' } },
    ] }); };
  const r = await importPdf(pdf, { generate });
  assert.match(asked, /1\. Come, thou long expected Jesus, born to set thy people free;/, 'verses read down each column, not across');
  assert.equal(r.source, 'ai');
  assert.deepEqual(r.items.map((i) => i.title), ['Opening Hymn', 'Introit', 'First Reading', 'Recessional Hymn']);
  assert.equal(r.items[0].subtitle, 'Come, Thou Long Expected Jesus');
  assert.equal(r.items[1].metadata.slot, 'in');
  assert.equal(r.items[3].subtitle, undefined, 'a hymn name not in the PDF is dropped');
  assert.equal(r.items[3].metadata.pageNumber, undefined, 'so is a number not in it');
  assert.equal(r.items[3].metadata.tune, 'GENEVAN 42');
  assert.equal(r.metadata.date, '2026-12-13');
  assert.equal(r.metadata.occasion, 'Third Sunday of Advent');
});

test('without the AI the headings split the same text, and no hymn number line becomes an item of its own', async () => {
  const r = await importPdf(pdf, { generate: async () => { throw new Error('AI is busy'); } });
  assert.equal(r.source, 'headings');
  const titles = r.items.map((i) => i.title);
  assert.ok(titles.includes('OPENING HYMN') && titles.includes('KYRIE'), titles.join(' / '));
  assert.ok(!titles.some((t) => /^SSM/.test(t)), titles.join(' / '));
});

test('a non-JSON or near-empty answer falls back to the headings', async () => {
  assert.equal((await importPdf(pdf, { generate: async () => 'Sorry, I cannot.' })).source, 'headings');
  assert.equal(checkStructured({ items: [{ title: 'Introit', metadata: { reference: 'Mt 99:1' } }] }, 'Introit Phil 4:4').items[0].metadata.reference, undefined);
  assert.equal(checkStructured({ items: [], metadata: { occasion: 'THIRD SUNDAY OF ADVENT' } }, 'THIRD SUNDAY OF ADVENT').metadata.occasion, 'Third Sunday of Advent');
});
