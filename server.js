'use strict';

const config = require('./src/config');
const db = require('./src/core/db');
const app = require('./src/app');

async function start() {
  try {
    await db.init();
    console.log(`[WorldPulse News] Database dialect: ${db.getDialect()}`);
  } catch (err) {
    console.warn('[WorldPulse News] Database init warning:', err.message);
  }

  const port = config.app.port || 8080;
  app.listen(port, '127.0.0.1', () => {
    console.log(`[WorldPulse News] Node.js server running at http://127.0.0.1:${port}`);
  });
}

start();
