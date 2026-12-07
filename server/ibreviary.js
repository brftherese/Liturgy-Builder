import fs from 'node:fs/promises';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { parseAntiphonAndCollect, parseCommunionAntiphonAndPrayer, parseCreedRubric, parseCelebrationTitle, parseGloriaRubric, parseReadings } from './ibreviary-parser.js';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), CACHE = process.env.IBREVIARY_CACHE || path.join(ROOT, 'data/cache/ibreviary');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function addReadingCitations(html, readings) {
  const doc = new JSDOM(String(html || '')).window.document;
  const out = { ...readings };
  for (const [key, labels] of [['firstReading', ['first reading', 'lectio prima']], ['secondReading', ['second reading', 'lectio secunda']], ['gospel', ['gospel', 'evangelium']], ['psalm', ['responsorial psalm', 'psalmus responsorialis']]]) {
    const title = [...doc.querySelectorAll('.titolo')].find(node => {
      const label = (node.textContent || '').trim().toLowerCase();
      return key === 'gospel' ? /^(?:gospel|evangelium)$/.test(label) : labels.some(candidate => label.includes(candidate));
    });
    const citation = title?.parentElement?.querySelector('.citazione')?.textContent?.trim() || '';
    if (citation) out[key] = typeof out[key] === 'string' ? `${citation}\n${out[key]}` : { ...out[key], citation };
  }
  return out;
}
function parseResult(date, lang, html) {
  const title = parseCelebrationTitle(html.breviary), a = parseAntiphonAndCollect(html.antiphons), c = parseCommunionAntiphonAndPrayer(html.communion), readings = addReadingCitations(html.readings, parseReadings(html.readings));
  return { date, lang, ...title, ...a, ...c, ...readings, gloriaRubric: parseGloriaRubric(html.antiphons), creedRubric: parseCreedRubric(html.readings), source: 'iBreviary' };
}
export async function ibreviaryFor(date, lang = 'en', request = globalThis.fetch) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^[a-z]{2}$/.test(lang)) throw new Error('Invalid iBreviary date or language.');
  await fs.mkdir(CACHE, { recursive: true }); const file = path.join(CACHE, `${date}_${lang}.json`);
  try { const cached = JSON.parse(await fs.readFile(file, 'utf8')); if (cached.rawHtml) return parseResult(date, lang, cached.rawHtml); if (cached.antiphons && cached.readings) return parseResult(date, lang, cached); return cached.result || cached; } catch {}
  const [, y, m, d] = date.match(/^(\d{4})-(\d\d)-(\d\d)$/), headers = { 'User-Agent': 'Sanctus-Liturgy-Builder/2.0 (+https://liturgy.saintignatius.us)', Referer: 'https://www.ibreviary.com/m2/opzioni.php' };
  const initial = await request('https://www.ibreviary.com/m2/opzioni.php?b=1', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ lang, giorno: d, mese: m, anno: y, ok: 'ok' }), redirect: 'follow' });
  if (!initial.ok) throw new Error(`iBreviary options returned ${initial.status}`);
  const cookies = typeof initial.headers.getSetCookie === 'function' ? initial.headers.getSetCookie().map(x => x.split(';')[0]).join('; ') : (initial.headers.get('set-cookie') || '').split(',').map(x => x.split(';')[0]).join('; ');
  const getHeaders = { ...headers, Cookie: cookies }, urls = { breviary: 'https://www.ibreviary.com/m2/breviario.php?b=1', antiphons: 'https://www.ibreviary.com/m2/letture.php?s=antifona_e_colletta&b=1', communion: 'https://www.ibreviary.com/m2/letture.php?s=antifona_ed_orazione_dopo_comunione&b=1', readings: 'https://www.ibreviary.com/m2/letture.php?s=letture&b=1' }, html = {};
  for (const [key, url] of Object.entries(urls)) { await wait(250); const response = await request(url, { headers: getHeaders }); html[key] = response.ok ? await response.text() : ''; }
  const result = parseResult(date, lang, html);
  await fs.writeFile(file, JSON.stringify({ result, rawHtml: html }, null, 2) + '\n'); return result;
}
