import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { isTemporaryDatabaseError } from './utils.js';

// Test runs must receive their explicit isolated config and never inherit project .env.
if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env') });
}

const positiveInteger = (value, fallback) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const connectionLimit = positiveInteger(process.env.DB_CONNECTION_LIMIT, 10);
const maxIdle = Math.min(
  connectionLimit,
  positiveInteger(process.env.DB_MAX_IDLE, Math.min(connectionLimit, 5))
);
const idleTimeout = positiveInteger(process.env.DB_IDLE_TIMEOUT_MS, 60000);
const connectTimeout = positiveInteger(process.env.DB_CONNECT_TIMEOUT_MS, 10000);
const keepAliveInitialDelay = positiveInteger(process.env.DB_KEEP_ALIVE_DELAY_MS, 10000);
const queueLimit = positiveInteger(process.env.DB_QUEUE_LIMIT, 100);

let ssl;
if (process.env.DB_SSL === 'true') {
  ssl = {
    minVersion: 'TLSv1.2',
    rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
  };
  if (process.env.DB_SSL_CA) {
    ssl.ca = process.env.DB_SSL_CA.startsWith('-----BEGIN')
      ? process.env.DB_SSL_CA
      : fs.readFileSync(process.env.DB_SSL_CA, 'utf8');
  }
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: positiveInteger(process.env.DB_PORT, 4000),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit,
  maxIdle,
  idleTimeout,
  queueLimit,
  connectTimeout,
  enableKeepAlive: true,
  keepAliveInitialDelay,
  ssl,
  dateStrings: true,
});

pool.on('connection', (connection) => {
  connection.on('error', (err) => {
    if (isTemporaryDatabaseError(err)) {
      console.error(`Database connection interrupted (${err.code}).`);
    }
  });
});

export default pool;

export async function testConnection() {
  const [rows] = await queryWithDatabaseRetry('SELECT VERSION() AS version, DATABASE() AS db');
  return rows[0];
}

const isSafeRead = (sql) =>
  typeof sql === 'string' &&
  /^\s*(SELECT|SHOW|DESCRIBE|DESC|EXPLAIN)\b/i.test(sql) &&
  !/\b(FOR UPDATE|LOCK IN SHARE MODE|INTO)\b/i.test(sql) &&
  !/:=/.test(sql);
const retryDelay = (attempt) => Math.random() * Math.min(1000, 100 * (2 ** attempt));
const MAX_DATABASE_RETRIES = 3;

export async function queryWithDatabaseRetry(
  sql,
  params = [],
  db = pool,
  retries = 2,
  { retryWrites = false } = {}
) {
  const retryCount = Number.isInteger(retries)
    ? Math.min(MAX_DATABASE_RETRIES, Math.max(0, retries))
    : 2;
  const maxAttempts = isSafeRead(sql) || retryWrites ? retryCount + 1 : 1;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let connection;
    try {
      connection = typeof db.getConnection === 'function' ? await db.getConnection() : null;
      const result = await (connection || db).query(sql, params);
      connection?.release();
      return result;
    } catch (err) {
      if (connection) {
        if (isTemporaryDatabaseError(err) || err?.fatal) connection.destroy();
        else connection.release();
      }
      if (!isTemporaryDatabaseError(err) || attempt === maxAttempts - 1) throw err;
      await new Promise((resolve) => setTimeout(resolve, retryDelay(attempt)));
    }
  }
}
