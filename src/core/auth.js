'use strict';

const bcrypt = require('bcryptjs');
const db = require('./db');
const rateLimiter = require('./rateLimiter');
const { clientIp } = require('./helpers');
const memStore = require('./memoryStore');

async function getCurrentUser(req) {
  if (req._authUser !== undefined) return req._authUser;
  const uid = req.session?.userId;
  if (!uid) {
    req._authUser = null;
    return null;
  }

  if (db.isMemoryMode()) {
    const u = memStore.getUserById(Number(uid));
    req._authUser = u;
    return u;
  }

  const user = await db.fetch(
    `SELECT u.*, r.name AS role_name, r.slug AS role_slug
     FROM users u
     INNER JOIN roles r ON r.id = u.role_id
     WHERE u.id = ? AND u.is_active = 1
     LIMIT 1`,
    [Number(uid)]
  );

  if (!user) {
    req.session.userId = null;
    req._authUser = null;
    return null;
  }

  req._authUser = user;
  return user;
}

async function attemptLogin(req, email, password) {
  const ip = clientIp(req);
  const cleanEmail = String(email || '').toLowerCase().trim();

  if (await rateLimiter.tooManyLoginAttempts(cleanEmail, ip, 5, 15)) {
    return {
      ok: false,
      message: 'Too many login attempts. Please wait 15 minutes before trying again.',
    };
  }

  let user = null;
  if (db.isMemoryMode()) {
    user = memStore.getUserByEmail(cleanEmail);
  } else {
    user = await db.fetch(
      `SELECT u.*, r.slug AS role_slug, r.name AS role_name
       FROM users u
       INNER JOIN roles r ON r.id = u.role_id
       WHERE LOWER(u.email) = ? AND u.is_active = 1
       LIMIT 1`,
      [cleanEmail]
    );
  }

  // PHP's $2y$ bcrypt prefix is identical to $2a$ for bcryptjs
  const normalizedHash = user?.password_hash ? String(user.password_hash).replace(/^\$2y\$/, '$2a$') : '';
  const match = user && normalizedHash ? await bcrypt.compare(String(password || ''), normalizedHash) : false;

  if (!match) {
    await rateLimiter.recordLoginAttempt(cleanEmail, ip);
    return { ok: false, message: 'Invalid email address or password.' };
  }

  await rateLimiter.clearLoginAttempts(cleanEmail, ip);
  req.session.userId = Number(user.id);
  req._authUser = user;

  if (!db.isMemoryMode()) {
    await db.execute('UPDATE users SET last_login_at = NOW() WHERE id = ?', [Number(user.id)]);
    try {
      await db.insert(
        'INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, ip_address) VALUES (?, ?, ?, ?, ?, ?)',
        [Number(user.id), 'user.login', 'user', Number(user.id), 'Signed in to editorial dashboard', ip]
      );
    } catch (_) {}
  }

  return { ok: true, user };
}

function attachUserMiddleware(req, res, next) {
  getCurrentUser(req)
    .then((user) => {
      res.locals.currentUser = user;
      res.locals.isLoggedIn = Boolean(user);
      res.locals.hasRole = (roles) => {
        if (!user) return false;
        const allowed = Array.isArray(roles) ? roles : [roles];
        return allowed.includes(user.role_slug);
      };
      next();
    })
    .catch(next);
}

function requireAuth(req, res, next) {
  if (!req._authUser) {
    req.session.flash('error', 'Please sign in to access the editorial desk.');
    return res.redirect('/admin/login');
  }
  return next();
}

function requireRole(roles) {
  const allowed = Array.isArray(roles) ? roles : [roles];
  return (req, res, next) => {
    if (!req._authUser) {
      return res.redirect('/admin/login');
    }
    if (!allowed.includes(req._authUser.role_slug)) {
      return res.status(403).render('errors/403', { pageTitle: '403 Forbidden — WorldPulse News' });
    }
    return next();
  };
}

module.exports = {
  getCurrentUser,
  attemptLogin,
  attachUserMiddleware,
  requireAuth,
  requireRole,
};
