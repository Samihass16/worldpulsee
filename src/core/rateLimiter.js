'use strict';

const db = require('./db');

const buckets = new Map();

function allowAction(bucket, maxRequests = 15, windowSeconds = 60) {
  const now = Date.now();
  const cutoff = now - windowSeconds * 1000;
  const arr = (buckets.get(bucket) || []).filter((ts) => ts > cutoff);
  if (arr.length >= maxRequests) {
    buckets.set(bucket, arr);
    return false;
  }
  arr.push(now);
  buckets.set(bucket, arr);
  return true;
}

async function tooManyLoginAttempts(identifier, ip, maxAttempts = 5, windowMinutes = 15) {
  if (db.isMemoryMode()) {
    return !allowAction(`login_fail_${identifier}_${ip}`, maxAttempts, windowMinutes * 60);
  }
  const cutoff = new Date(Date.now() - windowMinutes * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  const count = await db.fetchColumn(
    'SELECT COUNT(*) FROM login_attempts WHERE (identifier = ? OR ip_address = ?) AND attempted_at >= ?',
    [identifier, ip, cutoff]
  );
  return Number(count || 0) >= maxAttempts;
}

async function recordLoginAttempt(identifier, ip) {
  if (db.isMemoryMode()) return;
  try {
    await db.insert('INSERT INTO login_attempts (identifier, ip_address) VALUES (?, ?)', [identifier, ip]);
  } catch (_) {}
}

async function clearLoginAttempts(identifier, ip) {
  if (db.isMemoryMode()) return;
  try {
    await db.execute('DELETE FROM login_attempts WHERE identifier = ? OR ip_address = ?', [identifier, ip]);
  } catch (_) {}
}

module.exports = {
  allowAction,
  tooManyLoginAttempts,
  recordLoginAttempt,
  clearLoginAttempts,
};
