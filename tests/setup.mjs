// Every test runs offline: iBreviary answers come from the saved real pages in tests/fixtures/ibreviary,
// readings from an empty temporary cache, and any network call fails loudly instead of quietly
// filling the live cache (a test once passed only because the server had cached a live page).
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
process.env.IBREVIARY_CACHE = path.join(here, 'fixtures/ibreviary');
process.env.READINGS_CACHE = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-readings-'));
globalThis.fetch = async (url) => { throw new Error(`network call in tests: ${url}`); };
