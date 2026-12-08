'use strict';

const crypto = require('crypto');
const config = require('../../config');
const httpClient = require('./httpClient');
const { toSqlDateTime } = require('../../core/helpers');

class GNewsProvider {
  getProviderKey() {
    return 'gnews';
  }

  async fetchTopStories(categoryHint = 'international', limit = 10) {
    const apiKey = config.newsApis.gnewsKey;
    if (!apiKey) throw new Error('GNEWS_API_KEY is not configured in environment.');

    const map = { international: 'world', sports: 'sports', technology: 'technology', general: 'general', breaking: 'breaking-news' };
    const topic = map[categoryHint.toLowerCase()] || 'world';
    const url = `https://gnews.io/api/v4/top-headlines?category=${encodeURIComponent(topic)}&lang=en&max=${Math.min(10, Math.max(1, limit))}&apikey=${encodeURIComponent(apiKey)}`;

    const data = await httpClient.getJson(url);
    return (data.articles || [])
      .filter((i) => i.url && i.title)
      .map((i) => ({
        external_id: crypto.createHash('sha1').update(String(i.url)).digest('hex'),
        url: String(i.url),
        title: String(i.title).trim(),
        description: String(i.description || '').trim(),
        source_publisher: i.source?.name || 'GNews Publisher',
        source_author: null,
        image_url: i.image || null,
        category_hint: categoryHint,
        language: 'en',
        published_at: toSqlDateTime(i.publishedAt),
        raw_payload: { provider: 'gnews', source: i.source || null },
      }));
  }
}

module.exports = GNewsProvider;
