'use strict';

const crypto = require('crypto');
const db = require('../core/db');
const memStore = require('../core/memoryStore');
const { toSqlDateTime } = require('../core/helpers');

async function list(status = null, sourceId = null, limit = 40, offset = 0) {
  if (db.isMemoryMode()) {
    let items = memStore.state.discoveredStories.map((ds) => {
      const ns = memStore.state.newsSources.find((s) => s.id === ds.news_source_id);
      return { ...ds, provider_name: ns?.name || 'Wire', provider_key: ns?.provider_key || 'global_wire' };
    });
    if (status) items = items.filter((i) => i.review_status === status);
    if (sourceId) items = items.filter((i) => i.news_source_id === Number(sourceId));
    return items.slice(offset, offset + limit);
  }

  let sql = `SELECT ds.*, ns.name AS provider_name, ns.provider_key
             FROM api_discovered_stories ds
             INNER JOIN news_sources ns ON ns.id = ds.news_source_id
             WHERE 1=1`;
  const params = [];
  if (status) {
    sql += ' AND ds.review_status = ?';
    params.push(status);
  }
  if (sourceId) {
    sql += ' AND ds.news_source_id = ?';
    params.push(Number(sourceId));
  }
  sql += ' ORDER BY ds.published_at DESC, ds.id DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);
  return db.fetchAll(sql, params);
}

async function findById(id) {
  if (db.isMemoryMode()) {
    const ds = memStore.state.discoveredStories.find((x) => x.id === Number(id));
    if (!ds) return null;
    const ns = memStore.state.newsSources.find((s) => s.id === ds.news_source_id);
    return { ...ds, provider_name: ns?.name || 'Wire', provider_key: ns?.provider_key || 'global_wire' };
  }
  return db.fetch(
    `SELECT ds.*, ns.name AS provider_name, ns.provider_key
     FROM api_discovered_stories ds
     INNER JOIN news_sources ns ON ns.id = ds.news_source_id
     WHERE ds.id = ? LIMIT 1`,
    [Number(id)]
  );
}

async function insertIfNew(story) {
  const cleanUrl = String(story.url || '').trim();
  const cleanTitle = String(story.title || '').trim();
  if (!cleanUrl || !cleanTitle) return false;

  const urlHash = crypto.createHash('sha256').update(cleanUrl.toLowerCase()).digest('hex');
  const normTitle = cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const titleHash = crypto.createHash('sha256').update(normTitle).digest('hex');

  if (db.isMemoryMode()) {
    if (memStore.state.discoveredStories.some((s) => s.url_hash === urlHash || s.title_hash === titleHash)) {
      return false;
    }
    memStore.state.discoveredStories.unshift({
      id: memStore.state.nextIds.story++,
      news_source_id: Number(story.news_source_id),
      external_id: story.external_id || null,
      url: cleanUrl.slice(0, 750),
      url_hash: urlHash,
      title: cleanTitle.slice(0, 300),
      title_hash: titleHash,
      description: story.description || null,
      source_publisher: story.source_publisher || null,
      source_author: story.source_author || null,
      image_url: story.image_url ? String(story.image_url).slice(0, 750) : null,
      category_hint: story.category_hint || null,
      language: story.language || 'en',
      published_at: toSqlDateTime(story.published_at),
      raw_payload: story.raw_payload || null,
      review_status: 'new',
    });
    return true;
  }

  const exists = await db.fetch('SELECT id FROM api_discovered_stories WHERE url_hash = ? OR title_hash = ? LIMIT 1', [urlHash, titleHash]);
  if (exists) return false;

  await db.insert(
    `INSERT INTO api_discovered_stories (
      news_source_id, external_id, url, url_hash, title, title_hash,
      description, source_publisher, source_author, image_url,
      category_hint, language, published_at, raw_payload, review_status
    ) VALUES (?,?,?,?,?,?, ?,?,?,?, ?,?,?,?,?)`,
    [
      Number(story.news_source_id),
      story.external_id || null,
      cleanUrl.slice(0, 750),
      urlHash,
      cleanTitle.slice(0, 300),
      titleHash,
      story.description || null,
      story.source_publisher || null,
      story.source_author || null,
      story.image_url ? String(story.image_url).slice(0, 750) : null,
      story.category_hint || null,
      story.language || 'en',
      toSqlDateTime(story.published_at),
      story.raw_payload ? JSON.stringify(story.raw_payload) : null,
      'new',
    ]
  );
  return true;
}

async function updateStatus(id, status) {
  if (db.isMemoryMode()) {
    const s = memStore.state.discoveredStories.find((x) => x.id === Number(id));
    if (s) s.review_status = status;
    return;
  }
  await db.execute('UPDATE api_discovered_stories SET review_status = ? WHERE id = ?', [status, Number(id)]);
}

module.exports = { list, findById, insertIfNew, updateStatus };
