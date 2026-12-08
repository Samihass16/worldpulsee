'use strict';

const crypto = require('crypto');
const config = require('../config');

const COOKIE_NAME = 'wpn_sess';

function signPayload(dataObj) {
  const json = Buffer.from(JSON.stringify(dataObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', config.app.key).update(json).digest('base64url');
  return `${json}.${sig}`;
}

function verifyPayload(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [json, sig] = token.split('.');
  if (!json || !sig) return null;
  const expected = crypto.createHmac('sha256', config.app.key).update(json).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(json, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function sessionMiddleware(req, res, next) {
  const rawCookie = req.cookies?.[COOKIE_NAME];
  let sess = verifyPayload(rawCookie) || {
    csrf: crypto.randomBytes(24).toString('hex'),
    uid: null,
    flash: {},
    exp: Date.now() + config.app.sessionLifetimeSec * 1000,
  };
  if (!sess.csrf) sess.csrf = crypto.randomBytes(24).toString('hex');
  if (!sess.flash) sess.flash = {};

  // Snapshot incoming flash for current request, clear outgoing flash
  const incomingFlash = { ...sess.flash };
  sess.flash = {};
  let dirty = Object.keys(incomingFlash).length > 0;

  req.session = {
    get userId() {
      return sess.uid || null;
    },
    set userId(val) {
      sess.uid = val;
      dirty = true;
    },
    get csrfToken() {
      return sess.csrf;
    },
    flash(key, val) {
      sess.flash[key] = String(val);
      dirty = true;
    },
    flashOld(input) {
      for (const [k, v] of Object.entries(input || {})) {
        if (typeof v === 'string' || typeof v === 'number') {
          sess.flash['_old_' + k] = String(v);
        }
      }
      dirty = true;
    },
    getFlash(key, def = null) {
      if (Object.prototype.hasOwnProperty.call(incomingFlash, key)) {
        const val = incomingFlash[key];
        delete incomingFlash[key];
        return val;
      }
      return def;
    },
    destroy() {
      sess = {
        csrf: crypto.randomBytes(24).toString('hex'),
        uid: null,
        flash: {},
        exp: Date.now() + config.app.sessionLifetimeSec * 1000,
      };
      dirty = true;
    },
  };

  function commitCookie() {
    if (!dirty && rawCookie) return;
    sess.exp = Date.now() + config.app.sessionLifetimeSec * 1000;
    const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
    res.cookie(COOKIE_NAME, signPayload(sess), {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      path: '/',
      maxAge: config.app.sessionLifetimeSec * 1000,
    });
  }

  const origEnd = res.end.bind(res);
  res.end = function (...args) {
    if (!res.headersSent) {
      commitCookie();
    }
    return origEnd(...args);
  };

  next();
}

function verifyCsrf(req, res, next) {
  const submitted = req.body?._csrf_token || req.headers['x-csrf-token'] || '';
  const stored = req.session?.csrfToken || '';
  if (!submitted || !stored) {
    return res.status(419).send('Security token mismatch. Please refresh and try again.');
  }
  const a = Buffer.from(String(submitted));
  const b = Buffer.from(String(stored));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(419).send('Security token mismatch. Please refresh and try again.');
  }
  return next();
}

module.exports = { sessionMiddleware, verifyCsrf };
