'use strict';

const crypto = require('crypto');
const config = require('../../config');
const httpClient = require('./httpClient');
const { toSqlDateTime } = require('../../core/helpers');

class NewsApiProvider {
  getProviderKey() {
    return 'newsapi';
  }

  async fetchTopStories(categoryHint = 'international', limit = 10) {
    const apiKey = config.newsApis.newsapiKey;
    if (!apiKey) throw new Error('NEWSAPI_KEY is not configured in environment.');

    const map = { international: 'general', sports: 'sports', technology: 'technology', general: 'business' };
    const cat = map[categoryHint.toLowerCase()] || 'general';
    const url = `https://newsapi.org/v2/top-headlines?language=en&category=${encodeURIComponent(cat)}&pageSize=${Math.min(20, Math.max(1, limit))}`;

    const data = await httpClient.getJson(url, { 'X-Api-Key': apiKey });
    return (data.articles || [])
      .filter((i) => i.url && i.title && i.title !== '[Removed]')
      .map((i) => ({
        external_id: crypto.createHash('sha1').update(String(i.url)).digest('hex'),
        url: String(i.url),
        title: String(i.title).trim(),
        description: String(i.description || '').trim(),
        source_publisher: i.source?.name || 'NewsAPI Source',
        source_author: i.author ? String(i.author).trim() : null,
        image_url: i.urlToImage || null,
        category_hint: categoryHint,
        language: 'en',
        published_at: toSqlDateTime(i.publishedAt),
        raw_payload: { provider: 'newsapi', source: i.source || null },
      }));
  }
}

module.exports = NewsApiProvider;
