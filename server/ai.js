// AI goes through infinity's /ai/v1 endpoint on this machine, never a key of our own (the owner's rule: no paid
// API outside the phone receptionist). infinity chooses the account, paces its budget and logs every call
// (`npm run ai-usage` in ~/infinity). Translations: claude-opus-5-5 (Claude API credit → Claude on agy →
// Hydrogen). Chat edits: Gemini 4 Hydrogen on Antigravity.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.INFINITY_AI_URL || 'http://127.0.0.1:3015/ai/v1';
const KEY_FILE = process.env.INFINITY_AI_KEY_FILE || path.join(os.homedir(), 'infinity/data/ai-endpoint-key');

export const MODELS = { translate: 'claude-opus-5-5', edit: 'gemini-4-hydrogen-medium', pdf: 'gemini-4-hydrogen-medium' };

export async function generate(prompt, { job, system = '', fetchImpl = fetch } = {}) {
  let key;
  try { key = fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch { throw new Error('AI is not available on this server.'); }
  const res = await fetchImpl(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-caller': 'liturgy-builder', 'x-job': job },
    body: JSON.stringify({ model: MODELS[job], messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: prompt }] }),
    signal: AbortSignal.timeout(200_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`AI ${res.status === 503 ? 'is busy; try again in a minute' : `failed: ${body?.error?.message || res.status}`}.`);
  return String(body?.choices?.[0]?.message?.content || '').trim();
}
