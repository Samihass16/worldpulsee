'use strict';

const config = require('../../config');
const db = require('../../core/db');
const { decodeHtmlEntities, toSqlDateTime } = require('../../core/helpers');

const BASE_URL = 'https://api.freenewsapi.io/v1';

// Serialized rate-limiter queue to respect FreeNewsAPI's 2 req/sec limit cleanly
let queueTail = Promise.resolve();
let lastCallAt = 0;

function enqueueRequest(fn) {
  const run = async () => {
    const elapsed = Date.now() - lastCallAt;
    if (elapsed < 580) {
      await new Promise((r) => setTimeout(r, 580 - elapsed));
    }
    lastCallAt = Date.now();
    return fn();
  };
  const next = queueTail.then(run, run);
  queueTail = next.catch(() => {});
  return next;
}

async function apiGet(pathAndQuery) {
  const apiKey = config.newsApis.freenewsKey;
  if (!apiKey) throw new Error('FREENEWSAPI_KEY is not configured in environment.');

  return enqueueRequest(async () => {
    const url = `${BASE_URL}${pathAndQuery}`;
    let res = await fetch(url, {
      headers: { 'x-api-key': apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });

    if (res.status === 429) {
      let retryMs = 700;
      try {
        const errBody = await res.json();
        if (errBody?.retry_after_ms) retryMs = Math.min(2500, Number(errBody.retry_after_ms) + 150);
      } catch (_) {}
      await new Promise((r) => setTimeout(r, retryMs));
      lastCallAt = Date.now();
      res = await fetch(url, {
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
    }

    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch (_) {}

    if (!res.ok) {
      throw new Error(`FreeNewsAPI HTTP ${res.status}: ${json?.error || json?.message || text.slice(0, 160)}`);
    }
    return json;
  });
}

class FreeNewsApiProvider {
  getProviderKey() {
    return 'freenewsapi';
  }

  async fetchTopStories(categoryHint = 'international', limit = 8) {
    const cat = String(categoryHint || 'international').toLowerCase().trim();
    const topicMap = {
      international: 'world',
      sports: 'sports',
      technology: 'technology',
      general: 'business',
    };
    const topic = topicMap[cat] || 'world';

    const listRes = await apiGet(`/news?language=en&topic=${encodeURIComponent(topic)}`);
    const items = Array.isArray(listRes?.data) ? listRes.data : [];
    const maxDetails = Math.min(6, Math.max(1, limit));
    const normalized = [];

    for (const row of items) {
      if (normalized.length >= maxDetails) break;
      if (!row?.uuid || !row?.title) continue;

      // Skip fetching /details if this UUID was already discovered before
      if (!db.isMemoryMode()) {
        const existing = await db.fetch('SELECT id FROM api_discovered_stories WHERE external_id = ? LIMIT 1', [row.uuid]);
        if (existing) continue;
      }

      try {
        const detailRes = await apiGet(`/details?uuid=${encodeURIComponent(row.uuid)}`);
        const d = detailRes?.data;
        if (!d || !d.original_url || !d.title) continue;

        const cleanTitle = decodeHtmlEntities(d.title).trim();
        const incipit = decodeHtmlEntities(d.incipit || '').trim();
        const bodyText = decodeHtmlEntities(d.body || incipit || cleanTitle).trim();
        const publisher = decodeHtmlEntities(d.publisher || 'FreeNewsAPI Wire').trim();

        normalized.push({
          external_id: String(d.uuid),
          url: String(d.original_url),
          title: cleanTitle,
          description: incipit || bodyText.slice(0, 320),
          source_publisher: publisher,
          source_author: Array.isArray(d.authors) && d.authors.length ? String(d.authors[0]) : null,
          image_url: d.thumbnail ? String(d.thumbnail) : this.fallbackImage(cat),
          category_hint: cat,
          language: 'en',
          published_at: toSqlDateTime(d.published_at),
          raw_payload: {
            provider: 'freenewsapi',
            uuid: d.uuid,
            topics: d.topics || [],
            full_body: bodyText,
          },
        });
      } catch (_) {
        // Skip single item failure cleanly without breaking batch
      }
    }

    return normalized;
  }

  async searchLive(query, limit = 5) {
    const q = String(query || '').trim();
    if (q.length < 3) return [];
    const listRes = await apiGet(`/news?language=en&in_title=${encodeURIComponent(q)}`);
    const items = Array.isArray(listRes?.data) ? listRes.data : [];
    const out = [];

    for (const row of items.slice(0, Math.min(4, limit))) {
      if (!row?.uuid) continue;
      try {
        const detailRes = await apiGet(`/details?uuid=${encodeURIComponent(row.uuid)}`);
        const d = detailRes?.data;
        if (!d || !d.original_url || !d.title) continue;
        out.push({
          external_id: String(d.uuid),
          url: String(d.original_url),
          title: decodeHtmlEntities(d.title).trim(),
          description: decodeHtmlEntities(d.incipit || d.body || d.title).trim(),
          source_publisher: decodeHtmlEntities(d.publisher || 'FreeNewsAPI Wire').trim(),
          source_author: Array.isArray(d.authors) && d.authors.length ? String(d.authors[0]) : null,
          image_url: d.thumbnail ? String(d.thumbnail) : '/assets/images/demo/diplomacy-summit.svg',
          category_hint: 'international',
          language: 'en',
          published_at: toSqlDateTime(d.published_at),
          raw_payload: {
            provider: 'freenewsapi',
            uuid: d.uuid,
            full_body: decodeHtmlEntities(d.body || '').trim(),
          },
        });
      } catch (_) {}
    }
    return out;
  }

  fallbackImage(cat) {
    return {
      sports: '/assets/images/demo/stadium-football.svg',
      technology: '/assets/images/demo/ai-datacenter.svg',
      general: '/assets/images/demo/global-markets.svg',
    }[cat] || '/assets/images/demo/diplomacy-summit.svg';
  }
}

module.exports = FreeNewsApiProvider;
