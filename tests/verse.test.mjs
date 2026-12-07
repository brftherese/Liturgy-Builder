import test from 'node:test';
import assert from 'node:assert/strict';
import { firstVerseOnly, propersFor } from '../server/liturgy-data.js';

test('Introit keeps its first psalm verse, never the Gloria Patri or a second verse', async () => {
  const sourceAndSummit = 'Gaudéte in Dómino semper. Ps. Benedixísti, Dómine, terram tuam. ℣. Remisísti iniquitátem plebis tuae. Glória Patri. E u o u a e';
  assert.equal(firstVerseOnly(sourceAndSummit), 'Gaudéte in Dómino semper. Ps. Benedixísti, Dómine, terram tuam');
  const p = await propersFor('2026-12-13');
  assert.match(p.items.find((x) => x.title === 'Introit').latinText, /Ps\. Benedixísti, Dómine, terram tuam : avertísti captivitátem Jacob$/);
});

test('no proper arrives with borrowed English: each is translated from its own Latin', async () => {
  for (const date of ['2026-12-13', '2027-02-14']) {
    for (const item of (await propersFor(date)).items) assert.notEqual(item.translationStatus, 'reviewed', `${date} ${item.title} came with English it was not translated to`);
  }
});
