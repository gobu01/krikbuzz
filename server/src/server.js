import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { createStore } from './store/index.js';
import { createHub } from './hub.js';
import { createEngine } from './engine.js';
import { createAI } from './ai.js';
import { createSimulator } from './simulator.js';
import { createApp } from './app.js';
import { getMatch } from './matches.js';
import { createAuth } from './auth.js';

/** Wires everything together. Used by index.js and by the tests (with config overrides). */
export async function startServer(config, { store: injectedStore, log = console, rng } = {}) {
  const store = injectedStore || createStore(config);
  await store.init();
  log.info?.(`storage: ${store.kind}`);

  const hub = createHub({ store, matchExists: (id) => Boolean(getMatch(id)), log });
  const ai = createAI(config, { log });
  const engine = createEngine({ store, hub, ai, log });
  await engine.init('demo');
  const simulator = createSimulator({ engine, intervalMs: config.ballIntervalMs, rng, log });
  const app = createApp({ config, store, hub, engine, ai, simulator });

  await seedAdmin(config, store, createAuth({ store, config }), log);

  const server = http.createServer(app);
  server.on('upgrade', (req, socket, head) => hub.handleUpgrade(req, socket, head));
  await new Promise((resolve) => server.listen(config.port, resolve));
  if (config.simulatorEnabled) simulator.start();

  return {
    server,
    port: server.address().port,
    store,
    hub,
    engine,
    simulator,
    async close() {
      simulator.stop();
      app.locals.stop();
      hub.close();
      await new Promise((r) => server.close(r));
      await store.close();
    },
  };
}

async function seedAdmin(config, store, auth, log) {
  if (!config.adminEmail) return;
  if (await store.getUserByEmail(config.adminEmail)) return;
  let pw = config.adminPassword;
  if (!pw) {
    pw = randomBytes(9).toString('base64url');
    log.warn?.(`ADMIN_PASSWORD not set; generated one for ${config.adminEmail}: ${pw}`);
  }
  await store.createUser({ email: config.adminEmail, name: 'Admin', passwordHash: await auth.hashPassword(pw), role: 'admin' });
  log.info?.(`seeded admin ${config.adminEmail}`);
}
