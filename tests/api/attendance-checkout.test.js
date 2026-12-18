import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { organizationDateTime } from '../../server/src/utils.js';

const { poolQuery } = vi.hoisted(() => ({ poolQuery: vi.fn() }));

vi.mock('../../server/src/db.js', () => ({
  default: { query: poolQuery },
  queryWithDatabaseRetry: (sql, params = []) => poolQuery(sql, params),
  testConnection: vi.fn(),
}));

const { createApp } = await import('../../server/src/create-app.js');
const app = createApp();
const password = 'isolated-test-password';
const employeeId = 1005;
const employee = {
  id: 4,
  name: 'Employee Test',
  email: 'employee@example.test',
  role: 'employee',
  employee_id: employeeId,
  avatar_color: 'indigo',
  is_active: 1,
  last_login: null,
  password_hash: '',
};
let attendance;
let timesheet;
let checkoutRaces;
let databaseDateTime;
const officeLocation = {
  latitude: 17.726296128062693,
  longitude: 83.31712589554627,
  accuracy: 10,
};

beforeAll(async () => {
  process.env.JWT_SECRET = 'aurora-hr-attendance-tests-only-secret';
  employee.password_hash = await bcrypt.hash(password, 4);
});

beforeEach(() => {
  attendance = {
    id: 81,
    employee_id: employeeId,
    check_in: '09:00:00',
    check_out: null,
    status: 'present',
    work_hours: 0,
  };
  timesheet = { id: 91, employee_id: employeeId, work_date: '2026-01-01', content: 'Completed project work.' };
  checkoutRaces = false;
  databaseDateTime = null;
  poolQuery.mockReset();
  poolQuery.mockImplementation(async (sql, params = []) => {
    const query = String(sql).replace(/\s+/g, ' ').trim();

    if (query.startsWith('SELECT DATE_FORMAT(CURDATE(),')) {
      return [databaseDateTime ? [databaseDateTime] : [], []];
    }
    if (query.startsWith('SELECT * FROM hrm_users WHERE email = ?')) return [[employee], []];
    if (query.startsWith('SELECT id, name, email, role, employee_id, avatar_color, is_active, last_login FROM hrm_users WHERE id = ?')) {
      return [[employee], []];
    }
    if (query.startsWith('SELECT permission FROM hrm_role_permissions WHERE role = ?')) {
      return [[{ permission: 'attendance.self' }], []];
    }
    if (query.startsWith('UPDATE hrm_users SET last_login = NOW()')) return [{ affectedRows: 1 }, []];
    if (query === 'SELECT * FROM hrm_attendance WHERE employee_id = ? AND date = ?') {
      return [attendance ? [{ ...attendance }] : [], []];
    }
    if (query === 'SELECT check_out FROM hrm_attendance WHERE employee_id = ? AND date = ?') {
      return [attendance ? [{ check_out: attendance.check_out }] : [], []];
    }
    if (query === 'SELECT id FROM hrm_attendance WHERE employee_id = ? AND date = ?') {
      return [attendance ? [{ id: attendance.id }] : [], []];
    }
    if (query.startsWith('INSERT INTO hrm_attendance (employee_id, date, check_in, status, work_hours)')) {
      attendance = {
        id: 81,
        employee_id: params[0],
        date: params[1],
        check_in: params[2],
        check_out: null,
        status: params[3],
        work_hours: params[4],
      };
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith('SELECT a.*, e.first_name') && query.includes('WHERE a.employee_id = ? AND a.date = ?')) {
      return [attendance ? [{ ...attendance }] : [], []];
    }
    if (query.startsWith('UPDATE hrm_attendance SET check_out = ?, work_hours = ?')) {
      if (checkoutRaces) {
        attendance.check_out = '11:00:00';
        return [{ affectedRows: 0 }, []];
      }
      if (attendance?.check_in && !attendance.check_out) {
        attendance.check_out = params[0];
        attendance.work_hours = params[1];
        return [{ affectedRows: 1 }, []];
      }
      return [{ affectedRows: 0 }, []];
    }
    if (query.startsWith('SELECT a.*, e.first_name') && query.includes('WHERE a.id = ?')) {
      return [attendance ? [{ ...attendance }] : [], []];
    }
    if (query.startsWith('SELECT id FROM hrm_timesheets WHERE employee_id = ? AND work_date = ?')) {
      return [timesheet ? [{ id: timesheet.id }] : [], []];
    }
    if (query.startsWith('SELECT work_date, content, updated_at FROM hrm_timesheets')) {
      return [timesheet ? [{ work_date: params[1], content: timesheet.content, updated_at: '2026-01-01 09:00:00' }] : [], []];
    }
    if (query.startsWith('SELECT work_date, content, created_at, updated_at FROM hrm_timesheets')) {
      return [timesheet ? [{
        work_date: timesheet.work_date,
        content: timesheet.content,
        created_at: '2026-01-01 09:00:00',
        updated_at: '2026-01-01 09:00:00',
      }] : [], []];
    }
    if (query.startsWith('INSERT INTO hrm_timesheets')) {
      timesheet = { id: 91, employee_id: params[0], work_date: params[1], content: params[2] };
      return [{ affectedRows: 1 }, []];
    }
    return [[], []];
  });
});

async function loginAsEmployee() {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email: employee.email, password });
  expect(response.status).toBe(200);
  return response.body.token;
}

describe('attendance check-out', () => {
  it('records check-in in the organization timezone, not the database server clock', async () => {
    const token = await loginAsEmployee();
    attendance = null;
    databaseDateTime = { today: '2000-01-01', now: '01:02:03' };
    const originalTimeZone = process.env.APP_TIME_ZONE;
    process.env.APP_TIME_ZONE = 'Asia/Kolkata';
    const startedAt = Date.now();

    try {
      const response = await request(app)
        .post('/api/attendance/check-in')
        .set('Authorization', `Bearer ${token}`)
        .send(officeLocation);

      const finishedAt = Date.now();
      expect(response.status).toBe(201);
      const recordedAt = `${response.body.record.date} ${response.body.record.check_in}`;
      const earliest = organizationDateTime(new Date(startedAt));
      const latest = organizationDateTime(new Date(finishedAt));
      expect(recordedAt >= `${earliest.date} ${earliest.time}`).toBe(true);
      expect(recordedAt <= `${latest.date} ${latest.time}`).toBe(true);
      expect(poolQuery.mock.calls.some(([sql]) => String(sql).startsWith('SELECT DATE_FORMAT(CURDATE(),'))).toBe(false);
    } finally {
      if (originalTimeZone === undefined) delete process.env.APP_TIME_ZONE;
      else process.env.APP_TIME_ZONE = originalTimeZone;
    }
  });

  it('rejects manually marked attendance without a check-in', async () => {
    const token = await loginAsEmployee();
    attendance.check_in = null;
    attendance.check_out = null;

    const response = await request(app)
      .post('/api/attendance/check-out')
      .set('Authorization', `Bearer ${token}`)
      .send(officeLocation);

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('You need to check in first.');
    expect(poolQuery.mock.calls.some(([sql]) =>
      String(sql).startsWith('UPDATE hrm_attendance SET check_out = ?')
    )).toBe(false);
  });

  it('checks out successfully after a valid check-in', async () => {
    const token = await loginAsEmployee();

    const response = await request(app)
      .post('/api/attendance/check-out')
      .set('Authorization', `Bearer ${token}`)
      .send(officeLocation);

    expect(response.status).toBe(200);
    expect(response.body.record.check_out).toBeTruthy();
    expect(response.body.record.work_hours).toBeGreaterThan(0);
    const updateCall = poolQuery.mock.calls.find(([sql]) =>
      String(sql).startsWith('UPDATE hrm_attendance SET check_out = ?')
    );
    expect(updateCall[0]).toContain('check_in IS NOT NULL AND check_out IS NULL');
    expect(updateCall[0]).toContain('EXISTS');
    expect(updateCall[0]).toContain('work_date = ?');
  });

  it('requires a saved timesheet before checking out', async () => {
    const token = await loginAsEmployee();
    timesheet = null;

    const response = await request(app)
      .post('/api/attendance/check-out')
      .set('Authorization', `Bearer ${token}`)
      .send(officeLocation);

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/save today’s timesheet/i);
    expect(poolQuery.mock.calls.some(([sql]) =>
      String(sql).startsWith('UPDATE hrm_attendance SET check_out = ?')
    )).toBe(false);
  });

  it('saves a trimmed timesheet entry for the organization date', async () => {
    const token = await loginAsEmployee();

    const response = await request(app)
      .post('/api/attendance/me/timesheet')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: '  Finished the daily report.  ' });

    expect(response.status).toBe(200);
    expect(response.body.timesheet.content).toBe('Finished the daily report.');
    expect(response.body.date).toBeTruthy();
  });

  it('returns all saved timesheets for the employee', async () => {
    const token = await loginAsEmployee();

    const response = await request(app)
      .get('/api/attendance/me/timesheets')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.timesheets).toHaveLength(1);
    expect(response.body.timesheets[0].content).toBe('Completed project work.');
  });

  it('rejects empty timesheet entries', async () => {
    const token = await loginAsEmployee();

    const response = await request(app)
      .post('/api/attendance/me/timesheet')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: '   ' });

    expect(response.status).toBe(400);
  });

  it('prevents editing the timesheet after checking out', async () => {
    const token = await loginAsEmployee();
    attendance.check_out = '17:00:00';

    const response = await request(app)
      .post('/api/attendance/me/timesheet')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Updated entry' });

    expect(response.status).toBe(409);
    expect(response.body.message).toMatch(/cannot be changed after you check out/i);
  });

  it('returns conflict if the attendance row is already checked out', async () => {
    const token = await loginAsEmployee();
    attendance.check_out = '17:00:00';

    const response = await request(app)
      .post('/api/attendance/check-out')
      .set('Authorization', `Bearer ${token}`)
      .send(officeLocation);

    expect(response.status).toBe(409);
    expect(response.body.message).toBe('You have already checked out today.');
  });

  it('rejects the losing request when another check-out wins the update race', async () => {
    const token = await loginAsEmployee();
    checkoutRaces = true;

    const response = await request(app)
      .post('/api/attendance/check-out')
      .set('Authorization', `Bearer ${token}`)
      .send(officeLocation);

    expect(response.status).toBe(409);
    expect(response.body.message).toBe('You have already checked out today.');
    expect(attendance.check_out).toBe('11:00:00');
  });
});
