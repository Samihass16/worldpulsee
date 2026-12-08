'use strict';

const db = require('../core/db');
const cache = require('../core/cache');
const memStore = require('../core/memoryStore');

async function allMap() {
  if (db.isMemoryMode()) return { ...memStore.state.settings };
  return cache.remember('site_settings_map', 120, async () => {
    const rows = await db.fetchAll('SELECT setting_key, setting_value FROM site_settings');
    const map = {};
    for (const r of rows) {
      map[r.setting_key] = r.setting_value;
    }
    return map;
  });
}

async function get(key, defaultVal = '') {
  const map = await allMap();
  return map[key] !== undefined && map[key] !== null ? String(map[key]) : defaultVal;
}

async function setMany(pairs, group = 'general') {
  if (db.isMemoryMode()) {
    Object.assign(memStore.state.settings, pairs);
    return;
  }
  for (const [k, v] of Object.entries(pairs)) {
    if (db.getDialect() === 'postgres') {
      await db.execute(
        `INSERT INTO site_settings (setting_key, setting_value, setting_group)
         VALUES (?, ?, ?)
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()`,
        [String(k), String(v), group]
      );
    } else {
      await db.execute(
        `INSERT INTO site_settings (setting_key, setting_value, setting_group)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
        [String(k), String(v), group]
      );
    }
  }
  cache.forget('site_settings_map');
}

module.exports = { allMap, get, setMany };
