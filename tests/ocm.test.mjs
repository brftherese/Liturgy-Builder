// The Ordo Cantus Missae (1988) propers for every day of a liturgical year, checked against the printed OCM and
// GR 1974 pages (data/ocm.json, scripts/build-ocm.py). Offline: no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { propersFor, otherMasses } from '../server/liturgy-data.js';

const gabc = JSON.parse(fs.readFileSync(new URL('../data/gabc.json', import.meta.url)));
const propers = JSON.parse(fs.readFileSync(new URL('../data/propers.json', import.meta.url)));
const slot = (r, s) => r.items.find(i => i.slot === s);
const incipit = (r, s) => slot(r, s)?.incipit;
const slots = (r) => r.items.map(i => i.slot).join(',');

test('every day of the liturgical year 2026-27 has propers with scores', async () => {
  for (let d = new Date('2026-11-29T12:00:00Z'); d <= new Date('2027-11-27T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
    const date = d.toISOString().slice(0, 10);
    if (date === '2027-03-27') { await assert.rejects(() => propersFor(date), /Holy Saturday has no Mass/); continue; }
    const r = await propersFor(date, date === '2026-12-25' ? 'night' : '');
    assert.ok(r.items.length >= (date === '2027-03-26' ? 2 : 4), `${date} ${r.celebration}: ${slots(r)}`);
    for (const item of r.items) {
      assert.ok(gabc[item.id], `${date} ${item.title} ${item.id} has no score`);
      assert.ok(item.options.some(o => o.id === item.id), `${date} ${item.title}: the chosen chant is among its options`);
    }
  }
});

test("jgabc's Sundays are unchanged (jgabc is authoritative)", async () => {
  const r = await propersFor('2026-12-13'); // Advent III
  const row = propers['Third Sunday of Advent'];
  assert.equal(slot(r, 'in').id, String(row.introitus[0].id));
  assert.equal(slot(r, 'co').id, String((Array.isArray(row.communio) ? row.communio : row.communio.B)[0].id));
  assert.equal(r.ocm, null);
});

test('Advent: before 17 December the Sunday, with the Alleluia offered for the Gradual; from 17 December each weekday its own', async () => {
  const tue = await propersFor('2026-12-15');
  assert.equal(incipit(tue, 'in'), 'Gaudete in Domino');
  assert.ok(slot(tue, 'gr').options.some(o => /Alleluia in place of the Gradual/.test(o.source)));
  const thu17 = await propersFor('2026-12-17'); // n.7: as feria 2, but GR Ostende nobis
  assert.equal(incipit(thu17, 'in'), 'Prope es tu');
  assert.equal(incipit(thu17, 'gr'), 'Ostende nobis');
  const sat19 = await propersFor('2026-12-19'); // n.10: IN Ne timeas on 19 December
  assert.equal(incipit(sat19, 'in'), 'Ne timeas Zacharia');
  const sun20 = await propersFor('2026-12-20');
  assert.equal(sun20.ocm, null); // Advent IV from jgabc
  const tue22 = await propersFor('2026-12-22'); // n.5: Ember Saturday OF and CO
  assert.equal(incipit(tue22, 'of'), 'Exsulta satis');
  assert.equal(incipit(tue22, 'co'), 'Exsultavit ut gigas');
});

test('Christmas has four Masses; the octave and Christmas weekdays follow OCM 19-28', async () => {
  await assert.rejects(() => propersFor('2026-12-25'), /four Masses/);
  assert.equal(incipit(await propersFor('2026-12-25', 'vigil'), 'in'), 'Hodie scietis');
  assert.equal(incipit(await propersFor('2026-12-25', 'dawn'), 'in'), 'Lux fulgebit hodie');
  assert.equal(incipit(await propersFor('2026-12-26'), 'co'), 'Video caelos');
  assert.equal(incipit(await propersFor('2026-12-28'), 'co'), 'Vox in Rama');
  assert.equal(incipit(await propersFor('2026-12-29'), 'co'), 'Responsum accepit Simeon');
  assert.equal(incipit(await propersFor('2027-01-06'), 'in'), 'Ecce advenit dominator'); // after Epiphany (3 January 2027)
  assert.equal(incipit(await propersFor('2027-01-02'), 'in'), 'Sapientiam sanctorum'); // Ss. Basil and Gregory, n.143
});

test('Lent: weekdays have their own chants and no Tract (OCM 32); no Alleluia', async () => {
  const mon = await propersFor('2027-02-15');
  assert.equal(incipit(mon, 'in'), 'Sicut oculi servorum');
  assert.equal(slots(mon), 'in,gr,of,co');
  const ash = await propersFor('2027-02-10');
  assert.ok(slot(ash, 'tr'), 'Ash Wednesday keeps its Tract');
  for (const date of ['2027-02-11', '2027-03-03', '2027-03-24']) {
    const r = await propersFor(date);
    assert.ok(!slot(r, 'tr') && !slot(r, 'al'), `${date}: ${slots(r)}`);
  }
  assert.equal(incipit(await propersFor('2027-03-22'), 'in'), 'Iudica Domine nocentes me');
});

test('Holy Thursday offers the Chrism Mass and the evening Mass', async () => {
  const chrism = await propersFor('2027-03-25', 'chrism');
  assert.equal(chrism.key, 'chrism-mass');
  const evening = await propersFor('2027-03-25', 'evening');
  assert.notEqual(evening.key, 'chrism-mass');
});

test('Easter: the Octave keeps Haec dies; afterwards an Alleluia, never a Gradual or Tract', async () => {
  const mon = await propersFor('2027-03-29');
  assert.equal(incipit(mon, 'in'), 'Introduxit vos Dominus');
  assert.equal(incipit(mon, 'gr'), 'Haec dies');
  assert.deepEqual(slot(mon, 'co').options.map(o => o.incipit).slice(0, 2), ['Christus resurgens', 'Surrexit Dominus']);
  const ann = await propersFor('2027-04-05'); // the Annunciation moved into Easter week
  assert.ok(!slot(ann, 'tr') && slot(ann, 'al'), slots(ann));
  assert.equal(incipit(ann, 'in'), 'Rorate... Caeli enarrant');
  for (const date of ['2027-04-13', '2027-05-04', '2027-05-12']) {
    const r = await propersFor(date);
    assert.ok(!r.items.some(i => i.title === 'Gradual' || i.title === 'Tract'), `${date}: ${r.items.map(i => i.title)}`);
    assert.ok(r.items.some(i => i.title === 'Alleluia'), date);
  }
});

test('Ordinary Time weekdays take the weekday variants of their year (OCM 141)', async () => {
  const wk1 = await propersFor('2027-01-13'); // week 1: GR "In excelso throno"
  assert.equal(incipit(wk1, 'in'), 'In excelso throno vidi');
  // 2027 is year I. ot-2-2 has GR "Iuravit" for year I.
  const mon2 = await propersFor('2027-01-18');
  assert.equal(incipit(mon2, 'gr'), 'Iuravit');
});

test('saints: own chants, Commons and kept chants as options; US saints take their Common', async () => {
  const agnes = await propersFor('2027-01-21');
  assert.equal(agnes.key, 'saint-01-21');
  assert.ok(slot(agnes, 'in').options.length > 2);
  const neumann = await propersFor('2027-01-05');
  assert.equal(neumann.key, 'common-pastors-1');
  const lawrence = await propersFor('2027-08-10');
  assert.equal(incipit(lawrence, 'gr'), 'Probasti Domine');
});

test('optional memorials, Saturday of Mary and Masses by name can be chosen', async () => {
  const day = await propersFor('2027-01-07');
  assert.ok(day.celebrations.some(c => c.use === 'raymond_of_penyafort_priest'));
  const raymond = await propersFor('2027-01-07', '', '', 'raymond_of_penyafort_priest');
  assert.equal(raymond.celebration, 'Saint Raymond of Penyafort, Priest');
  const sat = await propersFor('2027-07-10');
  assert.ok(sat.celebrations.some(c => c.use === 'common-bvm-1'));
  const funeral = await propersFor('2027-07-13', '', '', 'dead-mass');
  assert.equal(incipit(funeral, 'in'), 'Requiem aeternam');
  assert.ok(slot(funeral, 'tr'), 'the Mass for the dead keeps its Tract');
  const list = otherMasses();
  assert.ok(list.length > 60 && list.some(m => m.use === 'votive-holy-spirit'));
  await assert.rejects(() => propersFor('2027-07-13', '', '', 'no-such-mass'), /Unknown Mass/);
});

test('choose replaces one slot and keeps the others', async () => {
  const base = await propersFor('2027-01-21');
  const alt = slot(base, 'co').options.find(o => o.id !== slot(base, 'co').id);
  const chosen = await propersFor('2027-01-21', '', `co:${alt.id}`);
  assert.equal(slot(chosen, 'co').id, alt.id);
  assert.equal(slot(chosen, 'in').id, slot(base, 'in').id);
});
