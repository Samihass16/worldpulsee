'use strict';

const dns = require('dns');
const net = require('net');
try {
  dns.setDefaultResultOrder('ipv4first');
  if (typeof net.setDefaultAutoSelectFamily === 'function') {
    net.setDefaultAutoSelectFamily(false);
  }
} catch (_) {}

require('dotenv').config();

function envBool(val, def = false) {
  if (val === undefined || val === null || val === '') return def;
  return String(val).toLowerCase() === 'true' || val === '1';
}

module.exports = {
  app: {
    name: process.env.APP_NAME || 'WorldPulse News',
    tagline: process.env.APP_TAGLINE || 'The World, In Focus.',
    env: process.env.NODE_ENV || process.env.APP_ENV || 'development',
    debug: envBool(process.env.APP_DEBUG, true),
    url: (process.env.CANONICAL_URL || process.env.APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://worldpulsenews.pro.et')).replace(/\/+$/, ''),
    port: parseInt(process.env.PORT || '8080', 10),
    key: process.env.APP_KEY || 'wpn_9f8e7d6c5b4a3210fedcba9876543210',
    sessionLifetimeSec: parseInt(process.env.SESSION_LIFETIME || '7200', 10),
    cronSecret: process.env.CRON_SECRET || '',
  },
  db: {
    postgresUrl: process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL || (String(process.env.DATABASE_URL || '').startsWith('postgres') ? process.env.DATABASE_URL : ''),
    mysqlUrl: process.env.MYSQL_URL || (String(process.env.DATABASE_URL || '').startsWith('mysql') ? process.env.DATABASE_URL : ''),
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    database: process.env.DB_DATABASE || 'worldpulse_news',
    username: process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '',
  },
  newsApis: {
    gnewsKey: process.env.GNEWS_API_KEY || '',
    newsapiKey: process.env.NEWSAPI_KEY || '',
    freenewsKey: process.env.FREENEWSAPI_KEY || '',
    gdeltEnabled: envBool(process.env.GDELT_ENABLED, false),
  },
  ai: {
    provider: (process.env.AI_PROVIDER || 'openai').toLowerCase(),
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL || 'gpt-4o-mini',
  },
  cache: {
    enabled: envBool(process.env.CACHE_ENABLED, true),
    ttlSec: parseInt(process.env.CACHE_TTL || '300', 10),
  },
  adsensePublisherId: process.env.ADSENSE_PUBLISHER_ID || '',
  isVercel: Boolean(process.env.VERCEL),
};
