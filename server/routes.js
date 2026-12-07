import { applyMissal } from './missal.js';
import { splitVerse } from './liturgy-data.js';
import { dayFor, propersFor, readTranslations, saveTranslation } from './liturgy-data.js';
import { massReadings } from './readings.js';
import { ibreviaryFor } from './ibreviary.js';
import { importPdf } from './pdf.js';
import { applyEditOperations } from './edit.js';
import { translateChain } from './translation.js';
import { massForTheDeadOptions } from './lectionary.js';
import { mergeMassOrder } from './ordinary.js';

export function routeHandlers({allowAI, ip, generate}) {
  const propers = async (req,res) => { try { const date=req.query.date, mass=String(req.query.mass||''); const cal=await dayFor(date); if (cal.massChoiceRequired && !mass) return res.json({ date, massChoiceRequired:true, massOptions:cal.massOptions }); const result=await propersFor(date,mass); let la,en; try { [la,en]=await Promise.all([ibreviaryFor(date,'la'),ibreviaryFor(date,'en')]); } catch {};
      applyMissal(result.items, la, en);
      // The Missal's English covers the antiphon only; the first psalm verse (which he wants printed) gets its own
      // English, stored under '<chant id>-ps' so his correction of it sticks too.
      for (const item of result.items.filter(x => ['Introit','Communio'].includes(x.title) && x.missalEnglish)) {
        const { verse } = splitVerse(item.latinText);
        if (!verse) continue;
        try { const v = await translateOne(`${item.id}-ps`, verse, item.reference, req); item.text = `${item.missalEnglish}\nPs. ${v.text}`; if (v.status !== 'reviewed') item.translationStatus = 'unreviewed'; }
        catch (err) { console.error(`[propers] ${item.title} verse not translated: ${err.message}`); }
      }
      let readings; if(la?.firstReading?.commentary||en?.firstReading?.commentary||la?.firstReading?.body||en?.firstReading?.body) readings={source:'iBreviary',latin:la,english:en}; else readings=await massReadings(date);
      result.readings=readings; result.items=mergeMassOrder(result.items, en || readings, cal.rubrics, req.query.setting || req.query.ordinarySetting || ''); if(/dead|funeral|requiem/i.test(String(req.query.occasion||''))) result.massForTheDead=massForTheDeadOptions(); res.json(result);
    } catch(e) { try { const result=await propersFor(req.query.date,String(req.query.mass||'')); result.readings=await massReadings(req.query.date); res.json(result); } catch(f) { res.status(400).json({error:f.message}); } } };
  // One chant's English through the chain: stored (his edits) → Douay-Rheims on a matching verse → one AI translation,
  // stored and marked unreviewed. The Missal's English is not here: applyMissal puts it on the Introit and Communio
  // in /api/propers, and only when its Latin is the same text.
  const translateOne = async (id, latin, citation, req) => {
    const saved = readTranslations()[id];
    if (saved) return { id, text: saved.text, status: saved.status, source: 'stored' };
    const result = await translateChain({ latin, citation }, { generate: async (text) => {
      if (!allowAI(ip(req))) throw Object.assign(new Error('Too many AI requests; try again in an hour.'), { status: 429 });
      const r = await generate(`Translate this Latin liturgical chant into traditional English. Return only the translation.\n${text}`);
      return r.text || '';
    } });
    const stored = await saveTranslation(id, result);
    return { id, ...stored, source: result.source };
  };
  const translate = async (req,res) => { try { const {id,latin,citation}=req.body||{}; if(!id||!latin)return res.status(400).json({error:'id and latin are required'}); res.json(await translateOne(id, latin, citation, req)); } catch(e){res.status(e.status||500).json({error:e.message||'Translation failed.'});} };
  const putTranslation = async (req,res) => { try { if(!allowAI(ip(req)))return res.status(429).json({error:'Too many requests; try again in an hour.'}); const origin=req.headers.origin; if(!origin||!['https://liturgy.saintignatius.us','http://localhost:3000','http://localhost:5173','http://localhost:13745'].includes(origin))return res.status(403).json({error:'Translations require the site Origin.'}); const value=String(req.body?.text||''); if(!value)return res.status(400).json({error:'text is required'}); if(value.length>20000)return res.status(413).json({error:'text is too long'}); const old=readTranslations()[req.params.id]; if(old) await (await import('node:fs/promises')).appendFile(new URL('../data/translations-history.jsonl',import.meta.url),JSON.stringify({id:req.params.id,previous:old,at:new Date().toISOString()})+'\n'); res.json({id:req.params.id,...await saveTranslation(req.params.id,req.body)}); }catch(e){res.status(500).json({error:e.message});} };
  const pdf=async(req,res)=>{try{if(!allowAI(ip(req)))return res.status(429).json({error:'Too many requests; try again in an hour.'});const encoded=req.body?.data||req.body?.base64Pdf;if(!encoded)return res.status(400).json({error:'PDF data is required'});res.json(await importPdf(Buffer.from(encoded,'base64')));}catch(e){res.status(400).json({error:e.message});}};
  const edit=async(req,res)=>{try{const {items,instruction}=req.body||{};if(!Array.isArray(items)||!instruction)return res.status(400).json({error:'items and instruction are required'});if(!allowAI(ip(req)))return res.status(429).json({error:'Too many AI requests; try again in an hour.'});const r=await generate(`You edit a Catholic worship aid. Return JSON operations only. Items: ${JSON.stringify(items)}\nRequest: ${instruction}`,{responseMimeType:'application/json'}), result=JSON.parse(r.text||'{}');res.json({items:applyEditOperations(items,result.operations||[]),reply:result.reply||'Updated the liturgy.',operations:result.operations||[]});}catch(e){res.status(500).json({error:e.message||'I could not process that edit.'});}};
  return {propers,translate,putTranslation,pdf,edit};
}
