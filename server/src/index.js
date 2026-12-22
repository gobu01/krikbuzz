import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { startServer } from './server.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
for (const envPath of [path.join(rootDir, '.env'), path.join(rootDir, 'server', '.env')]) {
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
}

const config = loadConfig();
if (!config.clientDir) {
  const guess = path.join(rootDir, 'client', 'dist');
  if (fs.existsSync(guess)) config.clientDir = guess;
}
if (config.jwtSecretIsEphemeral) console.warn('JWT_SECRET not set: using a random one, sessions reset on restart');
if (!config.mongoUri) console.warn('MONGODB_URI not set: using the in-memory store, data is lost on restart');
if (!config.geminiKey) {
  console.warn('GEMINI_API_KEY not set: template commentary, local-only moderation, rule-based Ask');
} else {
  console.log(`Gemini AI enabled (model: ${config.geminiModel})`);
}

const app = await startServer(config);
console.log(`Krikbuzz Live listening on :${app.port}`);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    await app.close();
    process.exit(0);
  });
}
