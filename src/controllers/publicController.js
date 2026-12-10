'use strict';

const config = require('../config');
const cache = require('../core/cache');
const rateLimiter = require('../core/rateLimiter');
const { absoluteUrl, clientIp, e, truncateText } = require('../core/helpers');
const ActivityLog = require('../models/ActivityLog');
const Article = require('../models/Article');
const Category = require('../models/Category');
const Comment = require('../models/Comment');
const Newsletter = require('../models/Newsletter');
const PageView = require('../models/PageView');
const SiteSetting = require('../models/SiteSetting');
const User = require('../models/User');
const AdService = require('../services/AdService');
const NewsAggregatorService = require('../services/news/NewsAggregatorService');
const SeoService = require('../services/SeoService');

async function commonLocals(req) {
  const [siteSettings, navCategories, ads, adsensePublisherId] = await Promise.all([
    SiteSetting.allMap(),
    Category.navCategories(),
    AdService.renderAllMap(),
    AdService.getPublisherId(),
  ]);
  return { siteSettings, navCategories, ads, adsensePublisherId, req };
}

function splitArticleBody(html) {
  const parts = String(html || '').split(/(<\/p>)/i);
  if (parts.length < 6) return [html, ''];
  const paragraphs = [];
  for (let i = 0; i < parts.length; i += 2) {
    const p = (parts[i] || '') + (parts[i + 1] || '');
    if (p.trim()) paragraphs.push(p);
  }
  if (paragraphs.length < 3) return [html, ''];
  const mid = Math.ceil(paragraphs.length / 2);
  return [paragraphs.slice(0, mid).join(''), paragraphs.slice(mid).join('')];
}

exports.home = async (req, res, next) => {
  try {
    await Article.publishScheduledDue();
    const forceRefresh = req.query.refresh === '1';
    await new NewsAggregatorService().autoSyncIfStale(forceRefresh);

    const locals = await commonLocals(req);
    const { siteSettings } = locals;

    const [breakingNews, heroSeed, internationalNews, sportsNews, techNews, generalNews, trendingNews, categoriesWithSubs] = await Promise.all([
      Article.breaking(10),
      Article.featuredHero(3),
      Article.byCategorySlug('international', 8),
      Article.byCategorySlug('sports', 7),
      Article.byCategorySlug('technology', 9),
      Article.byCategorySlug('general', 9),
      Article.trending(8),
      Category.allWithSubcategories(),
    ]);

    let heroArticles = heroSeed;
    if (heroArticles.length < 3) {
      const fill = await Article.latestPublished(3 - heroArticles.length, heroArticles.map((a) => a.id));
      heroArticles = heroArticles.concat(fill);
    }
    const heroIds = heroArticles.map((a) => a.id);
    const moreDispatches = await Article.latestPublished(12, heroIds);

    const siteName = siteSettings.site_name || 'WorldPulse News';
    const rawTagline = siteSettings.site_tagline || 'The World, In Focus.';
    const homeTagline = rawTagline === 'The World. In Focus.' ? 'The World, In Focus.' : rawTagline;

    res.render('home/index', {
      ...locals,
      pageTitle: `${siteName} — ${homeTagline}`,
      metaDescription: siteSettings.site_description || 'WorldPulse News is an international digital newspaper delivering breaking news, world politics, sports, technology, business, and science.',
      canonicalUrl: absoluteUrl(req, '/'),
      breakingNews,
      heroPrimary: heroArticles[0] || null,
      heroSecondary: heroArticles.slice(1, 3),
      internationalNews,
      sportsNews,
      techNews,
      generalNews,
      trendingNews,
      moreDispatches,
      categoriesWithSubs,
      jsonLd: [
        SeoService.organizationSchema(req, siteSettings),
        SeoService.websiteSearchSchema(req, siteSettings),
      ],
    });
  } catch (err) {
    next(err);
  }
};

exports.category = async (req, res, next) => {
  try {
    await Article.publishScheduledDue();
    await new NewsAggregatorService().autoSyncIfStale();

    const slug = req.params.slug || 'breaking-news';
    const category = await Category.findBySlug(slug);
    const locals = await commonLocals(req);
    if (!category) {
      return res.status(404).render('errors/404', { ...locals, pageTitle: 'Category Not Found — WorldPulse News', robotsContent: 'noindex, follow' });
    }

    const subSlug = String(req.query.sub || '').trim() || null;
    const filterQuery = String(req.query.filter || '').trim() || null;
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const perPage = 25;
    const offset = (page - 1) * perPage;

    const [subcategories, total, articles, breakingNews, trendingNews] = await Promise.all([
      Category.subcategories(category.id),
      Article.countByCategorySlug(slug, subSlug, filterQuery),
      Article.byCategorySlug(slug, perPage, offset, subSlug, filterQuery),
      Article.breaking(8),
      Article.trending(5),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / perPage));
    const featuredArticle = page === 1 && !subSlug && !filterQuery && articles.length ? articles[0] : null;
    const gridArticles = featuredArticle ? articles.slice(1) : articles;
    const catUrl = slug === 'breaking-news' ? '/breaking-news' : `/category/${slug}`;

    res.render('category/show', {
      ...locals,
      pageTitle: `${category.name} — ${locals.siteSettings.site_name || 'WorldPulse News'}`,
      metaDescription: category.description || `Latest ${category.name} reporting from WorldPulse News.`,
      canonicalUrl: absoluteUrl(req, catUrl + (page > 1 ? `?page=${page}` : '')),
      category,
      subcategories,
      activeSub: subSlug,
      filterQuery,
      featuredArticle,
      articles: gridArticles,
      totalArticles: total,
      page,
      totalPages,
      breakingNews,
      trendingNews,
      catUrl,
      jsonLd: [
        SeoService.breadcrumbSchema(req, [
          { name: 'Home', url: '/' },
          { name: category.name, url: catUrl },
        ]),
      ],
    });
  } catch (err) {
    next(err);
  }
};

exports.article = async (req, res, next) => {
  try {
    await Article.publishScheduledDue();
    await new NewsAggregatorService().autoSyncIfStale();

    const slug = req.params.slug;
    let article = await Article.findPublishedBySlug(slug);
    const locals = await commonLocals(req);

    if (!article) {
      return res.status(404).render('errors/404', { ...locals, pageTitle: 'Article Not Found — WorldPulse News', robotsContent: 'noindex, follow' });
    }

    article = await new NewsAggregatorService().enrichArticleOnClick(article);
    await PageView.record(article.id, clientIp(req), req.get('user-agent') || 'unknown', req.get('referer') || null);

    const [tags, relatedArticles, trendingNews, comments, breakingNews] = await Promise.all([
      Article.getTagsForArticle(article.id),
      Article.related(article.id, article.category_id, 4),
      Article.trending(5),
      Comment.approvedForArticle(article.id),
      Article.breaking(8),
    ]);

    const [bodyFirstHalf, bodySecondHalf] = splitArticleBody(article.content);
    const articleUrl = `/article/${article.slug}`;

    res.render('article/show', {
      ...locals,
      showReadingProgress: true,
      pageTitle: `${article.meta_title || article.title} — ${locals.siteSettings.site_name || 'WorldPulse News'}`,
      metaDescription: article.meta_description || truncateText(article.summary, 160),
      canonicalUrl: article.canonical_url || absoluteUrl(req, articleUrl),
      ogType: 'article',
      ogImage: article.featured_image ? (String(article.featured_image).startsWith('http') ? article.featured_image : absoluteUrl(req, article.featured_image)) : null,
      article,
      bodyFirstHalf,
      bodySecondHalf,
      tags,
      relatedArticles,
      trendingNews,
      comments,
      breakingNews,
      jsonLd: [
        SeoService.newsArticleSchema(req, article, locals.siteSettings),
        SeoService.breadcrumbSchema(req, [
          { name: 'Home', url: '/' },
          { name: article.category_name, url: `/category/${article.category_slug}` },
          { name: article.title, url: articleUrl },
        ]),
      ],
    });
  } catch (err) {
    next(err);
  }
};

exports.postComment = async (req, res, next) => {
  try {
    const slug = req.params.slug;
    const article = await Article.findPublishedBySlug(slug);
    if (!article) return res.status(404).send('Article not found.');

    if (!rateLimiter.allowAction('comment_' + clientIp(req), 5, 120)) {
      req.session.flash('comment_error', 'You are posting too quickly. Please wait a moment.');
      return res.redirect(`/article/${slug}#comments`);
    }

    const authorName = String(req.body.author_name || '').trim();
    const authorEmail = String(req.body.author_email || '').trim();
    const body = String(req.body.body || '').trim();

    if (authorName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authorEmail) || body.length < 5) {
      req.session.flashOld(req.body);
      req.session.flash('comment_error', 'Please enter a valid name, email, and comment (at least 5 characters).');
      return res.redirect(`/article/${slug}#comments`);
    }

    await Comment.create(article.id, authorName, authorEmail, body, clientIp(req));
    req.session.flash('comment_success', 'Thank you. Your comment has been submitted for editorial moderation.');
    return res.redirect(`/article/${slug}#comments`);
  } catch (err) {
    next(err);
  }
};

exports.author = async (req, res, next) => {
  try {
    const author = await User.findBySlug(req.params.slug);
    const locals = await commonLocals(req);
    if (!author) {
      return res.status(404).render('errors/404', { ...locals, pageTitle: 'Author Not Found — WorldPulse News', robotsContent: 'noindex, follow' });
    }
    const [articles, breakingNews] = await Promise.all([
      Article.byAuthor(author.id, 18, 0),
      Article.breaking(8),
    ]);
    res.render('author/show', {
      ...locals,
      pageTitle: `${author.name} — Journalist Profile — WorldPulse News`,
      metaDescription: author.bio || `${author.name} writes for WorldPulse News.`,
      canonicalUrl: absoluteUrl(req, `/author/${author.slug}`),
      author,
      articles,
      breakingNews,
    });
  } catch (err) {
    next(err);
  }
};

exports.search = async (req, res, next) => {
  try {
    await new NewsAggregatorService().autoSyncIfStale();
    const locals = await commonLocals(req);

    const query = String(req.query.q || '').trim();
    const activeCategory = String(req.query.category || '').trim();
    const forceLive = Boolean(req.query.live);
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const perPage = 12;
    const offset = (page - 1) * perPage;

    let results = [];
    let totalResults = 0;
    let liveSynced = 0;

    if (query) {
      totalResults = await Article.countSearch(query, activeCategory || null);
      if (page === 1 && (totalResults < 8 || forceLive) && rateLimiter.allowAction('live_search_' + clientIp(req), 12, 60)) {
        liveSynced = await new NewsAggregatorService().searchLiveAndIndex(query, 14);
        if (liveSynced > 0) {
          totalResults = await Article.countSearch(query, activeCategory || null);
        }
      }
      results = await Article.search(query, activeCategory || null, perPage, offset);
    }

    const totalPages = Math.max(1, Math.ceil(totalResults / perPage));
    const [categories, trendingNews, breakingNews] = await Promise.all([
      Category.navCategories(),
      Article.trending(5),
      Article.breaking(8),
    ]);

    res.render('search/index', {
      ...locals,
      pageTitle: `${query ? 'Search: ' + query : 'Search'} — ${locals.siteSettings.site_name || 'WorldPulse News'}`,
      metaDescription: 'Search international news articles, categories, and live global wires across WorldPulse News.',
      canonicalUrl: absoluteUrl(req, '/search' + (query ? `?q=${encodeURIComponent(query)}` : '')),
      query,
      activeCategory,
      categories,
      results,
      totalResults,
      liveSynced,
      page,
      totalPages,
      trendingNews,
      breakingNews,
    });
  } catch (err) {
    next(err);
  }
};

exports.suggest = async (req, res, next) => {
  try {
    if (!rateLimiter.allowAction('suggest_' + clientIp(req), 45, 60)) {
      return res.status(429).json({ suggestions: [] });
    }
    const q = String(req.query.q || '').trim();
    const suggestions = await Article.suggestions(q, 6);
    res.json({ suggestions });
  } catch (err) {
    next(err);
  }
};

exports.subscribeNewsletter = async (req, res, next) => {
  try {
    const isAjax = req.get('x-requested-with') === 'XMLHttpRequest' || String(req.get('accept') || '').includes('application/json');
    if (!rateLimiter.allowAction('newsletter_' + clientIp(req), 8, 120)) {
      const msg = 'Too many subscription attempts. Please wait a moment.';
      if (isAjax) return res.status(429).json({ ok: false, message: msg });
      req.session.flash('newsletter_error', msg);
      return res.redirect(req.get('referer') || '/');
    }

    const email = String(req.body.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      const msg = 'Please provide a valid email address.';
      if (isAjax) return res.status(422).json({ ok: false, message: msg });
      req.session.flash('newsletter_error', msg);
      return res.redirect(req.get('referer') || '/');
    }

    const result = await Newsletter.subscribe(email, req.body.name ? String(req.body.name).trim() : null, req.body.edition ? String(req.body.edition).trim() : 'global');
    if (isAjax) return res.json(result);

    req.session.flash('newsletter_success', result.message);
    return res.redirect(req.get('referer') || '/');
  } catch (err) {
    next(err);
  }
};

exports.staticPage = (type) => async (req, res, next) => {
  try {
    const locals = await commonLocals(req);
    const breakingNews = await Article.breaking(8);
    const pages = {
      about: {
        pageTitle: 'About WorldPulse News — The World. In Focus.',
        metaDescription: 'About WorldPulse News, our international editorial mission, and global newsrooms.',
        url: '/about',
        heading: 'About WorldPulse News',
        kicker: 'Our Mission',
        lead: 'Independent, verified international journalism built for a connected world.',
        bodyHtml: `<p><strong>WorldPulse News</strong> ("The World. In Focus.") is an international digital newspaper serving readers across the United States, the United Kingdom, Canada, Australia, Europe, and worldwide English-speaking communities.</p>
          <h2>Editorial Standards</h2>
          <p>Our newsroom combines international wire discovery with transparent attribution and human editorial oversight.</p>
          <h2>Global Coverage Desks</h2>
          <ul>
            <li><strong>International Desk:</strong> World politics, diplomacy, international relations, and global summits.</li>
            <li><strong>Sports Desk:</strong> Football, basketball, tennis, cricket, Formula 1, and major championships.</li>
            <li><strong>Technology Desk:</strong> Artificial intelligence, cybersecurity, software, startups, and consumer hardware.</li>
            <li><strong>General &amp; Markets Desk:</strong> Business, economy, science, climate, education, health, and culture.</li>
          </ul>`,
      },
      privacy: {
        pageTitle: 'Privacy Policy — WorldPulse News',
        metaDescription: 'How WorldPulse News handles reader privacy, cookies, analytics, and newsletter data.',
        url: '/privacy-policy',
        heading: 'Privacy Policy',
        kicker: 'Legal & Trust',
        lead: 'We respect reader privacy and minimize personal data collection across all editions.',
        bodyHtml: `<p>WorldPulse News collects only the information necessary to operate our digital publication, deliver requested newsletters, and maintain editorial security.</p>
          <h2>Information We Collect</h2>
          <ul>
            <li><strong>Newsletter Subscriptions:</strong> Email address and optional edition preference stored solely for briefings.</li>
            <li><strong>Reader Comments:</strong> Name, email, and comment text submitted voluntarily for moderation.</li>
            <li><strong>Theme Preferences:</strong> Light or dark mode preference saved locally in your browser via <code>localStorage</code>.</li>
          </ul>`,
      },
      terms: {
        pageTitle: 'Terms of Service — WorldPulse News',
        metaDescription: 'Terms governing the use of WorldPulse News digital editions and services.',
        url: '/terms-of-service',
        heading: 'Terms of Service',
        kicker: 'Legal & Trust',
        lead: 'Guidelines for accessing and sharing WorldPulse News reporting.',
        bodyHtml: `<p>By accessing WorldPulse News, you agree to use our digital publication for lawful personal or informational purposes.</p>
          <h2>Intellectual Property &amp; Attribution</h2>
          <p>External wire sources referenced in our reporting remain the property of their respective publishers and are explicitly attributed with direct links.</p>`,
      },
      editorial: {
        pageTitle: 'Editorial Policy — WorldPulse News',
        metaDescription: 'Transparency, verification, AI-assistance disclosure, and corrections policy at WorldPulse News.',
        url: '/editorial-policy',
        heading: 'Editorial Policy & AI Transparency',
        kicker: 'Journalistic Integrity',
        lead: 'Accuracy, attribution, and human editorial accountability govern every published report.',
        bodyHtml: `<h2>Verification First</h2>
          <p>WorldPulse News monitors authorized international news wires and public-interest feeds with transparent source attribution.</p>
          <h2>AI-Assisted Drafting Standards</h2>
          <p>When AI tools assist editors in structuring drafts from verified source dispatches, strict safeguards apply: AI systems never invent quotations, statistics, or unverified facts, and human editors review and approve drafts before publication.</p>`,
      },
      advertise: {
        pageTitle: 'Advertise With Us — WorldPulse News',
        metaDescription: 'Display advertising, sponsorship placements, and media kit information for WorldPulse News.',
        url: '/advertise',
        heading: 'Advertise With Us',
        kicker: 'Commercial Partnerships',
        lead: 'Connect your brand with an engaged international readership across North America, Europe, and Asia-Pacific.',
        bodyHtml: `<p>WorldPulse News offers clean, non-intrusive display advertising placements engineered to protect reader experience and eliminate layout shift.</p>
          <h2>Available Placements</h2>
          <ul>
            <li><strong>Homepage Top Leaderboard</strong></li>
            <li><strong>Homepage &amp; Article Sidebar</strong></li>
            <li><strong>In-Article Editorial Unit</strong></li>
            <li><strong>Category Sponsorships</strong></li>
          </ul>
          <p>To request rate cards or discuss direct sponsorships, please reach out via our <a href="/contact">Contact page</a>.</p>`,
      },
    };
    const p = pages[type];
    res.render('pages/static', {
      ...locals,
      ...p,
      canonicalUrl: absoluteUrl(req, p.url),
      breakingNews,
    });
  } catch (err) {
    next(err);
  }
};

exports.contact = async (req, res, next) => {
  try {
    const locals = await commonLocals(req);
    const breakingNews = await Article.breaking(8);
    res.render('pages/contact', {
      ...locals,
      pageTitle: 'Contact Us — WorldPulse News',
      metaDescription: 'Reach the WorldPulse News editorial desk, corrections team, or advertising inquiries.',
      canonicalUrl: absoluteUrl(req, '/contact'),
      breakingNews,
    });
  } catch (err) {
    next(err);
  }
};

exports.submitContact = async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim();
    const subject = String(req.body.subject || '').trim();
    const message = String(req.body.message || '').trim();
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || subject.length < 3 || message.length < 10) {
      req.session.flashOld(req.body);
      req.session.flash('contact_error', 'Please fill out all fields with valid details.');
      return res.redirect('/contact');
    }
    await ActivityLog.record(null, 'contact.inquiry', 'contact', null, `Contact message from ${email}: ${subject}`, clientIp(req));
    req.session.flash('contact_success', 'Thank you for contacting WorldPulse News. Our desk will review your message shortly.');
    return res.redirect('/contact');
  } catch (err) {
    next(err);
  }
};

async function ensureSitemapArticlesReady() {
  try {
    const existing = await Article.recentForSitemap(1);
    if (existing.length > 0) return;
    const agg = new NewsAggregatorService();
    await Promise.race([
      agg.autoSyncIfStale(false),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
    const afterSync = await Article.recentForSitemap(1);
    if (afterSync.length === 0) {
      await agg.publishDiscoveredStories(360, null);
    }
  } catch (_) {}
}

exports.sitemap = async (req, res, next) => {
  try {
    await ensureSitemapArticlesReady();
    const [categories, articles] = await Promise.all([Category.navCategories(), Article.recentForSitemap(500)]);
    res.set('Content-Type', 'application/xml; charset=utf-8');
    let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
    for (const p of ['/', '/breaking-news', '/about', '/contact', '/privacy-policy', '/terms-of-service', '/editorial-policy', '/advertise']) {
      xml += `  <url>\n    <loc>${e(absoluteUrl(req, p))}</loc>\n    <changefreq>hourly</changefreq>\n    <priority>${p === '/' ? '1.0' : '0.7'}</priority>\n  </url>\n`;
    }
    for (const c of categories) {
      if (c.slug === 'breaking-news') continue;
      xml += `  <url>\n    <loc>${e(absoluteUrl(req, `/category/${c.slug}`))}</loc>\n    <changefreq>hourly</changefreq>\n    <priority>0.8</priority>\n  </url>\n`;
    }
    for (const a of articles) {
      const lastmod = new Date(a.updated_at || a.published_at || Date.now()).toISOString();
      xml += `  <url>\n    <loc>${e(absoluteUrl(req, `/article/${a.slug}`))}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.9</priority>\n  </url>\n`;
    }
    xml += '</urlset>';
    res.send(xml);
  } catch (err) {
    next(err);
  }
};

exports.newsSitemap = async (req, res, next) => {
  try {
    await ensureSitemapArticlesReady();
    const [siteName, articles] = await Promise.all([SiteSetting.get('site_name', 'WorldPulse News'), Article.recentForSitemap(100)]);
    res.set('Content-Type', 'application/xml; charset=utf-8');
    let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n';
    for (const a of articles) {
      const pubDate = new Date(a.published_at || Date.now()).toISOString();
      xml += `  <url>\n    <loc>${e(absoluteUrl(req, `/article/${a.slug}`))}</loc>\n    <news:news>\n      <news:publication>\n        <news:name>${e(siteName)}</news:name>\n        <news:language>en</news:language>\n      </news:publication>\n      <news:publication_date>${pubDate}</news:publication_date>\n      <news:title>${e(a.title)}</news:title>\n    </news:news>\n  </url>\n`;
    }
    xml += '</urlset>';
    res.send(xml);
  } catch (err) {
    next(err);
  }
};

exports.robots = (req, res) => {
  res.set('Content-Type', 'text/plain; charset=utf-8');
  res.send(`User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /api/\n\nSitemap: ${absoluteUrl(req, '/sitemap.xml')}\nSitemap: ${absoluteUrl(req, '/news-sitemap.xml')}\n`);
};

exports.adsTxt = async (req, res, next) => {
  try {
    const pubId = await AdService.getPublisherId();
    res.set('Content-Type', 'text/plain; charset=utf-8');
    if (!pubId) {
      return res.send('# Google AdSense Publisher ID not configured yet (set ADSENSE_PUBLISHER_ID or Admin -> Site Settings)\n');
    }
    const normalizedPub = pubId.replace(/^ca-/i, '');
    return res.send(`google.com, ${normalizedPub}, DIRECT, f08c47fec0942fa0\n`);
  } catch (err) {
    next(err);
  }
};

exports.cronFetchNews = async (req, res, next) => {
  try {
    if (config.app.cronSecret && req.get('authorization') !== `Bearer ${config.app.cronSecret}`) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }
    const autoPublish = (await SiteSetting.get('auto_publish_api_news', '1')) === '1';
    const summary = await new NewsAggregatorService().syncAllCategories(autoPublish, 60, null);
    res.json({ ok: true, summary });
  } catch (err) {
    next(err);
  }
};

exports.cronPublishScheduled = async (req, res, next) => {
  try {
    if (config.app.cronSecret && req.get('authorization') !== `Bearer ${config.app.cronSecret}`) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }
    const count = await Article.publishScheduledDue();
    if (count > 0) cache.flush();
    res.json({ ok: true, published: count });
  } catch (err) {
    next(err);
  }
};
