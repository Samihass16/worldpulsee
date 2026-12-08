'use strict';

const bcrypt = require('bcryptjs');
const db = require('../core/db');
const memStore = require('../core/memoryStore');
const { slugify } = require('../core/helpers');

async function findBySlug(slug) {
  if (db.isMemoryMode()) {
    return memStore.state.users.find((u) => u.slug === slug && u.is_active) || null;
  }
  return db.fetch(
    `SELECT u.*, r.name AS role_name, r.slug AS role_slug
     FROM users u INNER JOIN roles r ON r.id = u.role_id
     WHERE u.slug = ? AND u.is_active = 1 LIMIT 1`,
    [slug]
  );
}

async function allWithRoles() {
  if (db.isMemoryMode()) {
    return memStore.state.users.map((u) => ({
      ...u,
      article_count: memStore.state.articles.filter((a) => a.author_id === u.id).length,
    }));
  }
  return db.fetchAll(
    `SELECT u.*, r.name AS role_name, r.slug AS role_slug,
            (SELECT COUNT(*) FROM articles a WHERE a.author_id = u.id) AS article_count
     FROM users u
     INNER JOIN roles r ON r.id = u.role_id
     ORDER BY r.id ASC, u.name ASC`
  );
}

async function roles() {
  if (db.isMemoryMode()) return memStore.state.roles;
  return db.fetchAll('SELECT * FROM roles ORDER BY id ASC');
}

async function create(data) {
  const hash = await bcrypt.hash(String(data.password), 10);
  const slug = slugify(data.name) + '-' + Math.floor(10 + Math.random() * 89);
  if (db.isMemoryMode()) {
    const role = memStore.state.roles.find((r) => r.id === Number(data.role_id)) || memStore.state.roles[2];
    const id = memStore.state.nextIds.user++;
    memStore.state.users.push({
      id,
      role_id: role.id,
      role_name: role.name,
      role_slug: role.slug,
      name: data.name,
      slug,
      email: String(data.email).toLowerCase().trim(),
      password_hash: hash,
      title: data.title || 'Staff Correspondent',
      bio: data.bio || null,
      is_active: data.is_active ? 1 : 0,
    });
    return id;
  }
  return db.insert(
    'INSERT INTO users (role_id, name, slug, email, password_hash, title, bio, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [Number(data.role_id), data.name, slug, String(data.email).toLowerCase().trim(), hash, data.title || 'Staff Correspondent', data.bio || null, data.is_active ? 1 : 0]
  );
}

async function updateRoleAndStatus(id, roleId, isActive, title = null) {
  if (db.isMemoryMode()) {
    const u = memStore.state.users.find((x) => x.id === Number(id));
    const role = memStore.state.roles.find((r) => r.id === Number(roleId));
    if (u && role) {
      u.role_id = role.id;
      u.role_name = role.name;
      u.role_slug = role.slug;
      u.is_active = isActive ? 1 : 0;
      if (title) u.title = title;
    }
    return;
  }
  await db.execute(
    'UPDATE users SET role_id = ?, is_active = ?, title = COALESCE(?, title) WHERE id = ?',
    [Number(roleId), isActive ? 1 : 0, title, Number(id)]
  );
}

module.exports = { findBySlug, allWithRoles, roles, create, updateRoleAndStatus };
