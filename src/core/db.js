'use strict';

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { Pool } = require('pg');
const config = require('../config');

let dialect = null; // 'mysql' | 'postgres' | 'memory'
let pool = null;
let initPromise = null;

function convertPlaceholdersToPg(sql) {
  let idx = 0;
  let out = sql.replace(/\?/g, () => '$' + (++idx));
  // Translate MySQLisms to Postgres when running against Postgres
  out = out.replace(/INSERT\s+IGNORE\s+INTO/gi, 'INSERT INTO');
  if (/INSERT\s+INTO/i.test(sql) && /INSERT\s+IGNORE/i.test(sql) && !/ON\s+CONFLICT/i.test(out)) {
    out += ' ON CONFLICT DO NOTHING';
  }
  out = out.replace(/\bLIKE\b/g, 'ILIKE');
  return out;
}

async function init() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (config.db.postgresUrl) {
      dialect = 'postgres';
      pool = new Pool({
        connectionString: config.db.postgresUrl,
        ssl: config.db.postgresUrl.includes('localhost') || config.db.postgresUrl.includes('127.0.0.1')
          ? false
          : { rejectUnauthorized: false },
      });
      await ensurePostgresSchema();
      return;
    }

    const hasRemoteMysql = Boolean(config.db.mysqlUrl || (config.db.host && config.db.host !== '127.0.0.1' && config.db.host !== 'localhost'));
    if (config.isVercel && !hasRemoteMysql) {
      // Running on Vercel without an attached external database yet -> clean Memory + Live API fallback mode
      dialect = 'memory';
      return;
    }

    dialect = 'mysql';
    if (config.db.mysqlUrl) {
      pool = mysql.createPool(config.db.mysqlUrl);
    } else {
      pool = mysql.createPool({
        host: config.db.host,
        port: config.db.port,
        user: config.db.username,
        password: config.db.password,
        database: config.db.database,
        waitForConnections: true,
        connectionLimit: 10,
        charset: 'utf8mb4',
        dateStrings: true,
      });
    }
  })();
  return initPromise;
}

async function ensurePostgresSchema() {
  try {
    const check = await pool.query("SELECT to_regclass('public.roles') AS tbl");
    if (!check.rows[0]?.tbl) {
      const schemaSql = fs.readFileSync(path.join(__dirname, '../../database/migrations/schema.pg.sql'), 'utf8');
      await pool.query(schemaSql);
      const { seedDatabase } = require('../../database/seed');
      await seedDatabase();
    }
  } catch (err) {
    console.error('Postgres schema check error:', err.message);
  }
}

function getDialect() {
  return dialect || 'mysql';
}

function isMemoryMode() {
  return dialect === 'memory';
}

async function fetchAll(sql, params = []) {
  await init();
  if (dialect === 'memory') return [];
  if (dialect === 'postgres') {
    const res = await pool.query(convertPlaceholdersToPg(sql), params);
    return res.rows;
  }
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function fetch(sql, params = []) {
  const rows = await fetchAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

async function fetchColumn(sql, params = []) {
  const row = await fetch(sql, params);
  if (!row) return null;
  const keys = Object.keys(row);
  return keys.length > 0 ? row[keys[0]] : null;
}

async function execute(sql, params = []) {
  await init();
  if (dialect === 'memory') return 0;
  if (dialect === 'postgres') {
    const res = await pool.query(convertPlaceholdersToPg(sql), params);
    return res.rowCount || 0;
  }
  const [result] = await pool.query(sql, params);
  return result.affectedRows || 0;
}

async function insert(sql, params = []) {
  await init();
  if (dialect === 'memory') return 0;
  if (dialect === 'postgres') {
    let pgSql = convertPlaceholdersToPg(sql);
    if (!/RETURNING\s+id/i.test(pgSql) && !/ON\s+CONFLICT/i.test(pgSql)) {
      pgSql += ' RETURNING id';
    }
    const res = await pool.query(pgSql, params);
    return res.rows[0]?.id ? Number(res.rows[0].id) : 0;
  }
  const [result] = await pool.query(sql, params);
  return result.insertId ? Number(result.insertId) : 0;
}

module.exports = {
  init,
  getDialect,
  isMemoryMode,
  fetchAll,
  fetch,
  fetchColumn,
  execute,
  insert,
};
