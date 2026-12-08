'use strict';

const crypto = require('crypto');
const db = require('../core/db');
const memStore = require('../core/memoryStore');

async function approvedForArticle(articleId) {
  if (db.isMemoryMode()) {
    return memStore.state.comments.filter((c) => c.article_id === Number(articleId) && c.status === 'approved');
  }
  return db.fetchAll("SELECT * FROM comments WHERE article_id = ? AND status = 'approved' ORDER BY created_at DESC", [Number(articleId)]);
}

async function create(articleId, authorName, authorEmail, body, ip) {
  const ipHash = crypto.createHash('sha256').update(String(ip || '')).digest('hex');
  if (db.isMemoryMode()) {
    const id = memStore.state.nextIds.comment++;
    memStore.state.comments.unshift({
      id,
      article_id: Number(articleId),
      author_name: authorName,
      author_email: authorEmail,
      body,
      status: 'pending',
      ip_hash: ipHash,
      created_at: new Date().toISOString(),
    });
    return id;
  }
  return db.insert(
    "INSERT INTO comments (article_id, author_name, author_email, body, status, ip_hash) VALUES (?, ?, ?, ?, 'pending', ?)",
    [Number(articleId), authorName, authorEmail, body, ipHash]
  );
}

async function listForAdmin(status = null, limit = 50) {
  if (db.isMemoryMode()) {
    let list = memStore.state.comments.map((c) => {
      const art = memStore.state.articles.find((a) => a.id === c.article_id);
      return { ...c, article_title: art?.title || 'Article', article_slug: art?.slug || '' };
    });
    if (status) list = list.filter((c) => c.status === status);
    return list.slice(0, limit);
  }
  let sql = 'SELECT c.*, a.title AS article_title, a.slug AS article_slug FROM comments c INNER JOIN articles a ON a.id = c.article_id';
  const params = [];
  if (status) {
    sql += ' WHERE c.status = ?';
    params.push(status);
  }
  sql += ' ORDER BY c.created_at DESC LIMIT ?';
  params.push(limit);
  return db.fetchAll(sql, params);
}

async function updateStatus(id, status) {
  if (!['pending', 'approved', 'rejected'].includes(status)) return;
  if (db.isMemoryMode()) {
    const c = memStore.state.comments.find((x) => x.id === Number(id));
    if (c) c.status = status;
    return;
  }
  await db.execute('UPDATE comments SET status = ? WHERE id = ?', [status, Number(id)]);
}

module.exports = { approvedForArticle, create, listForAdmin, updateStatus };
