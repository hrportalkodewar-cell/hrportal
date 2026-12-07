import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { DEFAULT_ROLE_PERMISSIONS } from '../../server/src/permissions.js';

const { poolQuery } = vi.hoisted(() => ({ poolQuery: vi.fn() }));

vi.mock('../../server/src/db.js', () => ({
  default: { query: poolQuery },
  queryWithDatabaseRetry: (sql, params = []) => poolQuery(sql, params),
  testConnection: vi.fn(),
}));

const { createApp } = await import('../../server/src/app.js');
const app = createApp();
const password = 'isolated-test-password';
const seedUsers = [
  { id: 1, name: 'Super Admin', email: 'super_admin@example.test', role: 'super_admin' },
  { id: 2, name: 'CEO', email: 'ceo@example.test', role: 'ceo' },
  { id: 3, name: 'HR', email: 'hr@example.test', role: 'hr' },
  { id: 4, name: 'Employee', email: 'employee@example.test', role: 'employee' },
];
let users;
let passwordHash;

const makeUser = (user) => ({
  ...user,
  employee_id: null,
  avatar_color: 'indigo',
  is_active: 1,
  last_login: null,
  password_hash: passwordHash,
});

beforeAll(async () => {
  process.env.JWT_SECRET = 'aurora-hr-users-tests-only-secret';
  passwordHash = await bcrypt.hash(password, 4);
});

beforeEach(() => {
  users = seedUsers.map(makeUser);
  poolQuery.mockReset();
  poolQuery.mockImplementation(async (sql, params = []) => {
    const query = String(sql).replace(/\s+/g, ' ').trim();

    if (query.includes('FROM hrm_users WHERE email = ?')) {
      return [users.filter((user) => user.email === params[0]), []];
    }
    if (query.includes('FROM hrm_role_permissions WHERE role = ?')) {
      return [(DEFAULT_ROLE_PERMISSIONS[params[0]] || []).map((permission) => ({ permission })), []];
    }
    if (query.includes('FROM hrm_users WHERE id = ? LIMIT 1')) {
      return [users.filter((user) => user.id === Number(params[0])), []];
    }
    if (query.startsWith('SELECT * FROM hrm_users WHERE id = ?')) {
      return [users.filter((user) => user.id === Number(params[0])), []];
    }
    if (query.startsWith('SELECT id, name, role FROM hrm_users WHERE id = ?')) {
      return [users.filter((user) => user.id === Number(params[0])), []];
    }
    if (query.startsWith('SELECT id FROM hrm_employees WHERE id = ?')) {
      return [Number(params[0]) === 1005 ? [{ id: 1005 }] : [], []];
    }
    if (query.startsWith('SELECT id FROM hrm_users WHERE employee_id = ?')) {
      return [[], []];
    }
    if (query.includes("COUNT(*) AS count FROM hrm_users WHERE role = 'super_admin'")) {
      return [[{ count: users.filter((user) => user.role === 'super_admin' && user.is_active === 1).length }], []];
    }
    if (query.startsWith('SELECT u.id, u.name, u.email, u.role')) {
      const user = users.find((item) => item.id === Number(params[0]));
      return [user ? [{
        ...user,
        employee_code: null,
        employee_name: null,
        designation: null,
        department_name: null,
      }] : [], []];
    }
    if (query.startsWith('UPDATE hrm_users SET last_login = NOW()')) {
      return [{ affectedRows: 1 }, []];
    }
    const updateMatch = query.match(/^UPDATE hrm_users SET (.+) WHERE id = \?$/);
    if (updateMatch) {
      const columns = updateMatch[1].split(',').map((assignment) => assignment.split(' = ')[0]);
      const id = Number(params[columns.length]);
      const user = users.find((item) => item.id === id);
      if (user) columns.forEach((column, index) => { user[column] = params[index]; });
      return [{ affectedRows: user ? 1 : 0 }, []];
    }
    if (query.startsWith('DELETE FROM hrm_users WHERE id = ?')) {
      users = users.filter((user) => user.id !== Number(params[0]));
      return [{ affectedRows: 1 }, []];
    }
    return [{ affectedRows: 1, insertId: 9001 }, []];
  });
});

async function tokenFor(role) {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email: `${role}@example.test`, password });
  expect(response.status).toBe(200);
  return response.body.token;
}

describe('user management role authorization', () => {
  it('returns a user-friendly 503 when login cannot reach the database', async () => {
    const failure = Object.assign(new Error('database lookup failed'), { code: 'ENOTFOUND' });
    poolQuery.mockRejectedValueOnce(failure);

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'hr@example.test', password });

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ message: 'Database temporarily unavailable. Please try again.' });
    expect(response.headers['retry-after']).toBe('3');
  });

  it('keeps HR user administration separate from role permission management', async () => {
    const token = await tokenFor('hr');

    const response = await request(app)
      .get('/api/access')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(DEFAULT_ROLE_PERMISSIONS.hr).toContain('users.manage');
    expect(DEFAULT_ROLE_PERMISSIONS.hr).not.toContain('roles.manage');
  });

  it('keeps Administration document access view-and-verify only by default', () => {
    expect(DEFAULT_ROLE_PERMISSIONS.administration).toContain('documents.view');
    expect(DEFAULT_ROLE_PERMISSIONS.administration).toContain('documents.verify');
    expect(DEFAULT_ROLE_PERMISSIONS.administration).not.toContain('documents.manage');
  });

  it('grants Administration payroll viewing and approval without payroll management', () => {
    expect(DEFAULT_ROLE_PERMISSIONS.administration).toContain('payroll.view_all');
    expect(DEFAULT_ROLE_PERMISSIONS.administration).toContain('payroll.approve');
    expect(DEFAULT_ROLE_PERMISSIONS.administration).not.toContain('payroll.manage');
  });

  it('blocks HR from promoting their own account to super_admin', async () => {
    const token = await tokenFor('hr');

    const response = await request(app)
      .patch('/api/users/3')
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'super_admin' });

    expect(response.status).toBe(403);
    expect(users.find((user) => user.id === 3).role).toBe('hr');
  });

  it('blocks HR from resetting a super admin password', async () => {
    const token = await tokenFor('hr');

    const response = await request(app)
      .post('/api/users/1/reset-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ newPassword: 'new-secure-password' });

    expect(response.status).toBe(403);
  });

  it('blocks HR from deleting the CEO', async () => {
    const token = await tokenFor('hr');

    const response = await request(app)
      .delete('/api/users/2')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(users.some((user) => user.id === 2)).toBe(true);
  });

  it('blocks HR from editing or deactivating the CEO', async () => {
    const token = await tokenFor('hr');

    const response = await request(app)
      .patch('/api/users/2')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Changed CEO', is_active: false });

    expect(response.status).toBe(403);
    expect(users.find((user) => user.id === 2)).toMatchObject({ name: 'CEO', is_active: 1 });
  });

  it('does not allow a super admin to change their own role', async () => {
    const token = await tokenFor('super_admin');

    const response = await request(app)
      .patch('/api/users/1')
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'hr' });

    expect(response.status).toBe(403);
    expect(users.find((user) => user.id === 1).role).toBe('super_admin');
  });

  it('allows a super admin to change another role, reset a super admin password, and delete the CEO', async () => {
    const token = await tokenFor('super_admin');

    const promotion = await request(app)
      .patch('/api/users/4')
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'super_admin' });
    const reset = await request(app)
      .post('/api/users/1/reset-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ newPassword: 'new-secure-password' });
    const deletion = await request(app)
      .delete('/api/users/2')
      .set('Authorization', `Bearer ${token}`);

    expect(promotion.status).toBe(200);
    expect(users.find((user) => user.id === 4).role).toBe('super_admin');
    expect(reset.status).toBe(200);
    expect(deletion.status).toBe(200);
    expect(users.some((user) => user.id === 2)).toBe(false);
  });

  it('rejects non-boolean is_active and employee IDs that do not exist', async () => {
    const token = await tokenFor('super_admin');

    const invalidActive = await request(app)
      .patch('/api/users/4')
      .set('Authorization', `Bearer ${token}`)
      .send({ is_active: 'false' });
    const invalidEmployee = await request(app)
      .patch('/api/users/4')
      .set('Authorization', `Bearer ${token}`)
      .send({ employee_id: 9999 });

    expect(invalidActive.status).toBe(400);
    expect(users.find((user) => user.id === 4).is_active).toBe(1);
    expect(invalidEmployee.status).toBe(400);
  });
});
