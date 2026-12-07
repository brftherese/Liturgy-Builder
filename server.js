import './server/env.js';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { dayFor, searchFeasts } from './server/liturgy-data.js';
import { ibreviaryFor } from './server/ibreviary.js';
import { routeHandlers } from './server/routes.js';
import { forwardWrites } from './server/primary.js';

const root=path.dirname(fileURLToPath(import.meta.url)), app=express(), PORT=process.env.PORT||3000;
const origins=new Set(['https://liturgy.saintignatius.us','http://localhost:3000','http://localhost:5173','http://localhost:13745']);
app.use((req,res,next)=>{const origin=req.headers.origin;if(req.path.startsWith('/api/')&&origin&&!origins.has(origin))return res.status(403).json({error:'Origin is not allowed.'});next();});
app.use(cors({origin:true})); app.use(express.json({limit:'25mb'}));
const hits=new Map(), WINDOW=60*60_000, LIMIT=60;
function ip(req){return req.headers['cf-connecting-ip']||req.socket.remoteAddress||'unknown';}
function allowAI(address){const now=Date.now(), recent=(hits.get(address)||[]).filter(x=>now-x<WINDOW);recent.push(now);hits.set(address,recent);return recent.length<=LIMIT;}
const key=process.env.GEMINI_API_KEY||process.env.API_KEY, ai=key?new GoogleGenAI({apiKey:key}):null;
async function generate(contents,config={}){if(!ai)throw new Error('AI translation/edit service is not configured.');return ai.models.generateContent({model:'gemini-3.5-flash',contents,config});}
const h=routeHandlers({allowAI,ip,generate});
app.use(forwardWrites(process.env.PRIMARY_ORIGIN));
app.get('/api/day',async(req,res)=>{try{res.json(await dayFor(req.query.date||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Denver'}).format(new Date())))}catch(e){res.status(400).json({error:e.message})}});
app.get('/api/feasts',async(req,res)=>{try{res.json(await searchFeasts(req.query.q||''))}catch(e){res.status(400).json({error:e.message})}});
app.get('/api/propers',h.propers); app.get('/api/ibreviary',async(req,res)=>{try{res.json(await ibreviaryFor(req.query.date,req.query.lang||'en'))}catch(e){res.status(400).json({error:e.message})}});
app.post('/api/translate',h.translate); app.put('/api/translations/:id',h.putTranslation); app.post('/api/import-pdf',h.pdf); app.post('/api/edit',h.edit);
app.use(express.static(path.join(root,'dist'))); app.use((req,res)=>req.path.startsWith('/api/')?res.status(404).json({error:'Not found'}):res.sendFile(path.join(root,'dist','index.html')));
if(process.env.NODE_ENV!=='test')app.listen(PORT,()=>console.log(`Sanctus Liturgy Builder listening on ${PORT}`));
export { app, allowAI };
