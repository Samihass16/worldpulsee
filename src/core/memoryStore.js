'use strict';

const bcrypt = require('bcryptjs');

const adminHash = bcrypt.hashSync('WorldPulse#Admin2026', 10);

const state = {
  roles: [
    { id: 1, name: 'Administrator', slug: 'admin', description: 'Full platform control' },
    { id: 2, name: 'Editor', slug: 'editor', description: 'Review and publish articles' },
    { id: 3, name: 'Author', slug: 'author', description: 'Create drafts' },
  ],
  users: [
    {
      id: 1,
      role_id: 1,
      role_name: 'Administrator',
      role_slug: 'admin',
      name: 'Eleanor Vance',
      slug: 'eleanor-vance',
      email: 'admin@worldpulsenews.com',
      password_hash: adminHash,
      title: 'Editor-in-Chief',
      bio: 'Leads international editorial strategy across WorldPulse News.',
      is_active: 1,
    },
  ],
  categories: [
    { id: 1, name: 'International', slug: 'international', description: 'Global diplomacy, multilateral summits, and international relations.', accent_color: '#124076', sort_order: 1, is_nav_visible: 1, is_active: 1 },
    { id: 2, name: 'Sports', slug: 'sports', description: 'Championship coverage across football, basketball, tennis, cricket, and Formula 1.', accent_color: '#047857', sort_order: 2, is_nav_visible: 1, is_active: 1 },
    { id: 3, name: 'Technology', slug: 'technology', description: 'Artificial intelligence, software, cybersecurity, startups, and innovation.', accent_color: '#4338ca', sort_order: 3, is_nav_visible: 1, is_active: 1 },
    { id: 4, name: 'General', slug: 'general', description: 'Business, economy, science, education, health, and society.', accent_color: '#0f766e', sort_order: 4, is_nav_visible: 1, is_active: 1 },
    { id: 5, name: 'Breaking News', slug: 'breaking-news', description: 'Urgent developing dispatches verified by the WorldPulse News desk.', accent_color: '#c8102e', sort_order: 5, is_nav_visible: 1, is_active: 1 },
  ],
  subcategories: [
    { id: 1, category_id: 1, name: 'World Politics', slug: 'world-politics', sort_order: 1, is_active: 1 },
    { id: 2, category_id: 1, name: 'Global Events', slug: 'global-events', sort_order: 2, is_active: 1 },
    { id: 3, category_id: 1, name: 'Diplomacy', slug: 'diplomacy', sort_order: 3, is_active: 1 },
    { id: 4, category_id: 1, name: 'International Relations', slug: 'international-relations', sort_order: 4, is_active: 1 },
    { id: 5, category_id: 2, name: 'Football', slug: 'football', sort_order: 1, is_active: 1 },
    { id: 6, category_id: 2, name: 'Basketball', slug: 'basketball', sort_order: 2, is_active: 1 },
    { id: 7, category_id: 2, name: 'Tennis', slug: 'tennis', sort_order: 3, is_active: 1 },
    { id: 8, category_id: 2, name: 'Cricket', slug: 'cricket', sort_order: 4, is_active: 1 },
    { id: 9, category_id: 2, name: 'Formula 1', slug: 'formula-1', sort_order: 5, is_active: 1 },
    { id: 10, category_id: 2, name: 'Other Sports', slug: 'other-sports', sort_order: 6, is_active: 1 },
    { id: 11, category_id: 3, name: 'Artificial Intelligence', slug: 'artificial-intelligence', sort_order: 1, is_active: 1 },
    { id: 12, category_id: 3, name: 'Smartphones', slug: 'smartphones', sort_order: 2, is_active: 1 },
    { id: 13, category_id: 3, name: 'Software', slug: 'software', sort_order: 3, is_active: 1 },
    { id: 14, category_id: 3, name: 'Cybersecurity', slug: 'cybersecurity', sort_order: 4, is_active: 1 },
    { id: 15, category_id: 3, name: 'Startups', slug: 'startups', sort_order: 5, is_active: 1 },
    { id: 16, category_id: 3, name: 'Innovation', slug: 'innovation', sort_order: 6, is_active: 1 },
    { id: 17, category_id: 4, name: 'Business', slug: 'business', sort_order: 1, is_active: 1 },
    { id: 18, category_id: 4, name: 'Economy', slug: 'economy', sort_order: 2, is_active: 1 },
    { id: 19, category_id: 4, name: 'Science', slug: 'science', sort_order: 3, is_active: 1 },
    { id: 20, category_id: 4, name: 'Education', slug: 'education', sort_order: 4, is_active: 1 },
    { id: 21, category_id: 4, name: 'Health', slug: 'health', sort_order: 5, is_active: 1 },
    { id: 22, category_id: 4, name: 'Lifestyle', slug: 'lifestyle', sort_order: 6, is_active: 1 },
  ],
  newsSources: [
    { id: 1, provider_key: 'global_wire', name: 'Global Wire Live APIs (Keyless)', base_url: 'https://feeds.bbci.co.uk', is_enabled: 1, rate_limit_per_day: 1000, requests_today: 0, last_status: 'ready', last_error: null },
    { id: 2, provider_key: 'freenewsapi', name: 'FreeNewsAPI.io (5,000/day)', base_url: 'https://api.freenewsapi.io/v1', is_enabled: 1, rate_limit_per_day: 5000, requests_today: 0, last_status: 'ready', last_error: null },
    { id: 3, provider_key: 'gnews', name: 'GNews API', base_url: 'https://gnews.io/api/v4/', is_enabled: 1, rate_limit_per_day: 100, requests_today: 0, last_status: 'ready', last_error: null },
    { id: 4, provider_key: 'newsapi', name: 'NewsAPI.org', base_url: 'https://newsapi.org/v2/', is_enabled: 1, rate_limit_per_day: 100, requests_today: 0, last_status: 'ready', last_error: null },
    { id: 5, provider_key: 'gdelt', name: 'GDELT Project Doc API', base_url: 'https://api.gdeltproject.org/api/v2/doc/doc', is_enabled: 0, rate_limit_per_day: 500, requests_today: 0, last_status: 'disabled', last_error: null },
  ],
  advertisements: [
    { id: 1, slot_key: 'homepage_top', name: 'Homepage Top Leaderboard', placement_description: 'Full-width banner below breaking news.', ad_type: 'adsense', ad_code: '', min_height_desktop: 90, min_height_mobile: 100, show_desktop: 1, show_mobile: 1, is_enabled: 1 },
    { id: 2, slot_key: 'homepage_sidebar', name: 'Homepage & Category Sidebar', placement_description: 'Vertical sidebar unit.', ad_type: 'custom_html', ad_code: '<script async fetchpriority="high" data-cfasync="false" src="https://bauval.org/21/e5cd8f2144f98a50f0c948c5150698a6"></script><div id="container-e5cd8f2144f98a50f0c948c5150698a6"></div>', min_height_desktop: 250, min_height_mobile: 220, show_desktop: 1, show_mobile: 1, is_enabled: 1 },
    { id: 3, slot_key: 'category_top', name: 'Category Header Banner', placement_description: 'Banner below category header.', ad_type: 'adsense', ad_code: '', min_height_desktop: 90, min_height_mobile: 100, show_desktop: 1, show_mobile: 1, is_enabled: 1 },
    { id: 4, slot_key: 'article_top', name: 'Article Below-Headline Slot', placement_description: 'Between byline and lead media.', ad_type: 'adsense', ad_code: '', min_height_desktop: 90, min_height_mobile: 100, show_desktop: 1, show_mobile: 1, is_enabled: 1 },
    { id: 5, slot_key: 'article_middle', name: 'Article Mid-Body Placement', placement_description: 'Between article sections.', ad_type: 'custom_html', ad_code: '<script async fetchpriority="high" data-cfasync="false" src="https://bauval.org/21/e5cd8f2144f98a50f0c948c5150698a6"></script><div id="container-e5cd8f2144f98a50f0c948c5150698a6"></div>', min_height_desktop: 120, min_height_mobile: 120, show_desktop: 1, show_mobile: 1, is_enabled: 1 },
    { id: 6, slot_key: 'article_bottom', name: 'Article End-of-Story Unit', placement_description: 'Below author bio.', ad_type: 'adsense', ad_code: '', min_height_desktop: 90, min_height_mobile: 100, show_desktop: 1, show_mobile: 1, is_enabled: 1 },
    { id: 7, slot_key: 'footer_banner', name: 'Global Footer Banner', placement_description: 'Sitewide footer banner.', ad_type: 'custom_html', ad_code: '<div class="wpn-house-ad"><span class="wpn-house-ad-badge">SPONSORED</span><span class="wpn-house-ad-copy">Featured Partner Offer</span><a href="https://araplhn.org/4/5b4999f915b93d3256111a6d12a5c67d" target="_blank" rel="sponsored noopener noreferrer" class="wpn-house-ad-cta">Learn More</a></div>', min_height_desktop: 90, min_height_mobile: 100, show_desktop: 1, show_mobile: 1, is_enabled: 1 },
  ],
  settings: {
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
  },
  articles: [],
  discoveredStories: [],
  comments: [],
  newsletters: [],
  activityLogs: [],
  nextIds: { article: 1, story: 1, comment: 1, newsletter: 1, log: 1, cat: 6, sub: 23, user: 2 },
};

module.exports = {
  state,
  getUserById: (id) => state.users.find((u) => u.id === id && u.is_active) || null,
  getUserByEmail: (email) => state.users.find((u) => u.email.toLowerCase() === email && u.is_active) || null,
};
