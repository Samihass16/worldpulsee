'use strict';

const crypto = require('crypto');
const { XMLParser } = require('fast-xml-parser');
const httpClient = require('./httpClient');
const { decodeHtmlEntities, stripTags, toSqlDateTime } = require('../../core/helpers');

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  trimValues: true,
});

function sha1(s) {
  return crypto.createHash('sha1').update(String(s)).digest('hex');
}

function decodeEntities(str) {
  return decodeHtmlEntities(str);
}

function textOf(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number') return String(val);
  if (typeof val === 'object' && val['#text']) return String(val['#text']);
  return '';
}

function extractRssImage(entry) {
  const candidates = [];
  const collectUrl = (node) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(collectUrl);
    } else if (typeof node === 'object') {
      const u = node['@_url'] || node.url;
      if (u) candidates.push(String(u));
    }
  };
  collectUrl(entry['media:content']);
  collectUrl(entry['media:thumbnail']);
  collectUrl(entry.enclosure);

  // Also check <img> tags inside description or content:encoded (for NPR/Guardian/CBS)
  const htmlSnippets = [textOf(entry['content:encoded']), textOf(entry.description)].join(' ');
  const imgMatches = htmlSnippets.match(/<img[^>]+src=["']([^"']+)["']/gi) || [];
  for (const tag of imgMatches) {
    const m = tag.match(/src=["']([^"']+)["']/i);
    if (m && m[1]) candidates.push(m[1]);
  }

  for (const url of candidates) {
    const lower = url.toLowerCase();
    if (!lower.startsWith('http')) continue;
    if (lower.includes('logo.png') || lower.includes('img-default-f24') || lower.includes('1x1') || lower.includes('pixel')) continue;
    if (url.includes('/ace/standard/240/')) {
      return url.replace('/ace/standard/240/', '/ace/standard/800/');
    }
    return url;
  }
  return null;
}

function parseRss(xmlString, defaultPublisher, categoryHint, limit, fallbackImg, subHint, requireRealImage) {
  let parsed;
  try {
    parsed = xmlParser.parse(xmlString);
  } catch (_) {
    return [];
  }
  let rawItems = parsed?.rss?.channel?.item || [];
  if (!Array.isArray(rawItems)) rawItems = [rawItems];

  const items = [];
  for (const entry of rawItems) {
    if (items.length >= limit) break;
    if (!entry) continue;

    let title = decodeEntities(textOf(entry.title)).trim();
    const link = textOf(entry.link).trim();
    if (!title || !link || (link.includes('/live/') && title.length < 12)) continue;

    let imageUrl = extractRssImage(entry);
    if (requireRealImage && !imageUrl) continue;
    imageUrl = imageUrl || fallbackImg;

    let publisher = defaultPublisher;
    const srcText = textOf(entry.source).trim();
    if (srcText) {
      publisher = decodeEntities(srcText);
      const suffix = ' - ' + publisher;
      if (title.endsWith(suffix)) {
        title = title.slice(0, -suffix.length).trim();
      }
    }

    let desc = stripTags(decodeEntities(textOf(entry.description)));
    const encoded = stripTags(decodeEntities(textOf(entry['content:encoded'])));
    if (encoded.length > desc.length && encoded.length <= 1200) {
      desc = encoded;
    }
    if (!desc || (desc.startsWith(title) && desc.length < title.length + 35)) {
      desc = `${title} — live international report from ${publisher}.`;
    }

    const pubRaw = textOf(entry.pubDate).trim();
    const publishedAt = pubRaw ? toSqlDateTime(pubRaw) : toSqlDateTime();

    items.push({
      external_id: sha1(link),
      url: link,
      title,
      description: desc,
      source_publisher: publisher,
      source_author: null,
      image_url: imageUrl,
      category_hint: categoryHint,
      subcategory_hint: subHint,
      language: 'en',
      published_at: publishedAt,
      raw_payload: {
        provider: 'global_wire',
        publisher,
        pubDate: pubRaw,
        subcategory_hint: subHint,
      },
    });
  }
  return items;
}

function parseSpaceflightJson(rawJson, categoryHint, limit, subHint) {
  let data;
  try {
    data = JSON.parse(rawJson);
  } catch (_) {
    return [];
  }
  const results = Array.isArray(data?.results) ? data.results : [];
  const items = [];
  for (const row of results) {
    if (items.length >= limit) break;
    if (!row?.url || !row?.title || !row?.image_url) continue;
    items.push({
      external_id: 'sf_' + (row.id || sha1(row.url)),
      url: String(row.url),
      title: String(row.title).trim(),
      description: String(row.summary || row.title).trim(),
      source_publisher: String(row.news_site || 'Spaceflight News'),
      source_author: null,
      image_url: String(row.image_url),
      category_hint: categoryHint,
      subcategory_hint: subHint,
      language: 'en',
      published_at: toSqlDateTime(row.published_at),
      raw_payload: {
        provider: 'global_wire',
        news_site: row.news_site || null,
        subcategory_hint: subHint,
      },
    });
  }
  return items;
}

function parseDevToJson(rawJson, categoryHint, limit, subHint) {
  let data;
  try {
    data = JSON.parse(rawJson);
  } catch (_) {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const items = [];
  for (const row of data) {
    if (items.length >= limit) break;
    const img = row.cover_image || row.social_image;
    if (!row?.url || !row?.title || !img) continue;
    items.push({
      external_id: 'devto_' + row.id,
      url: String(row.url),
      title: String(row.title).trim(),
      description: String(row.description || row.title).trim(),
      source_publisher: 'DEV Community Tech',
      source_author: row.user?.name || null,
      image_url: String(img),
      category_hint: categoryHint,
      subcategory_hint: subHint,
      language: 'en',
      published_at: toSqlDateTime(row.published_at),
      raw_payload: { provider: 'global_wire', subcategory_hint: subHint },
    });
  }
  return items;
}

function guessCategoryFromQuery(query) {
  const q = String(query || '').toLowerCase();
  if (/football|soccer|nba|basketball|tennis|cricket|f1|formula|olympic|nfl|ufc|golf|sport/.test(q)) return 'sports';
  if (/ai|openai|tech|cyber|software|iphone|android|apple|microsoft|google|startup|chip|robot|space|quantum/.test(q)) return 'technology';
  if (/stock|market|economy|inflation|bank|health|science|climate|education|business|oil/.test(q)) return 'general';
  return 'international';
}

class GlobalWireProvider {
  getProviderKey() {
    return 'global_wire';
  }

  async fetchTopStories(categoryHint = 'international', limit = 90) {
    const cat = String(categoryHint || 'international').toLowerCase().trim();
    const sourcesByCategory = {
      international: {
        bbc_world: { type: 'rss', publisher: 'BBC World News', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', sub: 'world-politics' },
        sky_world: { type: 'rss', publisher: 'Sky News', url: 'https://feeds.skynews.com/feeds/rss/world.xml', sub: 'global-events' },
        fr_world: { type: 'rss', publisher: 'France 24', url: 'https://www.france24.com/en/rss', sub: 'diplomacy' },
        guardian_world: { type: 'rss', publisher: 'The Guardian', url: 'https://www.theguardian.com/world/rss', sub: 'world-politics' },
        npr_world: { type: 'rss', publisher: 'NPR World', url: 'https://feeds.npr.org/1004/rss.xml', sub: 'international-relations' },
        bbc_europe: { type: 'rss', publisher: 'BBC Europe', url: 'https://feeds.bbci.co.uk/news/world/europe/rss.xml', sub: 'diplomacy' },
        bbc_us: { type: 'rss', publisher: 'BBC US & Canada', url: 'https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml', sub: 'world-politics' },
        bbc_asia: { type: 'rss', publisher: 'BBC Asia', url: 'https://feeds.bbci.co.uk/news/world/asia/rss.xml', sub: 'global-events' },
        bbc_me: { type: 'rss', publisher: 'BBC Middle East', url: 'https://feeds.bbci.co.uk/news/world/middle_east/rss.xml', sub: 'diplomacy' },
        bbc_africa: { type: 'rss', publisher: 'BBC Africa', url: 'https://feeds.bbci.co.uk/news/world/africa/rss.xml', sub: 'global-events' },
        bbc_latam: { type: 'rss', publisher: 'BBC Latin America', url: 'https://feeds.bbci.co.uk/news/world/latin_america/rss.xml', sub: 'world-politics' },
        nyt_world: { type: 'rss', publisher: 'The New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml', sub: 'international-relations' },
      },
      sports: {
        sky_sports: { type: 'rss', publisher: 'Sky Sports', url: 'https://www.skysports.com/rss/12040', sub: 'other-sports' },
        sky_football: { type: 'rss', publisher: 'Sky Sports Football', url: 'https://www.skysports.com/rss/11095', sub: 'football' },
        sky_f1: { type: 'rss', publisher: 'Sky Sports F1', url: 'https://www.skysports.com/rss/12433', sub: 'formula-1' },
        sky_tennis: { type: 'rss', publisher: 'Sky Sports Tennis', url: 'https://www.skysports.com/rss/12110', sub: 'tennis' },
        sky_cricket: { type: 'rss', publisher: 'Sky Sports Cricket', url: 'https://www.skysports.com/rss/12123', sub: 'cricket' },
        guardian_sport: { type: 'rss', publisher: 'The Guardian Sport', url: 'https://www.theguardian.com/uk/sport/rss', sub: 'other-sports' },
        bbc_sport: { type: 'rss', publisher: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/rss.xml', sub: 'other-sports' },
        bbc_football: { type: 'rss', publisher: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/football/rss.xml', sub: 'football' },
        bbc_tennis: { type: 'rss', publisher: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/tennis/rss.xml', sub: 'tennis' },
        bbc_f1: { type: 'rss', publisher: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/formula1/rss.xml', sub: 'formula-1' },
        bbc_cricket: { type: 'rss', publisher: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/cricket/rss.xml', sub: 'cricket' },
        fr_sport: { type: 'rss', publisher: 'France 24 Sport', url: 'https://www.france24.com/en/sport/rss', sub: 'other-sports' },
      },
      technology: {
        bbc_tech: { type: 'rss', publisher: 'BBC Technology', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', sub: 'innovation' },
        sky_tech: { type: 'rss', publisher: 'Sky News Tech', url: 'https://feeds.skynews.com/feeds/rss/technology.xml', sub: 'software' },
        guardian_tech: { type: 'rss', publisher: 'The Guardian Tech', url: 'https://www.theguardian.com/uk/technology/rss', sub: 'artificial-intelligence' },
        cbs_tech: { type: 'rss', publisher: 'CBS News Tech', url: 'https://www.cbsnews.com/latest/rss/technology', sub: 'smartphones' },
        npr_tech: { type: 'rss', publisher: 'NPR Tech', url: 'https://feeds.npr.org/1019/rss.xml', sub: 'cybersecurity' },
        nyt_tech: { type: 'rss', publisher: 'The New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml', sub: 'artificial-intelligence' },
        spaceflight: { type: 'spaceflight_json', publisher: 'Spaceflight News API', url: 'https://api.spaceflightnewsapi.net/v4/articles/?limit=25', sub: 'innovation' },
        devto: { type: 'devto_json', publisher: 'DEV Community', url: 'https://dev.to/api/articles?top=1&per_page=15', sub: 'software' },
      },
      general: {
        bbc_business: { type: 'rss', publisher: 'BBC Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml', sub: 'business' },
        sky_biz: { type: 'rss', publisher: 'Sky News Business', url: 'https://feeds.skynews.com/feeds/rss/business.xml', sub: 'economy' },
        fr_biz: { type: 'rss', publisher: 'France 24 Business', url: 'https://www.france24.com/en/business/rss', sub: 'business' },
        guardian_biz: { type: 'rss', publisher: 'The Guardian Business', url: 'https://www.theguardian.com/uk/business/rss', sub: 'economy' },
        bbc_science: { type: 'rss', publisher: 'BBC Science', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', sub: 'science' },
        bbc_health: { type: 'rss', publisher: 'BBC Health', url: 'https://feeds.bbci.co.uk/news/health/rss.xml', sub: 'health' },
        bbc_edu: { type: 'rss', publisher: 'BBC Education', url: 'https://feeds.bbci.co.uk/news/education/rss.xml', sub: 'education' },
        nyt_science: { type: 'rss', publisher: 'The New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/Science.xml', sub: 'science' },
      },
    };

    const feeds = sourcesByCategory[cat] || sourcesByCategory.international;
    const urlMap = {};
    for (const [k, f] of Object.entries(feeds)) urlMap[k] = f.url;

    const responses = await httpClient.getMultiText(urlMap, 12000);
    const perFeed = Math.max(10, Math.ceil(limit / Object.keys(feeds).length) + 4);
    const results = [];

    for (const [k, feed] of Object.entries(feeds)) {
      const raw = responses[k];
      if (!raw) continue;
      if (feed.type === 'spaceflight_json') {
        results.push(...parseSpaceflightJson(raw, cat, perFeed, feed.sub));
      } else if (feed.type === 'devto_json') {
        results.push(...parseDevToJson(raw, cat, perFeed, feed.sub));
      } else {
        results.push(...parseRss(raw, feed.publisher, cat, perFeed, null, feed.sub, true));
      }
    }

    results.sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)));
    return results.slice(0, limit);
  }

  async searchLive(query, limit = 16) {
    const q = String(query || '').trim();
    if (!q) return [];
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
    const raw = await httpClient.getText(url, {}, 10000);
    if (!raw) return [];

    const cat = guessCategoryFromQuery(q);
    const fallback = {
      sports: '/assets/images/demo/stadium-football.svg',
      technology: '/assets/images/demo/ai-datacenter.svg',
      general: '/assets/images/demo/global-markets.svg',
      international: '/assets/images/demo/diplomacy-summit.svg',
    }[cat];

    return parseRss(raw, 'Global News Search', cat, limit, fallback, null, false);
  }
}

module.exports = GlobalWireProvider;
