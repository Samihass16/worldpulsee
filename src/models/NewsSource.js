'use strict';

const db = require('../core/db');
const memStore = require('../core/memoryStore');
const { toSqlDateTime } = require('../core/helpers');

async function all() {
  if (db.isMemoryMode()) return memStore.state.newsSources;
  return db.fetchAll('SELECT * FROM news_sources ORDER BY id ASC');
}

async function enabled() {
  if (db.isMemoryMode()) return memStore.state.newsSources.filter((s) => s.is_enabled);
  return db.fetchAll('SELECT * FROM news_sources WHERE is_enabled = 1 ORDER BY id ASC');
}

async function findByKey(key) {
  if (db.isMemoryMode()) return memStore.state.newsSources.find((s) => s.provider_key === key) || null;
  return db.fetch('SELECT * FROM news_sources WHERE provider_key = ? LIMIT 1', [key]);
}

async function toggle(id, isEnabled) {
  if (db.isMemoryMode()) {
    const s = memStore.state.newsSources.find((x) => x.id === Number(id));
    if (s) s.is_enabled = isEnabled ? 1 : 0;
    return;
  }
  await db.execute('UPDATE news_sources SET is_enabled = ? WHERE id = ?', [isEnabled ? 1 : 0, Number(id)]);
}

async function updateFetchStatus(id, status, error = null, incrementRequests = 1) {
  if (db.isMemoryMode()) {
    const s = memStore.state.newsSources.find((x) => x.id === Number(id));
    if (s) {
      s.last_status = status;
      s.last_error = error;
      s.last_fetched_at = new Date().toISOString();
      s.requests_today += incrementRequests;
    }
    return;
  }

  const source = await db.fetch('SELECT * FROM news_sources WHERE id = ?', [Number(id)]);
  if (!source) return;
  const today = new Date().toISOString().slice(0, 10);
  const sameDay = source.rate_limit_reset_at && String(source.rate_limit_reset_at).slice(0, 10) === today;
  const requestsToday = sameDay ? Number(source.requests_today || 0) + incrementRequests : incrementRequests;

  await db.execute(
    'UPDATE news_sources SET requests_today = ?, rate_limit_reset_at = ?, last_fetched_at = ?, last_status = ?, last_error = ? WHERE id = ?',
    [requestsToday, `${today} 23:59:59`, toSqlDateTime(), status, error, Number(id)]
  );
}

module.exports = { all, enabled, findByKey, toggle, updateFetchStatus };
