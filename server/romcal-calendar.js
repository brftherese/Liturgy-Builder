// Ported from mass-booklet/lib/romcal-calendar.ts (Session 10.5): US romcal is
// the local calendar authority; no remote calendar feed is used.
import { Romcal } from 'romcal';
import { UnitedStates_En, UnitedStates_La } from '@romcal/calendar.united-states';

const instances = new Map();
const calendars = new Map();
const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : '';
export function pickCelebrated(days) { return Array.isArray(days) && days.length ? days[0] : null; }
export function toLookup(en, la) { return { celebration:String(en?.id || ''), rank:String(en?.rank || ''), season:Array.isArray(en?.seasons) ? String(en.seasons[0] || '') : '', titleEnglish:cap(String(en?.name || '')), titleLatin:cap(String(la?.name || '')), isSanctoral:Array.isArray(en?.martyrology) && en.martyrology.length > 0 }; }
async function year(lang, y) { const key = `${lang}:${y}`; if (calendars.has(key)) return calendars.get(key); let r=instances.get(lang); if(!r){r=new Romcal({localizedCalendar:lang==='la'?UnitedStates_La:UnitedStates_En});instances.set(lang,r);} const c=await r.generateCalendar(y); calendars.set(key,c); return c; }
export async function lookupLiturgicalDay(date) { const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(String(date)); if(!m) return null; const [en,la]=await Promise.all([year('en',+m[1]),year('la',+m[1])]); const e=pickCelebrated(en[date]); return e ? toLookup(e,pickCelebrated(la[date])) : null; }
