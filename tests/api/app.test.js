import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_KEYS, ROLE_KEYS } from '../../server/src/permissions.js';
import { NOTIFICATION_SCHEMA } from '../../server/src/notification-schema.js';
import { removeReceipt } from '../../server/src/expense-files.js';

const { poolQuery } = vi.hoisted(() => ({ poolQuery: vi.fn() }));
const permissionOverrides = new Map();

vi.mock('../../server/src/db.js', () => ({
  default: {
    query: poolQuery,
    getConnection: async () => ({
      query: poolQuery,
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    }),
  },
  queryWithDatabaseRetry: (sql, params = []) => poolQuery(sql, params),
  testConnection: vi.fn(),
}));

const { createApp } = await import('../../server/src/create-app.js');
const app = createApp();
const password = 'isolated-test-password';
let passwordHash;

const users = [...ROLE_KEYS.map((role, index) => ({
  id: index + 1,
  name: `${role} Test`,
  email: `${role}@example.test`,
  role,
  employee_id: role === 'employee' ? 1005 : null,
  avatar_color: 'indigo',
  is_active: 1,
  last_login: null,
  password_hash: '',
})), {
  id: 6,
  name: 'Custom Test',
  email: 'custom@example.test',
  role: 'custom',
  employee_id: null,
  avatar_color: 'indigo',
  is_active: 1,
  last_login: null,
  password_hash: '',
}];

const matchPermissions = (role, needed) => {
  if (role === 'super_admin') return true;
  const permissions = DEFAULT_ROLE_PERMISSIONS[role] || [];
  return needed.some((permission) => permissions.includes(permission));
};

const roleMatrix = [
  { name: 'dashboard', path: '/api/dashboard', permissions: ['dashboard.view'] },
  { name: 'employees', path: '/api/employees/options', permissions: ['employees.view'] },
  { name: 'departments', path: '/api/departments', permissions: ['departments.view'] },
  { name: 'attendance', path: '/api/attendance', permissions: ['attendance.view_all', 'attendance.self'] },
  { name: 'leaves', path: '/api/leaves', permissions: ['leaves.view_all', 'leaves.self'] },
  { name: 'payroll', path: '/api/payroll', permissions: ['payroll.view_all', 'payroll.self'] },
  { name: 'notifications', path: '/api/notifications', permissions: ['dashboard.view'] },
  { name: 'users', path: '/api/users', permissions: ['users.manage'] },
  { name: 'access control', path: '/api/access', permissions: ['roles.manage'] },
  { name: 'audit', path: '/api/audit', permissions: ['audit.view'] },
  { name: 'recruitment', path: '/api/recruitment/dashboard', permissions: ['recruitment.view', 'recruitment.reports.view'] },
  { name: 'offers', path: '/api/recruitment/offers', permissions: ['recruitment.offers.view'] },
  { name: 'onboarding', path: '/api/onboarding/dashboard', permissions: ['onboarding.view', 'onboarding.manage', 'onboarding.self'] },
  { name: 'offboarding', path: '/api/offboarding/resignations', permissions: ['offboarding.view', 'offboarding.manage', 'offboarding.self'] },
  { name: 'expenses', path: '/api/expenses/categories', permissions: ['expenses.self', 'expenses.view_all', 'expenses.approve', 'expenses.reimburse', 'expenses.categories.manage'] },
  { name: 'performance goals', path: '/api/performance/goals', permissions: ['performance.goals.view', 'performance.goals.manage', 'performance.goals.self'] },
  { name: 'review cycles', path: '/api/performance/review-cycles', permissions: ['performance.reviews.view', 'performance.reviews.manage'] },
  { name: 'performance reports', path: '/api/performance/reports/goals', permissions: ['performance.reports'] },
  { name: 'document dashboard', path: '/api/documents/dashboard', permissions: ['documents.view', 'documents.self'] },
  { name: 'document list', path: '/api/documents', permissions: ['documents.view'] },
  { name: 'document employee directory', path: '/api/documents/directory', permissions: ['documents.view', 'documents.self'] },
  { name: 'own documents', path: '/api/documents/my', permissions: ['documents.self', 'documents.view'] },
  { name: 'pending verification', path: '/api/documents/pending-verification', permissions: ['documents.view'] },
  { name: 'document reports', path: '/api/documents/reports', permissions: ['documents.reports'] },
  { name: 'document settings', path: '/api/documents/settings', permissions: ['documents.settings'] },
  { name: 'document categories', path: '/api/documents/categories', permissions: ['documents.view', 'documents.self', 'documents.manage', 'documents.categories.manage'] },
  { name: 'announcement dashboard', path: '/api/announcements/dashboard', permissions: ['announcements.view'] },
  { name: 'announcement list', path: '/api/announcements', permissions: ['announcements.view'] },
  { name: 'my announcements', path: '/api/announcements/my', permissions: ['announcements.self'] },
  { name: 'acknowledgment reports', path: '/api/announcements/reports', permissions: ['announcements.reports'] },
  { name: 'helpdesk dashboard', path: '/api/helpdesk/dashboard', permissions: ['helpdesk.dashboard', 'helpdesk.self', 'helpdesk.view_all'] },
  { name: 'helpdesk meta', path: '/api/helpdesk/meta', permissions: ['helpdesk.self', 'helpdesk.view_all', 'helpdesk.categories.manage'] },
  { name: 'all hr requests', path: '/api/helpdesk/tickets', permissions: ['helpdesk.view_all'] },
  { name: 'my hr requests', path: '/api/helpdesk/my-tickets', permissions: ['helpdesk.self', 'helpdesk.view_all'] },
  { name: 'helpdesk categories', path: '/api/helpdesk/categories', permissions: ['helpdesk.self', 'helpdesk.view_all', 'helpdesk.categories.manage'] },
  { name: 'helpdesk reports', path: '/api/helpdesk/reports', permissions: ['helpdesk.reports'] },
];

beforeAll(async () => {
  process.env.JWT_SECRET = 'aurora-hr-api-tests-only-secret';
  passwordHash = await bcrypt.hash(password, 4);
  users.forEach((user) => {
    user.password_hash = passwordHash;
  });
});

describe('Account profile details', () => {
  it('returns and saves employee personal details through the account profile', async () => {
    const token = await tokenFor('employee');
    const account = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(account.body.employee).toMatchObject({
      companyEmail: 'employee@company.test',
      stipend: 1500,
      fatherName: 'Parent One',
      motherName: 'Parent Two',
      emergencyNumber: '555-0100',
    });

    poolQuery.mockClear();
    const response = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Updated Employee Name',
        avatarColor: 'sky',
        fatherName: 'Updated Father',
        motherName: 'Updated Mother',
        emergencyNumber: '555-0199',
      });

    expect(response.status).toBe(200);
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes(
      'UPDATE hrm_employees SET first_name = ?, last_name = ?, father_name = ?, mother_name = ?, emergency_contact_number = ?'
    ))).toBe(true);
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes('UPDATE hrm_users SET name = ?'))).toBe(true);
  });

  it('rejects employee compensation changes from self-service without changing salary', async () => {
    const token = await tokenFor('employee');
    const before = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    poolQuery.mockClear();

    const response = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ stipend: 99999999 });

    const after = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(403);
    expect(before.body.employee.stipend).toBe(1500);
    expect(after.body.employee.stipend).toBe(1500);
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes('UPDATE hrm_employees SET'))).toBe(false);
  });

  it('allows account profile updates when no employee profile is linked', async () => {
    const token = await tokenFor('hr');
    poolQuery.mockClear();
    const response = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Updated HR Name',
        avatarColor: 'sky',
      });

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({ name: 'Updated HR Name', avatarColor: 'sky' });
    expect(response.body.employee).toBeNull();
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO hrm_employees'))).toBe(false);
  });

  it.each([
    ['hrm_employees.employee_code', 'That Employee ID is already in use.'],
    ['hrm_employees.email', 'A record with these details already exists.'],
  ])('returns the correct conflict message for duplicate key %s', async (key, message) => {
    const token = await tokenFor('employee');
    const fallback = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      if (String(sql).includes('UPDATE hrm_employees SET')) {
        const error = new Error(`Duplicate entry 'duplicate' for key '${key}'`);
        error.code = 'ER_DUP_ENTRY';
        error.sqlMessage = error.message;
        throw error;
      }
      return fallback(sql, params);
    });

    const response = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ fatherName: 'Updated Parent' });

    expect(response.status).toBe(409);
    expect(response.body.message).toBe(message);
  });

  it('rejects invalid joining dates and negative stipends in profile updates', async () => {
    permissionOverrides.set('employee', [...DEFAULT_ROLE_PERMISSIONS.employee, 'employees.manage']);
    const token = await tokenFor('employee');
    const invalidDate = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ joiningDate: '2024-02-31' });
    const negativeStipend = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ stipend: -1 });

    expect(invalidDate.status).toBe(400);
    expect(negativeStipend.status).toBe(400);
  });
});

beforeEach(() => {
  permissionOverrides.clear();
  poolQuery.mockReset();
  poolQuery.mockImplementation(async (sql, params = []) => {
    const query = String(sql).replace(/\s+/g, ' ').trim();

    if (query.includes('FROM hrm_users WHERE email = ?')) {
      return [users.filter((user) => user.email === params[0]), []];
    }
    if (query.includes('FROM hrm_users WHERE id = ? LIMIT 1')) {
      return [users.filter((user) => user.id === Number(params[0])), []];
    }
    if (query.includes('FROM hrm_users WHERE id = ?') && query.startsWith('SELECT *')) {
      return [users.filter((user) => user.id === Number(params[0])), []];
    }
    if (query.startsWith('UPDATE hrm_users SET name = ?')) {
      const user = users.find((item) => item.id === Number(params[2]));
      if (user) {
        user.name = params[0];
        if (params[1]) user.avatar_color = params[1];
      }
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith('UPDATE hrm_users SET employee_id = ?')) {
      const user = users.find((item) => item.id === Number(params[1]));
      if (user) user.employee_id = Number(params[0]);
      return [{ affectedRows: 1 }, []];
    }
    if (query.includes('FROM hrm_departments WHERE name = ?')) {
      return [[{ id: 1 }], []];
    }
    if (query.includes('AS maxCode') && query.includes('FROM hrm_employees')) {
      return [[{ maxCode: 1000 }], []];
    }
    if (query.includes('SELECT e.id, e.employee_code') && query.includes('FROM hrm_employees e LEFT JOIN hrm_departments d')) {
      return [[{
        id: Number(params[0]),
        employee_code: 'EMP-1001',
        designation: 'HR Associate',
        join_date: '2024-03-15',
        salary: 1800,
        email: 'hr@example.test',
        father_name: 'Parent One',
        mother_name: 'Parent Two',
        emergency_contact_number: '555-0199',
        department_id: 1,
        department_name: 'Test department',
        department_color: 'indigo',
      }], []];
    }
    if (query.includes('FROM hrm_users u') && query.includes('WHERE u.id = ?')) {
      const user = users.find((item) => item.id === Number(params[0]));
      return [[{
        ...user,
        employee_code: user?.employee_id ? 'EMP-TEST' : null,
        designation: 'Test employee',
        join_date: '2024-01-01',
        employee_email: user?.employee_id ? 'employee@company.test' : null,
        salary: user?.employee_id ? 1500 : null,
        father_name: user?.employee_id ? 'Parent One' : null,
        mother_name: user?.employee_id ? 'Parent Two' : null,
        emergency_contact_number: user?.employee_id ? '555-0100' : null,
        department_id: user?.employee_id ? 1 : null,
        employee_name: user?.employee_id ? 'Employee Test' : null,
        department_name: user?.employee_id ? 'Test department' : null,
        department_color: 'indigo',
      }].filter((row) => row.id), []];
    }
    if (query.includes('FROM hrm_employees e LEFT JOIN hrm_departments d') && query.includes('WHERE e.id = ?')) {
      return [[{ id: Number(params[0]), department_id: 1, first_name: 'Employee', last_name: 'Test' }], []];
    }
    if (query.includes('FROM hrm_role_permissions WHERE role = ?')) {
      const permissions = permissionOverrides.has(params[0])
        ? permissionOverrides.get(params[0])
        : DEFAULT_ROLE_PERMISSIONS[params[0]] || [];
      return [permissions.map((permission) => ({ permission })), []];
    }
    if (query.includes('FROM hrm_role_permissions ORDER BY')) {
      return [ROLE_KEYS.flatMap((role) => (DEFAULT_ROLE_PERMISSIONS[role] || []).map((permission) => ({ role, permission }))), []];
    }
    if (/^\s*SELECT/i.test(query)) {
      if (/COUNT\s*\(|SUM\s*\(|AVG\s*\(/i.test(query) && !/GROUP BY/i.test(query)) {
        const aggregate = {};
        for (const [, alias] of query.matchAll(/\bAS\s+([a-zA-Z_]\w*)/gi)) aggregate[alias] = 0;
        if (!Object.hasOwn(aggregate, 'count')) aggregate.count = 0;
        if (!Object.hasOwn(aggregate, 'total')) aggregate.total = 0;
        return [[aggregate], []];
      }
      return [[], []];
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

describe('API health and authentication', () => {
  it('exposes a healthy API without accessing the database', async () => {
    const response = await request(app).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok', service: 'aurora-hr-api' });
    expect(poolQuery).not.toHaveBeenCalled();
  });

  it.each(ROLE_KEYS)('authenticates and returns the current identity for %s', async (role) => {
    const token = await tokenFor(role);
    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe(role);
    expect(response.body.user.permissions).toEqual(
      role === 'super_admin' ? PERMISSION_KEYS : DEFAULT_ROLE_PERMISSIONS[role]
    );
  });

  it.each([
    ['missing credentials', {}, 400],
    ['unknown account', { email: 'unknown@example.test', password }, 401],
    ['incorrect password', { email: 'hr@example.test', password: 'wrong-password' }, 401],
  ])('rejects login with %s', async (_label, payload, status) => {
    const response = await request(app).post('/api/auth/login').send(payload);
    expect(response.status).toBe(status);
  });

  it('rejects missing and malformed bearer tokens', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Authorization', 'Bearer invalid')).status).toBe(401);
  });

  it('rejects a deactivated account on login and on an existing token', async () => {
    const employee = users.find((user) => user.role === 'employee');
    employee.is_active = 0;
    const login = await request(app).post('/api/auth/login').send({ email: employee.email, password });
    expect(login.status).toBe(403);
    employee.is_active = 1;
    const token = await tokenFor('employee');
    employee.is_active = 0;
    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(403);
    employee.is_active = 1;
  });
});

describe('Backend five-role API permission matrix', () => {
  it.each(roleMatrix)('requires authentication for $name', async ({ path }) => {
    const response = await request(app).get(path);
    expect(response.status).toBe(401);
  });

  it.each(roleMatrix.flatMap((route) =>
    ROLE_KEYS.map((role) => ({ ...route, role }))
  ))('$role $name access matches its permission policy', async ({ role, path, permissions }) => {
    const token = await tokenFor(role);
    const response = await request(app).get(path).set('Authorization', `Bearer ${token}`);
    const allowed = !permissions.length || matchPermissions(role, permissions);
    expect(response.status).toBe(allowed ? 200 : 403);
  });

  it.each(['administration', 'super_admin', 'hr'])(
    'allows %s to access payroll approval',
    async (role) => {
      const token = await tokenFor(role);
      const response = await request(app)
        .patch('/api/payroll/999/approve')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(404);
      expect(response.body.message).toMatch(/Draft payslip not found/);
    }
  );

  it.each(['ceo', 'employee', 'custom'])(
    'does not allow %s to access payroll approval',
    async (role) => {
      const token = await tokenFor(role);
      const response = await request(app)
        .patch('/api/payroll/999/approve')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(403);
    }
  );

  it('allows employees to read only their own employee profile', async () => {
    const token = await tokenFor('employee');
    const own = await request(app).get('/api/employees/1005').set('Authorization', `Bearer ${token}`);
    const other = await request(app).get('/api/employees/1006').set('Authorization', `Bearer ${token}`);
    expect(own.status).toBe(200);
    expect(other.status).toBe(403);
  });

  it('denies dashboard access when the live role grants omit dashboard.view', async () => {
    permissionOverrides.set('hr', []);
    const token = await tokenFor('hr');
    poolQuery.mockClear();

    const response = await request(app).get('/api/dashboard').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes('FROM hrm_employees'))).toBe(false);
  });

  it('denies unsupported roles even when they have a dashboard grant', async () => {
    permissionOverrides.set('custom', ['dashboard.view']);
    const token = await tokenFor('custom');
    poolQuery.mockClear();

    const response = await request(app).get('/api/dashboard').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(poolQuery).toHaveBeenCalledTimes(2);
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes('FROM hrm_employees'))).toBe(false);
  });

  it.each(['super_admin', 'ceo', 'administration', 'hr'])(
    'keeps the authorized organization dashboard for %s',
    async (role) => {
      const token = await tokenFor(role);
      poolQuery.mockClear();
      const response = await request(app).get('/api/dashboard').set('Authorization', `Bearer ${token}`);
      expect(response.status).toBe(200);
      expect(response.body.role).toBe(role);
      expect(response.body.stats.markedToday).toBe(0);
      expect(response.body.stats.attendanceRate).toBeNull();
      expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes('FROM hrm_employees'))).toBe(true);
      if (role === 'super_admin') {
        const monthStart = "DATE_FORMAT(CURDATE(), '%Y-%m-01')";
        const nextMonthStart = `DATE_ADD(${monthStart}, INTERVAL 1 MONTH)`;
        const newHiresQuery = poolQuery.mock.calls.find(([sql]) => String(sql).includes('AS new_this_month'))[0];
        const approvedLeavesQuery = poolQuery.mock.calls.find(([sql]) => String(sql).includes('AS approved_this_month'))[0];
        const recentHiresQuery = poolQuery.mock.calls.find(([sql]) => String(sql).includes('ORDER BY e.join_date DESC LIMIT 5'))[0];
        expect(newHiresQuery).toContain(`join_date < ${nextMonthStart}`);
        expect(newHiresQuery).toContain('join_date <= CURDATE()');
        expect(approvedLeavesQuery).toContain(`start_date < ${nextMonthStart}`);
        expect(recentHiresQuery).toContain('e.join_date <= CURDATE()');
      }
    }
  );

  it('keeps employee dashboard queries personal and omits payroll without payroll.self', async () => {
    permissionOverrides.set('employee', ['dashboard.view', 'attendance.self', 'leaves.self']);
    const token = await tokenFor('employee');
    const defaultImplementation = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      if (String(sql).includes('FROM hrm_employees e LEFT JOIN hrm_departments d') && String(sql).includes('WHERE e.id = ?')) {
        return [[{ id: Number(params[0]), department_id: 1, salary: 95000, first_name: 'Employee', last_name: 'Test' }], []];
      }
      return defaultImplementation(sql, params);
    });

    const response = await request(app).get('/api/dashboard').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.body.role).toBe('employee');
    expect(response.body.employee).not.toHaveProperty('salary');
    expect(response.body.my.latestPayroll).toBeNull();
    expect(response.body.my.attendanceRate).toBeNull();
    expect(response.body.my.daysRecorded).toBe(0);
    const employeeAggregates = poolQuery.mock.calls.filter(([sql]) =>
      String(sql).includes('FROM hrm_employees') && !String(sql).includes('WHERE e.id = ?')
    );
    expect(employeeAggregates).toHaveLength(2);
    expect(employeeAggregates.every(([, params]) => params.includes(1005))).toBe(true);
    expect(poolQuery.mock.calls.filter(([sql]) => String(sql).includes('FROM hrm_payroll'))).toEqual([]);
  });

  it('uses the organization date for dashboard attendance lookup', async () => {
    permissionOverrides.set('employee', ['dashboard.view', 'attendance.self']);
    const token = await tokenFor('employee');
    const originalTimeZone = process.env.APP_TIME_ZONE;
    process.env.APP_TIME_ZONE = 'Pacific/Honolulu';
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-01T04:30:00.000Z'));

    try {
      const response = await request(app).get('/api/dashboard').set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.my.todayDate).toBe('2026-03-31');
      const todayQuery = poolQuery.mock.calls.find(([sql]) =>
        String(sql).includes('FROM hrm_attendance WHERE employee_id = ? AND date = ?')
      );
      expect(todayQuery[1]).toEqual([1005, '2026-03-31']);
    } finally {
      vi.useRealTimers();
      if (originalTimeZone === undefined) delete process.env.APP_TIME_ZONE;
      else process.env.APP_TIME_ZONE = originalTimeZone;
    }
  });

  it('weights half-day attendance as half in the organization attendance rate', async () => {
    const token = await tokenFor('super_admin');
    const fallback = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      const query = String(sql).replace(/\s+/g, ' ').trim();
      if (query.includes('AS active') && query.includes('FROM hrm_employees')) {
        return [[{ total: 5, active: 5, on_leave: 0, probation: 0, new_this_month: 0 }], []];
      }
      if (query.includes('FROM hrm_attendance WHERE date = ?')) {
        return [[{ present: 1, late: 1, remote: 0, half_day: 1, absent: 1, marked: 4 }], []];
      }
      return fallback(sql, params);
    });

    const response = await request(app).get('/api/dashboard').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.stats).toMatchObject({
      presentToday: 3,
      attendanceCredit: 2.5,
      attendanceRate: 50,
    });
  });

  it('returns an empty attendance percentage for employee profiles with no records', async () => {
    const token = await tokenFor('super_admin');
    const response = await request(app)
      .get('/api/employees/1005')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.attendanceStats).toMatchObject({
      attendanceRate: null,
      daysRecorded: 0,
      attended: 0,
    });
  });
});

describe('notification authorization and persistence', () => {
  it('requires dashboard permission for notification APIs', async () => {
    permissionOverrides.set('hr', []);
    const token = await tokenFor('hr');

    const response = await request(app).get('/api/notifications').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(403);
  });

  describe('attendance absence reporting', () => {
    it('includes unmarked eligible employees as absent on past working days only', async () => {
      const token = await tokenFor('super_admin');
      const fallback = poolQuery.getMockImplementation();
      poolQuery.mockImplementation(async (sql, params = []) => {
        if (String(sql).includes("CONCAT('absent-', e.id, '-'")) {
          return [[{
            id: 'absent-88-2026-12-10',
            employee_id: 88,
            date: '2026-12-10',
            status: 'absent',
            check_in: null,
            check_out: null,
            work_hours: 0,
            first_name: 'Absent',
            last_name: 'Employee',
            employee_code: 'EMP-88',
          }], []];
        }
        return fallback(sql, params);
      });

      const weekday = await request(app)
        .get('/api/attendance?date=2026-12-10&status=absent')
        .set('Authorization', `Bearer ${token}`);
      const weekend = await request(app)
        .get('/api/attendance?date=2026-12-12&status=absent')
        .set('Authorization', `Bearer ${token}`);

      expect(weekday.status).toBe(200);
      expect(weekday.body.data).toHaveLength(1);
      expect(weekday.body.summary.absent).toBe(1);
      expect(weekend.status).toBe(200);
      expect(weekend.body.data).toHaveLength(0);
      expect(weekend.body.summary.absent).toBe(0);
    });

    it('includes unmarked absences in monthly attendance results', async () => {
      const token = await tokenFor('hr');
      const fallback = poolQuery.getMockImplementation();
      poolQuery.mockImplementation(async (sql, params = []) => {
        const query = String(sql).replace(/\s+/g, ' ').trim();
        if (query.includes('CONCAT(') && query.includes('FROM (SELECT ? AS date') && query.includes('absent_dates')) {
          expect(params).toContain('2026-01-01');
          return [[{
            id: 'absent-88-2026-01-01',
            employee_id: 88,
            date: '2026-01-01',
            status: 'absent',
            check_in: null,
            check_out: null,
            work_hours: 0,
            first_name: 'Absent',
            last_name: 'Employee',
            employee_code: 'EMP-88',
          }], []];
        }
        return fallback(sql, params);
      });

      const response = await request(app)
        .get('/api/attendance?month=2026-01')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.data).toContainEqual(expect.objectContaining({
        date: '2026-01-01',
        status: 'absent',
      }));
      expect(response.body.summary.absent).toBe(1);
    });
  });

  describe('announcement acknowledgment visibility', () => {
    it('includes the signed-in employee acknowledgment in the all-announcements response', async () => {
      permissionOverrides.set('employee', ['announcements.view', 'announcements.self']);
      const token = await tokenFor('employee');
      const fallback = poolQuery.getMockImplementation();
      poolQuery.mockImplementation(async (sql, params = []) => {
        const query = String(sql).replace(/\s+/g, ' ').trim();
        if (query.includes("WHERE status = 'scheduled' AND publish_at IS NOT NULL AND publish_at <= ?")) {
          return [[], []];
        }
        if (query.includes('FROM announcements a') && query.includes('ORDER BY FIELD(a.status')) {
          return [[{
            id: 42,
            title: 'Updated policy',
            content: 'Please review the updated policy.',
            category: 'policy',
            audience: 'everyone',
            status: 'published',
            requires_acknowledgment: 1,
            acknowledged_count: 1,
            target_count: 3,
          }], []];
        }
        if (query.includes('FROM announcement_acknowledgments WHERE employee_id = ?')) {
          expect(params).toEqual([1005]);
          return [[{ announcement_id: 42, acknowledged_at: '2026-12-13 09:00:00' }], []];
        }
        return fallback(sql, params);
      });

      const response = await request(app)
        .get('/api/announcements')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.data[0]).toMatchObject({
        acknowledged_count: 1,
        my_acknowledged_at: '2026-12-13 09:00:00',
      });
    });
  });

  it('does not query leave or employee details when those grants are absent', async () => {
    permissionOverrides.set('administration', ['dashboard.view']);
    const token = await tokenFor('administration');
    poolQuery.mockClear();

    const response = await request(app).get('/api/notifications').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes('FROM hrm_leaves l JOIN hrm_employees'))).toBe(false);
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes('WHERE join_date >= DATE_SUB'))).toBe(false);
  });

  it('does not announce future-dated employees as having joined', async () => {
    const token = await tokenFor('hr');
    poolQuery.mockClear();

    const response = await request(app).get('/api/notifications').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    const newHiresQuery = poolQuery.mock.calls.find(([sql]) => String(sql).includes('WHERE join_date >= DATE_SUB'));
    expect(newHiresQuery[0]).toContain('join_date <= CURDATE()');
  });

  it('hides persisted notifications when their visibility permission is revoked', async () => {
    permissionOverrides.set('administration', ['dashboard.view']);
    const token = await tokenFor('administration');
    const defaultImplementation = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      if (String(sql).includes('FROM hrm_notifications') && String(sql).includes('ORDER BY created_at DESC')) {
        return [params.includes('leaves.manage') ? [{ id: 91, type: 'leave', title: 'Leave pending' }] : [], []];
      }
      return defaultImplementation(sql, params);
    });

    const response = await request(app).get('/api/notifications').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.body.items).toEqual([]);
    const listQuery = poolQuery.mock.calls.find(([sql]) =>
      String(sql).includes('FROM hrm_notifications') && String(sql).includes('ORDER BY created_at DESC')
    );
    expect(listQuery[0]).toContain('visibility_permission IN (?)');
    expect(listQuery[1]).toContain('dashboard.view');
    expect(listQuery[1]).not.toContain('leaves.manage');
  });

  it('uses only own payroll fields for employee notification content', async () => {
    permissionOverrides.set('employee', ['dashboard.view', 'payroll.self']);
    const token = await tokenFor('employee');
    const defaultImplementation = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      if (String(sql).includes('SELECT id, month, status FROM hrm_payroll WHERE employee_id = ?')) {
        return [[{ id: 33, month: '2026-11', status: 'paid', net_pay: 987654 }], []];
      }
      return defaultImplementation(sql, params);
    });
    poolQuery.mockClear();

    const response = await request(app).get('/api/notifications').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    const payrollRead = poolQuery.mock.calls.find(([sql]) => String(sql).includes('FROM hrm_payroll WHERE employee_id = ?'));
    expect(String(payrollRead[0])).not.toContain('net_pay');
    const notificationInsert = poolQuery.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO hrm_notifications'));
    expect(notificationInsert[1]).not.toContain(987654);
    expect(notificationInsert[1]).toContain('2026-11');
  });

  it('scopes marking a notification as read to the authenticated recipient', async () => {
    const token = await tokenFor('employee');
    const defaultImplementation = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      if (String(sql).includes('UPDATE hrm_notifications SET read_at')) return [{ affectedRows: 0 }, []];
      return defaultImplementation(sql, params);
    });

    const response = await request(app)
      .patch('/api/notifications/77/read')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(404);
    const update = poolQuery.mock.calls.find(([sql]) => String(sql).includes('UPDATE hrm_notifications SET read_at'));
    expect(update[0]).toContain('recipient_user_id = ?');
    expect(update[0]).toContain('visibility_permission IN (');
    expect(update[1].slice(0, 2)).toEqual([77, 5]);
    expect(update[1]).toContain('dashboard.view');
  });

  it('marks all notifications read only for the signed-in recipient', async () => {
    const token = await tokenFor('employee');
    const response = await request(app)
      .patch('/api/notifications/read-all')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    const update = poolQuery.mock.calls.find(([sql]) => String(sql).includes('UPDATE hrm_notifications SET read_at'));
    expect(update[0]).toContain('recipient_user_id = ?');
    expect(update[0]).toContain('visibility_permission IN (');
    expect(update[1][0]).toBe(5);
    expect(update[1]).toContain('dashboard.view');
  });

  it('defines an additive recipient-owned notification table with deduplication', () => {
    const ddl = NOTIFICATION_SCHEMA.join(' ');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS hrm_notifications');
    expect(ddl).toContain('UNIQUE KEY uq_notification_recipient_dedupe');
    expect(ddl).toContain('recipient_user_id');
    expect(ddl).toContain('visibility_permission VARCHAR(64) NOT NULL');
    expect(ddl).not.toMatch(/\b(DROP|TRUNCATE|DELETE\s+FROM)\b/i);
  });
});

describe('salary visibility across employee and payroll APIs', () => {
  const salaryValue = 88400;

  it.each(ROLE_KEYS)('%s profile salary follows payroll scope and ownership', async (role) => {
    const token = await tokenFor(role);
    const defaultImplementation = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      const query = String(sql).replace(/\s+/g, ' ').trim();
      if (query.includes('FROM hrm_employees e LEFT JOIN hrm_departments d') && query.includes('WHERE e.id = ?')) {
        return [[{ id: Number(params[0]), department_id: 1, salary: salaryValue, first_name: 'Employee', last_name: 'Test' }], []];
      }
      return defaultImplementation(sql, params);
    });

    const response = await request(app)
      .get('/api/employees/1005')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    const canSeeSalary = role === 'employee'
      || role === 'super_admin'
      || DEFAULT_ROLE_PERMISSIONS[role].includes('payroll.view_all');
    expect(response.body.employee.salary === salaryValue).toBe(canSeeSalary);
    if (!canSeeSalary) expect(response.body.payroll).toEqual([]);
  });

  it.each(['super_admin', 'ceo', 'administration', 'hr'])(
    '%s employee directory serializes salary only for payroll.view_all',
    async (role) => {
      const token = await tokenFor(role);
      const defaultImplementation = poolQuery.getMockImplementation();
      poolQuery.mockImplementation(async (sql, params = []) => {
        const query = String(sql).replace(/\s+/g, ' ').trim();
        if (query.includes('FROM hrm_employees e') && query.includes('ORDER BY') && query.includes('LIMIT ? OFFSET ?')) {
          return [[{ id: 1005, salary: salaryValue }], []];
        }
        return defaultImplementation(sql, params);
      });

      const response = await request(app)
        .get('/api/employees?page=1')
        .set('Authorization', `Bearer ${token}`);
      expect(response.status).toBe(200);
      const canSeeSalary = role === 'super_admin' || DEFAULT_ROLE_PERMISSIONS[role].includes('payroll.view_all');
      expect(response.body.data[0]?.salary === salaryValue).toBe(canSeeSalary);
    }
  );

  it.each(['super_admin', 'ceo', 'administration', 'hr'])(
    '%s department aggregates hide payroll values without payroll.view_all',
    async (role) => {
      const token = await tokenFor(role);
      const defaultImplementation = poolQuery.getMockImplementation();
      poolQuery.mockImplementation(async (sql, params = []) => {
        const query = String(sql).replace(/\s+/g, ' ').trim();
        if (query.includes('FROM hrm_departments d') && query.includes('AVG(e.salary)')) {
          return [[{ id: 1, employee_count: 3, payroll_total: salaryValue * 3, avg_salary: salaryValue }], []];
        }
        return defaultImplementation(sql, params);
      });

      const response = await request(app).get('/api/departments').set('Authorization', `Bearer ${token}`);
      expect(response.status).toBe(200);
      const canSeeSalary = role === 'super_admin' || DEFAULT_ROLE_PERMISSIONS[role].includes('payroll.view_all');
      expect(response.body.data[0]?.avg_salary === salaryValue).toBe(canSeeSalary);
      expect(response.body.data[0]?.payroll_total === salaryValue * 3).toBe(canSeeSalary);
    }
  );

  it('scopes employee payroll list requests to their linked employee ID', async () => {
    const token = await tokenFor('employee');
    const response = await request(app).get('/api/payroll?employeeId=2002').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(poolQuery.mock.calls.some(([sql, params]) =>
      String(sql).includes('p.employee_id = ?') && params.includes(1005) && !params.includes(2002)
    )).toBe(true);
  });

  it('omits recruitment offer salary aggregates without payroll.view_all', async () => {
    permissionOverrides.set('administration', ['recruitment.reports.view']);
    const token = await tokenFor('administration');
    const defaultImplementation = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      if (String(sql).includes('FROM recruitment_offers GROUP BY status')) {
        return [[{ status: 'sent', count: 1, average_salary: salaryValue }], []];
      }
      return defaultImplementation(sql, params);
    });
    const response = await request(app).get('/api/recruitment/reports').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    const offerQuery = poolQuery.mock.calls.find(([sql]) => String(sql).includes('FROM recruitment_offers GROUP BY status'));
    expect(String(offerQuery[0])).not.toContain('AVG(annual_salary)');
    expect(response.body.offers[0]).not.toHaveProperty('averageSalary');
  });
});

describe('critical module query and validation contracts', () => {
  it('allows saving an editable expense claim as a draft without a receipt', async () => {
    const token = await tokenFor('employee');
    const defaultImplementation = poolQuery.getMockImplementation();
    const claim = {
      id: 42,
      employee_id: 1005,
      approval_status: 'clarification_required',
      title: 'Client visit',
      expense_date: '2026-11-29',
      amount: 2000,
      currency: 'INR',
      purpose: 'For staying',
      category_id: 3,
      department_id: 1,
    };

    poolQuery.mockImplementation(async (sql, params = []) => {
      const query = String(sql).replace(/\s+/g, ' ').trim();
      if (query.includes('FROM expense_claims x') && query.includes('WHERE x.id = ?')) return [[claim], []];
      if (query.includes('FROM expense_categories WHERE id = ?')) {
        return [[{ id: 3, is_active: 1, receipt_required: 1, max_claim_amount: null }], []];
      }
      if (query.includes('FROM expense_attachments WHERE expense_id = ?')) return [[], []];
      if (query.includes('FROM expense_settings')) return [[], []];
      return defaultImplementation(sql, params);
    });

    const response = await request(app)
      .put('/api/expenses/42')
      .set('Authorization', `Bearer ${token}`)
      .field('title', 'Client visit')
      .field('categoryId', '3')
      .field('expenseDate', '2026-11-29')
      .field('amount', '2000.00')
      .field('currency', 'INR')
      .field('purpose', 'For staying')
      .field('asDraft', '1');

    expect(response.status).toBe(200);
  });

  it('requires a receipt when submitting a claim in a receipt-required category', async () => {
    const token = await tokenFor('employee');
    const defaultImplementation = poolQuery.getMockImplementation();
    const claim = {
      id: 42,
      employee_id: 1005,
      approval_status: 'draft',
      title: 'Client visit',
      expense_date: '2026-11-29',
      amount: 2000,
      currency: 'INR',
      purpose: 'For staying',
      category_id: 3,
      department_id: 1,
      expense_code: 'EXP-202611-00042',
      attachment_count: 0,
    };

    poolQuery.mockImplementation(async (sql, params = []) => {
      const query = String(sql).replace(/\s+/g, ' ').trim();
      if (query.includes('FROM expense_claims x') && query.includes('WHERE x.id = ?')) return [[claim], []];
      if (query.includes('FROM expense_categories WHERE id = ?')) {
        return [[{ id: 3, is_active: 1, receipt_required: 1, max_claim_amount: null }], []];
      }
      return defaultImplementation(sql, params);
    });

    const response = await request(app)
      .post('/api/expenses/42/submit')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('Attach at least one receipt before submitting this expense.');
  });

  it('uploads a receipt and creates a submitted expense claim', async () => {
    const token = await tokenFor('employee');
    const defaultImplementation = poolQuery.getMockImplementation();
    const claim = {
      id: 9001,
      employee_id: 1005,
      approval_status: 'submitted',
      title: 'Client visit',
      expense_date: '2025-01-15',
      amount: 2000,
      currency: 'INR',
      purpose: 'For staying',
      category_id: 3,
      department_id: 1,
      expense_code: 'EXP-202611-09001',
      category_name: 'Travel',
      attachment_count: 1,
    };

    poolQuery.mockImplementation(async (sql, params = []) => {
      const query = String(sql).replace(/\s+/g, ' ').trim();
      if (query.includes('FROM hrm_employees WHERE id = ? LIMIT 1')) {
        return [[{ id: 1005, department_id: 1 }], []];
      }
      if (query.includes('FROM expense_categories WHERE id = ?')) {
        return [[{ id: 3, name: 'Travel', is_active: 1, receipt_required: 1, max_claim_amount: null }], []];
      }
      if (query.includes('FROM expense_claims x') && query.includes('WHERE x.id = ?')) return [[claim], []];
      return defaultImplementation(sql, params);
    });

    try {
      const response = await request(app)
        .post('/api/expenses')
        .set('Authorization', `Bearer ${token}`)
        .field('title', 'Client visit')
        .field('categoryId', '3')
        .field('expenseDate', '2025-01-15')
        .field('amount', '2000.00')
        .field('currency', 'INR')
        .field('purpose', 'For staying')
        .attach('receipts', Buffer.from('mock receipt file'), {
          filename: 'receipt.png',
          contentType: 'image/png',
        });

      expect(response.status).toBe(201);
      expect(response.body.message).toBe('Expense submitted for approval.');
      expect(poolQuery.mock.calls.some(([sql]) => String(sql).startsWith('INSERT INTO expense_attachments'))).toBe(true);
    } finally {
      const attachmentInsert = poolQuery.mock.calls.find(([sql]) => String(sql).startsWith('INSERT INTO expense_attachments'));
      if (attachmentInsert) removeReceipt(attachmentInsert[1][2]);
    }
  });

  it('downloads a PDF expense statement for an employee', async () => {
    const token = await tokenFor('employee');
    const response = await request(app)
      .get('/api/expenses/reports/statement?from=2026-01-01&to=2026-12-31')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('application/pdf');
    expect(response.headers['content-disposition']).toContain('expense-statement-');
    expect(response.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('includes cancelled leave requests in status filters and counts', async () => {
    const adminToken = await tokenFor('super_admin');
    poolQuery.mockClear();

    const response = await request(app)
      .get('/api/leaves?status=cancelled')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(response.status).toBe(200);
    expect(response.body.stats.cancelled).toBe(0);
    expect(poolQuery.mock.calls.some(([sql, params]) =>
      String(sql).includes('l.status = ?') && params.includes('cancelled')
    )).toBe(true);
    expect(poolQuery.mock.calls.some(([sql]) =>
      String(sql).includes("SUM(status = 'cancelled'), 0) AS cancelled")
    )).toBe(true);
  });

  it('matches employee searches case-insensitively against last names', async () => {
    const adminToken = await tokenFor('super_admin');

    for (const search of ['tara', 'Kumari']) {
      poolQuery.mockClear();
      const response = await request(app)
        .get(`/api/employees?search=${encodeURIComponent(search)}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(poolQuery.mock.calls.some(([sql, params]) =>
        String(sql).includes('LOWER(e.last_name) LIKE LOWER(?)') &&
        params.includes(`%${search}%`)
      )).toBe(true);
    }
  });

  it('applies employee, payroll, expense, and performance query scopes', async () => {
    const adminToken = await tokenFor('super_admin');
    poolQuery.mockClear();
    const employees = await request(app)
      .get('/api/employees?search=Sarah&department=2&status=active&page=2&limit=5&sort=name')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(employees.status).toBe(200);
    expect(employees.body.pagination).toMatchObject({ page: 2, limit: 5, total: 0 });
    expect(poolQuery.mock.calls.some(([sql, params]) =>
      String(sql).includes('e.department_id = ?') &&
      String(sql).includes('e.status = ?') &&
      params.includes('%Sarah%') &&
      params.slice(-2).join(',') === '5,5'
    )).toBe(true);

    poolQuery.mockClear();
    const payroll = await request(app)
      .get('/api/payroll?month=2026-03&employeeId=1005&departmentId=2&status=draft')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(payroll.status).toBe(200);
    expect(payroll.body).toMatchObject({ month: '2026-03', totals: { count: 0 } });
    expect(poolQuery.mock.calls.some(([sql, params]) =>
      String(sql).includes('FROM hrm_payroll') &&
      params.join(',') === '2026-03,1005,2,draft'
    )).toBe(true);

    const employeeToken = await tokenFor('employee');
    poolQuery.mockClear();
    const categories = await request(app)
      .get('/api/expenses/categories')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(categories.status).toBe(200);
    expect(categories.body).toHaveProperty('currencies');

    poolQuery.mockClear();
    const goals = await request(app)
      .get('/api/performance/goals')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(goals.status).toBe(200);
    expect(goals.body).toHaveProperty('stats.total');
    expect(poolQuery.mock.calls.some(([sql, params]) =>
      String(sql).includes('g.employee_id = ?') && params.includes(1005)
    )).toBe(true);
  });

  it('rejects invalid employee and payroll writes before database mutations', async () => {
    const token = await tokenFor('super_admin');
    poolQuery.mockClear();

    const employee = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'not-an-email' });
    expect(employee.status).toBe(400);

    const payroll = await request(app)
      .post('/api/payroll/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ month: 'not-a-month' });
    expect(payroll.status).toBe(400);
    expect(poolQuery.mock.calls.some(([sql]) => /^\s*(INSERT|UPDATE|DELETE)/i.test(String(sql)))).toBe(false);
  });
});

describe('performance dashboard and goal ownership scoping', () => {
  const normalisedCalls = () =>
    poolQuery.mock.calls.map(([sql, params]) => ({
      sql: String(sql).replace(/\s+/g, ' ').trim(),
      params: params || [],
    }));

  it('returns personal performance data only for an employee', async () => {
    const token = await tokenFor('employee');
    poolQuery.mockClear();
    const response = await request(app)
      .get('/api/performance/dashboard?range=this_month')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.scope).toBe('personal');
    expect(response.body.stats).not.toHaveProperty('totalEmployees');
    expect(response.body.byDepartment).toEqual([]);
    expect(response.body.recentActivities).toEqual([]);

    const calls = normalisedCalls();
    expect(calls.some(({ sql }) => sql.includes("FROM hrm_employees WHERE status <> 'inactive'"))).toBe(false);
    expect(calls.some(({ sql, params }) =>
      sql.includes('FROM performance_goals g') && sql.includes('g.employee_id = ?') && params.includes(1005)
    )).toBe(true);
    expect(calls.some(({ sql, params }) =>
      sql.includes('JOIN performance_review_cycle_employees ce') && params.includes(1005)
    )).toBe(true);
    expect(calls.some(({ sql, params }) =>
      sql.includes('performance_activity_logs') && params.filter((value) => value === 1005).length === 2
    )).toBe(true);
  });

  it.each(['super_admin', 'ceo', 'administration', 'hr'])(
    'keeps the organisation-wide dashboard for %s',
    async (role) => {
      const token = await tokenFor(role);
      const response = await request(app)
        .get('/api/performance/dashboard?range=this_month')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.scope).toBe('organisation');
      expect(response.body.stats).toHaveProperty('totalEmployees');
    }
  );

  it('blocks an employee from requesting another employee\'s goals', async () => {
    const token = await tokenFor('employee');
    const response = await request(app)
      .get('/api/performance/goals?employeeId=2002')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.message).toMatch(/own goals/i);
  });

  it('blocks an employee from opening another employee\'s goal details', async () => {
    const token = await tokenFor('employee');
    const baseImplementation = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      const query = String(sql).replace(/\s+/g, ' ').trim();
      if (
        query.includes('FROM performance_goals g JOIN hrm_employees e ON e.id = g.employee_id') &&
        query.includes('WHERE g.id = ?')
      ) {
        return [[{
          id: Number(params[0]),
          employee_id: 2002,
          status: 'in_progress',
          target_date: '2026-12-31',
          progress_percentage: 10,
        }], []];
      }
      return baseImplementation(sql, params);
    });

    const response = await request(app)
      .get('/api/performance/goals/777')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.message).toMatch(/own goals/i);
  });
});

describe('API validation and error handling', () => {
  it('validates account profile and password requests', async () => {
    const token = await tokenFor('employee');
    const profile = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'updated@example.com' });
    const passwordChange = await request(app)
      .patch('/api/auth/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'anything', newPassword: 'short' });
    expect(profile.status).toBe(400);
    expect(profile.body.message).toMatch(/email addresses cannot be changed/i);
    expect(passwordChange.status).toBe(400);
  });

  it('returns validation errors before writing invalid departments', async () => {
    const adminToken = await tokenFor('super_admin');
    const deniedToken = await tokenFor('ceo');
    expect((await request(app).post('/api/departments').set('Authorization', `Bearer ${adminToken}`).send({})).status).toBe(400);
    expect((await request(app).post('/api/departments').set('Authorization', `Bearer ${deniedToken}`).send({})).status).toBe(403);
  });

  it('maps database duplicate-key errors to conflict responses', async () => {
    const token = await tokenFor('super_admin');
    const defaultQuery = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params) => {
      if (String(sql).includes('INSERT INTO hrm_departments')) {
        const error = new Error('duplicate key');
        error.code = 'ER_DUP_ENTRY';
        throw error;
      }
      return defaultQuery(sql, params);
    });
    const response = await request(app)
      .post('/api/departments')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Test department' });
    expect(response.status).toBe(409);
    expect(response.body.message).toMatch(/already exists/i);
  });

  it('returns a sanitized server error when the database is unavailable', async () => {
    const token = await tokenFor('hr');
    poolQuery.mockRejectedValue(new Error('private database connection detail'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await request(app).get('/api/employees/options').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(500);
    expect(response.body.message).toBe('Something went wrong on our end. Please try again.');
    expect(JSON.stringify(response.body)).not.toContain('private database connection detail');
    log.mockRestore();
  });

  it('returns 503 for temporary database errors during authentication', async () => {
    const token = await tokenFor('hr');
    const resetError = Object.assign(new Error('socket reset'), { code: 'ECONNRESET' });
    poolQuery.mockRejectedValue(resetError);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await request(app)
      .get('/api/employees/options')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(503);
    expect(response.headers['retry-after']).toBe('3');
    expect(response.body.message).toMatch(/temporarily unavailable/i);
    expect(JSON.stringify(response.body)).not.toContain('socket reset');
    log.mockRestore();
  });

  it('returns a JSON 404 for unknown API routes', async () => {
    const response = await request(app).get('/api/does-not-exist');
    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Endpoint not found.');
  });
});

describe('self-service data boundaries', () => {
  it('keeps the employee onboarding dashboard scoped to their own record', async () => {
    const token = await tokenFor('employee');
    poolQuery.mockClear();
    const response = await request(app)
      .get('/api/onboarding/dashboard')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);

    const recordQueries = poolQuery.mock.calls.filter(([sql]) =>
      String(sql).includes('FROM onboarding_records obr')
    );
    expect(recordQueries.length).toBeGreaterThan(0);
    expect(recordQueries.every(([, params]) => params.includes(1005))).toBe(true);
    expect(poolQuery.mock.calls.some(([sql]) =>
      String(sql).includes('FROM onboarding_tasks') && String(sql).includes('obr.employee_id = ?')
    )).toBe(true);
  });

  it('prevents an employee from editing another person onboarding record', async () => {
    const token = await tokenFor('employee');
    const defaultQuery = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params) => {
      if (String(sql).includes('FROM onboarding_records WHERE id = ?')) {
        return [[{ id: 7, employee_id: 9999 }], []];
      }
      return defaultQuery(sql, params);
    });

    const response = await request(app)
      .post('/api/onboarding/records/7/submit-info')
      .set('Authorization', `Bearer ${token}`)
      .send({ first_name: 'Should', last_name: 'Fail' });

    expect(response.status).toBe(403);
    expect(response.body.message).toMatch(/own onboarding record/i);
  });

  it('prevents an employee from uploading documents to another onboarding record', async () => {
    const token = await tokenFor('employee');
    const defaultQuery = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params) => {
      if (String(sql).includes('FROM onboarding_records WHERE id = ?')) {
        return [[{ id: 7, employee_id: 9999 }], []];
      }
      return defaultQuery(sql, params);
    });

    const response = await request(app)
      .post('/api/onboarding/records/7/documents')
      .set('Authorization', `Bearer ${token}`)
      .field('doc_type', 'pan_card');

    expect(response.status).toBe(403);
    expect(response.body.message).toMatch(/own onboarding record/i);
  });

  it('hides internal onboarding templates from employees', async () => {
    const token = await tokenFor('employee');
    const list = await request(app)
      .get('/api/onboarding/templates')
      .set('Authorization', `Bearer ${token}`);
    const detail = await request(app)
      .get('/api/onboarding/templates/1')
      .set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(403);
    expect(detail.status).toBe(403);
  });

  it('forces employees to submit resignations for their own profile only', async () => {
    const token = await tokenFor('employee');
    poolQuery.mockClear();
    const response = await request(app)
      .post('/api/offboarding/resignations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        employee_id: 9999,
        resignation_date: '2026-01-10',
        proposed_last_working_day: '2026-02-10',
        reason: 'Personal reasons',
      });

    expect(response.status).toBe(201);
    const insert = poolQuery.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO employee_resignations')
    );
    expect(insert).toBeTruthy();
    expect(insert[1][0]).toBe(1005);
  });

  it('prevents a read-only role from filing a resignation for someone else', async () => {
    const token = await tokenFor('ceo');
    const response = await request(app)
      .post('/api/offboarding/resignations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        employee_id: 9999,
        resignation_date: '2026-01-10',
        proposed_last_working_day: '2026-02-10',
        reason: 'Personal reasons',
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/No employee profile/i);
  });

  it('enforces a 30-day minimum and stores the expected last working day', async () => {
    const token = await tokenFor('employee');
    poolQuery.mockClear();
    const payload = {
      resignation_date: '2026-12-10',
      proposed_last_working_day: '2027-01-03',
      reason: 'Personal reasons',
      notice_days: 30,
    };

    const earlyDate = await request(app)
      .post('/api/offboarding/resignations')
      .set('Authorization', `Bearer ${token}`)
      .send(payload);
    expect(earlyDate.status).toBe(400);
    expect(earlyDate.body.message).toContain('2027-01-09');
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO employee_resignations'))).toBe(false);

    const shortDuration = await request(app)
      .post('/api/offboarding/resignations')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...payload, proposed_last_working_day: '2027-01-09', notice_days: 29 });
    expect(shortDuration.status).toBe(400);
    expect(shortDuration.body.message).toMatch(/at least 30 calendar days/i);

    const valid = await request(app)
      .post('/api/offboarding/resignations')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...payload, proposed_last_working_day: '2027-01-09' });
    expect(valid.status).toBe(201);
    const noticeInsert = poolQuery.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO notice_period_records'));
    expect(noticeInsert[1]).toContain('2027-01-09');
  });

  it('prevents HR from approving a last working day before the minimum notice date', async () => {
    const token = await tokenFor('super_admin');
    const fallback = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      const query = String(sql).replace(/\s+/g, ' ').trim();
      if (query.startsWith('SELECT * FROM employee_resignations WHERE id = ?')) {
        return [[{
          id: 73,
          employee_id: 1005,
          resignation_date: '2026-12-10',
          proposed_last_working_day: '2027-01-03',
          status: 'pending',
        }], []];
      }
      if (query.startsWith('SELECT notice_duration_days FROM notice_period_records')) {
        return [[{ notice_duration_days: 30 }], []];
      }
      return fallback(sql, params);
    });

    const response = await request(app)
      .patch('/api/offboarding/resignations/73/review')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'approved', approved_last_working_day: '2027-01-03' });

    expect(response.status).toBe(400);
    expect(response.body.message).toContain('2027-01-09');
    expect(poolQuery.mock.calls.some(([sql]) =>
      String(sql).includes('UPDATE employee_resignations SET status = ?')
    )).toBe(false);
  });
});

describe('Employee Helpdesk access control and validation', () => {
  const ticketRow = (overrides = {}) => ({
    id: 77,
    ticket_number: 'HR-2026-0077',
    employee_id: 1005,
    subject: 'Payroll question',
    category_id: 1,
    category_name: 'Payroll & Salary',
    category_sensitive: 0,
    request_type: 'request',
    description: 'I need help understanding my payslip.',
    priority: 'normal',
    status: 'open',
    assigned_to: null,
    assigned_name: null,
    created_at: '2026-01-05 10:00:00',
    updated_at: '2026-01-05 10:00:00',
    resolved_at: null,
    closed_at: null,
    reopened_at: null,
    first_name: 'Employee',
    last_name: 'Test',
    employee_code: 'EMP-1005',
    designation: 'Engineer',
    department_id: 1,
    department_name: 'People',
    avatar_color: 'indigo',
    ...overrides,
  });

  const mockTicketDetail = (overrides = {}) => {
    const fallback = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      const query = String(sql);
      if (query.includes('FROM helpdesk_tickets t') && query.includes('WHERE t.id = ?')) {
        return [[ticketRow(overrides)], []];
      }
      return fallback(sql, params);
    });
  };

  it('lets employees open their own request but not another employee request', async () => {
    const token = await tokenFor('employee');
    mockTicketDetail({ employee_id: 1006 });
    const other = await request(app)
      .get('/api/helpdesk/tickets/77')
      .set('Authorization', `Bearer ${token}`);
    expect(other.status).toBe(403);

    mockTicketDetail({ employee_id: 1005 });
    const own = await request(app)
      .get('/api/helpdesk/tickets/77')
      .set('Authorization', `Bearer ${token}`);
    expect(own.status).toBe(200);
    expect(own.body.ticket.ticket_number).toBe('HR-2026-0077');
  });

  it('hides sensitive grievance requests from leadership roles without internal-note access', async () => {
    const token = await tokenFor('ceo');
    mockTicketDetail({ category_sensitive: 1, category_name: 'Complaint & Grievance' });
    const response = await request(app)
      .get('/api/helpdesk/tickets/77')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(403);
    expect(response.body.message).toMatch(/restricted to the HR team/i);
  });

  it('never returns internal messages to leadership roles without internal-note permission', async () => {
    const token = await tokenFor('ceo');
    mockTicketDetail();
    const response = await request(app)
      .get('/api/helpdesk/tickets/77')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    const messageQuery = poolQuery.mock.calls.find(([sql]) => String(sql).includes('FROM helpdesk_messages m'));
    expect(messageQuery[0]).toContain('AND m.is_internal = 0');
  });

  it('rejects internal-note replies and internal attachments for employees', async () => {
    const token = await tokenFor('employee');
    const note = await request(app)
      .post('/api/helpdesk/tickets/77/internal-notes')
      .set('Authorization', `Bearer ${token}`)
      .field('message', 'Trying to read a private note');
    expect(note.status).toBe(403);

    mockTicketDetail();
    const fallback = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      if (String(sql).includes('FROM helpdesk_attachments a') && String(sql).includes('WHERE a.id = ?')) {
        return [[{ id: 5, ticket_id: 77, is_internal: 1, file_name: 'internal.pdf' }], []];
      }
      return fallback(sql, params);
    });
    const download = await request(app)
      .get('/api/helpdesk/tickets/77/attachments/5/download')
      .set('Authorization', `Bearer ${token}`);
    expect(download.status).toBe(403);
  });

  it('blocks management actions for leadership roles without manage permission', async () => {
    const token = await tokenFor('ceo');
    const status = await request(app)
      .patch('/api/helpdesk/tickets/77/status')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'resolved' });
    const assign = await request(app)
      .patch('/api/helpdesk/tickets/77/assign')
      .set('Authorization', `Bearer ${token}`)
      .send({ assignedTo: 1 });
    expect(status.status).toBe(403);
    expect(assign.status).toBe(403);
  });

  it('blocks employees from managing categories', async () => {
    const token = await tokenFor('employee');
    const response = await request(app)
      .post('/api/helpdesk/categories')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Private category' });
    expect(response.status).toBe(403);
  });

  it('validates request fields and gates urgent priority for employees', async () => {
    const token = await tokenFor('employee');
    const missingDescription = await request(app)
      .post('/api/helpdesk/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({ subject: 'Payslip question', categoryId: 1, requestType: 'request', description: 'short' });
    expect(missingDescription.status).toBe(400);

    const urgent = await request(app)
      .post('/api/helpdesk/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        subject: 'Payslip question',
        categoryId: 1,
        requestType: 'request',
        description: 'My payslip is missing an important allowance.',
        priority: 'urgent',
      });
    expect(urgent.status).toBe(403);
    expect(urgent.body.message).toMatch(/Urgent priority requires HR authorisation/i);
  });

  it('scopes sensitive categories out of leadership list queries but not HR queries', async () => {
    const ceoToken = await tokenFor('ceo');
    poolQuery.mockClear();
    const ceoResponse = await request(app)
      .get('/api/helpdesk/tickets')
      .set('Authorization', `Bearer ${ceoToken}`);
    expect(ceoResponse.status).toBe(200);
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes('COALESCE(c.is_sensitive, 0) = 0'))).toBe(true);

    const hrToken = await tokenFor('hr');
    poolQuery.mockClear();
    const hrResponse = await request(app)
      .get('/api/helpdesk/tickets')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(hrResponse.status).toBe(200);
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes('COALESCE(c.is_sensitive, 0) = 0'))).toBe(false);
  });

  it('generates immutable HR ticket numbers in the documented format', async () => {
    poolQuery.mockResolvedValueOnce([{ insertId: 12 }, []]);
    const { nextTicketNumber } = await import('../../server/src/services/helpdesk.js');
    const number = await nextTicketNumber();
    expect(number).toBe(`HR-${new Date().getFullYear()}-0012`);
  });
});

