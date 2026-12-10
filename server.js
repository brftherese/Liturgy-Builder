import './server/env.js';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from './server/ai.js';
import { dayFor, searchFeasts, otherMasses } from './server/liturgy-data.js';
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
const h=routeHandlers({allowAI,ip,generate});
app.use(forwardWrites(process.env.PRIMARY_ORIGIN));
app.get('/api/day',async(req,res)=>{try{res.json(await dayFor(req.query.date||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Denver'}).format(new Date())))}catch(e){res.status(400).json({error:e.message})}});
app.get('/api/feasts',async(req,res)=>{try{res.json(await searchFeasts(req.query.q||''))}catch(e){res.status(400).json({error:e.message})}});
app.get('/api/propers',h.propers); app.get('/api/masses',(req,res)=>res.json(otherMasses())); app.get('/api/ibreviary',async(req,res)=>{try{res.json(await ibreviaryFor(req.query.date,req.query.lang||'en'))}catch(e){res.status(400).json({error:e.message})}});
app.post('/api/translate',h.translate); app.get('/api/translations/:id',h.getTranslation); app.put('/api/translations/:id',h.putTranslation); app.post('/api/import-pdf',h.pdf); app.post('/api/edit',h.edit);
// The page itself is never cached: the NUC replica's files all carry a 1970 date, so a browser asking "changed since?"
// was always told no and kept running an old build (2026-12-06). Built scripts have new names each build: cached a year.
const fresh=(res)=>res.set('Cache-Control','no-store');
app.use(express.static(path.join(root,'dist'),{lastModified:false,setHeaders:(res,file)=>{if(file.endsWith('.html'))fresh(res);else if(file.includes(`${path.sep}assets${path.sep}`))res.set('Cache-Control','public, max-age=31536000, immutable');}}));
app.use((req,res)=>req.path.startsWith('/api/')?res.status(404).json({error:'Not found'}):(fresh(res),res.sendFile(path.join(root,'dist','index.html'),{lastModified:false})));
if(process.env.NODE_ENV!=='test')app.listen(PORT,()=>console.log(`Sanctus Liturgy Builder listening on ${PORT}`));
export { app, allowAI };
