'use strict';

const db = require('../core/db');
const memStore = require('../core/memoryStore');

async function record(userId, action, entityType = null, entityId = null, details = null, ip = '127.0.0.1') {
  try {
    if (db.isMemoryMode()) {
      memStore.state.activityLogs.unshift({
        id: memStore.state.nextIds.log++,
        user_id: userId,
        user_name: userId ? memStore.getUserById(userId)?.name : 'System',
        action,
        entity_type: entityType,
        entity_id: entityId,
        details,
        ip_address: ip,
        created_at: new Date().toISOString(),
      });
      memStore.state.activityLogs = memStore.state.activityLogs.slice(0, 50);
      return;
    }
    await db.insert(
      'INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, ip_address) VALUES (?, ?, ?, ?, ?, ?)',
      [userId, action, entityType, entityId, details, ip]
    );
  } catch (_) {}
}

async function recent(limit = 15) {
  if (db.isMemoryMode()) {
    return memStore.state.activityLogs.slice(0, limit);
  }
  return db.fetchAll(
    `SELECT l.*, u.name AS user_name
     FROM activity_logs l
     LEFT JOIN users u ON u.id = l.user_id
     ORDER BY l.created_at DESC
     LIMIT ?`,
    [limit]
  );
}

module.exports = { record, recent };
