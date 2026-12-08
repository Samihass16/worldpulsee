'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const auth = require('../core/auth');
const cache = require('../core/cache');
const db = require('../core/db');
const { clientIp, slugify, toSqlDateTime } = require('../core/helpers');
const ActivityLog = require('../models/ActivityLog');
const Advertisement = require('../models/Advertisement');
const Article = require('../models/Article');
const Category = require('../models/Category');
const Comment = require('../models/Comment');
const DiscoveredStory = require('../models/DiscoveredStory');
const Newsletter = require('../models/Newsletter');
const NewsSource = require('../models/NewsSource');
const SiteSetting = require('../models/SiteSetting');
const User = require('../models/User');
const AiEditorialService = require('../services/AiEditorialService');
const NewsAggregatorService = require('../services/news/NewsAggregatorService');

function saveUploadedImage(file, subDir = 'articles') {
  if (!file) return null;
  const allowed = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
  const ext = allowed[file.mimetype];
  if (!ext) throw new Error('Unsupported image format. Allowed: JPG, PNG, WebP, GIF.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Image exceeds maximum size of 5 MB.');

  // On Vercel read-only filesystem, return safe data URI for small uploads
  if (config.isVercel) {
    return `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
  }

  const now = new Date();
  const ym = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;
  const dir = path.join(__dirname, '../../public/uploads', subDir, ym);
  fs.mkdirSync(dir, { recursive: true });
  const fname = crypto.randomBytes(12).toString('hex') + '.' + ext;
  fs.writeFileSync(path.join(dir, fname), file.buffer);
  return `/uploads/${subDir}/${ym}/${fname}`;
}

exports.showLogin = (req, res) => {
  if (req._authUser) return res.redirect('/admin');
  res.render('admin/login', {
    layout: 'layouts/admin_auth',
    pageTitle: 'Editorial Desk Sign In — WorldPulse News',
  });
};

exports.login = async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim();
    const password = String(req.body.password || '');
    if (!email || password.length < 6) {
      req.session.flashOld(req.body);
      req.session.flash('error', 'Please enter a valid email and password.');
      return res.redirect('/admin/login');
    }

    const result = await auth.attemptLogin(req, email, password);
    if (!result.ok) {
      req.session.flashOld(req.body);
      req.session.flash('error', result.message);
      return res.redirect('/admin/login');
    }

    req.session.flash('success', 'Welcome back to the WorldPulse News Editorial Desk.');
    return res.redirect('/admin');
  } catch (err) {
    next(err);
  }
};

exports.logout = async (req, res) => {
  if (req._authUser) {
    await ActivityLog.record(req._authUser.id, 'user.logout', 'user', req._authUser.id, 'Signed out', clientIp(req));
  }
  req.session.destroy();
  res.redirect('/admin/login');
};

exports.dashboard = async (req, res, next) => {
  try {
    await Article.publishScheduledDue();
    const [stats, popularArticles, pendingArticles, newsSources, recentActivity, subscriberCount, pendingComments] = await Promise.all([
      Article.dashboardStats(),
      Article.trending(5),
      Article.adminList('pending_review', null, null, 6, 0),
      NewsSource.all(),
      ActivityLog.recent(12),
      Newsletter.countActive(),
      Comment.listForAdmin('pending', 50),
    ]);

    res.render('admin/dashboard', {
      layout: 'layouts/admin',
      pageTitle: 'Editorial Dashboard — WorldPulse News',
      adminNav: 'dashboard',
      isMemoryMode: db.isMemoryMode(),
      stats,
      popularArticles,
      pendingArticles,
      newsSources,
      recentActivity,
      subscriberCount,
      pendingComments: pendingComments.length,
    });
  } catch (err) {
    next(err);
  }
};

exports.articlesIndex = async (req, res, next) => {
  try {
    const filterStatus = String(req.query.status || '').trim();
    const filterCategoryId = parseInt(String(req.query.category_id || '0'), 10) || 0;
    const filterQuery = String(req.query.q || '').trim();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const perPage = 15;
    const offset = (page - 1) * perPage;

    const [articles, total, categories] = await Promise.all([
      Article.adminList(filterStatus || null, filterCategoryId || null, filterQuery || null, perPage, offset),
      Article.adminCount(filterStatus || null, filterCategoryId || null, filterQuery || null),
      Category.allAdmin(),
    ]);

    res.render('admin/articles/index', {
      layout: 'layouts/admin',
      pageTitle: 'Manage Articles — WorldPulse Admin',
      adminNav: 'articles',
      articles,
      categories,
      filterStatus,
      filterCategoryId,
      filterQuery,
      page,
      totalPages: Math.max(1, Math.ceil(total / perPage)),
      total,
    });
  } catch (err) {
    next(err);
  }
};

exports.articlesCreate = async (req, res, next) => {
  try {
    const categories = await Category.allWithSubcategories();
    res.render('admin/articles/form', {
      layout: 'layouts/admin',
      pageTitle: 'New Article — WorldPulse Admin',
      adminNav: 'articles',
      article: null,
      articleTags: '',
      categories,
      formAction: '/admin/articles/store',
    });
  } catch (err) {
    next(err);
  }
};

exports.articlesStore = async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim();
    const summary = String(req.body.summary || '').trim();
    const content = String(req.body.content || '').trim();
    if (title.length < 5 || summary.length < 10 || content.length < 20) {
      req.session.flashOld(req.body);
      req.session.flash('error', 'Headline, summary, and article body are required.');
      return res.redirect('/admin/articles/create');
    }

    const user = req._authUser;
    const canPublish = ['admin', 'editor'].includes(user.role_slug);
    let status = String(req.body.status || 'draft');
    if (!canPublish && (status === 'published' || status === 'scheduled')) {
      status = 'pending_review';
    }

    let featuredImage = String(req.body.featured_image_url || '').trim();
    if (req.file) {
      try {
        const uploaded = saveUploadedImage(req.file, 'articles');
        if (uploaded) featuredImage = uploaded;
      } catch (e) {
        req.session.flashOld(req.body);
        req.session.flash('error', e.message);
        return res.redirect('/admin/articles/create');
      }
    }

    const id = await Article.create({
      author_id: user.id,
      category_id: Number(req.body.category_id || 1),
      subcategory_id: req.body.subcategory_id ? Number(req.body.subcategory_id) : null,
      title,
      slug: String(req.body.slug || '').trim(),
      subtitle: String(req.body.subtitle || '').trim(),
      summary,
      content,
      featured_image: featuredImage || '/assets/images/demo/diplomacy-summit.svg',
      image_caption: String(req.body.image_caption || '').trim(),
      image_attribution: String(req.body.image_attribution || '').trim(),
      source_name: String(req.body.source_name || '').trim(),
      source_url: String(req.body.source_url || '').trim(),
      status,
      is_featured: Boolean(req.body.is_featured),
      is_breaking: canPublish && Boolean(req.body.is_breaking),
      is_developing: Boolean(req.body.is_developing),
      is_demo: Boolean(req.body.is_demo),
      meta_title: String(req.body.meta_title || '').trim(),
      meta_description: String(req.body.meta_description || '').trim(),
      canonical_url: String(req.body.canonical_url || '').trim(),
      scheduled_at: req.body.scheduled_at ? toSqlDateTime(req.body.scheduled_at) : null,
      tags: String(req.body.tags || '').trim(),
      reviewed_by: status === 'published' ? user.id : null,
      reviewed_at: status === 'published' ? toSqlDateTime() : null,
    });

    cache.flush();
    await ActivityLog.record(user.id, 'article.create', 'article', id, `Created article "${title}" (${status})`, clientIp(req));
    req.session.flash('success', 'Article saved successfully.');
    return res.redirect(`/admin/articles/${id}/edit`);
  } catch (err) {
    next(err);
  }
};

exports.articlesEdit = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const article = await Article.findById(id);
    if (!article) {
      req.session.flash('error', 'Article not found.');
      return res.redirect('/admin/articles');
    }
    const [tags, categories] = await Promise.all([
      Article.getTagsForArticle(id),
      Category.allWithSubcategories(),
    ]);
    res.render('admin/articles/form', {
      layout: 'layouts/admin',
      pageTitle: 'Edit Article — WorldPulse Admin',
      adminNav: 'articles',
      article,
      articleTags: tags.map((t) => t.name).join(', '),
      categories,
      formAction: `/admin/articles/${id}/update`,
    });
  } catch (err) {
    next(err);
  }
};

exports.articlesUpdate = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await Article.findById(id);
    if (!existing) {
      req.session.flash('error', 'Article not found.');
      return res.redirect('/admin/articles');
    }

    const title = String(req.body.title || '').trim();
    const summary = String(req.body.summary || '').trim();
    const content = String(req.body.content || '').trim();
    if (title.length < 5 || summary.length < 10 || content.length < 20) {
      req.session.flash('error', 'Headline, summary, and article body are required.');
      return res.redirect(`/admin/articles/${id}/edit`);
    }

    const user = req._authUser;
    const canPublish = ['admin', 'editor'].includes(user.role_slug);
    let status = String(req.body.status || existing.status);
    if (!canPublish && (status === 'published' || status === 'scheduled')) {
      status = 'pending_review';
    }

    let featuredImage = String(req.body.featured_image_url || existing.featured_image || '').trim();
    if (req.file) {
      try {
        const uploaded = saveUploadedImage(req.file, 'articles');
        if (uploaded) featuredImage = uploaded;
      } catch (e) {
        req.session.flash('error', e.message);
        return res.redirect(`/admin/articles/${id}/edit`);
      }
    }

    await Article.update(id, {
      category_id: Number(req.body.category_id),
      subcategory_id: req.body.subcategory_id ? Number(req.body.subcategory_id) : null,
      title,
      slug: String(req.body.slug || '').trim(),
      subtitle: String(req.body.subtitle || '').trim(),
      summary,
      content,
      featured_image: featuredImage,
      image_caption: String(req.body.image_caption || '').trim(),
      image_attribution: String(req.body.image_attribution || '').trim(),
      source_name: String(req.body.source_name || '').trim(),
      source_url: String(req.body.source_url || '').trim(),
      status,
      is_featured: Boolean(req.body.is_featured),
      is_breaking: canPublish && Boolean(req.body.is_breaking),
      is_developing: Boolean(req.body.is_developing),
      meta_title: String(req.body.meta_title || '').trim(),
      meta_description: String(req.body.meta_description || '').trim(),
      canonical_url: String(req.body.canonical_url || '').trim(),
      scheduled_at: req.body.scheduled_at ? toSqlDateTime(req.body.scheduled_at) : null,
      tags: String(req.body.tags || '').trim(),
      reviewed_by: status === 'published' ? user.id : null,
      reviewed_at: status === 'published' ? toSqlDateTime() : null,
    });

    cache.flush();
    await ActivityLog.record(user.id, 'article.update', 'article', id, `Updated article "${title}" (${status})`, clientIp(req));
    req.session.flash('success', 'Article updated successfully.');
    return res.redirect(`/admin/articles/${id}/edit`);
  } catch (err) {
    next(err);
  }
};

exports.articlesDelete = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await Article.findById(id);
    if (existing) {
      await Article.delete(id);
      cache.flush();
      await ActivityLog.record(req._authUser.id, 'article.delete', 'article', id, `Deleted article "${existing.title}"`, clientIp(req));
      req.session.flash('success', 'Article deleted.');
    }
    res.redirect('/admin/articles');
  } catch (err) {
    next(err);
  }
};

exports.categoriesIndex = async (req, res, next) => {
  try {
    const categories = await Category.allWithSubcategories();
    res.render('admin/categories/index', {
      layout: 'layouts/admin',
      pageTitle: 'Categories & Subcategories — WorldPulse Admin',
      adminNav: 'categories',
      categories,
    });
  } catch (err) {
    next(err);
  }
};

exports.categoriesStore = async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    if (name.length < 2) {
      req.session.flash('error', 'Category name is required.');
      return res.redirect('/admin/categories');
    }
    const id = await Category.create({
      name,
      slug: String(req.body.slug || '').trim(),
      description: String(req.body.description || '').trim(),
      accent_color: String(req.body.accent_color || '#c8102e').trim(),
      sort_order: Number(req.body.sort_order || 10),
      is_nav_visible: Boolean(req.body.is_nav_visible),
    });
    cache.flush();
    await ActivityLog.record(req._authUser.id, 'category.create', 'category', id, `Created category ${name}`, clientIp(req));
    req.session.flash('success', 'Category created.');
    res.redirect('/admin/categories');
  } catch (err) {
    next(err);
  }
};

exports.subcategoriesStore = async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const catId = Number(req.body.category_id || 0);
    if (!catId || name.length < 2) {
      req.session.flash('error', 'Parent category and subcategory name are required.');
      return res.redirect('/admin/categories');
    }
    const id = await Category.createSubcategory(catId, name, String(req.body.description || '').trim());
    cache.flush();
    await ActivityLog.record(req._authUser.id, 'subcategory.create', 'subcategory', id, `Created subcategory ${name}`, clientIp(req));
    req.session.flash('success', 'Subcategory created.');
    res.redirect('/admin/categories');
  } catch (err) {
    next(err);
  }
};

exports.newsApiIndex = async (req, res, next) => {
  try {
    const filterStatus = String(req.query.status || '').trim();
    const filterSourceId = parseInt(String(req.query.source_id || '0'), 10) || 0;
    const [sources, stories, autoPublishVal] = await Promise.all([
      NewsSource.all(),
      DiscoveredStory.list(filterStatus || null, filterSourceId || null, 50, 0),
      SiteSetting.get('auto_publish_api_news', '1'),
    ]);

    res.render('admin/news_api/index', {
      layout: 'layouts/admin',
      pageTitle: 'News APIs & AI Editorial Desk — WorldPulse Admin',
      adminNav: 'news_api',
      sources,
      stories,
      filterStatus,
      filterSourceId,
      aiConfigured: Boolean(config.ai.apiKey),
      aiProvider: config.ai.provider,
      autoPublishEnabled: autoPublishVal === '1',
    });
  } catch (err) {
    next(err);
  }
};

exports.newsApiToggle = async (req, res, next) => {
  try {
    const id = Number(req.body.source_id || 0);
    const enabled = req.body.is_enabled === '1' || req.body.is_enabled === 'true';
    await NewsSource.toggle(id, enabled);
    await ActivityLog.record(req._authUser.id, 'news_api.toggle', 'news_source', id, `${enabled ? 'Enabled' : 'Disabled'} news provider #${id}`, clientIp(req));
    req.session.flash('success', 'News provider status updated.');
    res.redirect('/admin/news-api');
  } catch (err) {
    next(err);
  }
};

exports.newsApiFetch = async (req, res, next) => {
  try {
    const hint = String(req.body.category_hint || 'international').trim();
    const report = await new NewsAggregatorService().fetchAllEnabled(hint, 20, req._authUser.id);
    const summary = Object.entries(report)
      .map(([p, r]) => (r.status === 'ok' ? `${p.toUpperCase()}: ${r.inserted} new` : `${p.toUpperCase()}: ${r.status}`))
      .join(' | ');
    req.session.flash('success', `Discovery run completed — ${summary || 'No enabled providers.'}`);
    res.redirect('/admin/news-api');
  } catch (err) {
    next(err);
  }
};

exports.newsApiSyncAll = async (req, res, next) => {
  try {
    const autoPublish = (await SiteSetting.get('auto_publish_api_news', '1')) === '1';
    const result = await new NewsAggregatorService().syncAllCategories(autoPublish, 60, req._authUser.id);
    req.session.flash('success', `All-category API sync complete: ${result.fetched} new stories discovered, ${result.published} published to site.`);
    res.redirect('/admin/news-api');
  } catch (err) {
    next(err);
  }
};

exports.newsApiSearchFetch = async (req, res, next) => {
  try {
    const q = String(req.body.q || '').trim();
    if (q.length < 2) {
      req.session.flash('error', 'Please enter at least 2 characters to search live news APIs.');
      return res.redirect('/admin/news-api');
    }
    const count = await new NewsAggregatorService().searchLiveAndIndex(q, 16, req._authUser.id);
    req.session.flash('success', `Live API search for "${q}" indexed ${count} new story/stories.`);
    res.redirect('/admin/news-api');
  } catch (err) {
    next(err);
  }
};

exports.newsApiAutoPublish = async (req, res, next) => {
  try {
    const enabled = req.body.auto_publish_api_news === '1' ? '1' : '0';
    await SiteSetting.setMany({ auto_publish_api_news: enabled }, 'general');
    await ActivityLog.record(req._authUser.id, 'settings.auto_publish', 'site_settings', null, `Set auto_publish_api_news=${enabled}`, clientIp(req));
    req.session.flash('success', enabled === '1' ? 'Automatic API publishing enabled.' : 'Automatic API publishing paused.');
    res.redirect('/admin/news-api');
  } catch (err) {
    next(err);
  }
};

exports.newsApiAiDraft = async (req, res, next) => {
  try {
    const story = await DiscoveredStory.findById(Number(req.params.id));
    if (!story) {
      req.session.flash('error', 'Discovered story not found.');
      return res.redirect('/admin/news-api');
    }
    const categories = await Category.navCategories();
    const draft = await new AiEditorialService().draftFromSource(story, categories);
    const catMatch = categories.find((c) => c.slug === draft.category_slug) || categories[0];

    const articleId = await Article.create({
      author_id: req._authUser.id,
      category_id: Number(catMatch?.id || 1),
      source_story_id: Number(story.id),
      title: draft.title || story.title,
      slug: slugify(draft.title || story.title),
      subtitle: draft.subtitle || '',
      summary: draft.summary || story.description || story.title,
      content: draft.body_html || `<p>${story.description || ''}</p>`,
      featured_image: story.image_url || '/assets/images/demo/diplomacy-summit.svg',
      image_attribution: story.source_publisher ? `Source: ${story.source_publisher}` : null,
      source_name: story.source_publisher,
      source_url: story.url,
      status: 'pending_review',
      is_developing: Boolean(draft.is_developing),
      is_ai_assisted: true,
      is_demo: false,
      tags: `${story.category_hint || 'International'}, Wire Report`,
    });

    await DiscoveredStory.updateStatus(story.id, 'drafted');
    await ActivityLog.record(req._authUser.id, 'ai.draft_created', 'article', articleId, `Generated AI draft from story #${story.id}`, clientIp(req));
    req.session.flash('success', 'AI-assisted draft saved to Pending Review. Please verify before publishing.');
    res.redirect(`/admin/articles/${articleId}/edit`);
  } catch (err) {
    next(err);
  }
};

exports.newsApiDismiss = async (req, res, next) => {
  try {
    await DiscoveredStory.updateStatus(Number(req.params.id), 'dismissed');
    req.session.flash('success', 'Story dismissed from review queue.');
    res.redirect('/admin/news-api');
  } catch (err) {
    next(err);
  }
};

exports.adsIndex = async (req, res, next) => {
  try {
    const slots = await Advertisement.all();
    res.render('admin/ads/index', {
      layout: 'layouts/admin',
      pageTitle: 'Advertisement Placements — WorldPulse Admin',
      adminNav: 'ads',
      slots,
    });
  } catch (err) {
    next(err);
  }
};

exports.adsUpdate = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    await Advertisement.updateSlot(id, req.body);
    await ActivityLog.record(req._authUser.id, 'ad.update', 'advertisement', id, `Updated ad placement #${id}`, clientIp(req));
    req.session.flash('success', 'Advertisement placement updated.');
    res.redirect('/admin/ads');
  } catch (err) {
    next(err);
  }
};

exports.usersIndex = async (req, res, next) => {
  try {
    const [users, roles] = await Promise.all([User.allWithRoles(), User.roles()]);
    res.render('admin/users/index', {
      layout: 'layouts/admin',
      pageTitle: 'Editorial Team & Users — WorldPulse Admin',
      adminNav: 'users',
      users,
      roles,
    });
  } catch (err) {
    next(err);
  }
};

exports.usersStore = async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim();
    const password = String(req.body.password || '');
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
      req.session.flash('error', 'Valid name, email, and password (min 8 chars) are required.');
      return res.redirect('/admin/users');
    }
    try {
      const id = await User.create({
        name,
        email,
        password,
        role_id: Number(req.body.role_id || 3),
        title: String(req.body.title || 'Staff Correspondent').trim(),
        bio: String(req.body.bio || '').trim(),
        is_active: true,
      });
      await ActivityLog.record(req._authUser.id, 'user.create', 'user', id, `Created user ${email}`, clientIp(req));
      req.session.flash('success', 'User account created.');
    } catch (_) {
      req.session.flash('error', 'Could not create user (email may already exist).');
    }
    res.redirect('/admin/users');
  } catch (err) {
    next(err);
  }
};

exports.usersUpdate = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    await User.updateRoleAndStatus(id, Number(req.body.role_id || 3), Boolean(req.body.is_active), req.body.title ? String(req.body.title).trim() : null);
    await ActivityLog.record(req._authUser.id, 'user.update', 'user', id, `Updated role/status for user #${id}`, clientIp(req));
    req.session.flash('success', 'User account updated.');
    res.redirect('/admin/users');
  } catch (err) {
    next(err);
  }
};

exports.commentsIndex = async (req, res, next) => {
  try {
    const filterStatus = String(req.query.status || '').trim();
    const comments = await Comment.listForAdmin(filterStatus || null, 80);
    res.render('admin/comments/index', {
      layout: 'layouts/admin',
      pageTitle: 'Comments Moderation — WorldPulse Admin',
      adminNav: 'comments',
      comments,
      filterStatus,
    });
  } catch (err) {
    next(err);
  }
};

exports.commentsUpdateStatus = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const status = String(req.body.status || 'pending');
    await Comment.updateStatus(id, status);
    await ActivityLog.record(req._authUser.id, 'comment.moderate', 'comment', id, `Set comment status to ${status}`, clientIp(req));
    req.session.flash('success', 'Comment status updated.');
    res.redirect('/admin/comments');
  } catch (err) {
    next(err);
  }
};

exports.newslettersIndex = async (req, res, next) => {
  try {
    const [subscribers, activeCount] = await Promise.all([Newsletter.all(200), Newsletter.countActive()]);
    res.render('admin/newsletters/index', {
      layout: 'layouts/admin',
      pageTitle: 'Newsletter Subscribers — WorldPulse Admin',
      adminNav: 'newsletters',
      subscribers,
      activeCount,
    });
  } catch (err) {
    next(err);
  }
};

exports.settingsIndex = async (req, res, next) => {
  try {
    const settings = await SiteSetting.allMap();
    res.render('admin/settings/index', {
      layout: 'layouts/admin',
      pageTitle: 'Site Settings — WorldPulse Admin',
      adminNav: 'settings',
      settings,
      envStatus: {
        freenews: Boolean(config.newsApis.freenewsKey),
        gnews: Boolean(config.newsApis.gnewsKey),
        newsapi: Boolean(config.newsApis.newsapiKey),
        gdelt: Boolean(config.newsApis.gdeltEnabled),
        ai: Boolean(config.ai.apiKey),
        ai_provider: config.ai.provider,
        ai_model: config.ai.model,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.settingsUpdate = async (req, res, next) => {
  try {
    const pairs = {
      site_name: String(req.body.site_name || 'WorldPulse News').trim(),
      site_tagline: String(req.body.site_tagline || 'The World. In Focus.').trim(),
      site_description: String(req.body.site_description || '').trim(),
      default_theme: ['system', 'light', 'dark'].includes(req.body.default_theme) ? req.body.default_theme : 'system',
      adsense_publisher_id: String(req.body.adsense_publisher_id || '').trim(),
      social_x: String(req.body.social_x || '').trim(),
      social_facebook: String(req.body.social_facebook || '').trim(),
      social_linkedin: String(req.body.social_linkedin || '').trim(),
      social_youtube: String(req.body.social_youtube || '').trim(),
    };

    if (req.file) {
      try {
        const logoPath = saveUploadedImage(req.file, 'branding');
        if (logoPath) pairs.site_logo = logoPath;
      } catch (e) {
        req.session.flash('error', e.message);
        return res.redirect('/admin/settings');
      }
    }

    await SiteSetting.setMany(pairs, 'general');
    await ActivityLog.record(req._authUser.id, 'settings.update', 'site_settings', null, 'Updated site settings', clientIp(req));
    req.session.flash('success', 'Website settings updated.');
    res.redirect('/admin/settings');
  } catch (err) {
    next(err);
  }
};
