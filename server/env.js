// The Gemini key lives in .env.local (or .env), which dotenv used to load. Node 22 reads these files itself.
// Imported first by server.js, so the key is in process.env before any module reads it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const name of ['.env.local', '.env']) {
  const file = path.join(root, name);
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
