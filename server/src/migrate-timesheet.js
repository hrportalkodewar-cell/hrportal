import mysql from 'mysql2/promise';
import defaultPool from './db.js';
import { TIMESHEET_SCHEMA } from './timesheet-schema.js';

const pool = process.env.DB_ADMIN_USER
  ? mysql.createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      user: process.env.DB_ADMIN_USER,
      password: process.env.DB_ADMIN_PASSWORD,
      database: process.env.DB_NAME,
      waitForConnections: true,
      connectionLimit: 2,
      ssl: process.env.DB_SSL === 'true' ? { minVersion: 'TLSv1.2' } : undefined,
      dateStrings: true,
    })
  : defaultPool;

async function migrate() {
  console.log('--- Kodewar HR: Migrating Daily Timesheets ---');
  for (const statement of TIMESHEET_SCHEMA) {
    await pool.query(statement);
    console.log('✓ Table ensured: hrm_timesheets');
  }
  console.log('--- Daily Timesheets Migration Complete ---');
  await pool.end();
}

migrate().catch(async (err) => {
  console.error('Timesheet migration failed:', err.message);
  try {
    await pool.end();
  } catch {
    /* noop */
  }
  process.exit(1);
});
