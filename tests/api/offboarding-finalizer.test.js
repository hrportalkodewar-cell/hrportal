import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';

const { poolQuery, connection } = vi.hoisted(() => {
  const poolQuery = vi.fn();
  return {
    poolQuery,
    connection: {
      query: vi.fn((...args) => poolQuery(...args)),
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
    },
  };
});

vi.mock('../../server/src/db.js', () => ({
  default: {
    query: poolQuery,
    getConnection: vi.fn(async () => connection),
  },
  queryWithDatabaseRetry: (sql, params = []) => poolQuery(sql, params),
  testConnection: vi.fn(),
}));

const { finalizeDueResignations } = await import('../../server/src/services/offboarding.js');
const { createApp } = await import('../../server/src/app.js');
const app = createApp();

const admin = {
  id: 1,
  name: 'Admin Test',
  email: 'admin@example.test',
  role: 'super_admin',
  employee_id: null,
  avatar_color: 'indigo',
  is_active: 1,
  last_login: null,
  password_hash: '',
};
const password = 'isolated-test-password';
let today;
let resignation;
let employee;
let noticePeriod;
let failNoticePeriodInsert;
let transactionSnapshot;

const eligibleForFinalization = (lwd) =>
  resignation.status === 'approved' &&
  resignation.approved_last_working_day < lwd &&
  (employee.status !== 'inactive' || noticePeriod.status !== 'completed');

beforeAll(async () => {
  process.env.JWT_SECRET = 'aurora-hr-offboarding-tests-only-secret';
  admin.password_hash = await bcrypt.hash(password, 4);
});

beforeEach(() => {
  today = '2026-03-10';
  resignation = {
    id: 71,
    employee_id: 501,
    status: 'approved',
    proposed_last_working_day: '2026-03-09',
    approved_last_working_day: '2026-03-09',
  };
  employee = { id: 501, status: 'active' };
  noticePeriod = { resignation_id: 71, status: 'serving', approved_lwd: null };
  failNoticePeriodInsert = false;
  transactionSnapshot = null;
  connection.query.mockClear();
  connection.beginTransaction.mockReset().mockImplementation(async () => {
    transactionSnapshot = {
      resignation: resignation ? { ...resignation } : null,
      noticePeriod: noticePeriod ? { ...noticePeriod } : null,
    };
  });
  connection.commit.mockReset().mockResolvedValue(undefined);
  connection.rollback.mockReset().mockImplementation(async () => {
    resignation = transactionSnapshot?.resignation ? { ...transactionSnapshot.resignation } : null;
    noticePeriod = transactionSnapshot?.noticePeriod ? { ...transactionSnapshot.noticePeriod } : null;
  });
  connection.release.mockReset();
  poolQuery.mockReset();
  poolQuery.mockImplementation(async (sql, params = []) => {
    const query = String(sql).replace(/\s+/g, ' ').trim();

    if (query === 'SELECT DATE_FORMAT(CURDATE(), \'%Y-%m-%d\') AS today') {
      return [[{ today }], []];
    }
    if (query.startsWith('SELECT * FROM hrm_users WHERE email = ?')) return [[admin], []];
    if (query.startsWith('SELECT id, name, email, role, employee_id, avatar_color, is_active, last_login FROM hrm_users WHERE id = ?')) {
      return [[admin], []];
    }
    if (query.startsWith('UPDATE hrm_users SET last_login = NOW()')) return [{ affectedRows: 1 }, []];
    if (query.startsWith('SELECT id FROM employee_resignations WHERE employee_id = ?')) {
      const activeStatuses = ['pending', 'under_review', 'clarification_requested', 'approved'];
      return [resignation && resignation.employee_id === Number(params[0]) &&
        activeStatuses.includes(resignation.status)
        ? [{ id: resignation.id }]
        : [], []];
    }
    if (query.startsWith('INSERT INTO employee_resignations')) {
      resignation = {
        id: 72,
        employee_id: Number(params[0]),
        resignation_date: params[1],
        proposed_last_working_day: params[2],
        status: 'pending',
      };
      return [{ affectedRows: 1, insertId: resignation.id }, []];
    }
    if (query.startsWith('INSERT INTO notice_period_records')) {
      if (failNoticePeriodInsert) {
        const error = new Error('Simulated notice period insert failure.');
        error.status = 409;
        throw error;
      }
      noticePeriod = {
        resignation_id: Number(params[0]),
        employee_id: Number(params[1]),
        status: 'serving',
      };
      return [{ affectedRows: 1, insertId: 81 }, []];
    }
    if (query.startsWith('SELECT * FROM employee_resignations WHERE id = ?')) {
      return [[resignation], []];
    }
    if (query.startsWith('UPDATE employee_resignations SET status = ?')) {
      Object.assign(resignation, {
        status: params[0],
        approved_last_working_day: params[1],
        clarification_notes: params[2],
      });
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith("UPDATE notice_period_records SET approved_lwd = ?, status = 'serving'")) {
      noticePeriod.approved_lwd = params[0];
      noticePeriod.status = 'serving';
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith("SELECT er.id FROM employee_resignations er")) {
      const requestedId = params[1];
      return [eligibleForFinalization(params[0]) &&
        (requestedId === undefined || Number(requestedId) === resignation.id)
        ? [{ id: resignation.id }]
        : [], []];
    }
    if (query.includes('FROM employee_resignations er') && query.endsWith('FOR UPDATE')) {
      return [Number(params[0]) === resignation.id && eligibleForFinalization(params[1])
        ? [{ employee_id: employee.id }]
        : [], []];
    }
    if (query.startsWith("UPDATE hrm_employees SET status = 'inactive'")) {
      employee.status = 'inactive';
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith("UPDATE notice_period_records SET status = 'completed'")) {
      noticePeriod.status = 'completed';
      return [{ affectedRows: 1 }, []];
    }
    return [{ affectedRows: 1, insertId: 1 }, []];
  });
});

async function adminToken() {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email: admin.email, password });
  expect(response.status).toBe(200);
  return response.body.token;
}

describe('offboarding finalizer', () => {
  it('keeps the employee active before the approved last working day', async () => {
    resignation.approved_last_working_day = '2026-03-11';

    await expect(finalizeDueResignations()).resolves.toEqual({ finalized: 0 });

    expect(employee.status).toBe('active');
    expect(noticePeriod.status).toBe('serving');
  });

  it('keeps the employee active on the approved last working day', async () => {
    resignation.approved_last_working_day = today;

    await expect(finalizeDueResignations()).resolves.toEqual({ finalized: 0 });

    expect(employee.status).toBe('active');
    expect(noticePeriod.status).toBe('serving');
  });

  it('finalizes on the day after the approved last working day', async () => {
    resignation.approved_last_working_day = '2026-03-09';

    await expect(finalizeDueResignations()).resolves.toEqual({ finalized: 1 });

    expect(employee.status).toBe('inactive');
    expect(noticePeriod.status).toBe('completed');
    expect(connection.commit).toHaveBeenCalledOnce();
  });

  it('finalizes a resignation immediately when HR approves it retroactively', async () => {
    const token = await adminToken();
    resignation.status = 'pending';
    resignation.approved_last_working_day = null;

    const response = await request(app)
      .patch(`/api/offboarding/resignations/${resignation.id}/review`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'approved', approved_last_working_day: '2026-03-09' });

    expect(response.status).toBe(200);
    expect(employee.status).toBe('inactive');
    expect(noticePeriod).toMatchObject({ status: 'completed', approved_lwd: '2026-03-09' });
  });

  it('does not reprocess a resignation on repeated runs', async () => {
    await expect(finalizeDueResignations()).resolves.toEqual({ finalized: 1 });
    await expect(finalizeDueResignations()).resolves.toEqual({ finalized: 0 });

    expect(connection.commit).toHaveBeenCalledOnce();
    expect(poolQuery.mock.calls.filter(([sql]) =>
      String(sql).startsWith("UPDATE hrm_employees SET status = 'inactive'")
    )).toHaveLength(1);
    expect(poolQuery.mock.calls.filter(([sql]) =>
      String(sql).startsWith("UPDATE notice_period_records SET status = 'completed'")
    )).toHaveLength(1);
  });
});

describe('resignation submission', () => {
  it('rolls back a resignation when its notice period insert fails and allows retry', async () => {
    const token = await adminToken();
    resignation = null;
    noticePeriod = null;
    failNoticePeriodInsert = true;
    const payload = {
      employee_id: employee.id,
      resignation_date: '2026-03-01',
      proposed_last_working_day: '2026-04-01',
      reason: 'Personal reasons',
    };

    const failed = await request(app)
      .post('/api/offboarding/resignations')
      .set('Authorization', `Bearer ${token}`)
      .send(payload);

    expect(failed.status).toBe(409);
    expect(resignation).toBeNull();
    expect(noticePeriod).toBeNull();
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.release).toHaveBeenCalledOnce();

    failNoticePeriodInsert = false;
    const retried = await request(app)
      .post('/api/offboarding/resignations')
      .set('Authorization', `Bearer ${token}`)
      .send(payload);

    expect(retried.status).toBe(201);
    expect(retried.body).toMatchObject({
      id: 72,
      message: 'Resignation submitted successfully. Notice period record initiated.',
    });
    expect(resignation).toMatchObject({ id: 72, employee_id: employee.id, status: 'pending' });
    expect(noticePeriod).toMatchObject({ resignation_id: 72, employee_id: employee.id, status: 'serving' });
    expect(connection.commit).toHaveBeenCalledOnce();
  });
});
