'use strict';

const db = require('../core/db');
const memStore = require('../core/memoryStore');
const {
  slugify,
  estimateReadingTime,
  sanitizeArticleHtml,
  truncateText,
  toSqlDateTime,
} = require('../core/helpers');

function enrichMemArticle(a) {
  const cat = memStore.state.categories.find((c) => c.id === a.category_id) || {};
  const sub = memStore.state.subcategories.find((s) => s.id === a.subcategory_id) || {};
  const author = memStore.state.users.find((u) => u.id === a.author_id) || {};
  return {
    ...a,
    category_name: cat.name || 'International',
    category_slug: cat.slug || 'international',
    category_color: cat.accent_color || '#124076',
    subcategory_name: sub.name || null,
    subcategory_slug: sub.slug || null,
    author_name: author.name || 'WorldPulse Staff',
    author_slug: author.slug || 'eleanor-vance',
    author_title: author.title || 'Correspondent',
    author_bio: author.bio || '',
  };
}

function memPublished() {
  return memStore.state.articles
    .filter((a) => a.status === 'published')
    .map(enrichMemArticle)
    .sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')));
}

async function breaking(limit = 8) {
  if (db.isMemoryMode()) {
    return memPublished().filter((a) => a.is_breaking).slice(0, limit);
  }
  return db.fetchAll(
    `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.accent_color AS category_color,
            u.name AS author_name, u.slug AS author_slug
     FROM articles a
     INNER JOIN categories c ON c.id = a.category_id
     INNER JOIN users u ON u.id = a.author_id
     WHERE a.status = 'published' AND a.is_breaking = 1
     ORDER BY a.published_at DESC
     LIMIT ?`,
    [limit]
  );
}

async function featuredHero(limit = 3) {
  if (db.isMemoryMode()) {
    return memPublished().filter((a) => a.is_featured).slice(0, limit);
  }
  return db.fetchAll(
    `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.accent_color AS category_color,
            sc.name AS subcategory_name, sc.slug AS subcategory_slug,
            u.name AS author_name, u.slug AS author_slug
     FROM articles a
     INNER JOIN categories c ON c.id = a.category_id
     LEFT JOIN subcategories sc ON sc.id = a.subcategory_id
     INNER JOIN users u ON u.id = a.author_id
     WHERE a.status = 'published' AND a.is_featured = 1
     ORDER BY a.published_at DESC
     LIMIT ?`,
    [limit]
  );
}

async function latestPublished(limit = 12, excludeIds = []) {
  if (db.isMemoryMode()) {
    const ex = new Set(excludeIds.map(Number));
    return memPublished().filter((a) => !ex.has(Number(a.id))).slice(0, limit);
  }
  let sql = `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.accent_color AS category_color,
                    sc.name AS subcategory_name, sc.slug AS subcategory_slug,
                    u.name AS author_name, u.slug AS author_slug
             FROM articles a
             INNER JOIN categories c ON c.id = a.category_id
             LEFT JOIN subcategories sc ON sc.id = a.subcategory_id
             INNER JOIN users u ON u.id = a.author_id
             WHERE a.status = 'published'`;
  const params = [];
  if (excludeIds.length > 0) {
    sql += ` AND a.id NOT IN (${excludeIds.map(() => '?').join(',')})`;
    params.push(...excludeIds.map(Number));
  }
  sql += ' ORDER BY a.published_at DESC LIMIT ?';
  params.push(limit);
  return db.fetchAll(sql, params);
}

async function byCategorySlug(categorySlug, limit = 25, offset = 0, subSlug = null, filterQuery = null) {
  if (db.isMemoryMode()) {
    let list = memPublished();
    if (categorySlug === 'breaking-news') {
      list = list.filter((a) => a.is_breaking || a.category_slug === 'breaking-news');
    } else {
      list = list.filter((a) => a.category_slug === categorySlug);
    }
    if (subSlug) list = list.filter((a) => a.subcategory_slug === subSlug);
    if (filterQuery) {
      const f = filterQuery.toLowerCase();
      list = list.filter((a) => a.title.toLowerCase().includes(f) || a.summary.toLowerCase().includes(f));
    }
    return list.slice(offset, offset + limit);
  }

  let sql = `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.accent_color AS category_color,
                    sc.name AS subcategory_name, sc.slug AS subcategory_slug,
                    u.name AS author_name, u.slug AS author_slug
             FROM articles a
             INNER JOIN categories c ON c.id = a.category_id
             LEFT JOIN subcategories sc ON sc.id = a.subcategory_id
             INNER JOIN users u ON u.id = a.author_id
             WHERE a.status = 'published'`;
  const params = [];

  if (categorySlug === 'breaking-news') {
    sql += ' AND (a.is_breaking = 1 OR c.slug = ?)';
    params.push('breaking-news');
  } else {
    sql += ' AND c.slug = ?';
    params.push(categorySlug);
  }
  if (subSlug) {
    sql += ' AND sc.slug = ?';
    params.push(subSlug);
  }
  if (filterQuery) {
    const like = `%${filterQuery}%`;
    sql += ' AND (a.title LIKE ? OR a.summary LIKE ?)';
    params.push(like, like);
  }
  sql += ' ORDER BY a.published_at DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);
  return db.fetchAll(sql, params);
}

async function countByCategorySlug(categorySlug, subSlug = null, filterQuery = null) {
  if (db.isMemoryMode()) {
    return (await byCategorySlug(categorySlug, 9999, 0, subSlug, filterQuery)).length;
  }
  let sql = `SELECT COUNT(*)
             FROM articles a
             INNER JOIN categories c ON c.id = a.category_id
             LEFT JOIN subcategories sc ON sc.id = a.subcategory_id
             WHERE a.status = 'published'`;
  const params = [];
  if (categorySlug === 'breaking-news') {
    sql += ' AND (a.is_breaking = 1 OR c.slug = ?)';
    params.push('breaking-news');
  } else {
    sql += ' AND c.slug = ?';
    params.push(categorySlug);
  }
  if (subSlug) {
    sql += ' AND sc.slug = ?';
    params.push(subSlug);
  }
  if (filterQuery) {
    const like = `%${filterQuery}%`;
    sql += ' AND (a.title LIKE ? OR a.summary LIKE ?)';
    params.push(like, like);
  }
  return Number(await db.fetchColumn(sql, params) || 0);
}

async function trending(limit = 6) {
  if (db.isMemoryMode()) {
    return memPublished().sort((a, b) => Number(b.view_count) - Number(a.view_count)).slice(0, limit);
  }
  return db.fetchAll(
    `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.accent_color AS category_color,
            u.name AS author_name, u.slug AS author_slug
     FROM articles a
     INNER JOIN categories c ON c.id = a.category_id
     INNER JOIN users u ON u.id = a.author_id
     WHERE a.status = 'published'
     ORDER BY a.view_count DESC, a.published_at DESC
     LIMIT ?`,
    [limit]
  );
}

async function findPublishedBySlug(slug) {
  if (db.isMemoryMode()) {
    return memPublished().find((a) => a.slug === slug) || null;
  }
  return db.fetch(
    `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.accent_color AS category_color,
            sc.name AS subcategory_name, sc.slug AS subcategory_slug,
            u.name AS author_name, u.slug AS author_slug, u.title AS author_title, u.bio AS author_bio, u.avatar AS author_avatar
     FROM articles a
     INNER JOIN categories c ON c.id = a.category_id
     LEFT JOIN subcategories sc ON sc.id = a.subcategory_id
     INNER JOIN users u ON u.id = a.author_id
     WHERE a.slug = ? AND a.status = 'published'
     LIMIT 1`,
    [slug]
  );
}

async function related(articleId, categoryId, limit = 4) {
  if (db.isMemoryMode()) {
    return memPublished().filter((a) => a.id !== Number(articleId) && a.category_id === Number(categoryId)).slice(0, limit);
  }
  return db.fetchAll(
    `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.accent_color AS category_color,
            u.name AS author_name, u.slug AS author_slug
     FROM articles a
     INNER JOIN categories c ON c.id = a.category_id
     INNER JOIN users u ON u.id = a.author_id
     WHERE a.status = 'published' AND a.id != ? AND a.category_id = ?
     ORDER BY a.published_at DESC
     LIMIT ?`,
    [Number(articleId), Number(categoryId), limit]
  );
}

async function byAuthor(authorId, limit = 18, offset = 0) {
  if (db.isMemoryMode()) {
    return memPublished().filter((a) => a.author_id === Number(authorId)).slice(offset, offset + limit);
  }
  return db.fetchAll(
    `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.accent_color AS category_color,
            u.name AS author_name, u.slug AS author_slug
     FROM articles a
     INNER JOIN categories c ON c.id = a.category_id
     INNER JOIN users u ON u.id = a.author_id
     WHERE a.status = 'published' AND a.author_id = ?
     ORDER BY a.published_at DESC
     LIMIT ? OFFSET ?`,
    [Number(authorId), limit, offset]
  );
}

async function search(query, categorySlug = null, limit = 12, offset = 0) {
  const q = String(query || '').trim();
  if (!q) return [];
  const tokens = [...new Set(q.split(/\s+/).filter((t) => t.length >= 2))];

  if (db.isMemoryMode()) {
    const ql = q.toLowerCase();
    let list = memPublished().map((a) => {
      let score = 0;
      const hayTitle = a.title.toLowerCase();
      const haySum = (a.summary || '').toLowerCase();
      const haySub = (a.subcategory_name || '').toLowerCase();
      const hayCat = (a.category_name || '').toLowerCase();
      if (hayTitle.includes(ql)) score += 8;
      if (haySum.includes(ql)) score += 4;
      if (haySub.includes(ql)) score += 4;
      if (hayCat.includes(ql)) score += 2;
      for (const tok of tokens) {
        const tl = tok.toLowerCase();
        if (hayTitle.includes(tl)) score += 2;
        if (haySum.includes(tl) || haySub.includes(tl)) score += 1;
      }
      return { ...a, relevance_score: score };
    }).filter((a) => a.relevance_score > 0);
    if (categorySlug) list = list.filter((a) => a.category_slug === categorySlug);
    list.sort((a, b) => b.relevance_score - a.relevance_score);
    return list.slice(offset, offset + limit);
  }

  const like = `%${q}%`;
  const whereParts = [
    'a.title LIKE ?',
    'a.subtitle LIKE ?',
    'a.summary LIKE ?',
    'a.content LIKE ?',
    'c.name LIKE ?',
    'sc.name LIKE ?',
    'u.name LIKE ?',
  ];
  const whereParams = [like, like, like, like, like, like, like];

  let scoreSql = `(CASE WHEN a.title LIKE ? THEN 8 ELSE 0 END +
                   CASE WHEN a.summary LIKE ? THEN 4 ELSE 0 END +
                   CASE WHEN sc.name LIKE ? THEN 4 ELSE 0 END +
                   CASE WHEN c.name LIKE ? THEN 2 ELSE 0 END +
                   CASE WHEN u.name LIKE ? THEN 2 ELSE 0 END`;
  const scoreParams = [like, like, like, like, like];

  if (tokens.length > 1) {
    for (const tok of tokens) {
      const tLike = `%${tok}%`;
      whereParts.push('(a.title LIKE ? OR a.summary LIKE ? OR sc.name LIKE ?)');
      whereParams.push(tLike, tLike, tLike);
      scoreSql += ' + CASE WHEN a.title LIKE ? THEN 2 ELSE 0 END + CASE WHEN a.summary LIKE ? THEN 1 ELSE 0 END';
      scoreParams.push(tLike, tLike);
    }
  }
  scoreSql += ') AS relevance_score';

  let sql = `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.accent_color AS category_color,
                    sc.name AS subcategory_name, sc.slug AS subcategory_slug,
                    u.name AS author_name, u.slug AS author_slug,
                    ${scoreSql}
             FROM articles a
             INNER JOIN categories c ON c.id = a.category_id
             LEFT JOIN subcategories sc ON sc.id = a.subcategory_id
             INNER JOIN users u ON u.id = a.author_id
             WHERE a.status = 'published' AND (${whereParts.join(' OR ')})`;
  const params = [...scoreParams, ...whereParams];

  if (categorySlug) {
    sql += ' AND c.slug = ?';
    params.push(categorySlug);
  }
  sql += ' ORDER BY relevance_score DESC, a.published_at DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);
  return db.fetchAll(sql, params);
}

async function countSearch(query, categorySlug = null) {
  const q = String(query || '').trim();
  if (!q) return 0;
  if (db.isMemoryMode()) {
    return (await search(q, categorySlug, 9999, 0)).length;
  }

  const like = `%${q}%`;
  const tokens = [...new Set(q.split(/\s+/).filter((t) => t.length >= 2))];
  const whereParts = [
    'a.title LIKE ?',
    'a.subtitle LIKE ?',
    'a.summary LIKE ?',
    'a.content LIKE ?',
    'c.name LIKE ?',
    'sc.name LIKE ?',
    'u.name LIKE ?',
  ];
  const params = [like, like, like, like, like, like, like];
  if (tokens.length > 1) {
    for (const tok of tokens) {
      const tLike = `%${tok}%`;
      whereParts.push('(a.title LIKE ? OR a.summary LIKE ? OR sc.name LIKE ?)');
      params.push(tLike, tLike, tLike);
    }
  }

  let sql = `SELECT COUNT(*)
             FROM articles a
             INNER JOIN categories c ON c.id = a.category_id
             LEFT JOIN subcategories sc ON sc.id = a.subcategory_id
             INNER JOIN users u ON u.id = a.author_id
             WHERE a.status = 'published' AND (${whereParts.join(' OR ')})`;
  if (categorySlug) {
    sql += ' AND c.slug = ?';
    params.push(categorySlug);
  }
  return Number(await db.fetchColumn(sql, params) || 0);
}

async function suggestions(query, limit = 6) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  if (db.isMemoryMode()) {
    const ql = q.toLowerCase();
    return memPublished()
      .filter((a) => a.title.toLowerCase().includes(ql) || a.category_name.toLowerCase().includes(ql))
      .slice(0, limit)
      .map((a) => ({ title: a.title, slug: a.slug, category_name: a.category_name, published_at: a.published_at }));
  }
  const like = `%${q}%`;
  return db.fetchAll(
    `SELECT a.title, a.slug, c.name AS category_name, a.published_at
     FROM articles a
     INNER JOIN categories c ON c.id = a.category_id
     LEFT JOIN subcategories sc ON sc.id = a.subcategory_id
     WHERE a.status = 'published' AND (a.title LIKE ? OR c.name LIKE ? OR sc.name LIKE ?)
     ORDER BY a.view_count DESC, a.published_at DESC
     LIMIT ?`,
    [like, like, like, limit]
  );
}

async function findById(id) {
  if (db.isMemoryMode()) {
    const a = memStore.state.articles.find((x) => x.id === Number(id));
    return a ? enrichMemArticle(a) : null;
  }
  return db.fetch(
    `SELECT a.*, c.name AS category_name, u.name AS author_name
     FROM articles a
     INNER JOIN categories c ON c.id = a.category_id
     INNER JOIN users u ON u.id = a.author_id
     WHERE a.id = ? LIMIT 1`,
    [Number(id)]
  );
}

async function adminList(status = null, categoryId = null, q = null, limit = 20, offset = 0) {
  if (db.isMemoryMode()) {
    let list = memStore.state.articles.map(enrichMemArticle);
    if (status) list = list.filter((a) => a.status === status);
    if (categoryId) list = list.filter((a) => a.category_id === Number(categoryId));
    if (q) {
      const ql = q.toLowerCase();
      list = list.filter((a) => a.title.toLowerCase().includes(ql) || a.summary.toLowerCase().includes(ql));
    }
    return list.slice(offset, offset + limit);
  }
  let sql = `SELECT a.*, c.name AS category_name, sc.name AS subcategory_name, u.name AS author_name
             FROM articles a
             INNER JOIN categories c ON c.id = a.category_id
             LEFT JOIN subcategories sc ON sc.id = a.subcategory_id
             INNER JOIN users u ON u.id = a.author_id
             WHERE 1=1`;
  const params = [];
  if (status) {
    sql += ' AND a.status = ?';
    params.push(status);
  }
  if (categoryId) {
    sql += ' AND a.category_id = ?';
    params.push(Number(categoryId));
  }
  if (q) {
    const like = `%${q}%`;
    sql += ' AND (a.title LIKE ? OR a.summary LIKE ?)';
    params.push(like, like);
  }
  sql += ' ORDER BY a.updated_at DESC, a.id DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);
  return db.fetchAll(sql, params);
}

async function adminCount(status = null, categoryId = null, q = null) {
  if (db.isMemoryMode()) {
    return (await adminList(status, categoryId, q, 9999, 0)).length;
  }
  let sql = 'SELECT COUNT(*) FROM articles a WHERE 1=1';
  const params = [];
  if (status) {
    sql += ' AND a.status = ?';
    params.push(status);
  }
  if (categoryId) {
    sql += ' AND a.category_id = ?';
    params.push(Number(categoryId));
  }
  if (q) {
    const like = `%${q}%`;
    sql += ' AND (a.title LIKE ? OR a.summary LIKE ?)';
    params.push(like, like);
  }
  return Number(await db.fetchColumn(sql, params) || 0);
}

async function ensureUniqueSlug(baseSlug, ignoreId = null) {
  let slug = baseSlug;
  let counter = 2;
  while (true) {
    if (db.isMemoryMode()) {
      const hit = memStore.state.articles.find((a) => a.slug === slug && (ignoreId === null || a.id !== Number(ignoreId)));
      if (!hit) return slug;
    } else {
      let sql = 'SELECT id FROM articles WHERE slug = ?';
      const params = [slug];
      if (ignoreId !== null) {
        sql += ' AND id != ?';
        params.push(Number(ignoreId));
      }
      const hit = await db.fetch(sql + ' LIMIT 1', params);
      if (!hit) return slug;
    }
    slug = `${baseSlug}-${counter++}`;
  }
}

async function syncTags(articleId, commaTags) {
  if (db.isMemoryMode()) return;
  await db.execute('DELETE FROM article_tags WHERE article_id = ?', [Number(articleId)]);
  const parts = [...new Set(String(commaTags || '').split(',').map((s) => s.trim()).filter(Boolean))];
  for (const tagName of parts) {
    const slug = slugify(tagName);
    let tag = await db.fetch('SELECT id FROM tags WHERE slug = ? LIMIT 1', [slug]);
    let tagId = tag ? Number(tag.id) : 0;
    if (!tagId) {
      tagId = await db.insert('INSERT INTO tags (name, slug) VALUES (?, ?)', [tagName.slice(0, 80), slug]);
    }
    await db.execute('INSERT IGNORE INTO article_tags (article_id, tag_id) VALUES (?, ?)', [Number(articleId), tagId]);
  }
}

async function getTagsForArticle(articleId) {
  if (db.isMemoryMode()) return [];
  return db.fetchAll(
    'SELECT t.* FROM tags t INNER JOIN article_tags at ON at.tag_id = t.id WHERE at.article_id = ? ORDER BY t.name',
    [Number(articleId)]
  );
}

async function create(data) {
  const slugInput = data.slug ? String(data.slug) : String(data.title);
  const slug = await ensureUniqueSlug(slugify(slugInput));
  const readingTime = estimateReadingTime(data.content || '');
  const status = data.status || 'draft';
  const publishedAt = status === 'published' ? toSqlDateTime(data.published_at) : null;

  if (db.isMemoryMode()) {
    const id = memStore.state.nextIds.article++;
    memStore.state.articles.unshift({
      id,
      author_id: Number(data.author_id || 1),
      category_id: Number(data.category_id || 1),
      subcategory_id: data.subcategory_id ? Number(data.subcategory_id) : null,
      source_story_id: data.source_story_id ? Number(data.source_story_id) : null,
      title: data.title,
      slug,
      subtitle: data.subtitle || null,
      summary: data.summary,
      content: sanitizeArticleHtml(data.content || ''),
      featured_image: data.featured_image || null,
      image_caption: data.image_caption || null,
      image_attribution: data.image_attribution || null,
      source_name: data.source_name || null,
      source_url: data.source_url || null,
      status,
      is_featured: data.is_featured ? 1 : 0,
      is_breaking: data.is_breaking ? 1 : 0,
      is_developing: data.is_developing ? 1 : 0,
      is_ai_assisted: data.is_ai_assisted ? 1 : 0,
      is_demo: data.is_demo ? 1 : 0,
      reading_time_minutes: readingTime,
      view_count: Number(data.view_count || 0),
      meta_title: data.meta_title || data.title,
      meta_description: data.meta_description || truncateText(data.summary || '', 160),
      canonical_url: data.canonical_url || null,
      published_at: publishedAt,
      scheduled_at: data.scheduled_at ? toSqlDateTime(data.scheduled_at) : null,
      created_at: toSqlDateTime(),
      updated_at: toSqlDateTime(),
    });
    return id;
  }

  const id = await db.insert(
    `INSERT INTO articles (
      author_id, category_id, subcategory_id, source_story_id,
      title, slug, subtitle, summary, content,
      featured_image, image_caption, image_attribution,
      source_name, source_url, status,
      is_featured, is_breaking, is_developing, is_ai_assisted, is_demo,
      reading_time_minutes, meta_title, meta_description, canonical_url,
      published_at, scheduled_at, reviewed_by, reviewed_at
    ) VALUES (?,?,?,?, ?,?,?,?,?, ?,?,?, ?,?,?, ?,?,?,?,?, ?,?,?,?, ?,?,?,?)`,
    [
      Number(data.author_id || 1),
      Number(data.category_id || 1),
      data.subcategory_id ? Number(data.subcategory_id) : null,
      data.source_story_id ? Number(data.source_story_id) : null,
      String(data.title).slice(0, 260),
      slug.slice(0, 280),
      data.subtitle ? String(data.subtitle).slice(0, 360) : null,
      data.summary || '',
      sanitizeArticleHtml(data.content || ''),
      data.featured_image ? String(data.featured_image).slice(0, 500) : null,
      data.image_caption ? String(data.image_caption).slice(0, 300) : null,
      data.image_attribution ? String(data.image_attribution).slice(0, 200) : null,
      data.source_name ? String(data.source_name).slice(0, 150) : null,
      data.source_url ? String(data.source_url).slice(0, 750) : null,
      status,
      data.is_featured ? 1 : 0,
      data.is_breaking ? 1 : 0,
      data.is_developing ? 1 : 0,
      data.is_ai_assisted ? 1 : 0,
      data.is_demo ? 1 : 0,
      readingTime,
      (data.meta_title || data.title).slice(0, 180),
      (data.meta_description || truncateText(data.summary || '', 160)).slice(0, 320),
      data.canonical_url || null,
      publishedAt,
      data.scheduled_at ? toSqlDateTime(data.scheduled_at) : null,
      data.reviewed_by ? Number(data.reviewed_by) : null,
      data.reviewed_at ? toSqlDateTime(data.reviewed_at) : null,
    ]
  );

  await db.execute(
    'INSERT IGNORE INTO article_categories (article_id, category_id, subcategory_id) VALUES (?, ?, ?)',
    [id, Number(data.category_id || 1), data.subcategory_id ? Number(data.subcategory_id) : null]
  );
  if (data.tags) {
    await syncTags(id, data.tags);
  }
  return id;
}

async function update(id, data) {
  const existing = await findById(id);
  if (!existing) return;

  const slugInput = data.slug ? String(data.slug) : String(data.title);
  const slug = await ensureUniqueSlug(slugify(slugInput), id);
  const readingTime = estimateReadingTime(data.content || '');
  const status = data.status || existing.status;
  let publishedAt = existing.published_at;
  if (status === 'published' && !publishedAt) {
    publishedAt = toSqlDateTime();
  }

  if (db.isMemoryMode()) {
    const row = memStore.state.articles.find((a) => a.id === Number(id));
    if (row) {
      Object.assign(row, {
        category_id: Number(data.category_id),
        subcategory_id: data.subcategory_id ? Number(data.subcategory_id) : null,
        title: data.title,
        slug,
        subtitle: data.subtitle || null,
        summary: data.summary,
        content: sanitizeArticleHtml(data.content || ''),
        featured_image: data.featured_image || existing.featured_image,
        image_caption: data.image_caption || null,
        image_attribution: data.image_attribution || null,
        source_name: data.source_name || null,
        source_url: data.source_url || null,
        status,
        is_featured: data.is_featured ? 1 : 0,
        is_breaking: data.is_breaking ? 1 : 0,
        is_developing: data.is_developing ? 1 : 0,
        reading_time_minutes: readingTime,
        meta_title: data.meta_title || data.title,
        meta_description: data.meta_description || truncateText(data.summary || '', 160),
        canonical_url: data.canonical_url || null,
        published_at: publishedAt,
        updated_at: toSqlDateTime(),
      });
    }
    return;
  }

  await db.execute(
    `UPDATE articles SET
      category_id = ?, subcategory_id = ?, title = ?, slug = ?, subtitle = ?,
      summary = ?, content = ?, featured_image = ?, image_caption = ?, image_attribution = ?,
      source_name = ?, source_url = ?, status = ?, is_featured = ?, is_breaking = ?,
      is_developing = ?, reading_time_minutes = ?, meta_title = ?, meta_description = ?,
      canonical_url = ?, published_at = ?, scheduled_at = ?, reviewed_by = ?, reviewed_at = ?
     WHERE id = ?`,
    [
      Number(data.category_id),
      data.subcategory_id ? Number(data.subcategory_id) : null,
      String(data.title).slice(0, 260),
      slug.slice(0, 280),
      data.subtitle ? String(data.subtitle).slice(0, 360) : null,
      data.summary || '',
      sanitizeArticleHtml(data.content || ''),
      data.featured_image || existing.featured_image,
      data.image_caption || null,
      data.image_attribution || null,
      data.source_name || null,
      data.source_url || null,
      status,
      data.is_featured ? 1 : 0,
      data.is_breaking ? 1 : 0,
      data.is_developing ? 1 : 0,
      readingTime,
      (data.meta_title || data.title).slice(0, 180),
      (data.meta_description || truncateText(data.summary || '', 160)).slice(0, 320),
      data.canonical_url || null,
      publishedAt,
      data.scheduled_at ? toSqlDateTime(data.scheduled_at) : null,
      data.reviewed_by ? Number(data.reviewed_by) : existing.reviewed_by,
      data.reviewed_at ? toSqlDateTime(data.reviewed_at) : existing.reviewed_at,
      Number(id),
    ]
  );

  await db.execute('DELETE FROM article_categories WHERE article_id = ?', [Number(id)]);
  await db.execute(
    'INSERT INTO article_categories (article_id, category_id, subcategory_id) VALUES (?, ?, ?)',
    [Number(id), Number(data.category_id), data.subcategory_id ? Number(data.subcategory_id) : null]
  );
  if (data.tags !== undefined) {
    await syncTags(id, data.tags);
  }
}

async function remove(id) {
  if (db.isMemoryMode()) {
    memStore.state.articles = memStore.state.articles.filter((a) => a.id !== Number(id));
    return;
  }
  await db.execute('DELETE FROM articles WHERE id = ?', [Number(id)]);
}

async function publishScheduledDue() {
  if (db.isMemoryMode()) return 0;
  return db.execute(
    `UPDATE articles
     SET status = 'published', published_at = COALESCE(published_at, scheduled_at, NOW())
     WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= NOW()`
  );
}

async function dashboardStats() {
  if (db.isMemoryMode()) {
    const all = memStore.state.articles;
    return {
      total: all.length,
      published: all.filter((a) => a.status === 'published').length,
      drafts: all.filter((a) => a.status === 'draft').length,
      pending_review: all.filter((a) => a.status === 'pending_review').length,
      scheduled: all.filter((a) => a.status === 'scheduled').length,
      total_views: all.reduce((s, a) => s + Number(a.view_count || 0), 0),
    };
  }
  const counts = await db.fetch(
    `SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS published,
      SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS drafts,
      SUM(CASE WHEN status = 'pending_review' THEN 1 ELSE 0 END) AS pending_review,
      SUM(CASE WHEN status = 'scheduled' THEN 1 ELSE 0 END) AS scheduled,
      COALESCE(SUM(view_count), 0) AS total_views
     FROM articles`
  ) || {};
  return {
    total: Number(counts.total || 0),
    published: Number(counts.published || 0),
    drafts: Number(counts.drafts || 0),
    pending_review: Number(counts.pending_review || 0),
    scheduled: Number(counts.scheduled || 0),
    total_views: Number(counts.total_views || 0),
  };
}

async function recentForSitemap(limit = 500) {
  if (db.isMemoryMode()) {
    return memPublished().slice(0, limit);
  }
  return db.fetchAll(
    `SELECT a.slug, a.title, a.published_at, a.updated_at, c.name AS category_name
     FROM articles a
     INNER JOIN categories c ON c.id = a.category_id
     WHERE a.status = 'published'
     ORDER BY a.published_at DESC
     LIMIT ?`,
    [limit]
  );
}

module.exports = {
  breaking,
  featuredHero,
  latestPublished,
  byCategorySlug,
  countByCategorySlug,
  trending,
  findPublishedBySlug,
  related,
  byAuthor,
  search,
  countSearch,
  suggestions,
  findById,
  adminList,
  adminCount,
  create,
  update,
  delete: remove,
  publishScheduledDue,
  getTagsForArticle,
  dashboardStats,
  recentForSitemap,
};
