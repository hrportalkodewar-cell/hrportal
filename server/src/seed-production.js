
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import pool from './db.js';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_KEYS,
  ROLES,
} from './permissions.js';

const accounts = [
  {
    name: 'Super Admin',
    email: 'admin.kodewar@gmail.com',
    role: 'super_admin',
    password: process.env.SEED_SUPER_ADMIN_PASSWORD,
    color: 'violet',
  },
  {
    name: 'CEO',
    email: 'ceo.kodewar@gmail.com',
    role: 'ceo',
    password: process.env.SEED_CEO_PASSWORD,
    color: 'indigo',
  },
  {
    name: 'Administration',
    email: 'office.kodewar@gmail.com',
    role: 'administration',
    password: process.env.SEED_ADMINISTRATION_PASSWORD,
    color: 'emerald',
  },
  {
    name: 'HR',
    email: 'hr.kodewar@gmail.com',
    role: 'hr',
    password: process.env.SEED_HR_PASSWORD,
    color: 'sky',
  },
];

async function seedProduction() {
  let connection;
  let transactionStarted = false;

  try {
    if (process.env.DB_NAME !== 'Hr-portal') {
      throw new Error('Incorrect database. Expected Hr-portal.');
    }

    for (const account of accounts) {
      if (!account.password) {
        throw new Error(`Missing password for ${account.role} in .env`);
      }
    }

    connection = await pool.getConnection();

    const [[database]] = await connection.query(
      'SELECT DATABASE() AS db'
    );

    if (database.db !== 'Hr-portal') {
      throw new Error(`Connected to ${database.db}, not Hr-portal.`);
    }

    const [[users]] = await connection.query(
      'SELECT COUNT(*) AS total FROM hrm_users'
    );

    const [[permissions]] = await connection.query(
      'SELECT COUNT(*) AS total FROM hrm_role_permissions'
    );

    if (Number(users.total) !== 0 || Number(permissions.total) !== 0) {
      throw new Error(
        'User or permission records already exist. Aborting to avoid duplicates.'
      );
    }

    await connection.beginTransaction();
    transactionStarted = true;

    for (const account of accounts) {
      const passwordHash = await bcrypt.hash(account.password, 10);

      await connection.query(
        `INSERT INTO hrm_users
          (name, email, password_hash, role, employee_id, avatar_color, is_active)
         VALUES (?, ?, ?, ?, NULL, ?, 1)`,
        [
          account.name,
          account.email,
          passwordHash,
          account.role,
          account.color,
        ]
      );

      console.log(`Created account: ${account.email}`);
    }

    // Restore the application's default role permissions.
    for (const role of ROLES.map((item) => item.key)) {
      const defaultPermissions = DEFAULT_ROLE_PERMISSIONS[role] || [];

      const recruitmentPermissions =
        role === 'super_admin'
          ? PERMISSION_KEYS.filter((key) => key.startsWith('recruitment.'))
          : defaultPermissions.filter((key) => key.startsWith('recruitment.'));

      const allPermissions = [
        ...new Set([...defaultPermissions, ...recruitmentPermissions]),
      ];

      for (const permission of allPermissions) {
        await connection.query(
          `INSERT INTO hrm_role_permissions (role, permission)
           VALUES (?, ?)`,
          [role, permission]
        );
      }
    }

    await connection.commit();
    transactionStarted = false;

    const [[result]] = await connection.query(
      'SELECT COUNT(*) AS total FROM hrm_users'
    );

    console.log(`Production seed completed. User accounts: ${result.total}`);
  } catch (error) {
    if (connection && transactionStarted) {
      await connection.rollback();
    }

    console.error('Production seed failed:', error.message);
    process.exitCode = 1;
  } finally {
    connection?.release();
    await pool.end();
  }
}

seedProduction();
