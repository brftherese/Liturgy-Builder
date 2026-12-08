// PDF import: the text comes out of the PDF deterministically (pdftotext, in reading order, so two-column hymn
// verses stay whole), and one AI call only sorts that text into the program's items. Every subtitle, number,
// citation and text it returns must be found in the PDF's own text; anything it made up is dropped. If the AI is
// not available, a heading-based split of the same text is used instead.
//
// History: the 12-06 rework dropped the AI step for a heading split alone (on `-layout` text), and Christina's
// Third Sunday of Advent program (2026-12-08) came in as raw heading lines, "Unplaced from PDF" blocks and hymn
// verses read across both columns.
import { execFile } from 'node:child_process'; import { promisify } from 'node:util'; import { writeFile, readFile, mkdtemp, rm } from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path';
const exec = promisify(execFile);
const id = () => crypto.randomUUID();

const TYPES = ['hymn', 'reading', 'proper', 'ordinary', 'prayer', 'rubric', 'section-title'];
const rules = [/^(?:introit|entrance)/i,/^kyrie/i,/^gloria/i,/^(?:first|second) reading/i,/^(?:responsorial psalm|gradual)/i,/^(?:alleluia|tract|sequence|gospel acclamation)/i,/^gospel/i,/^(?:creed|credo)/i,/^(?:offertory|offertorio)/i,/^sanctus/i,/^(?:mystery of faith|mysterium)/i,/^agnus dei/i,/^(?:communion|communio)/i,/^(?:recessional|opening|closing|prelude|postlude|motet|anthem|meditation)/i,/^(?:hymn|song)\b/i];
function kind(title) { const t=title.toLowerCase(); if (/reading|gospel|psalm/.test(t)) return 'reading'; if (/hymn|song|recessional|prelude|postlude|motet|anthem/.test(t)) return 'hymn'; if (/introit|entrance chant|gradual|alleluia|tract|sequence|offertor|communio|communion/.test(t)) return 'proper'; if (/kyrie|gloria|credo|creed|sanctus|agnus|mystery|mysterium/.test(t)) return 'ordinary'; return 'rubric'; }

/** The fallback: known headings start items, the lines under them are their content. */
export function segmentText(raw) { const lines=String(raw).split(/\r?\n/).map(x=>x.trim()).filter(Boolean); const items=[]; let current=null;
  for(const line of lines){ const heading=line.length<80&&rules.find(r=>r.test(line)); if(heading){ if(current) items.push(current); current={id:id(),type:kind(line),title:line,content:'',metadata:{}}; continue; } if(!current){items.push({id:id(),type:'rubric',title:'Unplaced from PDF',content:line,metadata:{}});continue;} current.content += (current.content?'\n':'')+line; const page=line.match(/(?:^|\s)(?:p\.?|page|SSM|#)\s*#?(\d+)\b/i); if(page) current.metadata.pageNumber=page[1]; }
  if(current) items.push(current); return {items, metadata:{}}; }

const SYSTEM = `You sort the text of a Catholic Mass program (worship aid), extracted from a PDF, into its items, in order.
Return only JSON: {"metadata":{"churchName","date","time","celebrant","occasion","ordinarySetting"},"items":[{"type","title","subtitle","content","metadata":{"reference","pageNumber","tune","setting","latinContent"}}]}.
- type is one of: hymn, reading, proper, ordinary, prayer, rubric, section-title.
- title is the liturgical action, in these words where they fit: Introit (for an entrance chant or antiphon), Kyrie, Gloria, First Reading, Responsorial Psalm, Gradual, Second Reading, Alleluia, Tract, Sequence, Gospel, Credo, Offertory (the chant), Sanctus, Mystery of Faith, Agnus Dei, Communion (the chant); for hymns and choir pieces keep the program's own label (Opening Hymn, Offertory Hymn, Communion Motet, Recessional Hymn).
- Hymns: subtitle is the hymn's name, metadata.tune its tune name, metadata.pageNumber its number (e.g. "SSM #301" -> "301"); content is empty (no verses).
- Motets, anthems and the Mystery of Faith: their text in content (English) and metadata.latinContent (Latin).
- Introit, Gradual, Alleluia, Offertory, Communion: the Latin in metadata.latinContent, any English in content, the citation (e.g. "Phil 4:4-6; V Ps 85(84):2") in metadata.reference.
- Kyrie, Gloria, Credo, Sanctus, Agnus Dei: metadata.setting (e.g. "Mass VIII (De Angelis)") and metadata.pageNumber; content empty.
- Readings: metadata.reference only (e.g. "Is 61:1-2a, 10-11"); content empty.
- metadata.date as YYYY-MM-DD.
Copy words exactly as they are in the text; never add a title, number, citation or text that is not there. Remove hyphens that split sung syllables (Do-mi-nus -> Dominus). Leave out page headers, footers and the booklet's own page numbers.`;

// A heading set in capitals ("THIRD SUNDAY OF ADVENT") reads as a title in the Details box.
const SMALL = new Set(['of', 'the', 'and', 'in', 'on', 'for', 'to', 'a', 'de']);
const titleCase = (v) => (v && v === v.toUpperCase() && /[A-Z]/.test(v) ? v.toLowerCase().replace(/\S+/g, (w, i) => (i && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1))) : v);
const SLOT = { introit: 'in', gradual: 'gr', alleluia: 'al', tract: 'tr', sequence: 'seq', offertory: 'of', communion: 'co' };
const squash = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
function parseJson(text) { const s = String(text || ''); const a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a < 0 || b < a) throw new Error('no JSON in the answer'); return JSON.parse(s.slice(a, b + 1)); }

/** The AI's answer, kept only where it is the PDF's own: a value not found in the text is dropped. */
export function checkStructured(answer, raw) {
  // Sung syllables are often hyphenated in the PDF (Do-mi-nus); squash drops hyphens and spaces on both sides.
  const text = squash(raw);
  const keep = (v) => { if (typeof v !== 'string' || !v.trim()) return undefined; const q = squash(v); return q && text.includes(q) ? v.trim() : undefined; };
  const items = [];
  for (const it of Array.isArray(answer?.items) ? answer.items : []) {
    if (!it || typeof it.title !== 'string' || !it.title.trim()) continue;
    const title = it.title.trim().slice(0, 80);
    const type = TYPES.includes(it.type) ? it.type : kind(title);
    const m = it.metadata || {};
    // Titles are labels ("Introit" for "Entrance Chant"), so they need not be in the text; everything else must.
    const metadata = Object.fromEntries(Object.entries({
      reference: keep(m.reference), pageNumber: keep(m.pageNumber), tune: keep(m.tune), setting: keep(m.setting),
      latinContent: keep(m.latinContent), slot: type === 'proper' ? SLOT[title.toLowerCase()] : undefined,
    }).filter(([, v]) => v !== undefined));
    const subtitle = keep(it.subtitle);
    items.push({ id: id(), type, title, ...(subtitle && { subtitle }), content: keep(it.content) || '', metadata });
  }
  const md = answer?.metadata || {};
  const metadata = Object.fromEntries(Object.entries({
    churchName: titleCase(keep(md.churchName)), time: keep(md.time), celebrant: keep(md.celebrant), occasion: titleCase(keep(md.occasion)), ordinarySetting: keep(md.ordinarySetting),
    date: /^\d{4}-\d{2}-\d{2}$/.test(md.date || '') ? md.date : undefined,
  }).filter(([, v]) => v !== undefined));
  return { items, metadata };
}

export async function pdfText(buffer) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sanctus-pdf-')); const input = path.join(dir, 'input.pdf'); const output = path.join(dir, 'output.txt');
  try { await writeFile(input, buffer); await exec('/usr/bin/pdftotext', [input, output], { maxBuffer: 20_000_000 }); return await readFile(output, 'utf8'); }
  finally { await rm(dir, { recursive: true, force: true }); }
}

export async function importPdf(buffer, { generate } = {}) {
  const raw = await pdfText(buffer);
  if (!raw.trim()) throw new Error('This PDF has no text to read (is it a scan?).');
  if (generate) {
    try {
      const result = checkStructured(parseJson(await generate(raw.slice(0, 60_000), { job: 'pdf', system: SYSTEM })), raw);
      if (result.items.length >= 3) return { ...result, source: 'ai' };
      console.warn('[pdf] AI sorting found fewer than 3 items; using headings');
    } catch (e) { console.warn(`[pdf] AI sorting failed, using headings: ${e.message}`); }
  }
  return { ...segmentText(raw), source: 'headings' };
}
