-- WorldPulse News Relational Schema for PostgreSQL (Vercel Postgres / Neon / Supabase)

CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  slug VARCHAR(50) NOT NULL UNIQUE,
  description VARCHAR(255),
  permissions JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  role_id INT NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  name VARCHAR(120) NOT NULL,
  slug VARCHAR(140) NOT NULL UNIQUE,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  title VARCHAR(120),
  bio TEXT,
  avatar VARCHAR(255),
  twitter_handle VARCHAR(100),
  is_active SMALLINT NOT NULL DEFAULT 1,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  slug VARCHAR(120) NOT NULL UNIQUE,
  description TEXT,
  accent_color VARCHAR(20) DEFAULT '#c8102e',
  sort_order INT NOT NULL DEFAULT 0,
  is_nav_visible SMALLINT NOT NULL DEFAULT 1,
  is_active SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subcategories (
  id SERIAL PRIMARY KEY,
  category_id INT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  slug VARCHAR(120) NOT NULL,
  description VARCHAR(255),
  sort_order INT NOT NULL DEFAULT 0,
  is_active SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (category_id, slug)
);

CREATE TABLE IF NOT EXISTS news_sources (
  id SERIAL PRIMARY KEY,
  provider_key VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  base_url VARCHAR(255) NOT NULL,
  is_enabled SMALLINT NOT NULL DEFAULT 1,
  rate_limit_per_day INT NOT NULL DEFAULT 100,
  requests_today INT NOT NULL DEFAULT 0,
  rate_limit_reset_at TIMESTAMPTZ,
  last_fetched_at TIMESTAMPTZ,
  last_status VARCHAR(40) DEFAULT 'idle',
  last_error TEXT,
  config_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS api_discovered_stories (
  id BIGSERIAL PRIMARY KEY,
  news_source_id INT NOT NULL REFERENCES news_sources(id) ON DELETE CASCADE,
  external_id VARCHAR(255),
  url VARCHAR(750) NOT NULL,
  url_hash CHAR(64) NOT NULL UNIQUE,
  title VARCHAR(300) NOT NULL,
  title_hash CHAR(64) NOT NULL,
  description TEXT,
  source_publisher VARCHAR(150),
  source_author VARCHAR(150),
  image_url VARCHAR(750),
  category_hint VARCHAR(80),
  language VARCHAR(16) DEFAULT 'en',
  published_at TIMESTAMPTZ,
  raw_payload JSONB,
  review_status VARCHAR(20) NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS articles (
  id BIGSERIAL PRIMARY KEY,
  author_id INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  category_id INT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  subcategory_id INT REFERENCES subcategories(id) ON DELETE SET NULL,
  source_story_id BIGINT REFERENCES api_discovered_stories(id) ON DELETE SET NULL,
  title VARCHAR(260) NOT NULL,
  slug VARCHAR(280) NOT NULL UNIQUE,
  subtitle VARCHAR(360),
  summary TEXT NOT NULL,
  content TEXT NOT NULL,
  featured_image VARCHAR(500),
  image_caption VARCHAR(300),
  image_attribution VARCHAR(200),
  source_name VARCHAR(150),
  source_url VARCHAR(750),
  status VARCHAR(25) NOT NULL DEFAULT 'draft',
  is_featured SMALLINT NOT NULL DEFAULT 0,
  is_breaking SMALLINT NOT NULL DEFAULT 0,
  is_developing SMALLINT NOT NULL DEFAULT 0,
  is_ai_assisted SMALLINT NOT NULL DEFAULT 0,
  is_demo SMALLINT NOT NULL DEFAULT 0,
  reading_time_minutes INT NOT NULL DEFAULT 3,
  view_count BIGINT NOT NULL DEFAULT 0,
  meta_title VARCHAR(180),
  meta_description VARCHAR(320),
  canonical_url VARCHAR(500),
  published_at TIMESTAMPTZ,
  scheduled_at TIMESTAMPTZ,
  reviewed_by INT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_articles_status_pub ON articles(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_cat ON articles(category_id, status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_views ON articles(view_count DESC, status);

CREATE TABLE IF NOT EXISTS article_categories (
  article_id BIGINT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  category_id INT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  subcategory_id INT REFERENCES subcategories(id) ON DELETE SET NULL,
  PRIMARY KEY (article_id, category_id)
);

CREATE TABLE IF NOT EXISTS article_images (
  id BIGSERIAL PRIMARY KEY,
  article_id BIGINT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  file_path VARCHAR(500) NOT NULL,
  caption VARCHAR(300),
  attribution VARCHAR(200),
  alt_text VARCHAR(255),
  is_primary SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tags (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  slug VARCHAR(100) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS article_tags (
  article_id BIGINT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  tag_id INT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (article_id, tag_id)
);

CREATE TABLE IF NOT EXISTS comments (
  id BIGSERIAL PRIMARY KEY,
  article_id BIGINT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  author_name VARCHAR(120) NOT NULL,
  author_email VARCHAR(190) NOT NULL,
  body TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  ip_hash CHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS newsletters (
  id BIGSERIAL PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  name VARCHAR(120),
  edition VARCHAR(50) NOT NULL DEFAULT 'global',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  token VARCHAR(64) NOT NULL,
  subscribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS advertisements (
  id SERIAL PRIMARY KEY,
  slot_key VARCHAR(60) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  placement_description VARCHAR(255),
  ad_type VARCHAR(25) NOT NULL DEFAULT 'house_promo',
  ad_code TEXT,
  min_height_desktop INT NOT NULL DEFAULT 90,
  min_height_mobile INT NOT NULL DEFAULT 100,
  show_desktop SMALLINT NOT NULL DEFAULT 1,
  show_mobile SMALLINT NOT NULL DEFAULT 1,
  is_enabled SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS page_views (
  id BIGSERIAL PRIMARY KEY,
  article_id BIGINT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  visitor_hash CHAR(64) NOT NULL,
  referrer VARCHAR(255),
  viewed_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS site_settings (
  id SERIAL PRIMARY KEY,
  setting_key VARCHAR(100) NOT NULL UNIQUE,
  setting_value TEXT,
  setting_group VARCHAR(50) NOT NULL DEFAULT 'general',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60),
  entity_id BIGINT,
  details TEXT,
  ip_address VARCHAR(45),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGSERIAL PRIMARY KEY,
  identifier VARCHAR(190) NOT NULL,
  ip_address VARCHAR(45) NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
