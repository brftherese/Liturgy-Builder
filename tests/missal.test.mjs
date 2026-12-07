import test from 'node:test';
import assert from 'node:assert/strict';
import { ibreviaryFor } from '../server/ibreviary.js';
import { propersFor } from '../server/liturgy-data.js';
import { applyMissal, latinMatches } from '../server/missal.js';

const withMissal = async (date, mass = '') => {
  const p = await propersFor(date, mass);
  return applyMissal(p.items, await ibreviaryFor(date, 'la'), await ibreviaryFor(date, 'en'));
};
const item = (items, title) => items.find((x) => x.title === title);

test('the Missal English goes only on a chant whose Latin is the same text', async () => {
  const advent = await withMissal('2026-12-13');
  assert.match(item(advent, 'Introit').text, /^Rejoice in the Lord always/);
  assert.match(item(advent, 'Communio').text, /^Say to the faint of heart/);
  const lent = await withMissal('2027-02-14');
  assert.match(item(lent, 'Introit').text, /^When he calls on me/);
  assert.notEqual(item(lent, 'Communio').translationStatus, 'reviewed', 'Scápulis suis is not "One does not live by bread alone"');
  assert.doesNotMatch(item(lent, 'Communio').text, /bread alone/);
  // iBreviary's Latin page for Christmas is the Vigil, its English the Mass during the Night: no match, no borrowed English.
  const night = await withMissal('2026-12-25', 'night');
  assert.doesNotMatch(item(night, 'Introit').text || '', /The Lord said to me/);
});

test('latinMatches ignores accents and punctuation and needs most words in order', () => {
  assert.equal(latinMatches('Gaudéte in Dómino semper : íterum dico, gaudéte', 'Gaudete in Domino semper: iterum dico, gaudete.'), true);
  assert.equal(latinMatches('Scápulis suis obumbrábit tibi', 'Non in solo pane vivit homo'), false);
});
