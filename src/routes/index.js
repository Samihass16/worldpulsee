'use strict';

const express = require('express');
const multer = require('multer');
const { verifyCsrf } = require('../core/session');
const { requireAuth, requireRole } = require('../core/auth');
const publicCtrl = require('../controllers/publicController');
const adminCtrl = require('../controllers/adminController');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const router = express.Router();

// Public Pages
router.get('/', publicCtrl.home);
router.get('/breaking-news', (req, res, next) => {
  req.params.slug = 'breaking-news';
  return publicCtrl.category(req, res, next);
});
router.get('/category/:slug', publicCtrl.category);
router.get('/article/:slug', publicCtrl.article);
router.post('/article/:slug/comment', verifyCsrf, publicCtrl.postComment);
router.get('/author/:slug', publicCtrl.author);
router.get('/search', publicCtrl.search);
router.get('/api/search-suggest', publicCtrl.suggest);
router.post('/newsletter/subscribe', verifyCsrf, publicCtrl.subscribeNewsletter);

// Editorial & Legal Pages
router.get('/about', publicCtrl.staticPage('about'));
router.get('/contact', publicCtrl.contact);
router.post('/contact', verifyCsrf, publicCtrl.submitContact);
router.get('/privacy-policy', publicCtrl.staticPage('privacy'));
router.get('/terms-of-service', publicCtrl.staticPage('terms'));
router.get('/editorial-policy', publicCtrl.staticPage('editorial'));
router.get('/advertise', publicCtrl.staticPage('advertise'));

// SEO & Crawlers
router.get('/sitemap.xml', publicCtrl.sitemap);
router.get('/news-sitemap.xml', publicCtrl.newsSitemap);
router.get('/robots.txt', publicCtrl.robots);
router.get('/ads.txt', publicCtrl.adsTxt);
router.get('/google1729b04a9eb54504.html', (_req, res) => {
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.send('google-site-verification: google1729b04a9eb54504.html');
});
router.get('/favicon.ico', (_req, res) => res.redirect(301, '/assets/images/favicon.svg'));

// Vercel Cron Endpoints
router.get('/api/cron/fetch-news', publicCtrl.cronFetchNews);
router.get('/api/cron/publish-scheduled', publicCtrl.cronPublishScheduled);

// Admin Auth
router.get('/admin/login', adminCtrl.showLogin);
router.post('/admin/login', verifyCsrf, adminCtrl.login);
router.post('/admin/logout', requireAuth, verifyCsrf, adminCtrl.logout);

// Admin Dashboard
router.get('/admin', requireAuth, adminCtrl.dashboard);

// Admin Articles (multer handles multipart before verifyCsrf so req.body._csrf_token is populated!)
router.get('/admin/articles', requireAuth, adminCtrl.articlesIndex);
router.get('/admin/articles/create', requireAuth, adminCtrl.articlesCreate);
router.post('/admin/articles/store', requireAuth, upload.single('featured_image_file'), verifyCsrf, adminCtrl.articlesStore);
router.get('/admin/articles/:id/edit', requireAuth, adminCtrl.articlesEdit);
router.post('/admin/articles/:id/update', requireAuth, upload.single('featured_image_file'), verifyCsrf, adminCtrl.articlesUpdate);
router.post('/admin/articles/:id/delete', requireAuth, requireRole(['admin', 'editor']), verifyCsrf, adminCtrl.articlesDelete);

// Admin News API & AI
router.get('/admin/news-api', requireAuth, adminCtrl.newsApiIndex);
router.post('/admin/news-api/toggle', requireAuth, requireRole(['admin', 'editor']), verifyCsrf, adminCtrl.newsApiToggle);
router.post('/admin/news-api/fetch', requireAuth, verifyCsrf, adminCtrl.newsApiFetch);
router.post('/admin/news-api/sync-all', requireAuth, verifyCsrf, adminCtrl.newsApiSyncAll);
router.post('/admin/news-api/search-fetch', requireAuth, verifyCsrf, adminCtrl.newsApiSearchFetch);
router.post('/admin/news-api/auto-publish', requireAuth, requireRole(['admin', 'editor']), verifyCsrf, adminCtrl.newsApiAutoPublish);
router.post('/admin/news-api/story/:id/ai-draft', requireAuth, verifyCsrf, adminCtrl.newsApiAiDraft);
router.post('/admin/news-api/story/:id/dismiss', requireAuth, verifyCsrf, adminCtrl.newsApiDismiss);

// Admin Categories, Comments, Newsletters
router.get('/admin/categories', requireAuth, requireRole(['admin', 'editor']), adminCtrl.categoriesIndex);
router.post('/admin/categories/store', requireAuth, requireRole(['admin', 'editor']), verifyCsrf, adminCtrl.categoriesStore);
router.post('/admin/categories/subcategory/store', requireAuth, requireRole(['admin', 'editor']), verifyCsrf, adminCtrl.subcategoriesStore);
router.get('/admin/comments', requireAuth, requireRole(['admin', 'editor']), adminCtrl.commentsIndex);
router.post('/admin/comments/:id/status', requireAuth, requireRole(['admin', 'editor']), verifyCsrf, adminCtrl.commentsUpdateStatus);
router.get('/admin/newsletters', requireAuth, requireRole(['admin', 'editor']), adminCtrl.newslettersIndex);

// Admin-Only: Ads, Users, Settings
router.get('/admin/ads', requireAuth, requireRole('admin'), adminCtrl.adsIndex);
router.post('/admin/ads/:id/update', requireAuth, requireRole('admin'), verifyCsrf, adminCtrl.adsUpdate);
router.get('/admin/users', requireAuth, requireRole('admin'), adminCtrl.usersIndex);
router.post('/admin/users/store', requireAuth, requireRole('admin'), verifyCsrf, adminCtrl.usersStore);
router.post('/admin/users/:id/update', requireAuth, requireRole('admin'), verifyCsrf, adminCtrl.usersUpdate);
router.get('/admin/settings', requireAuth, requireRole('admin'), adminCtrl.settingsIndex);
router.post('/admin/settings/update', requireAuth, requireRole('admin'), upload.single('site_logo_file'), verifyCsrf, adminCtrl.settingsUpdate);

module.exports = router;
