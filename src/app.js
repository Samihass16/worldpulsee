'use strict';

const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const ejs = require('ejs');
const { sessionMiddleware } = require('./core/session');
const { attachUserMiddleware } = require('./core/auth');
const helpers = require('./core/helpers');
const routes = require('./routes');
const Category = require('./models/Category');
const SiteSetting = require('./models/SiteSetting');
const AdService = require('./services/AdService');
const db = require('./core/db');

const app = express();

app.set('trust proxy', 1);
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Static assets (for local server; on Vercel /assets/* is also served directly via Edge)
app.use('/assets', express.static(path.join(__dirname, '../public/assets'), { maxAge: '7d' }));
app.use('/uploads', express.static(path.join(__dirname, '../public/uploads'), { maxAge: '7d' }));

app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(sessionMiddleware);
app.use(attachUserMiddleware);

// Template helpers & layout-enabled res.render
app.use((req, res, next) => {
  res.locals.e = helpers.e;
  res.locals.slugify = helpers.slugify;
  res.locals.formatDate = helpers.formatDate;
  res.locals.formatFullDate = helpers.formatFullDate;
  res.locals.timeAgo = helpers.timeAgo;
  res.locals.truncateText = helpers.truncateText;
  res.locals.absoluteUrl = (p) => helpers.absoluteUrl(req, p);
  res.locals.currentPath = req.path || '/';
  res.locals.csrfToken = req.session.csrfToken;
  res.locals.csrfField = () => `<input type="hidden" name="_csrf_token" value="${helpers.e(req.session.csrfToken)}">`;
  res.locals.flash = (k, d = null) => req.session.getFlash(k, d);
  res.locals.old = (k, d = '') => req.session.getFlash('_old_' + k, d);
  res.locals.query = req.query || {};

  const baseRender = res.render.bind(res);
  res.render = (view, data = {}, callback) => {
    const merged = { ...res.locals, ...data };
    const layoutName = data.layout === false ? null : (data.layout || 'layouts/main');
    const viewFile = path.join(app.get('views'), view + '.ejs');

    ejs.renderFile(viewFile, merged, (err, bodyHtml) => {
      if (err) {
        if (callback) return callback(err);
        return next(err);
      }
      if (!layoutName) {
        if (callback) return callback(null, bodyHtml);
        return res.send(bodyHtml);
      }
      const layoutFile = path.join(app.get('views'), layoutName + '.ejs');
      ejs.renderFile(layoutFile, { ...merged, content: bodyHtml }, (err2, fullHtml) => {
        if (err2) {
          if (callback) return callback(err2);
          return next(err2);
        }
        if (callback) return callback(null, fullHtml);
        return res.send(fullHtml);
      });
    });
  };
  next();
});

app.use(async (_req, _res, next) => {
  try {
    await db.init();
    next();
  } catch (err) {
    next(err);
  }
});

app.use('/', routes);

// 404 Handler
app.use(async (req, res, next) => {
  try {
    const [siteSettings, navCategories, ads] = await Promise.all([
      SiteSetting.allMap(),
      Category.navCategories(),
      AdService.renderAllMap(),
    ]);
    res.status(404).render('errors/404', {
      siteSettings,
      navCategories,
      ads,
      req,
      pageTitle: 'Page Not Found — WorldPulse News',
      robotsContent: 'noindex, follow',
    });
  } catch (err) {
    next(err);
  }
});

// Error Handler
app.use((err, req, res, _next) => {
  console.error('WorldPulse Error:', err);
  res.status(500).send(
    process.env.NODE_ENV === 'production'
      ? 'An unexpected editorial server error occurred. Please try again shortly.'
      : `<pre>${helpers.e(err.stack || err.message)}</pre>`
  );
});

module.exports = app;
