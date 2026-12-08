'use strict';

const crypto = require('crypto');
const db = require('../core/db');
const memStore = require('../core/memoryStore');

async function subscribe(email, name = null, edition = 'global') {
  const cleanEmail = String(email).toLowerCase().trim();
  if (db.isMemoryMode()) {
    const existing = memStore.state.newsletters.find((n) => n.email === cleanEmail);
    if (existing) {
      if (existing.status === 'active') {
        return { ok: true, status: 'already_subscribed', message: 'You are already subscribed to WorldPulse News briefings.' };
      }
      existing.status = 'active';
      existing.edition = edition;
      return { ok: true, status: 'resubscribed', message: 'Welcome back! Your WorldPulse News briefing subscription is active.' };
    }
    memStore.state.newsletters.unshift({
      id: memStore.state.nextIds.newsletter++,
      email: cleanEmail,
      name,
      edition,
      status: 'active',
      token: crypto.randomBytes(24).toString('hex'),
      subscribed_at: new Date().toISOString(),
    });
    return { ok: true, status: 'subscribed', message: 'Thank you for subscribing to WorldPulse News daily briefings.' };
  }

  const existing = await db.fetch('SELECT * FROM newsletters WHERE email = ? LIMIT 1', [cleanEmail]);
  if (existing) {
    if (existing.status === 'active') {
      return { ok: true, status: 'already_subscribed', message: 'You are already subscribed to WorldPulse News briefings.' };
    }
    await db.execute("UPDATE newsletters SET status = 'active', edition = ?, name = COALESCE(?, name) WHERE id = ?", [edition, name, existing.id]);
    return { ok: true, status: 'resubscribed', message: 'Welcome back! Your WorldPulse News briefing subscription is active.' };
  }

  await db.insert(
    'INSERT INTO newsletters (email, name, edition, status, token) VALUES (?, ?, ?, ?, ?)',
    [cleanEmail, name, edition, 'active', crypto.randomBytes(24).toString('hex')]
  );
  return { ok: true, status: 'subscribed', message: 'Thank you for subscribing to WorldPulse News daily briefings.' };
}

async function all(limit = 100) {
  if (db.isMemoryMode()) return memStore.state.newsletters.slice(0, limit);
  return db.fetchAll('SELECT * FROM newsletters ORDER BY subscribed_at DESC LIMIT ?', [limit]);
}

async function countActive() {
  if (db.isMemoryMode()) return memStore.state.newsletters.filter((n) => n.status === 'active').length;
  return Number(await db.fetchColumn("SELECT COUNT(*) FROM newsletters WHERE status = 'active'") || 0);
}

module.exports = { subscribe, all, countActive };
