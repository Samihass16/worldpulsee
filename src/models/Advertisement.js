'use strict';

const db = require('../core/db');
const memStore = require('../core/memoryStore');

async function all() {
  if (db.isMemoryMode()) return memStore.state.advertisements;
  return db.fetchAll('SELECT * FROM advertisements ORDER BY id ASC');
}

async function bySlot(slotKey) {
  if (db.isMemoryMode()) return memStore.state.advertisements.find((a) => a.slot_key === slotKey) || null;
  return db.fetch('SELECT * FROM advertisements WHERE slot_key = ? LIMIT 1', [slotKey]);
}

async function updateSlot(id, data) {
  if (db.isMemoryMode()) {
    const ad = memStore.state.advertisements.find((a) => a.id === Number(id));
    if (ad) {
      ad.ad_type = data.ad_type || 'house_promo';
      ad.ad_code = data.ad_code || '';
      ad.min_height_desktop = Math.max(50, Number(data.min_height_desktop || 90));
      ad.min_height_mobile = Math.max(50, Number(data.min_height_mobile || 100));
      ad.show_desktop = data.show_desktop ? 1 : 0;
      ad.show_mobile = data.show_mobile ? 1 : 0;
      ad.is_enabled = data.is_enabled ? 1 : 0;
    }
    return;
  }
  await db.execute(
    'UPDATE advertisements SET ad_type = ?, ad_code = ?, min_height_desktop = ?, min_height_mobile = ?, show_desktop = ?, show_mobile = ?, is_enabled = ? WHERE id = ?',
    [
      data.ad_type || 'house_promo',
      data.ad_code || '',
      Math.max(50, Number(data.min_height_desktop || 90)),
      Math.max(50, Number(data.min_height_mobile || 100)),
      data.show_desktop ? 1 : 0,
      data.show_mobile ? 1 : 0,
      data.is_enabled ? 1 : 0,
      Number(id),
    ]
  );
}

module.exports = { all, bySlot, updateSlot };
