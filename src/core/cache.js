'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const config = require('../config');

const memStore = new Map();
const diskDir = path.join(os.tmpdir(), 'worldpulse-cache');

function ensureDir() {
  try {
    if (!fs.existsSync(diskDir)) fs.mkdirSync(diskDir, { recursive: true });
  } catch (_) {}
}

function keyFile(key) {
  return path.join(diskDir, crypto.createHash('sha1').update(String(key)).digest('hex') + '.json');
}

function get(key, defaultVal = null) {
  if (!config.cache.enabled) return defaultVal;

  const mem = memStore.get(key);
  if (mem) {
    if (mem.expiresAt === 0 || Date.now() < mem.expiresAt) return mem.data;
    memStore.delete(key);
  }

  try {
    const file = keyFile(key);
    if (!fs.existsSync(file)) return defaultVal;
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (payload.expiresAt > 0 && Date.now() > payload.expiresAt) {
      fs.unlinkSync(file);
      return defaultVal;
    }
    memStore.set(key, payload);
    return payload.data ?? defaultVal;
  } catch (_) {
    return defaultVal;
  }
}

function put(key, data, ttlSec = 300) {
  if (!config.cache.enabled) return;
  const payload = {
    expiresAt: ttlSec > 0 ? Date.now() + ttlSec * 1000 : 0,
    data,
  };
  memStore.set(key, payload);
  try {
    ensureDir();
    fs.writeFileSync(keyFile(key), JSON.stringify(payload), 'utf8');
  } catch (_) {}
}

async function remember(key, ttlSec, fn) {
  const hit = get(key);
  if (hit !== null) return hit;
  const val = await fn();
  put(key, val, ttlSec);
  return val;
}

function forget(key) {
  memStore.delete(key);
  try {
    const file = keyFile(key);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch (_) {}
}

function flush() {
  memStore.clear();
  try {
    if (fs.existsSync(diskDir)) {
      for (const f of fs.readdirSync(diskDir)) {
        if (f.endsWith('.json')) fs.unlinkSync(path.join(diskDir, f));
      }
    }
  } catch (_) {}
}

module.exports = { get, put, remember, forget, flush };
