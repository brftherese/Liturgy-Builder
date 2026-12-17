import { dayFor, propersFor, eveOf, celebrationsOn, readTranslations, saveTranslation } from './liturgy-data.js';
import { massReadings, properReadings } from './readings.js';
import { ibreviaryFor } from './ibreviary.js';
import { importPdf } from './pdf.js';
import { applyEditOperations } from './edit.js';
import { translateChain } from './translation.js';
import { massForTheDeadOptions } from './lectionary.js';
import { mergeMassOrder } from './ordinary.js';
import { createHash } from 'node:crypto';

// The same Latin is never translated twice: an AI translation is also kept under the hash of its Latin.
const latinKey = (latin) => 'latin:' + createHash('sha256').update(String(latin).normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()).digest('hex').slice(0, 24);

export function routeHandlers({allowAI, ip, generate}) {
  // The evening before a Sunday or solemnity, its Mass (use=eve): the next day's propers, its Vigil Mass where it has one,
  // its readings and rubrics, under this date (2026-12-17: Christmas Eve offered only the morning Mass; "not an isolated
  // case ... even throughout the year": every Saturday evening Mass, the Assumption's Vigil on Aug 14).
  const propers = async (req,res) => { try { const date=req.query.date, choose=String(req.query.choose||''), asked=String(req.query.use||'');
      const eve = asked==='eve' ? await eveOf(date) : null; if (asked==='eve' && !eve) throw new Error('The next day is not a Sunday or solemnity, so there is no evening Mass of it.');
      const day = eve ? eve.next : date, mass = eve ? eve.mass : String(req.query.mass||''), use = eve ? '' : asked;
      const cal=await dayFor(day); if (cal.massChoiceRequired && !mass) return res.json({ date, massChoiceRequired:true, massOptions:cal.massOptions });
      const result=await propersFor(day,mass,choose,use); let la,en; const christmas=(/-12-25$/.test(day) && ['vigil','night','dawn','day'].includes(mass)) ? mass : '';
      // A Christmas Mass, a Vigil Mass, or a feast with readings of its own: the Lectionary's (his Verbum copy).
      let readings; const own=properReadings(use || cal.calendar?.celebration, christmas || mass, result.cycle);
      if (own) { en=own; readings={source:'Lectionary for Mass (Verbum)',english:en}; }
      if (!readings) { try { [la,en]=await Promise.all([ibreviaryFor(day,'la'),ibreviaryFor(day,'en')]); } catch {}; }
      if (readings) {} else if(la?.firstReading?.commentary||en?.firstReading?.commentary||la?.firstReading?.body||en?.firstReading?.body) readings={source:'iBreviary',latin:la,english:en}; else if (eve) { try { readings=await massReadings(day); } catch { readings=null; } } else readings=await massReadings(day);
      result.readings=readings; result.items=mergeMassOrder(result.items, en || readings, cal.rubrics, req.query.setting || req.query.ordinarySetting || ''); if(/dead|funeral|requiem/i.test(String(req.query.occasion||''))) result.massForTheDead=massForTheDeadOptions();
      if (eve) Object.assign(result, { date, use:'eve', celebration: eve.label, celebrations: await celebrationsOn(date) });
      res.json(result);
    } catch(e) { if (String(req.query.use||'')==='eve') return res.status(400).json({error:e.message}); try { const result=await propersFor(req.query.date,String(req.query.mass||''),String(req.query.choose||''),String(req.query.use||'')); result.readings=await massReadings(req.query.date); res.json(result); } catch(f) { res.status(400).json({error:f.message}); } } };
  // One chant's English, a translation of its own Latin (the owner, 2026-12-06: "we want a translation of the
  // latin - not the approximation that comes from the roman missal"): stored (his edits) → Douay-Rheims on a
  // matching psalm verse → one AI translation, stored and marked unreviewed.
  const translateOne = async (id, latin, citation, req) => {
    const all = readTranslations(), hash = latinKey(latin), saved = all[id] || all[hash];
    if (saved) return { id, text: saved.text, status: saved.status, source: 'stored' };
    const result = await translateChain({ latin, citation }, { generate: async (text) => {
      if (!allowAI(ip(req))) throw Object.assign(new Error('Too many AI requests; try again in an hour.'), { status: 429 });
      return generate(text, { job: 'translate', system: 'Translate this Latin liturgical chant into English for a Catholic worship aid. Translate the Latin as given, closely and in a dignified traditional register ("thou" for God, as Douay-Rheims); do not substitute the Roman Missal\'s or any other existing version. Keep "Ps." and "℣." markers and line breaks. Return only the translation.' });
    } });
    // Chant ids keep their own entry (his corrections go there); free text from the editor only under its hash.
    const isChant = !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id);
    const stored = await saveTranslation(isChant ? id : hash, result);
    if (isChant && result.source === 'ai') await saveTranslation(hash, result);
    return { id, ...stored, source: result.source };
  };
  const translate = async (req,res) => { try { const {id,latin,citation}=req.body||{}; if(!id||!latin)return res.status(400).json({error:'id and latin are required'}); res.json(await translateOne(id, latin, citation, req)); } catch(e){console.error(`[translate] ${req.body?.id}: ${e.message}`);res.status(e.status||500).json({error:e.message||'Translation failed.'});} };
  const putTranslation = async (req,res) => { try { if(!allowAI(ip(req)))return res.status(429).json({error:'Too many requests; try again in an hour.'}); const origin=req.headers.origin; if(!origin||!['https://liturgy.saintignatius.us','http://localhost:3000','http://localhost:5173','http://localhost:13745'].includes(origin))return res.status(403).json({error:'Translations require the site Origin.'}); const value=String(req.body?.text||''); if(!value)return res.status(400).json({error:'text is required'}); if(value.length>20000)return res.status(413).json({error:'text is too long'}); const old=readTranslations()[req.params.id]; if(old) await (await import('node:fs/promises')).appendFile(new URL('../data/translations-history.jsonl',import.meta.url),JSON.stringify({id:req.params.id,previous:old,at:new Date().toISOString()})+'\n'); res.json({id:req.params.id,...await saveTranslation(req.params.id,req.body)}); }catch(e){res.status(500).json({error:e.message});} };
  // Read one chant's stored English without making one: infinity's graduale_propers (the homily chat) reads
  // here first, so the chat and the worship aid share one set of translations (the owner, 2026-12-10).
  const getTranslation = (req,res) => { const saved=readTranslations()[req.params.id]; if(!saved) return res.status(404).json({error:'No stored translation.'}); res.json({id:req.params.id,...saved}); };
  const pdf=async(req,res)=>{try{if(!allowAI(ip(req)))return res.status(429).json({error:'Too many requests; try again in an hour.'});const encoded=req.body?.data||req.body?.base64Pdf;if(!encoded)return res.status(400).json({error:'PDF data is required'});res.json(await importPdf(Buffer.from(encoded,'base64'),{generate}));}catch(e){res.status(400).json({error:e.message});}};
  const edit=async(req,res)=>{try{const {items,instruction}=req.body||{};if(!Array.isArray(items)||!instruction)return res.status(400).json({error:'items and instruction are required'});if(!allowAI(ip(req)))return res.status(429).json({error:'Too many AI requests; try again in an hour.'});const text=await generate(`Items: ${JSON.stringify(items)}\nRequest: ${instruction}`,{job:'edit',system:'You edit a Catholic worship aid. Answer with JSON only, no prose or code fence: {"operations":[...],"reply":"what changed"}. Operations: {"op":"add","after_id","item"}, {"op":"update","id","fields"}, {"op":"move","id","after_id"}, {"op":"delete","id"}, after_id null puts it first (delete only when the request asks to remove something).'}), result=JSON.parse(text.replace(/^```\w*\s*|\s*```$/g,'')||'{}');res.json({items:applyEditOperations(items,result.operations||[]),reply:result.reply||'Updated the liturgy.',operations:result.operations||[]});}catch(e){res.status(500).json({error:e.message||'I could not process that edit.'});}};
  return {propers,translate,getTranslation,putTranslation,pdf,edit};
}
