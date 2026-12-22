import { randomBytes } from 'node:crypto';

export function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT || 8080),
    mongoUri: env.MONGODB_URI || '',
    dbName: env.MONGODB_DB || 'krikbuzz',
    jwtSecret: env.JWT_SECRET || randomBytes(32).toString('hex'),
    jwtSecretIsEphemeral: !env.JWT_SECRET,
    geminiKey: env.GEMINI_API_KEY || '',
    geminiModel: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    aiTimeoutMs: Number(env.AI_TIMEOUT_MS || 6000),
    ballIntervalMs: Number(env.BALL_INTERVAL_MS || 2000),
    simulatorEnabled: env.SIMULATOR !== 'off',
    adminEmail: (env.ADMIN_EMAIL || '').toLowerCase(),
    adminPassword: env.ADMIN_PASSWORD || '',
    chatLimit: { max: 5, windowMs: 10_000 },
    clientDir: env.CLIENT_DIR || '',
  };
}
