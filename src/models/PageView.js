'use strict';

const crypto = require('crypto');
const db = require('../core/db');
const memStore = require('../core/memoryStore');

const memViews = new Set();

async function record(articleId, ip, userAgent, referrer = null) {
  const visitorHash = crypto.createHash('sha256').update(`${ip}|${String(userAgent || '').slice(0, 120)}`).digest('hex');
  const today = new Date().toISOString().slice(0, 10);

  if (db.isMemoryMode()) {
    const key = `${articleId}:${visitorHash}:${today}`;
    if (!memViews.has(key)) {
      memViews.add(key);
      const art = memStore.state.articles.find((a) => a.id === Number(articleId));
      if (art) art.view_count = Number(art.view_count || 0) + 1;
    }
    return;
  }

  try {
    const existing = await db.fetch(
      'SELECT id FROM page_views WHERE article_id = ? AND visitor_hash = ? AND viewed_date = ? LIMIT 1',
      [Number(articleId), visitorHash, today]
    );
    if (!existing) {
      await db.insert(
        'INSERT INTO page_views (article_id, visitor_hash, referrer, viewed_date) VALUES (?, ?, ?, ?)',
        [Number(articleId), visitorHash, referrer ? String(referrer).slice(0, 250) : null, today]
      );
      await db.execute('UPDATE articles SET view_count = view_count + 1 WHERE id = ?', [Number(articleId)]);
    }
  } catch (_) {}
}

module.exports = { record };
