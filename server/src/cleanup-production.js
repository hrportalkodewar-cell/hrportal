
import 'dotenv/config';
import pool from './db.js';

async function cleanupProduction() {
  let connection;
  let transactionStarted = false;
  let foreignKeysDisabled = false;

  try {
    if (process.env.DB_NAME !== 'Hr-portal') {
      throw new Error('Incorrect DB_NAME. Expected Hr-portal.');
    }

    if (process.env.CONFIRM_PRODUCTION_RESET !== 'YES') {
      throw new Error('Set CONFIRM_PRODUCTION_RESET=YES in .env first.');
    }

    connection = await pool.getConnection();

    const [[database]] = await connection.query(
      'SELECT DATABASE() AS db'
    );

    if (database.db !== 'Hr-portal') {
      throw new Error(`Connected to ${database.db}, not Hr-portal.`);
    }

    const [tables] = await connection.query(
      `SELECT TABLE_NAME
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_TYPE = 'BASE TABLE'
       ORDER BY TABLE_NAME`
    );

    console.log(`Database: ${database.db}`);
    console.log(`Tables to clear: ${tables.length}`);

    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    foreignKeysDisabled = true;

    await connection.beginTransaction();
    transactionStarted = true;

    for (const { TABLE_NAME } of tables) {
      const safeName = TABLE_NAME.replace(/`/g, '``');

      await connection.query(`DELETE FROM \`${safeName}\``);
      console.log(`Cleared: ${TABLE_NAME}`);
    }

    await connection.commit();
    transactionStarted = false;

    console.log('Production cleanup completed successfully.');
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error('Rollback failed:', rollbackError.message);
      }
    }

    console.error('Cleanup failed:', error.message);
    process.exitCode = 1;
  } finally {
    if (connection) {
      if (foreignKeysDisabled) {
        try {
          await connection.query('SET FOREIGN_KEY_CHECKS = 1');
        } catch (error) {
          console.error('Could not restore foreign-key checks:', error.message);
          process.exitCode = 1;
        }
      }

      connection.release();
    }

    await pool.end();
  }
}

cleanupProduction();
