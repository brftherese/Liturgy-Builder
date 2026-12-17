// Builds data/proper-readings.json from Fr. Francis's Verbum Lectionary (through infinity's Verbum reader on the
// Precision): the readings of the feasts and solemnities whose readings are their own, and of the Vigil Masses. Used
// where the daily source (iBreviary, Italy's calendar) gives the Sunday or weekday instead (2027-08-15: the Assumption
// on a Sunday read the 20th Sunday's). Run on the Precision: node scripts/proper-readings-from-verbum.mjs
import fs from 'node:fs';
const INF = process.env.INFINITY_DIR || `${process.env.HOME}/infinity`;
const { liturgicalYear } = await import(`${INF}/scripts/liturgical-calendar.mjs`);
const { withVerbumBrowser } = await import(`${INF}/src/lib/office/verbum.js`);
const { resolveDay, readDayLectionary, cycleForDate } = await import(`${INF}/src/tools/verbum-readings.js`);

const IDS = ['mary_mother_of_god', 'epiphany_of_the_lord', 'baptism_of_the_lord', 'conversion_of_saint_paul_the_apostle', 'presentation_of_the_lord',
  'chair_of_saint_peter_the_apostle', 'joseph_spouse_of_mary', 'annunciation_of_the_lord', 'philip_and_james_apostles', 'matthias_apostle', 'visitation_of_mary',
  'nativity_of_john_the_baptist', 'peter_and_paul_apostles', 'thomas_apostle', 'mary_magdalene', 'transfiguration_of_the_lord', 'lawrence_of_rome_deacon',
  'assumption_of_the_blessed_virgin_mary', 'bartholomew_apostle', 'nativity_of_the_blessed_virgin_mary', 'exaltation_of_the_holy_cross', 'matthew_apostle',
  'michael_gabriel_and_raphael_archangels', 'luke_evangelist', 'simon_and_jude_apostles', 'all_saints', 'andrew_apostle',
  'immaculate_conception_of_the_blessed_virgin_mary', 'our_lady_of_guadalupe', 'john_apostle', 'holy_innocents_martyrs'];
const VIGILS = ['nativity_of_john_the_baptist', 'peter_and_paul_apostles', 'assumption_of_the_blessed_virgin_mary'];
// Not here: the Pentecost Vigil (Verbum's lookup lands on the Easter Vigil) and the Lateran (the Common of the
// Dedication, which the entry only points to); both are universal, so the daily source has them right.
// Readings that change with the Sunday cycle: one entry per year.
const CYCLED = new Set(['baptism_of_the_lord', 'transfiguration_of_the_lord']);

const BOOKS = [[/Revelation/, 'Rv'], [/first Book of Chronicles/i, '1 Chr'], [/Book of Genesis/, 'Gn'], [/Book of Exodus/, 'Ex'], [/Book of Numbers/, 'Nm'], [/Deuteronomy/, 'Dt'],
  [/second Book of Samuel/i, '2 Sm'], [/first Book of Samuel/i, '1 Sm'], [/Book of Sirach/, 'Sir'], [/Book of Wisdom/, 'Wis'], [/Book of Proverbs/, 'Prv'], [/Song of Songs/, 'Sg'],
  [/Prophet Isaiah/, 'Is'], [/Prophet Jeremiah/, 'Jer'], [/Prophet Ezekiel/, 'Ez'], [/Prophet Daniel/, 'Dn'], [/Prophet Micah/, 'Mi'], [/Prophet Malachi/, 'Mal'],
  [/Prophet Zechariah/, 'Zec'], [/Prophet Zephaniah/, 'Zep'], [/Prophet Joel/, 'Jl'], [/Book of Ecclesiastes/, 'Eccl'], [/Book of Job/, 'Jb'], [/Book of Isaiah/, 'Is'],
  [/Acts of the Apostles/, 'Acts'], [/to the Romans/, 'Rom'], [/second Letter of Saint Paul to the Corinthians/i, '2 Cor'], [/first Letter of Saint Paul to the Corinthians/i, '1 Cor'],
  [/to the Galatians/, 'Gal'], [/to the Ephesians/, 'Eph'], [/to the Philippians/, 'Phil'], [/to the Colossians/, 'Col'], [/second Letter of Saint Paul to Timothy/i, '2 Tm'],
  [/first Letter of Saint Paul to Timothy/i, '1 Tm'], [/to Titus/, 'Ti'], [/to the Hebrews/, 'Heb'], [/Letter of Saint James/, 'Jas'], [/second Letter of Saint Peter/i, '2 Pt'],
  [/first Letter of Saint Peter/i, '1 Pt'], [/first Letter of Saint John/i, '1 Jn'], [/according to Matthew/, 'Mt'], [/according to Mark/, 'Mk'], [/according to Luke/, 'Lk'],
  [/according to John/, 'Jn'], [/Thessalonians/, 'Thes']];
const SLOT = { 'FIRST READING': 'firstReading', 'SECOND READING': 'secondReading', GOSPEL: 'gospel' };

// From the Lectionary entry's text: each reading's one-line summary and its citation ("Rv 11:19a; 12:1-6a, 10ab").
export function readingsFromText(text) {
  const out = {};
  const parts = text.split(/\b(FIRST READING|SECOND READING|RESPONSORIAL PSALM|GOSPEL ACCLAMATION|ALLELUIA|VERSE BEFORE THE GOSPEL|SEQUENCE|THIRD READING|GOSPEL)\b/);
  for (let i = 1; i < parts.length; i += 2) {
    const slot = SLOT[parts[i]]; if (!slot || out[slot]) continue;
    const body = parts[i + 1];
    const m = body.match(/^\s*([\s\S]*?)\s*(?:A reading from|The beginning of)\s+(?:the\s+)?([^(]*?)\s*\(\s*([^)]*?)\s*\)/);
    if (!m) continue;
    const book = BOOKS.find(([re]) => re.test(m[2]))?.[1]; if (!book) throw new Error(`Unknown book: ${m[2]}`);
    const verses = m[3].replace(/\s*([,;])\s*/g, '$1 ').replace(/\s*[–-]\s*/g, '-').replace(/\s+/g, ' ').trim();
    out[slot] = { citation: `${book} ${verses}`, commentary: m[1].replace(/\s+([.,;:!?])/g, '$1').replace(/\s+/g, ' ').trim() };
  }
  if (!out.firstReading || !out.gospel) throw new Error('No first reading or Gospel found.');
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const years = [2027, 2028, 2029].map((y) => liturgicalYear(y));
  const cal = Object.assign({}, ...(await Promise.all(years)));
  const firstDates = (id, n) => Object.entries(cal).filter(([, d]) => d[0]?.id === id).map(([date]) => date).slice(0, n);
  const jobs = [];
  for (const id of IDS) for (const date of firstDates(id, CYCLED.has(id) ? 3 : 1)) jobs.push({ key: id, date, mass: 'day', cycle: CYCLED.has(id) ? cycleForDate(date) : '' });
  for (const id of VIGILS) { const [date] = firstDates(id, 1); jobs.push({ key: `${id}:vigil`, date, mass: 'vigil', cycle: '' }); }
  const file = new URL('../data/proper-readings.json', import.meta.url);
  // Verbum allows one browser session about 4 minutes: a run keeps what an earlier one read and does the rest.
  let kept = {}; try { kept = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const result = { ...kept, _source: 'Lectionary for Mass (USA), read from Fr. Francis\'s Verbum library by scripts/proper-readings-from-verbum.mjs. Keyed by romcal id (":vigil" for the Vigil Mass); readings that follow the Sunday cycle are under A, B and C.' };
  const failed = [];
  await withVerbumBrowser(async ({ page }) => {
    for (const job of jobs) {
      if (job.cycle ? result[job.key]?.[job.cycle] : result[job.key]) continue;
      try {
        const day = { ...cal[job.date][0], date: job.date };
        const html = await readDayLectionary(page, await resolveDay(page, day, { mass: job.mass }));
        const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
        const r = readingsFromText(text);
        if (job.cycle) (result[job.key] ||= {})[job.cycle] = r; else result[job.key] = r;
        console.error(`${job.key} ${job.cycle}: ${r.firstReading.citation} | ${r.secondReading?.citation || '-'} | ${r.gospel.citation}`);
      } catch (e) { failed.push(`${job.key}: ${e.message}`); console.error(`${job.key}: FAILED ${e.message}`); }
    }
  }, { readOnly: true });
  fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
  if (failed.length) { console.error(`Failed:\n${failed.join('\n')}`); process.exitCode = 1; }
}
