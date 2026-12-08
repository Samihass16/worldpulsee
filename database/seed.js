'use strict';

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const config = require('../src/config');
const db = require('../src/core/db');
const { slugify } = require('../src/core/helpers');

async function seedDatabase() {
  await db.init();
  if (db.isMemoryMode()) {
    console.log('Memory mode active; skipping SQL seed.');
    return;
  }

  const roles = [
    ['Administrator', 'admin', 'Full platform, user, ad, API, and editorial control.', JSON.stringify(['*'])],
    ['Editor', 'editor', 'Review, approve, publish, feature, and mark breaking news.', JSON.stringify(['articles.*', 'categories.*', 'comments.*', 'news_api.*'])],
    ['Author', 'author', 'Create drafts and submit articles for editorial review.', JSON.stringify(['articles.create', 'articles.edit_own'])],
  ];
  for (const r of roles) {
    await db.execute('INSERT IGNORE INTO roles (name, slug, description, permissions) VALUES (?, ?, ?, ?)', r);
  }

  const roleRows = await db.fetchAll('SELECT id, slug FROM roles');
  const roleMap = {};
  for (const r of roleRows) roleMap[r.slug] = Number(r.id);

  const users = [
    ['admin', 'Eleanor Vance', 'eleanor-vance', 'admin@worldpulsenews.com', 'WorldPulse#Admin2026', 'Editor-in-Chief', 'Leads international editorial strategy across WorldPulse News bureaus.'],
    ['editor', 'Marcus Sterling', 'marcus-sterling', 'editor@worldpulsenews.com', 'WorldPulse#Editor2026', 'Managing Desk Editor', 'Oversees breaking news verification and geopolitical analysis.'],
    ['author', 'Clara Chen', 'clara-chen', 'clara.chen@worldpulsenews.com', 'WorldPulse#Author2026', 'Senior Technology & AI Correspondent', 'Covers AI infrastructure, semiconductors, and cybersecurity policy.'],
    ['author', "Liam O'Connor", 'liam-oconnor', 'liam.oconnor@worldpulsenews.com', 'WorldPulse#Author2026', 'Chief Sports Correspondent', 'Reports on European football, Formula 1, Grand Slam tennis, and international athletics.'],
    ['author', 'Amara Okafor', 'amara-okafor', 'amara.okafor@worldpulsenews.com', 'WorldPulse#Author2026', 'Global Markets & Climate Reporter', 'Tracks central bank policy, trade corridors, energy transition, and scientific research.'],
  ];
  for (const [role, name, slug, email, pwd, title, bio] of users) {
    const exists = await db.fetch('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (!exists) {
      const hash = await bcrypt.hash(pwd, 10);
      await db.insert(
        'INSERT INTO users (role_id, name, slug, email, password_hash, title, bio, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
        [roleMap[role], name, slug, email, hash, title, bio]
      );
    }
  }

  const categories = [
    { name: 'International', slug: 'international', description: 'Global diplomacy, multilateral summits, elections, and international relations.', accent: '#124076', sort: 1, subs: ['World Politics', 'Global Events', 'Diplomacy', 'International Relations'] },
    { name: 'Sports', slug: 'sports', description: 'Live competition analysis, championship coverage, and athlete profiles worldwide.', accent: '#047857', sort: 2, subs: ['Football', 'Basketball', 'Tennis', 'Cricket', 'Formula 1', 'Other Sports'] },
    { name: 'Technology', slug: 'technology', description: 'Artificial intelligence, enterprise software, cybersecurity, startups, and hardware.', accent: '#4338ca', sort: 3, subs: ['Artificial Intelligence', 'Smartphones', 'Software', 'Cybersecurity', 'Startups', 'Innovation'] },
    { name: 'General', slug: 'general', description: 'Global business, macroeconomic trends, science, education, health, and modern society.', accent: '#0f766e', sort: 4, subs: ['Business', 'Economy', 'Science', 'Education', 'Health', 'Lifestyle'] },
    { name: 'Breaking News', slug: 'breaking-news', description: 'Urgent developing dispatches verified and flagged by the WorldPulse News editorial desk.', accent: '#c8102e', sort: 5, subs: [] },
  ];

  for (const c of categories) {
    let row = await db.fetch('SELECT id FROM categories WHERE slug = ? LIMIT 1', [c.slug]);
    let catId = row ? Number(row.id) : 0;
    if (!catId) {
      catId = await db.insert(
        'INSERT INTO categories (name, slug, description, accent_color, sort_order, is_nav_visible, is_active) VALUES (?, ?, ?, ?, ?, 1, 1)',
        [c.name, c.slug, c.description, c.accent, c.sort]
      );
    }
    for (let i = 0; i < c.subs.length; i++) {
      const sName = c.subs[i];
      await db.execute(
        'INSERT IGNORE INTO subcategories (category_id, name, slug, sort_order, is_active) VALUES (?, ?, ?, ?, 1)',
        [catId, sName, slugify(sName), i + 1]
      );
    }
  }

  const sources = [
    ['global_wire', 'Global Wire Live APIs (Keyless)', 'https://feeds.bbci.co.uk', 1, 1000, 'ready'],
    ['freenewsapi', 'FreeNewsAPI.io (5,000/day)', 'https://api.freenewsapi.io/v1', 1, 5000, 'ready'],
    ['gnews', 'GNews API', 'https://gnews.io/api/v4/', 1, 100, 'ready'],
    ['newsapi', 'NewsAPI.org', 'https://newsapi.org/v2/', 1, 100, 'ready'],
    ['gdelt', 'GDELT Project Doc API', 'https://api.gdeltproject.org/api/v2/doc/doc', 0, 500, 'disabled'],
  ];
  for (const s of sources) {
    await db.execute(
      'INSERT IGNORE INTO news_sources (provider_key, name, base_url, is_enabled, rate_limit_per_day, last_status) VALUES (?, ?, ?, ?, ?, ?)',
      s
    );
  }

  const adsterra728x90 = "<script>atOptions={'key':'4a7225508d66618cefbac2967009dcbf','format':'iframe','height':90,'width':728,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/4a7225508d66618cefbac2967009dcbf\"></script>";
  const adsterra300x250 = "<script>atOptions={'key':'8dbbb6309b2d6c0ab1f7dfb8f831afd6','format':'iframe','height':250,'width':300,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/8dbbb6309b2d6c0ab1f7dfb8f831afd6\"></script>";
  const adsterra320x50 = "<script>atOptions={'key':'bd0d517107edabec435c532b5ee4f8fc','format':'iframe','height':50,'width':320,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/bd0d517107edabec435c532b5ee4f8fc\"></script>";
  const adsterra160x600 = "<script>atOptions={'key':'5de417d7295f2cec743c03dae1eed48d','format':'iframe','height':600,'width':160,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/5de417d7295f2cec743c03dae1eed48d\"></script>";
  const adsterra160x300 = "<script>atOptions={'key':'8deb55e6bdf5f7e3eb7168a6d94054ae','format':'iframe','height':300,'width':160,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/8deb55e6bdf5f7e3eb7168a6d94054ae\"></script>";
  const adsterraNative = '<script async fetchpriority="high" data-cfasync="false" src="https://bauval.org/21/e5cd8f2144f98a50f0c948c5150698a6"></script><div id="container-e5cd8f2144f98a50f0c948c5150698a6"></div>';
  const adsterraDirect = '<div class="wpn-house-ad"><span class="wpn-house-ad-badge">SPONSORED</span><span class="wpn-house-ad-copy">Featured Partner Offer</span><a href="https://araplhn.org/4/5b4999f915b93d3256111a6d12a5c67d" target="_blank" rel="sponsored noopener noreferrer" class="wpn-house-ad-cta">Learn More</a></div>';

  const ads = [
    ['homepage_top', 'Homepage Top Leaderboard', 'Desktop 728x90 leaderboard below the breaking news bar.', 'custom_html', adsterra728x90, 95, 60, 1, 0, 1],
    ['homepage_sidebar', 'Homepage Sidebar 300x250', '300x250 vertical unit placed beneath Trending Stories.', 'custom_html', adsterra300x250, 260, 260, 1, 1, 1],
    ['category_top', 'Category Header Leaderboard', 'Desktop 728x90 leaderboard below category header.', 'custom_html', adsterra728x90, 95, 60, 1, 0, 1],
    ['article_top', 'Article Below-Headline Mobile Banner', 'Mobile 320x50 banner between byline and lead media.', 'custom_html', adsterra320x50, 60, 60, 0, 1, 1],
    ['article_middle', 'Article Mid-Body Native Banner', 'Native Banner placed cleanly between article paragraphs.', 'custom_html', adsterraNative, 120, 120, 1, 1, 1],
    ['article_bottom', 'Article End-of-Story Leaderboard', 'Desktop 728x90 banner below author biography.', 'custom_html', adsterra728x90, 95, 60, 1, 0, 1],
    ['footer_banner', 'Global Footer Banner', 'Sitewide Direct Link partner unit above the footer.', 'custom_html', adsterraDirect, 90, 100, 1, 1, 1],
    ['article_sidebar', 'Article Sidebar 160x600 Skyscraper', 'Desktop 160x600 skyscraper alongside article body.', 'custom_html', adsterra160x600, 610, 100, 1, 0, 1],
    ['category_sidebar', 'Category Sidebar 160x300 Skyscraper', 'Desktop 160x300 skyscraper on category pages.', 'custom_html', adsterra160x300, 310, 100, 1, 0, 1],
  ];
  for (const a of ads) {
    await db.execute(
      'INSERT IGNORE INTO advertisements (slot_key, name, placement_description, ad_type, ad_code, min_height_desktop, min_height_mobile, show_desktop, show_mobile, is_enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      a
    );
  }

  const settings = {
    site_name: 'WorldPulse News',
    site_tagline: 'The World. In Focus.',
    site_description: 'An international digital newspaper delivering verified reporting across global affairs, sports, technology, business, and science.',
    default_theme: 'light',
    auto_publish_api_news: '1',
    adsense_publisher_id: '',
    social_x: 'https://x.com',
    social_facebook: 'https://facebook.com',
    social_linkedin: 'https://linkedin.com',
    social_youtube: 'https://youtube.com',
  };
  for (const [k, v] of Object.entries(settings)) {
    await db.execute('INSERT IGNORE INTO site_settings (setting_key, setting_value, setting_group) VALUES (?, ?, ?)', [k, v, 'general']);
  }
}

if (require.main === module) {
  (async () => {
    try {
      if (!config.db.postgresUrl && !config.db.mysqlUrl) {
        // Ensure MySQL schema exists first when running locally
        const conn = await mysql.createConnection({
          host: config.db.host,
          port: config.db.port,
          user: config.db.username,
          password: config.db.password,
          multipleStatements: true,
        });
        const sql = fs.readFileSync(path.join(__dirname, 'migrations/schema.sql'), 'utf8');
        await conn.query(sql);
        await conn.end();
      }
      await seedDatabase();
      console.log('WorldPulse News Node.js seeding complete!');
      process.exit(0);
    } catch (err) {
      console.error('Seed error:', err);
      process.exit(1);
    }
  })();
}

module.exports = { seedDatabase };
