'use strict';

const crypto = require('crypto');
const httpClient = require('./httpClient');
const { toSqlDateTime } = require('../../core/helpers');

class GdeltProvider {
  getProviderKey() {
    return 'gdelt';
  }

  async fetchTopStories(categoryHint = 'international', limit = 10) {
    const queryMap = {
      international: '(diplomacy OR summit OR "united nations" OR geopolitics) sourcelang:english',
      sports: '(championship OR tournament OR "premier league" OR olympics) sourcelang:english',
      technology: '("artificial intelligence" OR cybersecurity OR semiconductor OR startup) sourcelang:english',
      general: '(economy OR climate OR healthcare OR education) sourcelang:english',
    };
    const query = queryMap[categoryHint.toLowerCase()] || queryMap.international;
    const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}&mode=ArtList&maxrecords=${Math.min(25, Math.max(1, limit))}&format=json&sort=DateDesc`;

    const data = await httpClient.getJson(url);
    return (data.articles || [])
      .filter((i) => i.url && i.title)
      .map((i) => {
        let publishedAt = toSqlDateTime();
        const m = String(i.seendate || '').match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
        if (m) publishedAt = `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`;
        return {
          external_id: crypto.createHash('sha1').update(String(i.url)).digest('hex'),
          url: String(i.url),
          title: String(i.title).trim(),
          description: `Discovered via GDELT Global News Index from ${i.domain || 'external publisher'} (${i.sourcecountry || 'International'}).`,
          source_publisher: i.domain || 'GDELT Source',
          source_author: null,
          image_url: i.socialimage || null,
          category_hint: categoryHint,
          language: 'en',
          published_at: publishedAt,
          raw_payload: { provider: 'gdelt', domain: i.domain || null },
        };
      });
  }
}

module.exports = GdeltProvider;
