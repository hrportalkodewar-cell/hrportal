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

const { createApp } = await import('../../server/src/app.js');
const app = createApp();
const password = 'payroll-attendance-test-password';
const admin = {
  id: 1,
  name: 'Payroll Admin',
  email: 'payroll-admin@example.test',
  role: 'super_admin',
  employee_id: null,
  avatar_color: 'indigo',
  is_active: 1,
  last_login: null,
  password_hash: '',
};
const employee = {
  id: 42,
  employee_code: 'EMP-042',
  first_name: 'Asha',
  last_name: 'Test',
  status: 'active',
  salary: 245004,
  join_date: '2026-01-01',
  department_id: 2,
};
const decemberWeekdays = () => {
  const dates = [];
  for (let day = 1; day <= 31; day++) {
    const date = `2026-12-${String(day).padStart(2, '0')}`;
    if (![0, 6].includes(new Date(`${date}T00:00:00`).getDay())) dates.push(date);
  }
  return dates;
};

let today;
let attendanceRows;
let publicHolidayDates;
let holidayRows;
let insertedPayroll;
let approvalPayroll;
let paymentPayroll;
let approvalsUpdated;
let draftPayroll;
let recalculationUpdate;
let draftEditRow;
let draftEditUpdate;
let payrollCountForMonth;
let pendingLeaveCount;
let pendingLeaveRows;
let existingEmployeePayroll;
let draftRegenerationUpdate;
let unverifiedDraftUpdate;

beforeAll(async () => {
  process.env.JWT_SECRET = 'aurora-hr-payroll-attendance-test-secret';
  admin.password_hash = await bcrypt.hash(password, 4);
});

beforeEach(() => {
  today = '2027-01-01';
  employee.salary = 245004;
  attendanceRows = decemberWeekdays().map((date) => ({ date, status: 'present' }));
  publicHolidayDates = [];
  holidayRows = [];
  insertedPayroll = null;
  approvalPayroll = null;
  paymentPayroll = null;
  approvalsUpdated = false;
  draftPayroll = null;
  recalculationUpdate = null;
  draftEditRow = null;
  draftEditUpdate = null;
  payrollCountForMonth = 0;
  pendingLeaveCount = 0;
  pendingLeaveRows = [];
  existingEmployeePayroll = null;
  draftRegenerationUpdate = null;
  unverifiedDraftUpdate = null;
  connection.query.mockClear();
  connection.beginTransaction.mockReset().mockResolvedValue(undefined);
  connection.commit.mockReset().mockResolvedValue(undefined);
  connection.rollback.mockReset().mockResolvedValue(undefined);
  connection.release.mockReset();
  poolQuery.mockReset();
  poolQuery.mockImplementation(async (sql, params = []) => {
    const query = String(sql).replace(/\s+/g, ' ').trim();

    if (query.startsWith('SELECT * FROM hrm_users WHERE email = ?')) return [[admin], []];
    if (query.startsWith('SELECT id, name, email, role, employee_id, avatar_color, is_active, last_login FROM hrm_users WHERE id = ?')) {
      return [[admin], []];
    }
    if (query.startsWith('UPDATE hrm_users SET last_login = NOW()')) return [{ affectedRows: 1 }, []];
    if (query.startsWith("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today")) {
      return [[{ today }], []];
    }
    if (query.startsWith('SELECT e.*, d.name AS department_name FROM hrm_employees')) {
      return [[employee], []];
    }
    if (query.includes('JOIN employee_resignations er')) return [[], []];
    if (query.includes('MAX(approved_last_working_day)')) return [[], []];
    if (query.startsWith('SELECT holiday_date FROM hrm_public_holidays')) {
      const [first, last] = params;
      return [publicHolidayDates
        .filter((date) => date >= first && date <= last)
        .map((holiday_date) => ({ holiday_date })), []];
    }
    if (query.startsWith('SELECT id, holiday_date, name FROM hrm_public_holidays ORDER BY')) {
      return [holidayRows, []];
    }
    if (query.startsWith('INSERT INTO hrm_public_holidays')) {
      const [holiday_date, name] = params;
      if (holidayRows.some((holiday) => holiday.holiday_date === holiday_date)) {
        throw Object.assign(new Error('Duplicate holiday'), { code: 'ER_DUP_ENTRY' });
      }
      const id = holidayRows.reduce((max, holiday) => Math.max(max, holiday.id), 0) + 1;
      holidayRows.push({ id, holiday_date, name });
      return [{ insertId: id, affectedRows: 1 }, []];
    }
    if (query.startsWith('SELECT id, holiday_date, name FROM hrm_public_holidays WHERE id = ?')) {
      return [holidayRows.filter((holiday) => holiday.id === Number(params[0])), []];
    }
    if (query.startsWith('DELETE FROM hrm_public_holidays WHERE id = ?')) {
      holidayRows = holidayRows.filter((holiday) => holiday.id !== Number(params[0]));
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith('SELECT date, status FROM hrm_attendance')) {
      const [employeeId, first, last] = params;
      return [attendanceRows.filter((row) =>
        Number(employeeId) === employee.id && row.date >= first && row.date <= last
      ), []];
    }
    if (query.startsWith('SELECT type, start_date, end_date, status FROM hrm_leaves')) return [[], []];
    if (query.startsWith('SELECT id, type, start_date, end_date FROM hrm_leaves')) return [pendingLeaveRows, []];
    if (query.startsWith('SELECT id, status, paid_at FROM hrm_payroll WHERE employee_id')) {
      return [existingEmployeePayroll ? [{ ...existingEmployeePayroll }] : [], []];
    }
    if (query.startsWith('SELECT id, status, paid_at FROM hrm_payroll')) return [[], []];
    if (query.startsWith('SELECT COUNT(*) AS count FROM hrm_payroll WHERE month = ?')) {
      return [[{ count: payrollCountForMonth }], []];
    }
    if (query.includes('FROM hrm_leaves') && query.includes("status = 'pending'")) {
      return [[{ count: pendingLeaveCount }], []];
    }
    if (query.startsWith('INSERT INTO hrm_payroll')) {
      insertedPayroll = params;
      return [{ insertId: 99, affectedRows: 1 }, []];
    }
    if (query.startsWith('UPDATE hrm_payroll SET attendance_review_required=1')) {
      unverifiedDraftUpdate = { query, params };
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith('UPDATE hrm_payroll SET basic=?') && query.includes('AND paid_at IS NULL')) {
      draftRegenerationUpdate = { query, params };
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith('SELECT * FROM hrm_payroll WHERE id = ? FOR UPDATE')) {
      return [draftPayroll ? [{ ...draftPayroll }] : [], []];
    }
    if (query.startsWith('SELECT p.*, e.first_name')) {
      return [draftEditRow ? [{ ...draftEditRow }] : [], []];
    }
    if (query.startsWith('UPDATE hrm_payroll SET basic=?')) {
      recalculationUpdate = { query, params };
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith('UPDATE hrm_payroll SET hra=?')) {
      draftEditUpdate = { query, params };
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith('SELECT * FROM hrm_payroll WHERE id = ? AND status = ?')) {
      return [approvalPayroll ? [{ ...approvalPayroll }] : [], []];
    }
    if (query.startsWith('SELECT * FROM hrm_payroll WHERE id = ?')) {
      return [paymentPayroll ? [{ ...paymentPayroll }] : [], []];
    }
    if (query.startsWith("UPDATE hrm_payroll SET status='approved'")) {
      approvalsUpdated = true;
      return [{ affectedRows: 1 }, []];
    }
    return [[], []];
  });
});

async function login() {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email: admin.email, password });
  expect(response.status).toBe(200);
  return response.body.token;
}

describe('attendance-based payroll', () => {
  it('previews December 1 earnings using the full month working-day denominator', async () => {
    today = '2026-12-01';
    attendanceRows = [{ date: '2026-12-01', status: 'present' }];
    const token = await login();

    const response = await request(app)
      .get('/api/payroll/preview')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      month: '2026-12',
      cutoffDate: '2026-12-01',
      scheduledWorkingDays: 23,
    });
    expect(response.body.employees[0]).toMatchObject({
      payable_days: 1,
      scheduled_working_days: 23,
      estimated_basic: 887.7,
    });
  });

  it('keeps current-month generation available when readiness checks need review', async () => {
    today = '2026-12-01';
    attendanceRows = [];
    pendingLeaveCount = 1;
    employee.salary = 0;
    const token = await login();
    const response = await request(app)
      .get('/api/payroll/eligible?month=2026-12')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.canGenerate).toBe(true);
    expect(response.body.attendanceFinalized).toBe(false);
    expect(response.body.pendingLeaveRequests).toBe(1);
    expect(response.body.salaryStructuresVerified).toBe(false);
  });

  it('generates current-month draft payroll using projected pay for unrecorded dates', async () => {
    today = '2026-12-01';
    attendanceRows = [{ date: '2026-12-01', status: 'present' }];
    const token = await login();

    const response = await request(app)
      .post('/api/payroll/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ month: '2026-12' });

    expect(response.status).toBe(201);
    expect(response.body.created).toBe(1);
    expect(insertedPayroll[2]).toBe(20417);
    expect(insertedPayroll[35]).toBe(22);
    expect(insertedPayroll[36]).toBe(1);
  });

  it('disables generation for future months', async () => {
    today = '2026-12-01';
    attendanceRows = [];
    const token = await login();

    const readiness = await request(app)
      .get('/api/payroll/eligible?month=2027-01')
      .set('Authorization', `Bearer ${token}`);
    expect(readiness.status).toBe(200);
    expect(readiness.body.canGenerate).toBe(false);
    expect(readiness.body.count).toBe(1);

    const response = await request(app)
      .post('/api/payroll/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ month: '2027-01' });

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/current or a previous month/);
    expect(insertedPayroll).toBeNull();
  });

  it.each([
    ['all 23 payable days', null, 20417, 0, 153.13, 20263.87],
    ['22 payable days with one confirmed absence', 'absent', 19529.3, 0, 146.47, 19382.83],
  ])('generates attendance-prorated basic pay for %s', async (_label, finalDayStatus, expectedBasic, expectedLop, expectedDeductions, expectedNet) => {
    if (finalDayStatus) attendanceRows[attendanceRows.length - 1].status = finalDayStatus;
    const token = await login();

    const response = await request(app)
      .post('/api/payroll/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ month: '2026-12' });

    expect(response.status).toBe(201);
    expect(response.body.created).toBe(1);
    expect(insertedPayroll[2]).toBe(expectedBasic);
    expect(insertedPayroll[19]).toBe(expectedLop);
    expect(insertedPayroll[5]).toBe(expectedDeductions);
    expect(insertedPayroll[6]).toBe(expectedNet);
    expect(insertedPayroll[23]).toBe(23);
    expect(insertedPayroll[30]).toBe(finalDayStatus ? 22 : 23);
    const insertQuery = poolQuery.mock.calls.find(([sql]) =>
      String(sql).startsWith('INSERT INTO hrm_payroll')
    )[0];
    expect((String(insertQuery).match(/\?/g) || []).length).toBe(insertedPayroll.length);
  });

  it('generates a draft when attendance is unresolved and flags it for review', async () => {
    attendanceRows = attendanceRows.filter((row) => row.date !== '2026-12-01');
    const token = await login();

    const generation = await request(app)
      .post('/api/payroll/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ month: '2026-12' });

    expect(generation.status).toBe(201);
    expect(generation.body.created).toBe(1);
    expect(insertedPayroll[35]).toBe(1);
    expect(insertedPayroll[36]).toBe(1);
  });

  it('generates a draft with pending leave requests and flags it for review', async () => {
    pendingLeaveCount = 2;
    pendingLeaveRows = [{
      id: 11,
      type: 'annual',
      start_date: '2026-12-02',
      end_date: '2026-12-03',
    }];
    const token = await login();
    const response = await request(app)
      .post('/api/payroll/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ month: '2026-12' });

    expect(response.status).toBe(201);
    expect(response.body.created).toBe(1);
    expect(insertedPayroll[36]).toBe(1);
  });

  it('updates an existing draft instead of inserting a duplicate', async () => {
    payrollCountForMonth = 1;
    existingEmployeePayroll = { id: 123, status: 'draft', paid_at: null };
    const token = await login();
    const response = await request(app)
      .post('/api/payroll/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ month: '2026-12' });

    expect(response.status).toBe(201);
    expect(response.body.created).toBe(0);
    expect(response.body.updated).toBe(1);
    expect(draftRegenerationUpdate).not.toBeNull();
    expect(insertedPayroll).toBeNull();
  });

  it.each(['approved', 'paid'])('protects existing %s payroll during regeneration', async (status) => {
    payrollCountForMonth = 1;
    existingEmployeePayroll = { id: 123, status, paid_at: status === 'paid' ? '2026-12-31' : null };
    const token = await login();
    const response = await request(app)
      .post('/api/payroll/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ month: '2026-12' });

    expect(response.status).toBe(201);
    expect(response.body.skippedProtected).toBe(1);
    expect(draftRegenerationUpdate).toBeNull();
    expect(insertedPayroll).toBeNull();
  });

  it('does not allow approval before the payroll month is complete', async () => {
    today = '2026-12-01';
    approvalPayroll = {
      id: 99,
      month: '2026-12',
      status: 'draft',
      unresolved_attendance_days: 0,
      net_pay: 1000,
      gross_salary: 1000,
      deductions: 0,
      basic: 1000,
      salary_snapshot: employee.salary,
      attendance_review_required: 0,
      allowances: 0,
      bonus: 0,
      incentives: 0,
      overtime: 0,
    };
    const token = await login();
    const response = await request(app)
      .patch('/api/payroll/99/approve')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/after the selected month has completed/);
    expect(approvalsUpdated).toBe(false);
  });

  it('allows approval after month-end with unresolved attendance review items', async () => {
    approvalPayroll = {
      id: 99,
      month: '2026-12',
      status: 'draft',
      salary_snapshot: employee.salary,
      unresolved_attendance_days: 19,
      attendance_review_required: 1,
      net_pay: 1000,
      gross_salary: 1000,
      deductions: 0,
      basic: 1000,
      allowances: 0,
      bonus: 0,
      incentives: 0,
      overtime: 0,
    };
    const token = await login();
    const response = await request(app)
      .patch('/api/payroll/99/approve')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.message).toMatch(/Payroll approved/);
    expect(approvalsUpdated).toBe(true);
  });

  it('skips employees without verified salary rather than creating an incorrect payslip', async () => {
    employee.salary = 0;
    const token = await login();
    const response = await request(app)
      .post('/api/payroll/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ month: '2026-12' });

    expect(response.status).toBe(201);
    expect(response.body.skippedUnverified).toBe(1);
    expect(insertedPayroll).toBeNull();
  });

  it('marks an existing draft for review if salary verification is missing', async () => {
    employee.salary = 0;
    payrollCountForMonth = 1;
    existingEmployeePayroll = { id: 123, status: 'draft', paid_at: null };
    const token = await login();
    const response = await request(app)
      .post('/api/payroll/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ month: '2026-12' });

    expect(response.status).toBe(201);
    expect(response.body.skippedUnverified).toBe(1);
    expect(unverifiedDraftUpdate).not.toBeNull();
    expect(draftRegenerationUpdate).toBeNull();
  });

  it('rejects direct generation for a future month', async () => {
    today = '2026-12-01';
    const token = await login();
    const response = await request(app)
      .post('/api/payroll/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ month: '2027-01' });

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/current or a previous month/);
    expect(insertedPayroll).toBeNull();
  });

  it('normalizes legacy zero gross and net values from basic pay and deductions', async () => {
    draftEditRow = {
      id: 99,
      employee_id: employee.id,
      month: '2026-12',
      status: 'draft',
      first_name: employee.first_name,
      last_name: employee.last_name,
      basic: 1000,
      allowances: 0,
      bonus: 0,
      incentives: 0,
      overtime: 0,
      gross_salary: 0,
      deductions: 200,
      net_pay: 0,
    };
    const token = await login();

    const response = await request(app)
      .get('/api/payroll?month=2026-12')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({
      gross_salary: 1000,
      net_pay: 800,
    });
    expect(response.body.totals).toMatchObject({
      gross: 1000,
      net: 800,
    });
  });

  it('recalculates an early draft but blocks approval before month-end', async () => {
    today = '2026-12-01';
    attendanceRows = [{ date: '2026-12-01', status: 'present' }];
    draftPayroll = {
      id: 99,
      employee_id: employee.id,
      month: '2026-12',
      status: 'draft',
      salary_snapshot: employee.salary,
      join_date_snapshot: employee.join_date,
      bonus: 0,
      incentives: 0,
      overtime: 0,
      pf: 0,
      esi: 0,
      professional_tax: 0,
      tds: 0,
      loan_deduction: 0,
      other_deduction: 0,
    };
    const token = await login();

    const recalculation = await request(app)
      .post('/api/payroll/99/recalculate')
      .set('Authorization', `Bearer ${token}`);

    expect(recalculation.status).toBe(200);
    expect(recalculation.body.net).toBe(887.7);
    expect(recalculation.body.attendanceReviewRequired).toBe(false);

    approvalPayroll = {
      id: 99,
      month: '2026-12',
      status: 'draft',
      gross_salary: 887.7,
      net_pay: 887.7,
      salary_snapshot: employee.salary,
      unresolved_attendance_days: 0,
      attendance_review_required: 0,
    };
    const approval = await request(app)
      .patch('/api/payroll/99/approve')
      .set('Authorization', `Bearer ${token}`);

    expect(approval.status).toBe(400);
    expect(approval.body.message).toMatch(/after the selected month has completed/);
    expect(approvalsUpdated).toBe(false);
  });

  it('does not approve a draft whose net salary has not been calculated', async () => {
    today = '2027-01-01';
    approvalPayroll = {
      id: 99,
      month: '2026-12',
      status: 'draft',
      gross_salary: 20417,
      net_pay: null,
      salary_snapshot: employee.salary,
      unresolved_attendance_days: 0,
      attendance_review_required: 0,
    };
    const token = await login();

    const response = await request(app)
      .patch('/api/payroll/99/approve')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/populate a valid net salary/);
    expect(approvalsUpdated).toBe(false);
  });

  it('creates, lists, and deletes public holidays and rejects duplicate dates', async () => {
    const token = await login();

    const created = await request(app)
      .post('/api/payroll/holidays')
      .set('Authorization', `Bearer ${token}`)
      .send({ holidayDate: '2026-12-25', name: 'Winter Holiday' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      id: 1,
      holiday_date: '2026-12-25',
      name: 'Winter Holiday',
    });

    const duplicate = await request(app)
      .post('/api/payroll/holidays')
      .set('Authorization', `Bearer ${token}`)
      .send({ holidayDate: '2026-12-25', name: 'Duplicate' });
    expect(duplicate.status).toBe(409);

    const listed = await request(app)
      .get('/api/payroll/holidays')
      .set('Authorization', `Bearer ${token}`);
    expect(listed.body.data).toHaveLength(1);

    const removed = await request(app)
      .delete('/api/payroll/holidays/1')
      .set('Authorization', `Bearer ${token}`);
    expect(removed.status).toBe(200);
    expect(holidayRows).toHaveLength(0);
  });

  it('prevents payment before the payroll month has ended', async () => {
    today = '2026-12-30';
    paymentPayroll = {
      id: 99,
      month: '2026-12',
      status: 'approved',
    };
    const token = await login();

    const response = await request(app)
      .patch('/api/payroll/99/pay')
      .set('Authorization', `Bearer ${token}`)
      .send({ paymentReference: 'test-reference' });

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/until the selected month has ended/);
  });

  it('recalculates a draft while preserving manual earnings and deduction adjustments', async () => {
    draftPayroll = {
      id: 99,
      employee_id: employee.id,
      month: '2026-12',
      status: 'draft',
      salary_snapshot: employee.salary,
      join_date_snapshot: employee.join_date,
      monthly_hra_snapshot: 2300,
      monthly_special_allowance_snapshot: 1000,
      monthly_other_allowance_snapshot: 500,
      bonus: 1000,
      incentives: 250,
      overtime: 300,
      pf: 100,
      esi: 50,
      professional_tax: 20,
      tds: 10,
      loan_deduction: 15,
      other_deduction: 25,
    };
    const token = await login();

    const response = await request(app)
      .post('/api/payroll/99/recalculate')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      basic: 20417,
      gross: 25767,
      deductions: 220,
      net: 25547,
      payableDays: 23,
      unresolvedAttendanceDays: 0,
    });
    expect(recalculationUpdate.params.slice(0, 8)).toEqual([
      20417, 2300, 1000, 500, 3800, 25767, 220, 25547,
    ]);
    expect(recalculationUpdate.query).not.toContain('bonus=');
    expect(recalculationUpdate.query).not.toContain('pf=');
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.release).toHaveBeenCalledOnce();
  });

  it('prorates recurring allowance values while retaining their full-month snapshots', async () => {
    draftEditRow = {
      id: 99,
      status: 'draft',
      basic: 19529.3,
      total_working_days: 23,
      total_payable_days: 22,
      hra: 0,
      special_allowance: 0,
      other_allowance: 0,
      bonus: 400,
      incentives: 100,
      overtime: 50,
      pf: 0,
      esi: 0,
      professional_tax: 0,
      tds: 0,
      loan_deduction: 0,
      other_deduction: 0,
    };
    const token = await login();

    const response = await request(app)
      .patch('/api/payroll/99/draft')
      .set('Authorization', `Bearer ${token}`)
      .send({
        hra: 2300,
        special_allowance: 1000,
        other_allowance: 500,
      });

    expect(response.status).toBe(200);
    expect(draftEditUpdate.params.slice(0, 3)).toEqual([2200, 956.52, 478.26]);
    expect(draftEditUpdate.params.slice(16, 19)).toEqual([2300, 1000, 500]);
    expect(draftEditUpdate.query).toContain("lop_deduction=?");
    expect(draftEditUpdate.params[13]).toBe(0);
  });

  it('refuses to recalculate approved or paid payslips', async () => {
    draftPayroll = {
      id: 99,
      employee_id: employee.id,
      month: '2026-12',
      status: 'paid',
    };
    const token = await login();

    const response = await request(app)
      .post('/api/payroll/99/recalculate')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(400);
    expect(recalculationUpdate).toBeNull();
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.release).toHaveBeenCalledOnce();
  });
});
