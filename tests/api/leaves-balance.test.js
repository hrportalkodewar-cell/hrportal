import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';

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
const initialCurrentYearLeaves = [
  { employee_id: employeeId, status: 'approved', type: 'annual', days: 3 },
  { employee_id: employeeId, status: 'approved', type: 'sick', days: 2 },
  { employee_id: employeeId, status: 'approved', type: 'unpaid', days: 1 },
  { employee_id: employeeId, status: 'pending', type: 'personal', days: 2 },
];
let currentYearLeaves = [];
let leaveRequest;
let approvalRacesCancellation;
let approveResult;
let submittedLeave;
let employeePermissions;

beforeAll(async () => {
  process.env.JWT_SECRET = 'aurora-hr-leave-balance-tests-only-secret';
  employee.password_hash = await bcrypt.hash(password, 4);
});

beforeEach(() => {
  currentYearLeaves = initialCurrentYearLeaves.map((leave) => ({ ...leave }));
  submittedLeave = null;
  leaveRequest = { id: 76, employee_id: employeeId, status: 'pending', type: 'annual', days: 3 };
  approvalRacesCancellation = false;
  approveResult = { affectedRows: 0 };
  employee.role = 'employee';
  employeePermissions = [{ permission: 'leaves.self' }, { permission: 'leaves.manage' }];
  poolQuery.mockReset();
  poolQuery.mockImplementation(async (sql, params = []) => {
    const query = String(sql).replace(/\s+/g, ' ').trim();

    if (query.startsWith('SELECT * FROM hrm_users WHERE email = ?')) return [[employee], []];
    if (query.startsWith('SELECT id, name, email, role, employee_id, avatar_color, is_active, last_login FROM hrm_users WHERE id = ?')) {
      return [[employee], []];
    }
    if (query.startsWith('SELECT permission FROM hrm_role_permissions WHERE role = ?')) {
      return [employeePermissions, []];
    }
    if (query.startsWith('UPDATE hrm_users SET last_login = NOW()')) return [{ affectedRows: 1 }, []];
    if (query === 'SELECT * FROM hrm_leaves WHERE id = ?') {
      const selectedRow = { ...leaveRequest };
      if (approvalRacesCancellation) leaveRequest.status = 'approved';
      return [[selectedRow], []];
    }
    if (query === "UPDATE hrm_leaves SET status = 'cancelled' WHERE id = ? AND status = 'pending'") {
      if (leaveRequest.id === Number(params[0]) && leaveRequest.status === 'pending') {
        leaveRequest.status = 'cancelled';
        return [{ affectedRows: 1 }, []];
      }
      return [{ affectedRows: 0 }, []];
    }
    if (query.startsWith("UPDATE hrm_leaves SET status = ?")) {
      if (leaveRequest.status === 'pending') {
        leaveRequest.status = params[0];
        approveResult = { affectedRows: 1 };
        if (params[0] === 'approved') {
          currentYearLeaves.push({
            employee_id: leaveRequest.employee_id,
            status: 'approved',
            type: leaveRequest.type,
            days: leaveRequest.days,
            start_date: leaveRequest.start_date,
          });
        }
      }
      return [approveResult, []];
    }
    if (query.startsWith('SELECT id FROM hrm_leaves WHERE employee_id = ?')) return [[], []];
    if (query.startsWith('INSERT INTO hrm_leaves')) {
      submittedLeave = {
        id: 77,
        employee_id: params[0],
        type: params[1],
        start_date: params[2],
        end_date: params[3],
        days: params[4],
        reason: params[5],
        status: 'pending',
      };
      return [{ insertId: submittedLeave.id }, []];
    }
    if (query.startsWith('SELECT l.*, e.first_name')) {
      return [submittedLeave && query.includes('WHERE l.id = ?') ? [{ ...submittedLeave }] : [], []];
    }
    if (query.includes('AS total_days') && query.includes('FROM hrm_leaves')) {
      const total = currentYearLeaves
        .filter((leave) => leave.employee_id === params[0]
          && ['pending', 'approved'].includes(leave.status)
          && (!leave.start_date || Number(String(leave.start_date).slice(0, 4)) === new Date().getFullYear()))
        .reduce((sum, leave) => sum + leave.days, 0);
      const requestInCurrentYear = submittedLeave
        && Number(String(submittedLeave.start_date).slice(0, 4)) === new Date().getFullYear();
      return [[{ total_days: total + (requestInCurrentYear ? submittedLeave.days : 0) }], []];
    }
    if (query.startsWith("SELECT id FROM hrm_users WHERE employee_id = ? AND role = 'employee'")) {
      return [[{ id: employee.id }], []];
    }
    if (query.startsWith('INSERT INTO hrm_notifications')) return [{ affectedRows: 1 }, []];
    if (query.includes('AS annual_used') && !query.includes('AS sick_used')) {
      const annualUsed = currentYearLeaves
        .filter((leave) => leave.employee_id === params[0] && leave.status === 'approved' && leave.type === 'annual')
        .reduce((total, leave) => total + leave.days, 0);
      return [[{ annual_used: annualUsed }], []];
    }
    if (query.includes('AS annual_used') && query.includes('AS sick_used')) {
      const totalForType = (type) => currentYearLeaves
        .filter((leave) => leave.employee_id === params[0] && leave.status === 'approved' && leave.type === type)
        .reduce((total, leave) => total + leave.days, 0);

      return [[{
        annual_used: totalForType('annual'),
        sick_used: totalForType('sick'),
        cumulative_days: currentYearLeaves
          .filter((leave) => leave.employee_id === params[0] && ['pending', 'approved'].includes(leave.status))
          .reduce((total, leave) => total + leave.days, 0),
        cumulative_year: new Date().getFullYear(),
      }], []];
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

describe('employee leave balance', () => {
  it('counts approved annual and sick leave separately from unpaid leave', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: employee.email, password });

    expect(login.status).toBe(200);
    const response = await request(app)
      .get('/api/leaves')
      .set('Authorization', `Bearer ${login.body.token}`);

    expect(response.status).toBe(200);
    expect(response.body.balance).toEqual({
      annualTotal: 24,
      annualUsed: 3,
      annualRemaining: 21,
      sickUsed: 2,
      cumulativeDays: 8,
      cumulativeYear: new Date().getFullYear(),
    });

    const balanceQuery = poolQuery.mock.calls.find(([sql]) =>
      String(sql).includes('AS annual_used') && String(sql).includes('AS sick_used')
    );
    expect(balanceQuery[1]).toEqual([employeeId]);
    expect(balanceQuery[0]).toContain("status = 'approved'");
    expect(balanceQuery[0]).toContain("status IN ('pending','approved')");
    expect(balanceQuery[0]).toContain('YEAR(start_date) = YEAR(CURDATE())');
    expect(balanceQuery[0]).toContain('YEAR(CURDATE()) AS cumulative_year');
  });

  it('creates a persistent employee notification when a leave request reaches three cumulative days', async () => {
    const token = await loginAsEmployee();
    currentYearLeaves = [{ employee_id: employeeId, status: 'approved', type: 'annual', days: 2 }];
    const startDate = new Date();
    startDate.setDate(startDate.getDate() + 1);
    while (startDate.getDay() === 0 || startDate.getDay() === 6) startDate.setDate(startDate.getDate() + 1);
    const date = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-${String(startDate.getDate()).padStart(2, '0')}`;

    const response = await request(app)
      .post('/api/leaves')
      .set('Authorization', `Bearer ${token}`)
      .send({ type: 'annual', startDate: date, endDate: date, reason: 'Personal matter' });

    expect(response.status).toBe(201);
    const notification = poolQuery.mock.calls.find(([sql]) => String(sql).startsWith('INSERT INTO hrm_notifications'));
    expect(notification[1]).toEqual([
      employee.id,
      'Leave usage update',
      'Your approved and pending leave requests now total 3 days this year.',
      `leave-threshold-${employeeId}-${new Date().getFullYear()}`,
    ]);
  });

  it('lets an admin with company leave visibility submit a request for a selected employee', async () => {
    employee.role = 'administration';
    employeePermissions = [{ permission: 'leaves.view_all' }];
    const token = await loginAsEmployee();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() + 1);
    while (startDate.getDay() === 0 || startDate.getDay() === 6) startDate.setDate(startDate.getDate() + 1);
    const date = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-${String(startDate.getDate()).padStart(2, '0')}`;

    const response = await request(app)
      .post('/api/leaves')
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeId: employeeId + 1, type: 'annual', startDate: date, endDate: date, reason: 'Personal matter' });

    expect(response.status).toBe(201);
    expect(submittedLeave.employee_id).toBe(employeeId + 1);
  });

  it('does not let a self-service employee request leave for another employee', async () => {
    employeePermissions = [{ permission: 'leaves.self' }];
    const token = await loginAsEmployee();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() + 1);
    while (startDate.getDay() === 0 || startDate.getDay() === 6) startDate.setDate(startDate.getDate() + 1);
    const date = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-${String(startDate.getDate()).padStart(2, '0')}`;

    const response = await request(app)
      .post('/api/leaves')
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeId: employeeId + 1, type: 'annual', startDate: date, endDate: date, reason: 'Personal matter' });

    expect(response.status).toBe(403);
    expect(response.body.message).toBe('You can only apply for your own leave.');
  });

  it('uses the current-year approved and pending total in a threshold notification', async () => {
    const token = await loginAsEmployee();
    const currentYear = new Date().getFullYear();
    currentYearLeaves = [
      { employee_id: employeeId, status: 'approved', type: 'annual', days: 5 },
      { employee_id: employeeId, status: 'pending', type: 'sick', days: 2 },
      { employee_id: employeeId, status: 'rejected', type: 'annual', days: 40 },
      { employee_id: employeeId, status: 'cancelled', type: 'annual', days: 30 },
      { employee_id: employeeId, status: 'approved', type: 'annual', days: 60, start_date: `${currentYear + 1}-01-01` },
    ];
    const startDate = new Date();
    startDate.setDate(startDate.getDate() + 1);
    while (startDate.getDay() === 0 || startDate.getDay() === 6) startDate.setDate(startDate.getDate() + 1);
    const date = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-${String(startDate.getDate()).padStart(2, '0')}`;

    const response = await request(app)
      .post('/api/leaves')
      .set('Authorization', `Bearer ${token}`)
      .send({ type: 'annual', startDate: date, endDate: date, reason: 'Personal matter' });

    expect(response.status).toBe(201);
    const totalQuery = poolQuery.mock.calls.find(([sql]) => String(sql).includes('AS total_days'));
    expect(totalQuery[0]).toContain("status IN ('pending','approved')");
    expect(totalQuery[0]).toContain('YEAR(start_date) = YEAR(CURDATE())');
    const notification = poolQuery.mock.calls.find(([sql]) => String(sql).startsWith('INSERT INTO hrm_notifications'));
    expect(notification[1][2]).toBe(`Your approved and pending leave requests now total 8 days this year.`);
  });
});

describe('annual leave approval', () => {
  it('deducts approved annual leave from the employee balance', async () => {
    const token = await loginAsEmployee();
    const currentYear = new Date().getFullYear();
    currentYearLeaves = [];
    leaveRequest = {
      id: 76,
      employee_id: employeeId,
      status: 'pending',
      type: 'annual',
      days: 3,
      start_date: `${currentYear}-06-01`,
    };

    const approval = await request(app)
      .patch('/api/leaves/76/status')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'approved' });

    expect(approval.status).toBe(200);
    expect(leaveRequest.status).toBe('approved');

    const balance = await request(app)
      .get('/api/leaves')
      .set('Authorization', `Bearer ${token}`);

    expect(balance.status).toBe(200);
    expect(balance.body.balance).toMatchObject({
      annualUsed: 3,
      annualRemaining: 21,
    });
  });

  it('rejects approval when the annual allowance would be exceeded', async () => {
    const token = await loginAsEmployee();
    leaveRequest = { id: 76, employee_id: employeeId, status: 'pending', type: 'annual', days: 22 };

    const response = await request(app)
      .patch('/api/leaves/76/status')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'approved' });

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/remaining allowance/);
    expect(leaveRequest.status).toBe('pending');
  });

  it('allows approval while annual leave remains available', async () => {
    const token = await loginAsEmployee();
    leaveRequest = { id: 76, employee_id: employeeId, status: 'pending', type: 'annual', days: 10 };

    const response = await request(app)
      .patch('/api/leaves/76/status')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'approved' });

    expect(response.status).toBe(200);
    expect(leaveRequest.status).toBe('approved');
  });
});

describe('employee leave cancellation', () => {
  it('does not overwrite an approval that races with cancellation', async () => {
    const token = await loginAsEmployee();
    approvalRacesCancellation = true;

    const response = await request(app)
      .delete(`/api/leaves/${leaveRequest.id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('Only pending requests can be cancelled.');
    expect(leaveRequest.status).toBe('approved');
  });

  it('cancels a request that is still pending', async () => {
    const token = await loginAsEmployee();

    const response = await request(app)
      .delete(`/api/leaves/${leaveRequest.id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.message).toBe('Leave request cancelled.');
    expect(leaveRequest.status).toBe('cancelled');
  });
});
