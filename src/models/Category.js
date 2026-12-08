'use strict';

const db = require('../core/db');
const memStore = require('../core/memoryStore');
const { slugify } = require('../core/helpers');

async function navCategories() {
  if (db.isMemoryMode()) {
    return memStore.state.categories.filter((c) => c.is_active && c.is_nav_visible).sort((a, b) => a.sort_order - b.sort_order);
  }
  return db.fetchAll('SELECT * FROM categories WHERE is_active = 1 AND is_nav_visible = 1 ORDER BY sort_order ASC, name ASC');
}

async function allWithSubcategories() {
  if (db.isMemoryMode()) {
    return memStore.state.categories
      .filter((c) => c.is_active)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((c) => ({
        ...c,
        subcategories: memStore.state.subcategories.filter((s) => s.category_id === c.id && s.is_active),
      }));
  }
  const categories = await db.fetchAll('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC');
  const subs = await db.fetchAll('SELECT * FROM subcategories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC');
  const byCat = new Map();
  for (const s of subs) {
    const arr = byCat.get(Number(s.category_id)) || [];
    arr.push(s);
    byCat.set(Number(s.category_id), arr);
  }
  return categories.map((c) => ({ ...c, subcategories: byCat.get(Number(c.id)) || [] }));
}

async function allAdmin() {
  if (db.isMemoryMode()) {
    return memStore.state.categories.map((c) => ({
      ...c,
      article_count: memStore.state.articles.filter((a) => a.category_id === c.id).length,
    }));
  }
  return db.fetchAll(
    `SELECT c.*, (SELECT COUNT(*) FROM articles a WHERE a.category_id = c.id) AS article_count
     FROM categories c ORDER BY c.sort_order ASC, c.name ASC`
  );
}

async function findBySlug(slug) {
  if (db.isMemoryMode()) {
    return memStore.state.categories.find((c) => c.slug === slug && c.is_active) || null;
  }
  return db.fetch('SELECT * FROM categories WHERE slug = ? AND is_active = 1 LIMIT 1', [slug]);
}

async function subcategories(categoryId) {
  if (db.isMemoryMode()) {
    return memStore.state.subcategories.filter((s) => s.category_id === Number(categoryId) && s.is_active);
  }
  return db.fetchAll('SELECT * FROM subcategories WHERE category_id = ? AND is_active = 1 ORDER BY sort_order ASC, name ASC', [Number(categoryId)]);
}

async function create(data) {
  const slug = slugify(data.slug || data.name);
  if (db.isMemoryMode()) {
    const id = memStore.state.nextIds.cat++;
    memStore.state.categories.push({
      id,
      name: data.name,
      slug,
      description: data.description || null,
      accent_color: data.accent_color || '#c8102e',
      sort_order: Number(data.sort_order || 10),
      is_nav_visible: data.is_nav_visible ? 1 : 0,
      is_active: 1,
    });
    return id;
  }
  return db.insert(
    'INSERT INTO categories (name, slug, description, accent_color, sort_order, is_nav_visible, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)',
    [data.name, slug, data.description || null, data.accent_color || '#c8102e', Number(data.sort_order || 0), data.is_nav_visible ? 1 : 0]
  );
}

async function createSubcategory(categoryId, name, description = null) {
  const slug = slugify(name);
  if (db.isMemoryMode()) {
    const id = memStore.state.nextIds.sub++;
    memStore.state.subcategories.push({ id, category_id: Number(categoryId), name, slug, description, sort_order: 10, is_active: 1 });
    return id;
  }
  return db.insert(
    'INSERT INTO subcategories (category_id, name, slug, description, is_active) VALUES (?, ?, ?, ?, 1)',
    [Number(categoryId), name, slug, description]
  );
}

module.exports = { navCategories, allWithSubcategories, allAdmin, findBySlug, subcategories, create, createSubcategory };
