import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAntiphonAndCollect, parseCommunionAntiphonAndPrayer, parseReadings } from '../server/ibreviary-parser.js';
import { gabcText } from '../server/liturgy-data.js';
import { ordinaryItems } from '../server/ordinary.js';
import { massReadings, setMassReadingsDepsForTest } from '../server/readings.js';

test('iBreviary port preserves breaks, citation, and rubric boundaries', () => {
  const antiphons = '<div class="inner"><div><h3 class="titolo">Antiphon</h3></div><p><span class="rubrica">Phil 4: 4-5</span><br>Rejoice in the Lord always;<br>Indeed, the Lord is near.<br><span class="rubrica">The Gloria in excelsis is not said.</span></p></div>';
  assert.equal(parseAntiphonAndCollect(antiphons).entranceAntiphon, 'Rejoice in the Lord always;\nIndeed, the Lord is near.');
  const communion = '<div class="inner"><div><h3 class="titolo">Communion</h3></div><p><span class="rubrica">Cf. Is 35: 4</span><br>Say to the faint of heart: Be strong.</p><hr><p>Prayer after Communion<br>Through Christ our Lord.</p></div>';
  assert.deepEqual(parseCommunionAntiphonAndPrayer(communion).communionAntiphon, {citation:'Cf. Is 35: 4',body:'Say to the faint of heart: Be strong.'});
});

test('iBreviary reading shape exposes all five readings and commentary summaries', () => {
  const html = '<div class="inner"><p><span class="sezione">Proper readings</span></p><p><span class="titolo">First Reading</span></p><p>I rejoice heartily in the Lord.<br>Full reading.</p><p><span class="titolo">Responsorial Psalm</span></p><p>My soul rejoices in my God.</p><p><span class="titolo">Second Reading</span></p><p>May you be preserved blameless.<br>Full reading.</p><p><span class="titolo">Alleluia</span></p><p>Alleluia, alleluia.</p><p><span class="titolo">Gospel</span></p><p>There is one among you.<br>Full gospel.</p></div>';
  const r = parseReadings(html);
  assert.equal(r.firstReading.commentary, 'I rejoice heartily in the Lord.');
  assert.equal(r.secondReading.commentary, 'May you be preserved blameless.');
  assert.equal(r.psalm, 'My soul rejoices in my God.');
  assert.equal(r.verseBeforeGospel, 'Alleluia, alleluia.');
  assert.equal(r.gospel.commentary, 'There is one among you.');
});

test('readings use Evangelizo first and USCCB multi-Mass pages second', async () => {
  const calls=[]; setMassReadingsDepsForTest({request:async(url)=>{calls.push(url); if(url.includes('feed.evangelizo')) return {status:200,text:async()=>url.includes('liturgic_t')?'Sunday':'Citation'}; return {status:200,text:async()=>url.endsWith('.cfm')&& !url.match(/-(Vigil|Day)\.cfm$/)?'<a href="/bible/readings/010199-Vigil.cfm">Vigil</a><a href="/bible/readings/010199-Day.cfm">Day</a>':'<div class="innerblock"><h2>Mass</h2></div><h3 class="name">First Reading</h3><p class="address">Is 1:1</p></header><p>Text</p><header class="content-header">'};}});
  assert.equal((await massReadings('2099-01-01')).source.startsWith('Evangelizo'),true);
  setMassReadingsDepsForTest({request:async(url)=>{
    if(url.includes('feed.evangelizo')) throw new Error('offline');
    const body=url.endsWith('.cfm')&&!url.match(/-(Vigil|Day)\.cfm$/)
      ? '<a href="/bible/readings/010299-Vigil.cfm">Vigil</a><a href="/bible/readings/010299-Day.cfm">Day</a>'
      : '<div class="innerblock"><h2>Mass</h2></div><h3 class="name">First Reading</h3><p class="address">Is 1:1</p></header><p>Text</p><header class="content-header">';
    return {status:200,text:async()=>body};
  }});
  const result=await massReadings('2099-01-02'); assert.equal(result.source,'USCCB'); assert.equal(result.masses.length,2);
});

test('ordinary order includes all required parts and only uses full fixed text for Mystery of Faith', () => {
  const items=ordinaryItems({gloria:false,creed:false},'Mass XVII');
  assert.deepEqual(items.map(x=>x.title),['Kyrie','Sanctus','Mystery of Faith','Agnus Dei']);
  assert.equal(items.find(x=>x.title==='Kyrie').text,''); assert.equal(items.find(x=>x.title==='Mystery of Faith').text,'We proclaim your Death, O Lord, and profess your Resurrection until you come again.'); assert.equal(items.find(x=>x.title==='Mystery of Faith').latinText,'Mortem tuam annuntiamus, Domine, et tuam resurrectionem confitemur, donec venias.'); assert.equal(items.find(x=>x.title==='Agnus Dei').setting,'Mass XVII');
});

test('GABC keeps punctuation while removing chant notation and repeat endings', () => {
  assert.equal(gabcText({gabc:'(c4) Gaudéte in Dómino: semper, íterum dico (d) gaudéte. ij E u o u a e'}),'Gaudéte in Dómino: semper, íterum dico gaudéte');
});

test('spacing tildes in a score are not words (Christmas Vigil Communio, 2026-12-17)', () => {
  assert.equal(gabcText({ gabc: '(c4) RE(dfe)ve(f)lá(fhg)bi(g)tur(f) ~~~~~~~*~~~(;) gló(d)ri(gf)a(f) Dó(gh)mi(g)ni :(f) (:)' }), 'Revelábitur glória Dómini :');
  assert.equal(gabcText({ gabc: '(c4) Al(f)le(g)lú(h)ia.(g) .~~(;) V/.(::) Lau(f)dem(g)' }), 'Allelúia. ℣. Laudem');
});

test('the evening before a Sunday or solemnity offers its Mass; Christmas Eve offers the Vigil (2026-12-17)', async () => {
  const { eveOf, celebrationsOn, dayFor } = await import('../server/liturgy-data.js');
  assert.deepEqual(await eveOf('2026-12-24'), { next: '2026-12-25', mass: 'vigil', rank: 'solemnity', label: 'Nativity of the Lord (Christmas): Vigil Mass (evening)' });
  assert.equal((await eveOf('2026-12-19')).label, 'Fourth Sunday of Advent (evening)');
  assert.equal((await eveOf('2027-08-14')).next, '2027-08-15');
  assert.equal(await eveOf('2026-12-22'), null, 'a weekday before a weekday');
  assert.equal(await eveOf('2026-12-20'), null, 'a Sunday is not the eve of anything');
  assert.ok((await celebrationsOn('2026-12-24')).some((c) => c.use === 'eve'));
  const day = await dayFor('2026-12-24');
  assert.equal(day.observed.name, 'Advent Weekday: December 24');
  assert.equal(day.alternatives.find((a) => a.key === 'eve')?.evening, true);
});

test('each Christmas Mass, each Vigil Mass and a feast on a Sunday have their own readings (his Verbum Lectionary)', async () => {
  const { properReadings } = await import('../server/readings.js');
  assert.equal(properReadings('nativity_of_the_lord', 'vigil').firstReading.citation, 'Is 62:1-5');
  assert.equal(properReadings('nativity_of_the_lord', 'dawn').gospel.citation, 'Lk 2:15-20');
  assert.equal(properReadings('nativity_of_the_lord', 'day').gospel.citation, 'Jn 1:1-18 or 1:1-5, 9-14');
  assert.match(properReadings('assumption_of_the_blessed_virgin_mary', 'vigil').firstReading.citation, /^1 Chr 15:3-4/);
  assert.match(properReadings('assumption_of_the_blessed_virgin_mary').firstReading.citation, /^Rv 11:19a/);
  assert.match(properReadings('transfiguration_of_the_lord', '', 'Year B').gospel.citation, /^Mk 9:2-10/);
  assert.equal(properReadings('ordinary_time_20_sunday'), null);
});

test('the Assumption, John the Baptist and Peter and Paul: the eve offers the Vigil Mass, with its Ordo Cantus Missae chants', async () => {
  const { eveOf, propersFor } = await import('../server/liturgy-data.js');
  assert.equal((await eveOf('2027-08-14')).mass, 'vigil');
  assert.match((await eveOf('2027-08-14')).label, /Vigil Mass \(evening\)$/);
  const vigil = await propersFor('2027-08-15', 'vigil');
  assert.equal(vigil.items.find((i) => i.title === 'Introit').incipit, 'Vultum tuum deprecabuntur');
  assert.equal(vigil.items.find((i) => i.title === 'Communio').incipit, 'Beata viscera');
  assert.equal((await propersFor('2027-08-15')).items.find((i) => i.title === 'Introit').incipit, 'Signum magnum');
  assert.equal((await eveOf('2027-06-23')).mass, 'vigil');
});
