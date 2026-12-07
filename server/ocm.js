// The Gregorian propers of the 1970 Missal for any day, following the Ordo Cantus Missae (editio typica altera,
// 1988) as resolved against the Graduale Romanum 1974 (data/ocm.json, built by scripts/build-ocm.py).
//
// jgabc's 77 Masses (data/propers.json) stay authoritative for the Sundays and feasts they cover (the owner,
// 2026-12-06: "jgabc is correct"); the OCM table supplies everything else: weekdays, saints, the Commons, ritual,
// votive and funeral Masses, and the alternatives for each slot.
//
// A Mass is built from layers. Each layer is {key, ocm, parts: {slot: [option]}}; a later layer's slot replaces an
// earlier one's, and every option of every layer stays available as an alternative ("options"). Options carry
// conditions ("when": year I/II, cycle A/B/C, feria 2-7, season paschal/nonpaschal/lent/nonlent) and are dropped on
// days they don't fit. Then the season rules of the OCM apply to the slots (see applySeason).

export const SLOTS = ['in', 'gr', 'al', 'tr', 'seq', 'of', 'co'];
export const SLOT_TITLE = { in: 'Introit', gr: 'Gradual', al: 'Alleluia', tr: 'Tract', seq: 'Sequence', of: 'Offertorio', co: 'Communio' };
const JGABC_FIELD = { in: 'introitus', gr: 'graduale', al: 'alleluia', tr: 'tractus', seq: 'sequentia', of: 'offertorium', co: 'communio' };

// romcal's commonsDef → the OCM's Commons (nn. 334-349), most specific first. Martyrs depend on the season and on
// whether one or several are kept (OCM 337-340): see commonKeys.
const COMMONS = {
  BlessedVirginMary: ['common-bvm-1'], PopeOrBishop: ['common-pastors-1'], Bishops: ['common-pastors-1'], Pastors: ['common-pastors-1'],
  Missionaries: ['common-pastors-1'], DoctorsOfTheChurch: ['common-doctors-1'], Virgins: ['common-virgins-1'], Saints: ['common-saints-1'],
  HolyWomen: ['common-holy-women-1', 'common-saints-1'], Religious: ['common-religious-1', 'common-saints-1'], Abbots: ['common-religious-1'],
  Monks: ['common-religious-1'], Nuns: ['common-religious-1', 'common-virgins-1'], MercyWorkers: ['common-mercy-1'], Educators: ['common-educators-1'],
};
const MARTYRS = new Set(['Martyrs', 'MissionaryMartyrs', 'VirginMartyrs']);

export function dayFacts(day, date) {
  const seasons = (day?.seasons || []).map(String);
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  return {
    date, dow, feria: dow + 1, monthDay: date.slice(5),
    season: seasons.includes('EASTER_TIME') ? 'EASTER' : seasons.includes('LENT') ? 'LENT' : seasons.includes('ADVENT') ? 'ADVENT'
      : seasons.includes('CHRISTMAS_TIME') ? 'CHRISTMAS' : seasons.includes('PASCHAL_TRIDUUM') ? 'TRIDUUM' : 'ORDINARY',
    week: Number(day?.calendar?.weekOfSeason ?? 0), dayOfSeason: Number(day?.calendar?.dayOfSeason ?? 0),
    year: { YEAR_1: 'I', YEAR_2: 'II' }[day?.cycles?.weekdayCycle] || '',
    cycle: String(day?.cycles?.sundayCycle || '').replace('YEAR_', ''),
    rank: String(day?.rank || '').toUpperCase(), id: day?.id || '',
  };
}

function fits(option, f) {
  const w = option.when; if (!w) return true;
  if (w.year && f.year && w.year !== f.year) return false;
  if (w.cycle?.length && f.cycle && !w.cycle.includes(f.cycle)) return false;
  if (w.feria?.length && !w.feria.includes(f.feria)) return false;
  const paschal = f.season === 'EASTER', lent = f.season === 'LENT';
  if (w.season === 'paschal' && !paschal) return false;
  if (w.season === 'nonpaschal' && paschal) return false;
  if (w.season === 'lent' && !lent) return false;
  if (w.season === 'nonlent' && lent) return false;
  return true;
}

export function ocmLayer(ocm, key, extra = {}) {
  const m = ocm.masses[key]; if (!m) return null;
  return { key, ocm: m.n || null, title: m.title, parts: m.parts || {}, ...extra };
}
export function jgabcLayer(row, key, year) {
  const parts = {};
  for (const slot of SLOTS) {
    const value = row?.[JGABC_FIELD[slot]];
    const list = Array.isArray(value) ? value : (value?.[String(year || '').slice(-1)] || []);
    if (list.length) parts[slot] = list.map(o => ({ incipit: o.incipit, id: String(o.id), src: 'jgabc' }));
  }
  return { key, ocm: null, title: key, parts, source: 'jgabc' };
}

// Which saint row of the OCM is this romcal celebration? By date, then by the Latin name's words.
export function saintKey(ocm, celebration, latinName) {
  const md = celebration.date?.slice(5) || ''; if (!md) return null;
  const keys = Object.keys(ocm.masses).filter(k => k === `saint-${md}` || k.startsWith(`saint-${md}-`));
  if (!keys.length) return null;
  const words = new Set(String(latinName || '').toLowerCase().normalize('NFD').replace(/[^a-z ]/g, ' ').split(/\s+/).filter(w => w.length > 3 && !['sancti', 'sanctae', 'sanctorum', 'beatae', 'virginis', 'martyris', 'episcopi', 'presbyteri', 'ecclesiae', 'doctoris'].includes(w)));
  let best = keys[0], score = -1;
  for (const k of keys) {
    const t = String(ocm.masses[k].title || '').toLowerCase().normalize('NFD').replace(/[^a-z ]/g, ' ');
    const s = [...words].filter(w => t.includes(w.slice(0, 5))).length;
    if (s > score) { best = k; score = s; }
  }
  // A celebration moved off its date (the Annunciation in Easter week, a US saint on a free day) matches no
  // word of that date's OCM title: it has no row here.
  return score > 0 || !words.size ? best : null;
}

// The saint row for a celebration kept away from its OCM date (the Annunciation moved into Easter week): by title.
export function saintKeyByTitle(ocm, latinName) {
  const words = String(latinName || '').toLowerCase().normalize('NFD').replace(/[^a-z ]/g, ' ').split(/\s+/).filter(w => w.length > 4);
  if (!words.length) return null;
  let best = null, score = 0;
  for (const [k, m] of Object.entries(ocm.masses)) {
    if (!k.startsWith('saint-')) continue;
    const t = String(m.title || '').toLowerCase().normalize('NFD').replace(/[^a-z ]/g, ' ');
    const s = words.filter(w => t.includes(w.slice(0, 6))).length / words.length;
    if (s > score) { best = k; score = s; }
  }
  return score >= 0.6 ? best : null;
}

export function commonKeys(ocm, commonsDef = [], { name = '', paschal = false } = {}) {
  const out = []; const add = (k) => { if (ocm.masses[k] && !out.includes(k)) out.push(k); };
  const several = /\band\b|companions|martyrs\b/i.test(name) && !/^[^,]*,\s*(virgin and )?martyr$/i.test(name);
  if (commonsDef.some(c => MARTYRS.has(c))) {
    const clergy = commonsDef.some(c => ['PopeOrBishop', 'Bishops', 'Pastors'].includes(c)) || /\b(pope|bishop|priest)\b/i.test(name);
    if (paschal) add(several ? 'common-apostles-3' : 'common-apostles-4');
    else { if (clergy) add('common-martyrs-1'); add(several ? 'common-martyrs-2' : 'common-martyrs-3'); }
  }
  for (const c of commonsDef) for (const k of COMMONS[c] || []) add(k);
  if (!out.length) {
    // romcal gives no Common (US saints, newer saints): take it from the title, as the Missal's rubric would.
    if (/\bmartyr/i.test(name)) add(several ? 'common-martyrs-2' : 'common-martyrs-3');
    if (/\b(pope|bishop|priest|abbot)\b/i.test(name)) add('common-pastors-1');
    if (/doctor of the church/i.test(name)) add('common-doctors-1');
    if (/\bvirgin\b/i.test(name)) add('common-virgins-1');
    if (/\breligious\b/i.test(name)) add('common-religious-1');
    if (/\bmary\b|our lady|blessed virgin/i.test(name)) add('common-bvm-1');
    add('common-saints-1');
  }
  return out;
}

// The weekday ("de Tempore") layers for a date. `sunday` is the preceding Sunday's jgabc layer (or null).
export function temporeLayers(ocm, f, sunday) {
  const L = (k, extra) => ocmLayer(ocm, k, extra);
  const layers = [];
  if (f.season === 'ADVENT') {
    if (f.monthDay >= '12-17') {
      layers.push(L(f.feria === 7 ? 'advent-dec17-24-sabbato' : `advent-dec17-24-feria-${f.feria}`));
      if (f.monthDay === '12-19') layers.push(L('advent-12-19'));
      if (f.monthDay === '12-20') layers.push(L('advent-12-20'));
      if (sunday) layers.push({ ...sunday, only: ['al'], note: 'Alleluia ad libitum de Tempore' });
    } else {
      if (sunday) layers.push(sunday);
      layers.push(L(`advent-${f.week}-${f.feria}`));
      if (sunday?.parts.al) layers.push({ key: 'advent-feria', ocm: 1, parts: { gr: sunday.parts.al.map(o => ({ ...o, note: 'Alleluia in place of the Gradual (OCM 1)', alt: true })) }, altOnly: true });
    }
  } else if (f.season === 'CHRISTMAS') {
    if (f.monthDay === '12-29') layers.push(L('christmas-12-29'));
    else if (f.monthDay >= '12-26') layers.push(L('christmas-octave-feria'));
    else if (f.id.includes('after_epiphany') || /_after_epiphany|epiphany_\d/.test(f.id)) layers.push(L('christmas-feria-after-epiphany'));
    else {
      layers.push(L('christmas-sunday-2')); // OCM 23: as on the Second Sunday after the Nativity (n.22), or as Christmas Day
      if (f.monthDay === '01-04') layers.push(L('christmas-01-04'));
      layers.push({ ...L('christmas-day'), altOnly: true });
    }
  } else if (f.season === 'LENT') {
    if (/^holy_(monday|tuesday|wednesday)$/.test(f.id)) layers.push(L(`holyweek-${f.feria}`));
    else if (f.week === 0) layers.push(L(`lent-0-${f.feria}`));
    else layers.push(L(`lent-${f.week}-${f.feria}`));
  } else if (f.season === 'EASTER') {
    if (f.week === 1) layers.push(L(`easter-1-${f.feria}`));
    else if (f.week === 7) {
      if (sunday) layers.push(sunday);
      layers.push(L({ 2: 'easter-7-2-5', 5: 'easter-7-2-5', 3: 'easter-7-3-6', 6: 'easter-7-3-6', 4: 'easter-7-4-7', 7: 'easter-7-4-7' }[f.feria]));
    } else {
      if (sunday) layers.push(sunday);
      layers.push(L(`easter-${f.week}-feria`));
      layers.push(L(`easter-${f.week}-${f.feria}`));
    }
  } else if (f.season === 'ORDINARY') {
    if (f.week === 1) layers.push(L('ot-1-feriae'));
    else if (sunday) layers.push(sunday);
    if (f.week === 34) layers.push(L('ot-34-feriae'));
    layers.push(L(`ot-${f.week}-${f.feria}`));
  }
  return layers.filter(Boolean);
}

// Compose layers into slots: {slot: {chosen, options[]}}, after conditions, season rules and the reader's choices.
export function compose(layers, f, { choose = {}, massKey = '', usageOf = () => '' } = {}) {
  const slots = {};
  for (const layer of layers) {
    for (const slot of SLOTS) {
      if (layer.only && !layer.only.includes(slot)) continue;
      const list = (layer.parts?.[slot] || []).filter(o => o.id && fits(o, f)).map(o => ({ ...o, layer: layer.key, ocm: layer.ocm }));
      if (!list.length) continue;
      const s = slots[slot] || (slots[slot] = { list: [], ocm: null });
      if (layer.altOnly) { s.list.push(...list); continue; }
      s.list = [...list, ...s.list];
      s.ocm = layer.ocm ?? s.ocm;
    }
  }
  applySeason(slots, f, massKey, usageOf);
  const out = {};
  for (const slot of SLOTS) {
    const s = slots[slot]; if (!s?.list.length) continue;
    const seen = new Set(); const options = s.list.filter(o => !seen.has(o.id) && seen.add(o.id));
    const chosen = options.find(o => o.id === String(choose[slot] || '')) || options[0];
    out[slot] = { chosen, options, ocm: s.ocm };
  }
  return out;
}

// OCM season rules for the slots.
export function applySeason(slots, f, massKey = '', usageOf = () => '') {
  const dead = /^(dead|ritual|diversa|votive)-/.test(massKey);
  const octave = f.season === 'EASTER' && f.week === 1;
  if (f.season === 'LENT' || f.season === 'TRIDUUM') {
    delete slots.al; // no Alleluia in Lent
    // n.32: from Thursday after Ash Wednesday to Wednesday of Holy Week no Tract on weekdays.
    if (f.season === 'LENT' && f.id !== 'ash_wednesday' && !['SOLEMNITY', 'FEAST', 'SUNDAY'].includes(f.rank) && !massKey.startsWith('saint-')) delete slots.tr;
  } else if (!dead) {
    delete slots.tr; // the Tract belongs to Lent (and the Mass for the dead)
  }
  // In Easter time an Alleluia takes the Gradual's place, except in the Octave (Haec dies). jgabc writes the first
  // of the two Easter Alleluias in the Gradual slot, so a Gradual-slot chant that is an Alleluia stays.
  if (f.season === 'EASTER' && !octave && !dead && slots.gr) {
    slots.gr.list = slots.gr.list.filter(o => usageOf(o.id) === 'al');
    if (!slots.gr.list.length) delete slots.gr;
  }
}
