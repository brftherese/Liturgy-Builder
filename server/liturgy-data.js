import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { Romcal } from 'romcal';
import { UnitedStates_En, UnitedStates_La } from '@romcal/calendar.united-states';
import { lookupLiturgicalDay } from './romcal-calendar.js';
import { decideGloriaAndCreed, describeCelebrationRisks } from './liturgy.js';
import { SLOTS, SLOT_TITLE, dayFacts, ocmLayer, jgabcLayer, saintKey, saintKeyByTitle, commonKeys, temporeLayers, compose } from './ocm.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const propers = JSON.parse(await fs.readFile(path.join(ROOT, 'data/propers.json'), 'utf8'));
const gabc = JSON.parse(await fs.readFile(path.join(ROOT, 'data/gabc.json'), 'utf8'));
const ocm = JSON.parse(await fs.readFile(path.join(ROOT, 'data/ocm.json'), 'utf8'));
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
// The late-Advent weekdays (Dec 17-24) are named by date alone ("December 24"), which reads like no title at all on a
// worship aid (2026-12-17, Christina's Dec 24 program): they say what day they are.
const LATE_ADVENT = /^advent_december_(1[7-9]|2[0-4])$/;
const dayName = (id, name) => LATE_ADVENT.test(String(id || '')) && /^December \d+$/i.test(String(name || '').trim()) ? `Advent Weekday: ${String(name).trim()}` : name;
const cycle = (day) => String(day?.cycles?.sundayCycle || '').replace('YEAR_', 'Year ').replace(/^Year ([ABC])$/, 'Year $1');
const rank = (value) => ({ SOLEMNITY: 'solemnity', SUNDAY: 'sunday', FEAST: 'feast', MEMORIAL: 'memorial', OPTIONAL_MEMORIAL: 'optional memorial' }[value] || 'ferial');

export async function dayFor(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw new Error('date must be YYYY-MM-DD.');
  const lookup=await lookupLiturgicalDay(date); if (!lookup) throw new Error(`romcal has no liturgical day for ${date}.`);
  const en = await calendar(date, 'en');
  const observedOut={ key: lookup.celebration, name: dayName(lookup.celebration, lookup.titleEnglish), latinName: lookup.titleLatin, rank: rank(lookup.rank), romcalRank: lookup.rank, cycle: cycle(en[0]), season: String(lookup.season || '').toLowerCase() };
  const rubric=decideGloriaAndCreed(date,{...lookup,gloriaRubric:null,creedRubric:null});
  const risks=describeCelebrationRisks(lookup);
  const massOptions = massOptionsFor(lookup, date);
  return { date, observed: observedOut, calendar:lookup, rubrics:rubric, risks, massChoiceRequired: massOptions.length > 1, massOptions, alternatives: [...en.slice(1).map((d) => ({ key: d.id, name: cleanName(d.name), rank: rank(d.rank), optional: d.rank === 'OPTIONAL_MEMORIAL' })), ...((eve) => eve ? [{ key: 'eve', name: eve.label, rank: eve.rank, evening: true }] : [])(await eveOf(date))] };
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
  easter_sunday: 'Easter Sunday', pentecost_sunday: 'Pentecost', palm_sunday_of_the_passion_of_the_lord: 'Palm Sunday', divine_mercy_sunday: 'Second Sunday of Easter',
  // jgabc's other non-Sunday Masses (1 January fell through until 2026-12-06).
  mary_mother_of_god: 'Blessed Virgin Mary', ash_wednesday: 'Ash Wednesday', annunciation_of_the_lord: 'Annunciation of the Lord',
  thursday_of_the_lords_supper: 'Maundy Thursday', holy_thursday: 'Maundy Thursday', friday_of_the_passion_of_the_lord: 'Good Friday',
  presentation_of_the_blessed_virgin_mary: 'Presentation of the Blessed Virgin Mary'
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

// A solemnity of the saints with its own Vigil Mass in the Ordo Cantus Missae (John the Baptist, Peter and Paul, the
// Assumption): offered on its eve, not as a choice on the day itself.
const saintVigil = (day, date) => String(day?.rank).toUpperCase() === 'SOLEMNITY' && ocm.masses[`saint-${String(date).slice(5)}-vigil`] ? `saint-${String(date).slice(5)}-vigil` : '';

function massOptionsFor(day, date) {
  const id = day.id || day.celebration;
  if (id === 'nativity_of_the_lord') return [{ mass: 'vigil', label: 'Vigil Mass' }, { mass: 'night', label: 'Mass during the Night' }, { mass: 'dawn', label: 'Mass at Dawn' }, { mass: 'day', label: 'Mass during the Day' }];
  if (id === 'holy_thursday') return [{ mass: 'chrism', label: 'Chrism Mass' }, { mass: 'evening', label: "Evening Mass of the Lord's Supper" }];
  if (id === 'easter_sunday') return [{ mass: 'vigil', label: 'Easter Vigil' }, { mass: 'day', label: 'Easter Sunday' }];
  if (id === 'pentecost_sunday') return [{ mass: 'vigil', label: 'Pentecost Vigil' }, { mass: 'day', label: 'Pentecost' }];
  let base = ''; try { base = SPECIAL[id] || properKey(day, date); } catch {}
  return base && propers[`${base} Vigil`] && propers[base] ? [{ mass: 'vigil', label: `${base} Vigil` }, { mass: 'day', label: base }] : [];
}

function choices(value, year) { return Array.isArray(value) ? value : (value?.[year?.slice(-1)] || []); }
// The Introit and Communio stop before their psalm verse and the Gloria Patri; the Gradual, Alleluia, Tract and
// Offertory keep their verses (℣.), which are part of the chant.
const ANTIPHONS = new Set(['Introit', 'Communio']);
// The owner, 2026-12-06: "we don't need the doxology each time, but we do want the first of the psalm verses
// (not more than that if a source and summit version provides more)". So the Introit and Communio keep the
// antiphon and their first psalm verse, and drop the Gloria Patri and any further verses.
export function firstVerseOnly(text) {
  let out = String(text).replace(/\s+Gl[oó]ria Patri\b[\s\S]*$/i, '');
  const first = out.search(/\s(?:Ps\.|℣\.)\s/);
  if (first >= 0) {
    const next = out.slice(first + 4).search(/\s(?:Ps\.|℣\.)\s/);
    if (next >= 0) out = out.slice(0, first + 4 + next);
  }
  return out.trim().replace(/[.!?]$/, '');
}
function gabcText(score, title = '') {
  if (!score) return '';
  const raw = String(score.gabc || ''); const body = (raw.includes('%%') ? raw.split('%%').slice(1).join('%%') : raw).replace(/^[ \t]*%[^\n]*$/gm, '');
  let out = ''; let last = 0;
  for (const match of body.matchAll(/([^()]*)\(([^)]*)\)/g)) { out += match[1]; last = match.index + match[0].length; }
  out += body.slice(last);
  // A run of ~ in the text is spacing in the score, not words (Christmas Vigil Communio: "Revelábitur ~~~~~~~ ~~~ glória", 2026-12-17).
  const text = out.replace(/~+/g, '').replace(/<[^>]+>/g, '').replace(/\\[A-Za-z]+/g, '').replace(/[{}]/g, '').replace(/\b(?:ij|iij)\b/g, '').replace(/E\s*u\s*o\s*u\s*a\s*e/gi, '').replace(/\s*\*\s*/g, ' ').replace(/\s+/g, ' ').trim().replace(/\s*\|\s*/g, '\n').replace(/\b([A-ZÆŒ])([A-ZÆŒ]+)(?=[a-zæœàáâäèéêëìíîïòóôöùúûü])/g, (_, first, rest) => first + rest.toLowerCase()).replace(/\bV\/(?:\.|\s*\.)?/g, '℣.').replace(/℣\.\.+/g, '℣.').replace(/\.\s+\.\s+℣\./g, '. ℣.').replace(/^([A-ZÆŒÁÉÍÓÚÀÈÌÒÙÜ]+)(?=[\s,:;.])/, word => word[0] + word.slice(1).toLocaleLowerCase()).replace(/[.!?]$/, '');
  return ANTIPHONS.has(title) ? firstVerseOnly(text) : text;
}
function citation(score) { return String(score?.gabc || '').match(/^commentary:\s*([^\n;]+)/im)?.[1]?.trim() || ''; }
export function readTranslations() { try { return JSON.parse(fsSync.readFileSync(translationsFile, "utf8")); } catch (e) { if (e.code === "ENOENT") return {}; throw e; } }
export async function saveTranslation(id, value) { const all = readTranslations(); all[id] = { text: value.text, status: value.status || 'reviewed', updatedAt: new Date().toISOString() }; await fs.writeFile(translationsFile, JSON.stringify(all, null, 2) + '\n'); return all[id]; }

function jgabcRow(key) {
  if (!key) return null;
  if (propers[key]) return { key, row: propers[key] };
  const normalized = String(key).replace(/[­-]/g, '').toLowerCase();
  const alias = Object.keys(propers).find(k => k.replace(/[­-]/g, '').toLowerCase() === normalized);
  return alias ? { key: alias, row: propers[alias] } : null;
}
// The Sunday whose chants a weekday repeats (OCM n.19), named by season and week so that a feast kept on the Sunday
// (Holy Family, Baptism, Trinity, Christ the King) does not stand in for the Sunday's own chants.
function weekSundayKey(f) {
  if (f.season === 'ADVENT') return `${ordinal[f.week - 1]} Sunday of Advent`;
  if (f.season === 'EASTER') return `${ordinal[f.week - 1]} Sunday of Easter`;
  if (f.season === 'ORDINARY') return `${ordinal[f.week - 1]} Sunday`;
  return null;
}
const usageOf = (id) => gabc[String(id)]?.officePart || '';
const isJgabcDay = (day) => day.id === 'nativity_of_the_lord' || SPECIAL[day.id] || ['SUNDAY', 'SOLEMNITY'].includes(String(day.rank || '').toUpperCase());
function parseChoose(value) { const out = {}; for (const bit of String(value || '').split(',')) { const [slot, id] = bit.split(':'); if (slot && id) out[slot.trim().toLowerCase()] = id.trim(); } return out; }

// Every Mass the reader may pick on this date instead of the default: the day's other celebrations (optional
// memorials), Saturday of the BVM in Ordinary Time, and the Commons that fit the saint.
async function celebrationsFor(date, f, en) {
  const out = en.map(d => ({ use: d.id, label: cleanName(dayName(d.id, d.name)), rank: rank(d.rank) }));
  const eve = await eveOf(date); if (eve) out.push({ use: 'eve', label: eve.label, rank: eve.rank });
  if (f.season === 'ORDINARY' && f.dow === 6 && !en.some(d => ['MEMORIAL', 'FEAST', 'SOLEMNITY'].includes(String(d.rank)))) out.push({ use: 'common-bvm-1', label: 'Saturday Memorial of the Blessed Virgin Mary', rank: 'optional memorial' });
  return out;
}

const plusDay = (date) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const HIGH = new Set(['SUNDAY', 'SOLEMNITY']);
/** The evening before a Sunday or solemnity: its Mass, as a choice for this date (its Vigil Mass where it has one). Null
 *  when tomorrow is neither, or today is one itself. */
export async function eveOf(date) {
  const today = (await calendar(date))[0], next = plusDay(date), tomorrow = (await calendar(next))[0];
  if (!tomorrow || !HIGH.has(String(tomorrow.rank).toUpperCase()) || HIGH.has(String(today?.rank).toUpperCase())) return null;
  const vigil = massOptionsFor(tomorrow, next).some((m) => m.mass === 'vigil') || !!saintVigil(tomorrow, next);
  return { next, mass: vigil ? 'vigil' : '', rank: rank(tomorrow.rank), label: `${cleanName(dayName(tomorrow.id, tomorrow.name))}${vigil ? ': Vigil Mass' : ''} (evening)` };
}
/** The Masses offered on a date (the Chants chooser's list). */
export async function celebrationsOn(date) { const en = await calendar(date); return celebrationsFor(date, dayFacts(en[0], date), en); }

export async function propersFor(date, mass = '', choose = '', use = '') {
  const en = await calendar(date); const day = en[0]; if (!day) throw new Error(`No calendar day for ${date}.`);
  const la = await calendar(date, 'la');
  const f = dayFacts(day, date); const year = cycle(day);
  let celebration = day, massKey = '', layers = [];
  const chosenRomcal = use && en.find(d => d.id === use);
  if (use && !chosenRomcal && !ocm.masses[use]) throw new Error(`Unknown Mass "${use}".`);
  if (chosenRomcal) celebration = chosenRomcal;
  const sundayRow = jgabcRow(weekSundayKey(f));
  const sunday = sundayRow ? jgabcLayer(sundayRow.row, sundayRow.key, year) : null;
  if (day.id === 'holy_saturday' && !use) throw new Error('Holy Saturday has no Mass during the day. The Easter Vigil is on Easter Sunday (choose the Vigil there).');
  // In Easter time a Mass without an Alleluia of its own takes the Sunday's (any chant of the season may be sung).
  if (f.season === 'EASTER' && sunday) layers.push({ ...sunday, only: ['al'] });

  if (use && ocm.masses[use]) {
    // A votive, ritual, funeral or common Mass chosen by name.
    massKey = use; layers.push(ocmLayer(ocm, use));
  } else if (celebration === day && mass === 'vigil' && saintVigil(day, date)) {
    massKey = saintVigil(day, date); layers.push(ocmLayer(ocm, massKey));
  } else if (celebration === day && day.id === 'holy_thursday' && mass === 'chrism') {
    massKey = 'chrism-mass'; layers.push(ocmLayer(ocm, 'chrism-mass'));
  } else if (celebration === day && isJgabcDay(day)) {
    let key;
    if (day.id === 'nativity_of_the_lord') {
      if (!mass) throw new Error('Christmas has four Masses; choose the Vigil, Night, Dawn or Day.');
      if (mass === 'vigil' || mass === 'dawn') { massKey = `christmas-${mass}`; layers.push(ocmLayer(ocm, massKey)); }
      else if (mass === 'night' || mass === 'day') key = mass === 'night' ? 'Nativity Mass at Midnight' : 'Nativity Mass at Day';
      else throw new Error('Christmas Mass must be vigil, night, dawn or day.');
    } else if (day.id === 'easter_sunday') key = mass === 'vigil' ? 'Easter Vigil' : 'Easter Sunday';
    else if (day.id === 'pentecost_sunday') key = mass === 'vigil' ? 'Pentecost Vigil' : 'Pentecost';
    else { try { key = properKey(day, date); } catch { key = null; } }
    if (!layers.some(l => !l.only)) {
      const hit = jgabcRow(key);
      if (hit) {
        massKey = hit.key;
        // A feast of the saints' cycle in Easter time takes its own paschal Alleluia from the OCM row (e.g. the
        // Annunciation in Easter week: GR p.553 "T.P. Alleluia").
        if (f.season === 'EASTER' && String(day.cycles?.properCycle) === 'PROPER_OF_SAINTS') {
          const own = saintKey(ocm, day, la[0]?.name) || saintKeyByTitle(ocm, la[0]?.name);
          if (own) layers.push({ ...ocmLayer(ocm, own), only: ['al'] });
        }
        layers.push(jgabcLayer(hit.row, hit.key, year));
      }
      else if (['SUNDAY'].includes(String(day.rank).toUpperCase())) throw new Error(`No propers mapping for ${key} (${date}).`);
    }
  }
  if (!layers.some(l => !l.only) && String(celebration.properCycle || celebration.cycles?.properCycle) === 'PROPER_OF_SAINTS') {
    // A saint: the OCM's own chants, with the Commons and the older chants kept for that day as alternatives.
    const latin = la.find(d => d.id === celebration.id)?.name;
    const own = saintKey(ocm, celebration, latin) || saintKeyByTitle(ocm, latin);
    if (own) { massKey = own; layers.push(ocmLayer(ocm, own)); }
    for (const k of commonKeys(ocm, celebration.commonsDef || [], { name: celebration.name, paschal: f.season === 'EASTER' })) { layers.push({ ...ocmLayer(ocm, k), altOnly: !!own || layers.length > 0 }); if (!massKey) massKey = k; }
    for (const k of Object.keys(ocm.masses).filter(k => k.startsWith('kept-') && ocm.masses[k].date === date.slice(5))) layers.push({ ...ocmLayer(ocm, k), altOnly: true });
    if (!layers.some(l => !l.altOnly && !l.only)) layers.push(...temporeLayers(ocm, f, sunday)); // no saint chants at all: the weekday's
  }
  if (!layers.some(l => !l.only)) { massKey = massKey || `tempore`; layers.push(...temporeLayers(ocm, f, sunday)); }
  if (!layers.some(l => !l.only)) throw new Error(`No propers for ${date} (${day.name}).`);

  const slots = compose(layers, f, { choose: parseChoose(choose), massKey, usageOf });
  const storedTranslations = readTranslations();
  const items = [];
  for (const slot of SLOTS) {
    const s = slots[slot]; if (!s) continue;
    const chosen = s.chosen; const score = gabc[String(chosen.id)];
    const title = slot === 'gr' && usageOf(chosen.id) === 'al' ? 'Alleluia' : SLOT_TITLE[slot];
    const saved = storedTranslations[String(chosen.id)];
    items.push({ id: String(chosen.id), type: 'proper', slot, title, incipit: chosen.incipit, reference: citation(score), latinText: gabcText(score, title === 'Alleluia' ? 'Alleluia' : SLOT_TITLE[slot]), text: saved?.text || '', translationStatus: saved?.status || 'untranslated',
      ...(chosen.psalm ? { psalm: chosen.psalm } : {}), ...(chosen.note ? { note: chosen.note } : {}), ocm: chosen.ocm || s.ocm || null,
      options: s.options.map(o => ({ id: String(o.id), incipit: o.incipit, source: (o.src === 'jgabc' && !o.alt ? 'Graduale' : (o.ocm ? `OCM ${o.ocm}` : 'OCM')) + (o.note ? ` · ${o.note}` : ''), mass: ocm.masses[o.layer]?.title || o.layer, group: optionGroup(o, massKey) })) });
  }
  const main = layers.find(l => !l.altOnly && !l.only) || layers[0];
  return { date, key: massKey || main.key, ocm: main.ocm || null, cycle: year, weekdayYear: f.year, celebration: cleanName(dayName(celebration.id, celebration.name)), use: use || '', celebrations: await celebrationsFor(date, f, en), items };
}

// The Masses a reader may choose by name on any day (ritual, for various needs, votive, for the dead, the Commons),
// grouped for the Details panel. Labels are English, from the OCM key; the OCM title (Latin) goes alongside.
const GROUPS = [['ritual-', 'Ritual Masses'], ['diversa-', 'For various needs'], ['votive-', 'Votive Masses'], ['dead-', 'For the dead'], ['common-', 'Commons']];
const LABELS = {
  'ritual-dedication-day': 'Anniversary of dedication', 'diversa-any-need': 'For any need', 'diversa-civil-new-year': 'Beginning of the civil year',
  'votive-bvm-advent': 'Blessed Virgin Mary (Advent)', 'votive-bvm-nativity': 'Blessed Virgin Mary (Christmas time)', 'votive-bvm-easter': 'Blessed Virgin Mary (Easter time)',
  'votive-bvm-per-annum-after-baptism': 'Blessed Virgin Mary (Ordinary Time, I)', 'votive-bvm-per-annum-pentecost-A': 'Blessed Virgin Mary (Ordinary Time, II)',
  'votive-bvm-per-annum-pentecost-B': 'Blessed Virgin Mary (Ordinary Time, III)', 'votive-bvm-per-annum-pentecost-C': 'Blessed Virgin Mary (Ordinary Time, IV)',
  'votive-eucharist-eternal-priest': 'Jesus Christ, Eternal High Priest', 'votive-peter-paul-vigil': 'Ss. Peter and Paul (vigil)', 'votive-peter-paul-dedication': 'Dedication of the Basilicas of Ss. Peter and Paul',
  'dead-mass': 'Mass for the dead', 'dead-child': 'Funeral of a baptized child', 'dead-funeral-rite': 'Funeral rite (procession, commendation, In paradisum)',
  'ritual-abbot-blessing': 'Blessing of an abbot or abbess', 'ritual-virgins-profession': 'Consecration of virgins; religious profession',
  'diversa-church': 'For the Church', 'diversa-pope': 'For the Pope', 'diversa-bishop': 'For the Bishop', 'diversa-electing-pope-bishop': 'For the election of a Pope or Bishop',
  'diversa-council': 'For a council or synod', 'diversa-priests': 'For priests', 'diversa-vocations': 'For vocations', 'diversa-christian-unity': 'For Christian unity',
  'diversa-evangelization': 'For the evangelization of peoples', 'diversa-persecuted': 'For persecuted Christians', 'diversa-spiritual-meeting': 'For a spiritual or pastoral meeting',
  'diversa-peace-justice': 'For peace and justice', 'diversa-war': 'In time of war or civil disturbance', 'diversa-labour': 'For the sanctification of human labour',
  'diversa-sowing': 'At seedtime', 'diversa-harvest': 'After the harvest', 'diversa-famine': 'In time of famine', 'diversa-refugees': 'For refugees and exiles',
  'diversa-sick': 'For the sick', 'diversa-thanksgiving': 'In thanksgiving', 'diversa-forgiveness': 'For the forgiveness of sins', 'diversa-good-death': 'For a holy death',
  'votive-trinity': 'Holy Trinity', 'votive-cross': 'Holy Cross', 'votive-eucharist': 'Holy Eucharist', 'votive-holy-name': 'Holy Name of Jesus', 'votive-precious-blood': 'Precious Blood',
  'votive-sacred-heart': 'Sacred Heart', 'votive-holy-spirit': 'Holy Spirit', 'votive-angels': 'Holy Angels', 'votive-joseph': 'Saint Joseph', 'votive-apostles': 'Holy Apostles',
  'votive-peter': 'Saint Peter', 'votive-paul': 'Saint Paul', 'votive-one-apostle': 'One Apostle', 'votive-all-saints': 'All Saints',
  'common-dedication-1': 'Dedication (in the church dedicated)', 'common-dedication-2': 'Dedication (in other churches)', 'common-dedication-3': 'Dedication of an altar',
  'common-apostles-1': 'Apostles', 'common-apostles-2': 'Apostles (Easter time)', 'common-apostles-3': 'Several martyrs (Easter time)', 'common-apostles-4': 'One martyr (Easter time)',
  'common-martyrs-1': 'Martyrs: popes, bishops, priests', 'common-martyrs-2': 'Several martyrs', 'common-martyrs-3': 'One martyr', 'common-pastors-1': 'Pastors',
  'common-doctors-1': 'Doctors of the Church', 'common-virgins-1': 'Virgins', 'common-religious-1': 'Religious', 'common-educators-1': 'Educators', 'common-rulers-1': 'Saints who ruled',
  'common-bvm-1': 'Blessed Virgin Mary', 'common-holy-women-1': 'Holy women', 'common-saints-1': 'Holy men and women', 'common-mercy-1': 'Works of mercy',
};
// Where an alternative chant comes from, as a heading in the chant chooser.
function optionGroup(o, massKey) {
  const k = String(o.layer || '');
  if (o.alt) return String(o.note || 'Alternative').replace(/\s*\(OCM \d+\)$/, '');
  if (k === massKey || k.startsWith('saint-') || /^(ritual|diversa|votive|dead)-/.test(k)) return 'Proper';
  if (k.startsWith('common-')) return `Common: ${LABELS[k] || titleCase(k.slice(7).replace(/-\d$/, ''))}`;
  if (k.startsWith('gr-common-')) return `Common (Graduale): Missa ${titleCase(k.slice(10))}`;
  if (k.startsWith('kept-')) return 'Older chants (Graduale before 1974)';
  if (o.src === 'jgabc') return 'Of the Sunday';
  return 'Of the day';
}
const titleCase = (s) => s.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
export function otherMasses() {
  const out = [];
  for (const [prefix, group] of GROUPS) for (const [key, m] of Object.entries(ocm.masses)) {
    if (!key.startsWith(prefix) || !Object.values(m.parts || {}).some(l => l.length)) continue;
    let label = LABELS[key] || titleCase(key.slice(prefix.length).replace(/-(\d)$/, ' $1'));
    if (prefix === 'common-' && !LABELS[key]) label = label.replace(/ 1$/, '');
    out.push({ use: key, label, group, ocm: m.n || null, latin: m.title || '' });
  }
  return out;
}

export { gabcText, citation, ROOT };
