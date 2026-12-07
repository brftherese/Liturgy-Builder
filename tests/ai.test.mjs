import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-ai-'));
fs.writeFileSync(path.join(dir, 'key'), 'k\n');
process.env.INFINITY_AI_KEY_FILE = path.join(dir, 'key');
const { generate } = await import('../server/ai.js');

test('translations ask infinity for Claude, edits for Hydrogen, named as liturgy-builder', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ choices: [{ message: { content: ' Rejoice. ' } }] }), { status: 200 }); };
  assert.equal(await generate('Gaudete', { job: 'translate', system: 's', fetchImpl }), 'Rejoice.');
  await generate('x', { job: 'edit', fetchImpl });
  assert.match(sent[0].url, /\/ai\/v1\/chat\/completions$/);
  assert.equal(sent[0].body.model, 'claude-opus-5-5');
  assert.equal(sent[1].body.model, 'gemini-4-hydrogen-medium');
  assert.equal(sent[0].headers['x-caller'], 'liturgy-builder');
  assert.equal(sent[0].headers.authorization, 'Bearer k');
});

test('a move or add with after_id null goes to the top', async () => {
  const { applyEditOperations } = await import('../server/edit.js');
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(applyEditOperations(items, [{ op: 'move', id: 'c', after_id: null }]).map(x => x.id), ['c', 'a', 'b']);
  assert.deepEqual(applyEditOperations(items, [{ op: 'add', after_id: null, item: { id: 'z' } }]).map(x => x.id), ['z', 'a', 'b', 'c']);
  assert.deepEqual(applyEditOperations(items, [{ op: 'move', id: 'a', after_id: 'c' }]).map(x => x.id), ['b', 'c', 'a']);
});
