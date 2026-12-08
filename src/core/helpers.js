'use strict';

const crypto = require('crypto');

function e(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugify(text) {
  const s = String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'story-' + crypto.randomBytes(4).toString('hex');
}

function parseDateSafe(dateVal) {
  if (!dateVal) return null;
  if (dateVal instanceof Date) return Number.isNaN(dateVal.getTime()) ? null : dateVal;
  let str = String(dateVal).trim();
  // MySQL DATETIME strings ('YYYY-MM-DD HH:MM:SS') are stored in UTC
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(str)) {
    str = str.replace(' ', 'T') + 'Z';
  }
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDate(dateVal, includeTime = true) {
  const d = parseDateSafe(dateVal);
  if (!d) return String(dateVal || '');
  const opts = { month: 'short', day: 'numeric', year: 'numeric' };
  if (includeTime) {
    opts.hour = 'numeric';
    opts.minute = '2-digit';
  }
  return d.toLocaleString('en-US', opts);
}

function formatFullDate(dateVal) {
  const d = parseDateSafe(dateVal);
  if (!d) return String(dateVal || '');
  return d.toLocaleString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function timeAgo(dateVal) {
  const d = parseDateSafe(dateVal);
  if (!d) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return Math.floor(diffSec / 60) + 'm ago';
  if (diffSec < 86400) return Math.floor(diffSec / 3600) + 'h ago';
  if (diffSec < 604800) return Math.floor(diffSec / 86400) + 'd ago';
  return formatDate(d, false);
}

function decodeHtmlEntities(str) {
  let s = String(str || '');
  const named = {
    '&nbsp;': ' ',
    '&quot;': '"',
    '&apos;': "'",
    '&#39;': "'",
    '&lsquo;': '‘',
    '&rsquo;': '’',
    '&ldquo;': '“',
    '&rdquo;': '”',
    '&mdash;': '—',
    '&ndash;': '–',
    '&hellip;': '…',
    '&pound;': '£',
    '&euro;': '€',
    '&lt;': '<',
    '&gt;': '>',
  };
  for (let pass = 0; pass < 2; pass++) {
    s = s.replace(/&amp;/g, '&');
    s = s.replace(/&#(\d+);/g, (_, n) => {
      try { return String.fromCodePoint(Number(n)); } catch (_) { return _; }
    });
    s = s.replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      try { return String.fromCodePoint(parseInt(h, 16)); } catch (_) { return _; }
    });
    s = s.replace(/&(nbsp|quot|apos|#39|lsquo|rsquo|ldquo|rdquo|mdash|ndash|hellip|pound|euro|lt|gt);/gi, (m) => named[m.toLowerCase()] || m);
  }
  return s;
}

function stripTags(html) {
  return String(html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function estimateReadingTime(html) {
  const words = stripTags(html).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 215));
}

function sanitizeArticleHtml(html) {
  let clean = String(html || '');
  clean = clean.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '');
  clean = clean.replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '');
  clean = clean.replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '');
  clean = clean.replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  clean = clean.replace(/(href|src)\s*=\s*["']\s*javascript:[^"']*["']/gi, '$1="#"');
  return clean;
}

function truncateText(text, limit = 140) {
  const plain = stripTags(text);
  if (plain.length <= limit) return plain;
  return plain.slice(0, limit - 1).trimEnd() + '…';
}

function absoluteUrl(req, path = '/') {
  const normalized = path.startsWith('/') ? path : '/' + path;
  if (req && req.get && req.get('host')) {
    const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
    return `${proto}://${req.get('host')}${normalized}`;
  }
  const base = (process.env.APP_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  return base + normalized;
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

function toSqlDateTime(dateVal) {
  const d = dateVal ? new Date(dateVal) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 19).replace('T', ' ');
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

module.exports = {
  e,
  decodeHtmlEntities,
  slugify,
  parseDateSafe,
  formatDate,
  formatFullDate,
  timeAgo,
  stripTags,
  estimateReadingTime,
  sanitizeArticleHtml,
  truncateText,
  absoluteUrl,
  clientIp,
  toSqlDateTime,
};
