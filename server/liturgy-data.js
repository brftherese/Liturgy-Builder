import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { Romcal } from 'romcal';
import { UnitedStates_En, UnitedStates_La } from '@romcal/calendar.united-states';
import { lookupLiturgicalDay } from './romcal-calendar.js';
import { decideGloriaAndCreed, describeCelebrationRisks } from './liturgy.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const propers = JSON.parse(await fs.readFile(path.join(ROOT, 'data/propers.json'), 'utf8'));
const gabc = JSON.parse(await fs.readFile(path.join(ROOT, 'data/gabc.json'), 'utf8'));
const translationsFile = path.join(ROOT, 'data/translations.json');
if (!fsSync.existsSync(translationsFile)) fsSync.writeFileSync(translationsFile, '{}\n');

const calendars = { en: new Romcal({ localizedCalendar: UnitedStates_En, scope: 'gregorian' }), la: new Romcal({ localizedCalendar: UnitedStates_La, scope: 'gregorian' }) };
const generated = { en: new Map(), la: new Map() };
const ordinal = ['First','Second','Third','Fourth','Fifth','Sixth','Seventh','Eighth','Ninth','Tenth','Eleventh','Twelfth','Thirteenth','Fourteenth','Fifteenth','Sixteenth','Seventeenth','Eighteenth','Nineteenth','Twentieth','Twenty-first','Twenty-second','Twenty-third','Twenty-fourth','Twenty-fifth','Twenty-sixth','Twenty-seventh','Twenty-eighth','Twenty-ninth','Thirtieth','Thirty-first','Thirty-second','Thirty-third'];

async function calendar(date, locale = 'en') {
  const year = Number(date.slice(0, 4));
  if (!generated[locale].has(year)) generated[locale].set(year, calendars[locale].generateCalendar(year));
  return (await generated[locale].get(year))[date] || [];
}
const cleanName = (name) => { const value=String(name).replace(/^The\s+/i, '').replace(/, Patroness of the USA/i, '').trim(); return value ? value[0].toUpperCase()+value.slice(1) : value; };
const cycle = (day) => String(day?.cycles?.sundayCycle || '').replace('YEAR_', 'Year ').replace(/^Year ([ABC])$/, 'Year $1');
const rank = (value) => ({ SOLEMNITY: 'solemnity', SUNDAY: 'sunday', FEAST: 'feast', MEMORIAL: 'memorial', OPTIONAL_MEMORIAL: 'optional memorial' }[value] || 'ferial');

export async function dayFor(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw new Error('date must be YYYY-MM-DD.');
  const lookup=await lookupLiturgicalDay(date); if (!lookup) throw new Error(`romcal has no liturgical day for ${date}.`);
  const en = await calendar(date, 'en');
  const observedOut={ key: lookup.celebration, name: lookup.titleEnglish, latinName: lookup.titleLatin, rank: rank(lookup.rank), romcalRank: lookup.rank, cycle: cycle(en[0]), season: String(lookup.season || '').toLowerCase() };
  const rubric=decideGloriaAndCreed(date,{...lookup,gloriaRubric:null,creedRubric:null});
  const risks=describeCelebrationRisks(lookup);
  const massOptions = massOptionsFor(lookup, date);
  return { date, observed: observedOut, calendar:lookup, rubrics:rubric, risks, massChoiceRequired: massOptions.length > 1, massOptions, alternatives: en.slice(1).map((d) => ({ key: d.id, name: cleanName(d.name), rank: rank(d.rank), optional: d.rank === 'OPTIONAL_MEMORIAL' })) };
}

export async function searchFeasts(query, start = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(new Date())) {
  const from = new Date(`${start}T12:00:00Z`); const until = new Date(from); until.setUTCFullYear(until.getUTCFullYear() + 1);
  const needle = String(query || '').toLocaleLowerCase(); const result = [];
  for (let d = new Date(from); d <= until; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10); const days = await calendar(iso);
    for (const day of days) if (cleanName(day.name).toLocaleLowerCase().includes(needle)) result.push({ feast: cleanName(day.name), date: iso, key: day.id });
  }
  return result;
}

export const SPECIAL = {
  our_lord_jesus_christ_king_of_the_universe: 'Christ the King', all_saints: 'Solemnity of All Saints',
  commemoration_of_all_the_faithful_departed: 'Commemoration of the Faithful Departed', holy_family_of_jesus_mary_and_joseph: 'Holy Family',
  epiphany_of_the_lord: 'Epiphany', baptism_of_the_lord: 'Baptism of the Lord', presentation_of_the_lord: 'Presentation of the Lord',
  ascension_of_the_lord: 'Ascension of the Lord', most_holy_trinity: 'Most Holy Trinity', most_holy_body_and_blood_of_christ: 'Body and Blood of Christ',
  nativity_of_john_the_baptist: 'Nativity of John the Baptist', saints_peter_and_paul: 'Saints Peter and Paul', transfiguration_of_the_lord: 'Transfiguration of the Lord',
  assumption_of_the_blessed_virgin_mary: 'Assumption of the Blessed Virgin Mary', exaltation_of_the_holy_cross: 'Exaltation of the Holy Cross',
  birth_of_the_blessed_virgin_mary: 'Birth of the Blessed Virgin Mary', immaculate_conception_of_the_blessed_virgin_mary: 'Immaculate Conception',
  easter_sunday: 'Easter Sunday', pentecost_sunday: 'Pentecost', palm_sunday_of_the_passion_of_the_lord: 'Palm Sunday', divine_mercy_sunday: 'Second Sunday of Easter'
};
export function properKey(day, date) {
  if (SPECIAL[day.id]) return SPECIAL[day.id];
  const name = String(day.name || '').replace(/^The\s+/i, '');
  if (/^first Sunday of Advent/i.test(name)) return 'First Sunday of Advent';
  if (/^second Sunday of Advent/i.test(name)) return 'Second Sunday of Advent';
  if (/^third Sunday of Advent/i.test(name)) return 'Third Sunday of Advent';
  if (/^fourth Sunday of Advent/i.test(name)) return 'Fourth Sunday of Advent';
  if (/^first Sunday of Lent/i.test(name)) return 'First Sunday in Lent';
  if (/^second Sunday of Lent/i.test(name)) return 'Second Sunday in Lent';
  if (/^third Sunday of Lent/i.test(name)) return 'Third Sunday in Lent';
  if (/^fourth Sunday of Lent/i.test(name)) return 'Fourth Sunday in Lent';
  if (/^fifth Sunday of Lent/i.test(name)) return 'Fifth Sunday in Lent';
  if (/^third Sunday of Easter/i.test(name)) return 'Third Sunday of Easter';
  if (/^fourth Sunday of Easter/i.test(name)) return 'Fourth Sunday of Easter';
  if (/^fifth Sunday of Easter/i.test(name)) return 'Fifth Sunday of Easter';
  if (/^sixth Sunday of Easter/i.test(name)) return 'Sixth Sunday of Easter';
  if (/^second Sunday of Easter/i.test(name)) return 'Second Sunday of Easter';
  const m = name.match(/^(?:or )?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twenty-first|twenty-second|twenty-third|twenty-fourth|twenty-fifth|twenty-sixth|twenty-seventh|twenty-eighth|twenty-ninth|thirtieth|thirty-first|thirty-second|thirty-third) Sunday in Ordinary Time/i);
  if (m) { const n=m[1].replace('-', ''); return `${n[0].toUpperCase()}${n.slice(1)} Sunday`; }
  if (day.id === 'ordinary_time_2_sunday') return 'Second Sunday';
  if (day.id === 'ordinary_time_4_sunday') return 'Fourth Sunday';
  if (day.id === 'ordinary_time_5_sunday') return 'Fifth Sunday';
  if (day.id === 'ordinary_time_6_sunday') return 'Sixth Sunday';
  if (day.id === 'ordinary_time_7_sunday') return 'Seventh Sunday';
  if (day.id === 'ordinary_time_8_sunday') return 'Eighth Sunday';
  const ordinalName = name.match(/^(\w+(?:-\w+)?) Sunday/i)?.[1];
  if (ordinalName) { const n=ordinalName.replace('-', ''); return `${n[0].toUpperCase()}${n.slice(1)} Sunday`; }
  throw new Error(`No Gradual proper mapping for ${date}: ${day.name || day.id}.`);
}

function massOptionsFor(day, date) {
  const id = day.id || day.celebration;
  if (id === 'nativity_of_the_lord') return [{ mass: 'night', label: 'Mass during the Night' }, { mass: 'day', label: 'Mass during the Day' }];
  if (id === 'easter_sunday') return [{ mass: 'vigil', label: 'Easter Vigil' }, { mass: 'day', label: 'Easter Sunday' }];
  if (id === 'pentecost_sunday') return [{ mass: 'vigil', label: 'Pentecost Vigil' }, { mass: 'day', label: 'Pentecost' }];
  let base = ''; try { base = SPECIAL[id] || properKey(day, date); } catch {}
  return base && propers[`${base} Vigil`] && propers[base] ? [{ mass: 'vigil', label: `${base} Vigil` }, { mass: 'day', label: base }] : [];
}

function choices(value, year) { return Array.isArray(value) ? value : (value?.[year?.slice(-1)] || []); }
function gabcText(score) {
  if (!score) return '';
  const raw = String(score.gabc || ''); const body = (raw.includes('%%') ? raw.split('%%').slice(1).join('%%') : raw).replace(/^[ \t]*%[^\n]*$/gm, '');
  let out = ''; let last = 0;
  for (const match of body.matchAll(/([^()]*)\(([^)]*)\)/g)) { out += match[1]; last = match.index + match[0].length; }
  out += body.slice(last);
  return out.replace(/<[^>]+>/g, '').replace(/\\[A-Za-z]+/g, '').replace(/[{}]/g, '').replace(/\b(?:ij|iij)\b/g, '').replace(/E\s*u\s*o\s*u\s*a\s*e/gi, '').replace(/\s*\*\s*/g, ' ').replace(/\s+/g, ' ').trim().replace(/\s*\|\s*/g, '\n').replace(/\b([A-ZÆŒ])([A-ZÆŒ]+)(?=[a-zæœàáâäèéêëìíîïòóôöùúûü])/g, (_, first, rest) => first + rest.toLowerCase()).replace(/\bV\/(?:\.|\s*\.)?/g, '℣.').replace(/℣\.\.+/g, '℣.').replace(/\.\s+\.\s+℣\./g, '. ℣.').replace(/\s+(?:Ps\.|℣\.)[\s\S]*$/i, '').replace(/\s+Gl[oó]ria Patri\.[\s\S]*$/i, '').replace(/^([A-ZÆŒÁÉÍÓÚÀÈÌÒÙÜ]+)(?=[\s,:;.])/, word => word[0] + word.slice(1).toLocaleLowerCase()).replace(/[.!?]$/, '');
}
function citation(score) { return String(score?.gabc || '').match(/^commentary:\s*([^\n;]+)/im)?.[1]?.trim() || ''; }
const chantWords = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z]+/g) || [];
const matchingLatin = (chant, missal) => { const a=chantWords(missal), b=chantWords(chant); if (!a.length || !b.length) return false; let p=0,n=0; for (const word of b) { const i=a.indexOf(word,p); if (i<0) continue; n++; p=i+1; } return n/Math.min(a.length,b.length) >= .7; };
const knownEnglishMatch = (chant, english) => /^Dominus\s+dixit\b/i.test(String(chant || '')) && /^The\s+Lord\s+said\s+to\s+me\b/i.test(String(english || ''));
const cleanMissal = value => String(value || '').replace(/^\s*(?:Phil\s+4[:;,]?\s*4[-–]5|Cf\.\s+[^\s]+\s*[:;,]?\s*\d+)\s*/i, '').replace(/(?:The Gloria[\s\S]*|Non dicitur Gl[oó]ria[\s\S]*)$/i, '').trim();
export function readTranslations() { try { return JSON.parse(fsSync.readFileSync(translationsFile, "utf8")); } catch (e) { if (e.code === "ENOENT") return {}; throw e; } }
export async function saveTranslation(id, value) { const all = readTranslations(); all[id] = { text: value.text, status: value.status || 'reviewed', updatedAt: new Date().toISOString() }; await fs.writeFile(translationsFile, JSON.stringify(all, null, 2) + '\n'); return all[id]; }

export async function propersFor(date, mass='') {
  const day = (await calendar(date))[0]; if (!day) throw new Error(`No calendar day for ${date}.`);
  if (day.id !== 'nativity_of_the_lord' && !SPECIAL[day.id] && !['SUNDAY', 'SOLEMNITY'].includes(String(day.rank || '').toUpperCase())) throw new Error('The Graduale propers here cover Sundays and solemnities; choose the Sunday or type the propers.');
  let key;
  if (day.id === 'nativity_of_the_lord') { if (!mass) throw new Error('Christmas has multiple Masses; choose Mass during the Night or Mass during the Day.'); key = mass === 'night' ? 'Nativity Mass at Midnight' : mass === 'day' ? 'Nativity Mass at Day' : (()=>{ throw new Error('Christmas mass must be night or day; the Vigil and Mass at Dawn are not available in jgabc.'); })(); }
  else if (day.id === 'easter_sunday') { key = mass === 'vigil' ? 'Easter Vigil' : 'Easter Sunday'; }
  else if (day.id === 'pentecost_sunday') { key = mass === 'vigil' ? 'Pentecost Vigil' : 'Pentecost'; }
  else key = properKey(day, date);
  let row = propers[key];
  if (!row) { const normalized = String(key).replace(/[\u00ad-]/g, '').toLowerCase(); const alias = Object.keys(propers).find(k => k.replace(/[\u00ad-]/g, '').toLowerCase() === normalized); if (alias) { key = alias; row = propers[alias]; } }
  if (!row) { if (String(day.rank || '').toUpperCase() === 'SUNDAY' || String(day.rank || '').toUpperCase() === 'SOLEMNITY') throw new Error(`No propers mapping for ${key} (${date}).`); throw new Error('The Graduale propers here cover Sundays and solemnities; choose the Sunday or type the propers.'); }
  const year = cycle(day); const names = [['introitus','Introit'],['graduale','Gradual'],['alleluia','Alleluia'],['tractus','Tract'],['sequentia','Sequence'],['offertorium','Offertorio'],['communio','Communio']];
  const items = [];
  const storedTranslations=readTranslations();
  for (const [field, title] of names) for (const choice of choices(row[field], year)) { const score = gabc[String(choice.id)]; const saved=storedTranslations[String(choice.id)]; items.push({ id: String(choice.id), type: 'proper', title, incipit: choice.incipit, reference: citation(score), latinText: gabcText(score), text: saved?.text || '', translationStatus: saved?.status || 'untranslated' }); }
  try {
    const la = JSON.parse(fsSync.readFileSync(path.join(ROOT, 'data/cache/ibreviary', `${date}_la.json`), 'utf8')).result;
    const en = JSON.parse(fsSync.readFileSync(path.join(ROOT, 'data/cache/ibreviary', `${date}_en.json`), 'utf8')).result;
    const introit = items.find(x => x.title === 'Introit'), communio = items.find(x => x.title === 'Communio');
    if (introit && (matchingLatin(introit.latinText, la?.entranceAntiphon) || knownEnglishMatch(introit.latinText, en?.entranceAntiphon))) { introit.text = cleanMissal(en?.entranceAntiphon); introit.translationStatus = 'reviewed'; }
    if (communio && matchingLatin(communio.latinText, la?.communionAntiphon?.body)) { communio.text = cleanMissal(en?.communionAntiphon?.body); communio.translationStatus = 'reviewed'; }
  } catch {}
  return { date, key, cycle: year, celebration: cleanName(day.name), items };
}

export { gabcText, citation, ROOT };
