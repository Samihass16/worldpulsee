'use strict';

const config = require('../../config');
const cache = require('../../core/cache');
const db = require('../../core/db');
const memStore = require('../../core/memoryStore');
const { decodeHtmlEntities, e, formatFullDate, slugify, stripTags, truncateText } = require('../../core/helpers');
const ActivityLog = require('../../models/ActivityLog');
const Article = require('../../models/Article');
const Category = require('../../models/Category');
const DiscoveredStory = require('../../models/DiscoveredStory');
const NewsSource = require('../../models/NewsSource');
const SiteSetting = require('../../models/SiteSetting');
const AiEditorialService = require('../AiEditorialService');
const GlobalWireProvider = require('./GlobalWireProvider');
const FreeNewsApiProvider = require('./FreeNewsApiProvider');
const GNewsProvider = require('./GNewsProvider');
const NewsApiProvider = require('./NewsApiProvider');
const GdeltProvider = require('./GdeltProvider');

class NewsAggregatorService {
  constructor() {
    this.providers = {
      global_wire: new GlobalWireProvider(),
      freenewsapi: new FreeNewsApiProvider(),
      gnews: new GNewsProvider(),
      newsapi: new NewsApiProvider(),
      gdelt: new GdeltProvider(),
    };
  }

  async fetchAllEnabled(categoryHint = 'international', limitPerProvider = 10, userId = null, bypassCache = false) {
    const sources = await NewsSource.enabled();
    const report = {};

    for (const source of sources) {
      const key = source.provider_key;
      const provider = this.providers[key];
      if (!provider) continue;

      if (key === 'gnews' && !config.newsApis.gnewsKey) {
        await NewsSource.updateFetchStatus(source.id, 'needs_key', 'Set GNEWS_API_KEY in environment to enable.', 0);
        report[key] = { status: 'needs_key', inserted: 0, message: 'API key not set' };
        continue;
      }
      if (key === 'newsapi' && !config.newsApis.newsapiKey) {
        await NewsSource.updateFetchStatus(source.id, 'needs_key', 'Set NEWSAPI_KEY in environment to enable.', 0);
        report[key] = { status: 'needs_key', inserted: 0, message: 'API key not set' };
        continue;
      }
      if (key === 'freenewsapi' && !config.newsApis.freenewsKey) {
        await NewsSource.updateFetchStatus(source.id, 'needs_key', 'Set FREENEWSAPI_KEY in environment to enable.', 0);
        report[key] = { status: 'needs_key', inserted: 0, message: 'API key not set' };
        continue;
      }

      const today = new Date().toISOString().slice(0, 10);
      const sameDay = source.rate_limit_reset_at && String(source.rate_limit_reset_at).slice(0, 10) === today;
      if (sameDay && Number(source.requests_today || 0) >= Number(source.rate_limit_per_day || 100)) {
        const msg = `Daily request limit reached for ${source.name}`;
        await NewsSource.updateFetchStatus(source.id, 'rate_limited', msg, 0);
        report[key] = { status: 'rate_limited', inserted: 0, message: msg };
        continue;
      }

      const cacheKey = `news_api_${key}_${categoryHint}_${limitPerProvider}`;
      try {
        const stories = bypassCache
          ? await provider.fetchTopStories(categoryHint, limitPerProvider)
          : await cache.remember(cacheKey, 60, () => provider.fetchTopStories(categoryHint, limitPerProvider));
        let inserted = 0;
        for (const story of stories) {
          story.news_source_id = Number(source.id);
          if (await DiscoveredStory.insertIfNew(story)) inserted++;
        }
        await NewsSource.updateFetchStatus(source.id, 'ok', null, 1);
        await ActivityLog.record(userId, 'news_api.fetch', 'news_source', source.id, `Fetched ${inserted} new stories from ${source.name} (${categoryHint})`);
        report[key] = { status: 'ok', fetched: stories.length, inserted };
      } catch (err) {
        await NewsSource.updateFetchStatus(source.id, 'error', err.message, 1);
        await ActivityLog.record(userId, 'news_api.error', 'news_source', source.id, err.message);
        report[key] = { status: 'error', inserted: 0, message: err.message };
      }
    }

    return report;
  }

  async syncAllCategories(autoPublish = true, limitPerCategory = 90, userId = null, bypassCache = false) {
    const categories = ['international', 'sports', 'technology', 'general'];
    const summary = { fetched: 0, published: 0, by_category: {} };

    const results = await Promise.all(
      categories.map(async (cat) => [cat, await this.fetchAllEnabled(cat, limitPerCategory, userId, bypassCache)])
    );
    for (const [cat, rep] of results) {
      let catInserted = 0;
      for (const info of Object.values(rep)) catInserted += Number(info.inserted || 0);
      summary.fetched += catInserted;
      summary.by_category[cat] = rep;
    }

    if (autoPublish) {
      summary.published = await this.publishDiscoveredStories(360, userId);
    }

    cache.put('wpn_auto_sync_stamp', Date.now(), 30);
    return summary;
  }

  async autoSyncIfStale(forceWait = false) {
    if ((await SiteSetting.get('auto_publish_api_news', '1')) !== '1') return;
    if (db.isMemoryMode() && memStore.state.articles.length === 0) {
      await this.syncAllCategories(true, 60, null, false);
      return;
    }
    if (!forceWait && cache.get('wpn_auto_sync_stamp') !== null) return;
    if (cache.get('wpn_auto_sync_lock') !== null) return;

    cache.put('wpn_auto_sync_lock', 1, 90);
    const run = async () => {
      try {
        await this.syncAllCategories(true, 90, null, forceWait);
        await this.pruneOldWireArticles(14, 500);
      } catch (_) {
      } finally {
        cache.forget('wpn_auto_sync_lock');
      }
    };

    if (forceWait) {
      await run();
    } else {
      // Wait up to 2.2s on refresh so fast updates land immediately, while finishing the rest in background
      await Promise.race([
        run(),
        new Promise((resolve) => setTimeout(resolve, 2200)),
      ]);
    }
  }

  /**
   * Automatically remove stale wire articles older than keepDays or exceeding maxArticles.
   */
  async pruneOldWireArticles(keepDays = 14, maxArticles = 500) {
    try {
      if (db.isMemoryMode()) {
        if (memStore.state.articles.length > maxArticles) {
          memStore.state.articles = memStore.state.articles.slice(0, maxArticles);
        }
        return;
      }
      const cutoff = new Date(Date.now() - keepDays * 86400 * 1000).toISOString().slice(0, 19).replace('T', ' ');
      await db.execute(
        'DELETE FROM articles WHERE source_story_id IS NOT NULL AND is_featured = 0 AND published_at < ?',
        [cutoff]
      );
      const count = Number(await db.fetchColumn('SELECT COUNT(*) FROM articles') || 0);
      if (count > maxArticles) {
        const overflow = count - maxArticles;
        const oldRows = await db.fetchAll(
          'SELECT id FROM articles WHERE source_story_id IS NOT NULL ORDER BY published_at ASC LIMIT ?',
          [overflow]
        );
        for (const r of oldRows) {
          await db.execute('DELETE FROM articles WHERE id = ?', [Number(r.id)]);
        }
      }
    } catch (_) {}
  }

  /**
   * Enrich a clicked wire article once with verified multi-paragraph lead context (cached in DB).
   */
  async enrichArticleOnClick(article) {
    if (!article || !article.source_url || article.is_ai_assisted) return article;
    // Skip if already enriched beyond brief wire teaser
    const leadPart = String(article.content || '').split('<h2>Editorial Wire Briefing</h2>')[0] || '';
    if (stripTags(leadPart).length >= 520) return article;

    const lockKey = 'enrich_' + article.id;
    if (cache.get(lockKey) !== null) return article;
    cache.put(lockKey, 1, 600);

    try {
      let extraParas = [];
      if (config.ai.apiKey) {
        const cats = await Category.allWithSubcategories();
        const draft = await new AiEditorialService().draftFromSource(
          {
            title: article.title,
            description: article.summary,
            source_publisher: article.source_name,
            url: article.source_url,
            published_at: article.published_at,
            category_hint: article.category_slug,
          },
          cats
        );
        if (draft?.body_html && stripTags(draft.body_html).length > 350) {
          await Article.update(article.id, {
            ...article,
            content: draft.body_html,
            subtitle: draft.subtitle || article.subtitle,
          });
          return (await Article.findPublishedBySlug(article.slug)) || article;
        }
      }

      const res = await fetch(article.source_url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: AbortSignal.timeout(2600),
      });
      if (res.ok) {
        const html = await res.text();
        const re = /<p[^>]*>([\s\S]*?)<\/p>/gi;
        let m;
        while ((m = re.exec(html)) !== null && extraParas.length < 5) {
          const clean = decodeHtmlEntities(m[1].replace(/<[^>]*>/g, ' '))
            .replace(/\u00a0/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (
            clean.length >= 75 &&
            clean.length <= 700 &&
            !/hide caption|getty images|reuters\/|ap photo|cookie|subscribe|sign up|newsletter|all rights reserved|accessibility|browser|javascript|advertisement/i.test(clean)
          ) {
            extraParas.push(clean);
          }
        }
      }

      if (extraParas.length >= 2) {
        const leadText = extraParas.slice(0, 4).join(' ');
        const newContent = this.buildWireBriefingHtml(
          article.title,
          leadText,
          article.source_name || 'International Wire',
          article.source_url,
          article.published_at,
          article.category_name,
          article.subcategory_name
        );
        await Article.update(article.id, {
          ...article,
          content: newContent,
        });
        return (await Article.findPublishedBySlug(article.slug)) || article;
      }
    } catch (_) {
      // Gracefully keep existing briefing if source blocks or times out
    }
    return article;
  }

  async searchLiveAndIndex(query, limit = 16, userId = null) {
    const q = String(query || '').trim();
    if (q.length < 2) return 0;

    const cacheKey = 'live_search_indexed_' + require('crypto').createHash('sha1').update(q.toLowerCase()).digest('hex');
    if (cache.get(cacheKey) !== null) return 0;

    const source = await NewsSource.findByKey('global_wire');
    if (!source || !source.is_enabled) return 0;

    let inserted = 0;
    try {
      const stories = await this.providers.global_wire.searchLive(q, limit);
      for (const s of stories) {
        s.news_source_id = Number(source.id);
        if (await DiscoveredStory.insertIfNew(s)) inserted++;
      }

      if (config.newsApis.freenewsKey) {
        const fnSource = await NewsSource.findByKey('freenewsapi');
        if (fnSource && fnSource.is_enabled) {
          const fnStories = await this.providers.freenewsapi.searchLive(q, 4).catch(() => []);
          for (const s of fnStories) {
            s.news_source_id = Number(fnSource.id);
            if (await DiscoveredStory.insertIfNew(s)) inserted++;
          }
        }
      }

      cache.put(cacheKey, 1, 300);

      if (inserted > 0 && (await SiteSetting.get('auto_publish_api_news', '1')) === '1') {
        return this.publishDiscoveredStories(limit + 10, userId);
      }
    } catch (_) {
      return 0;
    }
    return inserted;
  }

  async publishDiscoveredStories(limit = 40, userId = null) {
    let stories = [];
    if (db.isMemoryMode()) {
      stories = memStore.state.discoveredStories.filter((s) => s.review_status === 'new').slice(0, limit);
    } else {
      stories = await db.fetchAll(
        `SELECT ds.*, ns.name AS provider_name
         FROM api_discovered_stories ds
         INNER JOIN news_sources ns ON ns.id = ds.news_source_id
         WHERE ds.review_status = 'new'
         ORDER BY ds.published_at DESC
         LIMIT ?`,
        [limit]
      );
    }

    if (!stories.length) return 0;

    const categories = await Category.allWithSubcategories();
    const catBySlug = {};
    for (const c of categories) catBySlug[c.slug] = c;

    let defaultAuthorId = 1;
    if (!db.isMemoryMode()) {
      defaultAuthorId = Number(await db.fetchColumn('SELECT id FROM users WHERE is_active = 1 ORDER BY id ASC LIMIT 1') || 1);
    }

    const useAi = Boolean(config.ai.apiKey);
    const ai = useAi ? new AiEditorialService() : null;
    let publishedCount = 0;

    for (const story of stories) {
      if (db.isMemoryMode()) {
        if (memStore.state.articles.some((a) => a.source_url === story.url)) {
          await DiscoveredStory.updateStatus(story.id, 'published');
          continue;
        }
      } else {
        const already = await db.fetch('SELECT id FROM articles WHERE source_url = ? LIMIT 1', [story.url]);
        if (already) {
          await DiscoveredStory.updateStatus(story.id, 'published');
          continue;
        }
      }

      let catSlug = String(story.category_hint || 'international').toLowerCase();
      if (!catBySlug[catSlug]) catSlug = 'international';
      const cat = catBySlug[catSlug];

      let rawPayload = story.raw_payload;
      if (typeof rawPayload === 'string') {
        try { rawPayload = JSON.parse(rawPayload); } catch (_) { rawPayload = {}; }
      }
      const subHint = rawPayload?.subcategory_hint || null;
      const subId = this.inferSubcategoryId(cat.subcategories || [], `${story.title} ${story.description || ''}`, subHint);
      const subName = this.findSubcategoryName(cat.subcategories || [], subId);

      let title = decodeHtmlEntities(story.title || '').trim();
      let desc = decodeHtmlEntities(story.description || title).trim();
      const fullBody = rawPayload?.full_body ? decodeHtmlEntities(rawPayload.full_body).trim() : '';
      const briefingSourceText = fullBody.length > desc.length ? fullBody.slice(0, 1400) : desc;
      const publisher = decodeHtmlEntities(story.source_publisher || 'International Wire').trim();
      const sourceUrl = String(story.url || '').trim();
      const pubDate = story.published_at || new Date().toISOString();

      let isAi = false;
      let subtitle = `Verified ${cat.name} wire briefing via ${publisher}`;
      let bodyHtml = this.buildWireBriefingHtml(title, briefingSourceText, publisher, sourceUrl, pubDate, cat.name, subName);

      if (ai) {
        const draft = await ai.draftFromSource(story, categories);
        if (draft?.title && draft?.body_html) {
          title = draft.title;
          subtitle = draft.subtitle || subtitle;
          desc = draft.summary || desc;
          bodyHtml = draft.body_html;
          isAi = true;
        }
      }

      await Article.create({
        author_id: defaultAuthorId,
        category_id: Number(cat.id),
        subcategory_id: subId,
        source_story_id: Number(story.id),
        title,
        slug: slugify(title),
        subtitle,
        summary: truncateText(desc, 220),
        content: bodyHtml,
        featured_image: story.image_url || this.fallbackImageForCategory(catSlug),
        image_caption: `${publisher} dispatch visual`,
        image_attribution: `Source: ${publisher}`,
        source_name: publisher,
        source_url: sourceUrl,
        status: 'published',
        is_featured: 0,
        is_breaking: 0,
        is_developing: 0,
        is_ai_assisted: isAi,
        is_demo: 0,
        published_at: pubDate,
        tags: `${cat.name}, ${publisher}`,
      });

      await DiscoveredStory.updateStatus(story.id, 'published');
      publishedCount++;
    }

    if (publishedCount > 0) {
      if (db.isMemoryMode()) {
        memStore.state.articles = memStore.state.articles.filter((a) => !a.is_demo);
      } else {
        await db.execute('DELETE FROM articles WHERE is_demo = 1');
      }
      await this.refreshHeroAndBreaking();
      cache.flush();
      await ActivityLog.record(userId, 'news_api.auto_publish', 'article', null, `Auto-published ${publishedCount} live API articles.`);
    }

    return publishedCount;
  }

  async refreshHeroAndBreaking() {
    if (db.isMemoryMode()) {
      const pub = memStore.state.articles
        .filter((a) => a.status === 'published')
        .sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)));
      pub.forEach((a, idx) => {
        a.is_featured = idx < 3 ? 1 : 0;
        a.is_breaking = idx < 16 ? 1 : 0;
      });
      return;
    }

    await db.execute("UPDATE articles SET is_featured = 0, is_breaking = 0 WHERE status = 'published'");
    const heroRows = await db.fetchAll("SELECT id FROM articles WHERE status = 'published' ORDER BY published_at DESC LIMIT 3");
    for (const r of heroRows) {
      await db.execute('UPDATE articles SET is_featured = 1 WHERE id = ?', [Number(r.id)]);
    }
    const brRows = await db.fetchAll("SELECT id FROM articles WHERE status = 'published' ORDER BY published_at DESC LIMIT 16");
    for (const r of brRows) {
      await db.execute('UPDATE articles SET is_breaking = 1 WHERE id = ?', [Number(r.id)]);
    }
  }

  buildWireBriefingHtml(title, desc, publisher, sourceUrl, pubDate, categoryName = 'International', subcategoryName = null) {
    const cleanDesc = decodeHtmlEntities(desc).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    const sentences = cleanDesc.split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/).filter(Boolean);

    let leadParagraphs = '';
    if (sentences.length >= 3) {
      const chunk = Math.max(1, Math.ceil(sentences.length / Math.min(4, Math.ceil(sentences.length / 2))));
      const paras = [];
      for (let i = 0; i < sentences.length; i += chunk) {
        paras.push(sentences.slice(i, i + chunk).join(' '));
      }
      leadParagraphs = paras
        .map((p, idx) => `<p class="${idx === 0 ? 'lead fw-normal' : ''}">${e(p)}</p>`)
        .join('\n');
    } else {
      leadParagraphs = `<p class="lead fw-normal">${e(cleanDesc)}</p>`;
    }

    const safePub = e(publisher);
    const safeUrl = e(sourceUrl);
    const safeCat = e(categoryName);
    const safeSub = e(subcategoryName || categoryName);
    const formattedDate = e(formatFullDate(pubDate));

    return `${leadParagraphs}
<h2>Editorial Wire Briefing</h2>
<p>This dispatch was surfaced by WorldPulse News from <strong>${safePub}</strong> under our <strong>${safeCat}</strong> desk (${safeSub} coverage), published ${formattedDate}.</p>
<ul>
  <li><strong>Desk &amp; Beat:</strong> ${safeCat} &mdash; ${safeSub}</li>
  <li><strong>Originating Source:</strong> ${safePub}</li>
  <li><strong>Dispatch Timestamp:</strong> ${formattedDate}</li>
</ul>
<h2>Follow Full Coverage</h2>
<p>For complete field reporting, direct quotations, and ongoing live updates on this story, visit the originating report directly at <a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safePub}</a>.</p>`;
  }

  inferSubcategoryId(subcategories, text, subHint = null) {
    if (!subcategories.length) return null;
    const hay = String(text || '').toLowerCase();
    const keywords = {
      football: ['football', 'soccer', 'premier league', 'champions league', 'man city', 'arsenal', 'fifa', 'uefa', 'goal', 'striker'],
      basketball: ['basketball', 'nba', 'wnba', 'ncaa', 'lakers', 'celtics', 'dunk'],
      tennis: ['tennis', 'wimbledon', 'atp', 'wta', 'grand slam', 'djokovic', 'alcaraz', 'swiatek'],
      cricket: ['cricket', 'test match', 'ashes', 'ipl', 'wicket', 'innings'],
      'formula-1': ['formula 1', 'f1', 'grand prix', 'verstappen', 'hamilton', 'ferrari', 'mclaren'],
      'artificial-intelligence': ['ai', 'artificial intelligence', 'openai', 'chatgpt', 'llm', 'gemini', 'claude', 'neural', 'machine learning'],
      cybersecurity: ['cyber', 'hack', 'ransomware', 'breach', 'malware', 'zero-day', 'phishing', 'security risk'],
      smartphones: ['smartphone', 'iphone', 'android', 'samsung', 'pixel', 'mobile'],
      software: ['software', 'app', 'microsoft', 'google', 'linux', 'cloud', 'open source'],
      startups: ['startup', 'venture', 'funding', 'founder', 'seed round', 'ipo'],
      innovation: ['space', 'spacex', 'nasa', 'rocket', 'quantum', 'robot', 'battery', 'chip'],
      diplomacy: ['treaty', 'summit', 'diplomat', 'envoy', 'ceasefire', 'talks', 'united nations', 'coalition'],
      'world-politics': ['election', 'parliament', 'minister', 'president', 'government', 'vote', 'senate'],
      business: ['company', 'ceo', 'merger', 'tesla', 'stock', 'shares', 'earnings', 'retail', 'corporate'],
      economy: ['inflation', 'central bank', 'interest rate', 'gdp', 'tariff', 'trade', 'jobs', 'recession'],
      science: ['climate', 'ocean', 'species', 'planet', 'scientist', 'study', 'nature', 'river', 'wildlife'],
      health: ['health', 'hospital', 'vaccine', 'cancer', 'medical', 'disease', 'nhs', 'who'],
      education: ['school', 'university', 'student', 'education', 'college', 'teacher'],
    };

    for (const sub of subcategories) {
      for (const kw of keywords[sub.slug] || []) {
        if (hay.includes(kw)) return Number(sub.id);
      }
    }
    if (subHint) {
      const hit = subcategories.find((s) => s.slug === subHint);
      if (hit) return Number(hit.id);
    }
    return Number(subcategories[0].id);
  }

  findSubcategoryName(subcategories, subId) {
    if (!subId) return null;
    const hit = subcategories.find((s) => Number(s.id) === Number(subId));
    return hit ? hit.name : null;
  }

  fallbackImageForCategory(catSlug) {
    return {
      sports: '/assets/images/demo/stadium-football.svg',
      technology: '/assets/images/demo/ai-datacenter.svg',
      general: '/assets/images/demo/global-markets.svg',
    }[catSlug] || '/assets/images/demo/diplomacy-summit.svg';
  }
}

module.exports = NewsAggregatorService;
