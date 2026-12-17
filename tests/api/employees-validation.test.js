import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { getChangedEmployeeFields, validateDateOfBirth as validateClientDateOfBirth, validateEmployeeForm } from '../../client/src/lib/employee-validation.js';
import { departmentEmployeePrefix, nextEmployeeCode } from '../../server/src/services/employees.js';
import { validateEmployeeInput } from '../../server/src/validators/employee.js';

const { poolQuery, employeeConnection } = vi.hoisted(() => {
  const poolQuery = vi.fn();
  return {
    poolQuery,
    employeeConnection: {
      query: vi.fn((...args) => poolQuery(...args)),
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
    },
  };
});

vi.mock('../../server/src/db.js', () => ({
  default: { query: poolQuery, getConnection: vi.fn(async () => employeeConnection) },
  queryWithDatabaseRetry: (sql, params = []) => poolQuery(sql, params),
  testConnection: vi.fn(),
}));

const { createApp } = await import('../../server/src/create-app.js');
const app = createApp();
const password = 'isolated-test-password';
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

const validEmployee = (overrides = {}) => ({
  first_name: 'Mary-Ann',
  last_name: "O'Neil",
  email: 'mary.oneil@example.test',
  phone: '4155550100',
  designation: 'Product Designer',
  join_date: '2026-01-15',
  salary: 600000,
  ...overrides,
});
const validEmployeeInput = (overrides = {}) => ({
  ...validEmployee(),
  password: 'valid-test-password',
  ...overrides,
});

beforeAll(async () => {
  process.env.JWT_SECRET = 'aurora-hr-employees-tests-only-secret';
  admin.password_hash = await bcrypt.hash(password, 4);
});

beforeEach(() => {
  poolQuery.mockReset();
  employeeConnection.query.mockClear();
  employeeConnection.beginTransaction.mockReset().mockResolvedValue(undefined);
  employeeConnection.commit.mockReset().mockResolvedValue(undefined);
  employeeConnection.rollback.mockReset().mockResolvedValue(undefined);
  employeeConnection.release.mockReset();
  poolQuery.mockImplementation(async (sql) => {
    const query = String(sql).replace(/\s+/g, ' ').trim();

    if (query.includes('FROM hrm_users WHERE email = ?')) return [[admin], []];
    if (query.includes('FROM hrm_users WHERE id = ? LIMIT 1')) return [[admin], []];
    if (query.startsWith('UPDATE hrm_users SET last_login = NOW()')) return [{ affectedRows: 1 }, []];
    if (query.includes('MAX(CAST(SUBSTRING(employee_code')) return [[{ maxCode: 1000 }], []];
    if (query.startsWith('SELECT e.*, d.name AS department_name')) {
      return [[{ id: 9001, ...validEmployee(), employee_code: 'EMP-1001' }], []];
    }
    if (query.startsWith('SELECT COUNT(*) AS total FROM hrm_employees e')) return [[{ total: 0 }], []];
    if (query.includes('AS new_this_month')) {
      return [[{ total: 0, active: 0, on_leave: 0, probation: 0, new_this_month: 0 }], []];
    }
    if (query.startsWith('UPDATE hrm_employees')) return [{ affectedRows: 1 }, []];
    if (query.startsWith('INSERT INTO hrm_employees')) return [{ affectedRows: 1, insertId: 9001 }, []];
    if (query.startsWith('INSERT INTO hrm_audit_logs')) return [{ affectedRows: 1, insertId: 1 }, []];
    if (query.startsWith('SELECT first_name, last_name FROM hrm_employees WHERE id = ? FOR UPDATE')) {
      return [[{ first_name: 'Mary', last_name: 'Oneil' }], []];
    }
    if (query.startsWith("SELECT COUNT(*) AS count FROM hrm_users WHERE employee_id = ? AND role = 'super_admin'")) {
      return [[{ count: 0 }], []];
    }
    if (query.startsWith("SELECT COUNT(*) AS count FROM hrm_users WHERE role = 'super_admin'")) {
      return [[{ count: 1 }], []];
    }
    return [[], []];
  });
});

async function tokenForAdmin() {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email: admin.email, password });
  expect(response.status).toBe(200);
  return response.body.token;
}

const insertCalls = () =>
  poolQuery.mock.calls.filter(([sql]) => String(sql).startsWith('INSERT INTO hrm_employees'));
const updateCalls = () =>
  poolQuery.mock.calls.filter(([sql]) => String(sql).startsWith('UPDATE hrm_employees'));

describe('employee management', () => {
  it('requires an employee to be at least 18 on the current date', () => {
    const today = new Date(2026, 11, 17);
    expect(validateClientDateOfBirth('2008-12-17', today)).toBe('');
    expect(validateClientDateOfBirth('2008-12-18', today)).toBe('Employee must be at least 18 years old.');
    expect(validateClientDateOfBirth('2026-01-12', today)).toBe('Employee must be at least 18 years old.');
    expect(validateClientDateOfBirth('2026-02-30', today)).toBe('Enter a valid date of birth.');
  });

  it('rejects under-18 and invalid birth dates in server validation', () => {
    const today = new Date(2026, 11, 17);
    expect(validateEmployeeInput(validEmployee({ date_of_birth: '2008-12-18' }), { today }).errors)
      .toHaveProperty('date_of_birth', 'Employee must be at least 18 years old.');
    expect(validateEmployeeInput(validEmployee({ date_of_birth: '2026-02-30' }), { today }).errors)
      .toHaveProperty('date_of_birth', 'Enter a valid date of birth.');
    expect(validateEmployeeInput(validEmployee({ date_of_birth: '2008-12-17' }), { today }).errors)
      .not.toHaveProperty('date_of_birth');
  });

  it('maps department names to their employee ID prefixes', () => {
    expect(departmentEmployeePrefix('Interns')).toBe('INT');
    expect(departmentEmployeePrefix('Managers')).toBe('MAN');
    expect(departmentEmployeePrefix('HR')).toBe('HRO');
    expect(departmentEmployeePrefix('Digital Marketing')).toBe('EMP');
    expect(departmentEmployeePrefix('Technical Team')).toBe('EMP');
    expect(departmentEmployeePrefix('Voice Process')).toBe('EMP');
  });

  it('increments IDs independently for each department prefix', async () => {
    const db = {
      query: vi.fn()
        .mockResolvedValueOnce([[{ name: 'Interns' }], []])
        .mockResolvedValueOnce([[{ maxCode: 7 }], []]),
    };

    await expect(nextEmployeeCode(db, 3)).resolves.toBe('INT-0008');
  });

  it('counts only current-month start dates in the New this month stat', async () => {
    const token = await tokenForAdmin();
    poolQuery.mockClear();

    const response = await request(app)
      .get('/api/employees')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    const statsQuery = poolQuery.mock.calls.find(([sql]) => String(sql).includes('AS new_this_month'))[0];
    const monthStart = "DATE_FORMAT(CURDATE(), '%Y-%m-01')";
    expect(statsQuery).toContain(`join_date < DATE_ADD(${monthStart}, INTERVAL 1 MONTH)`);
    expect(statsQuery).toContain('join_date <= CURDATE()');
  });

  it('allows editing a changed field when an unchanged salary is hidden', () => {
    const changed = getChangedEmployeeFields(
      { first_name: 'Mary-Jane', salary: '' },
      { first_name: 'Mary', salary: '' }
    );

    expect(changed).toEqual({ first_name: 'Mary-Jane' });
    expect(validateEmployeeForm(changed, { partial: true })).toEqual({});
  });

  it('still validates a salary when it is changed in a partial edit', () => {
    const errors = validateEmployeeForm({ salary: '119999' }, { partial: true });

    expect(errors).toHaveProperty('salary');
  });

  it('requires a password for new employees but not for partial edits', () => {
    expect(validateEmployeeForm(validEmployee())).toMatchObject({ password: 'Password is required.' });
    expect(validateEmployeeForm({ first_name: 'Mary' }, { partial: true })).toEqual({});
  });

  it.each([
    ['first name with digits', { first_name: 'John1' }, 'first_name'],
    ['first name with symbols', { first_name: 'John!' }, 'first_name'],
    ['last name with digits', { last_name: 'Neil2' }, 'last_name'],
    ['last name with symbols', { last_name: 'Neil_' }, 'last_name'],
    ['9-digit phone', { phone: '123456789' }, 'phone'],
    ['11-digit phone', { phone: '12345678901' }, 'phone'],
    ['phone with letters', { phone: '12345abcde' }, 'phone'],
    ['international phone prefix', { phone: '+91123456789' }, 'phone'],
    ['email without a full domain', { email: 'a@b' }, 'email'],
    ['email containing spaces', { email: 'a b@c.com' }, 'email'],
    ['email without a local part', { email: '@x.com' }, 'email'],
    ['salary below minimum', { salary: 119999 }, 'salary'],
    ['salary above maximum', { salary: 10000001 }, 'salary'],
    ['non-numeric salary', { salary: 'abc' }, 'salary'],
    ['fractional salary', { salary: '5000.5' }, 'salary'],
    ['negative salary', { salary: -5000 }, 'salary'],
  ])('rejects %s without creating an employee row', async (_label, overrides, field) => {
    const token = await tokenForAdmin();
    poolQuery.mockClear();

    const response = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${token}`)
      .send(validEmployeeInput(overrides));

    expect(response.status).toBe(400);
    expect(response.body.errors).toHaveProperty(field);
    expect(insertCalls()).toHaveLength(0);
  });

  it.each([
    ['5000', 5000],
    ['10000000', 10000000],
  ])('accepts salary boundary %s and a valid phone and name', async (_label, salary) => {
    const token = await tokenForAdmin();
    poolQuery.mockClear();

    const response = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${token}`)
      .send(validEmployeeInput({ salary }));

    expect(response.status).toBe(201);
    expect(insertCalls()).toHaveLength(1);
    expect(insertCalls()[0][1]).toContain(salary);
    const loginInsert = poolQuery.mock.calls.find(([sql]) => String(sql).startsWith('INSERT INTO hrm_users'));
    expect(loginInsert[1][1]).toBe('mary.oneil@example.test');
    expect(loginInsert[1][3]).toBe('employee');
    expect(employeeConnection.commit).toHaveBeenCalledOnce();
  });

  it('applies the same validation rules to partial employee updates', async () => {
    const token = await tokenForAdmin();
    poolQuery.mockClear();

    const response = await request(app)
      .put('/api/employees/9001')
      .set('Authorization', `Bearer ${token}`)
      .send({ first_name: 'John1', salary: 119999 });

    expect(response.status).toBe(400);
    expect(response.body.errors).toMatchObject({
      first_name: 'Name can contain letters only.',
      salary: 'Salary must be between 1,20,000 and 1,00,00,000.',
    });
    expect(updateCalls()).toHaveLength(0);
  });

  it('deactivates an employee and linked logins without deleting their history', async () => {
    const token = await tokenForAdmin();
    poolQuery.mockClear();

    const response = await request(app)
      .delete('/api/employees/9001')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.message).toBe('Employee deactivated.');
    expect(poolQuery.mock.calls.some(([sql]) =>
      String(sql).startsWith("UPDATE hrm_employees SET status = 'inactive'")
    )).toBe(true);
    expect(poolQuery.mock.calls.some(([sql]) =>
      String(sql).startsWith('UPDATE hrm_users SET is_active = 0')
    )).toBe(true);
    expect(poolQuery.mock.calls.some(([sql]) =>
      String(sql).startsWith('DELETE FROM hrm_employees')
    )).toBe(false);
    expect(employeeConnection.commit).toHaveBeenCalledOnce();
    expect(employeeConnection.release).toHaveBeenCalledOnce();
  });

  it('updates employment status and preserves unspecified fields', async () => {
    const token = await tokenForAdmin();
    poolQuery.mockClear();

    const response = await request(app)
      .put('/api/employees/9001')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'inactive' });

    expect(response.status).toBe(200);
    expect(updateCalls()).toHaveLength(1);
    expect(updateCalls()[0][0]).toContain('status = ?');
    expect(updateCalls()[0][1]).toContain('inactive');
  });

  it('rejects a short login password before creating an employee', async () => {
    const token = await tokenForAdmin();
    poolQuery.mockClear();

    const response = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${token}`)
      .send(validEmployeeInput({ password: 'short' }));

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('Login password must be at least 8 characters.');
    expect(insertCalls()).toHaveLength(0);
  });

  it('rejects a missing login password before creating an employee', async () => {
    const token = await tokenForAdmin();
    poolQuery.mockClear();

    const response = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${token}`)
      .send(validEmployee());

    expect(response.status).toBe(400);
    expect(response.body.errors).toMatchObject({ password: 'Password is required.' });
    expect(insertCalls()).toHaveLength(0);
  });

  it('does not save an employee if the required login account cannot be created', async () => {
    const token = await tokenForAdmin();
    const defaultImplementation = poolQuery.getMockImplementation();
    poolQuery.mockImplementation(async (sql, params = []) => {
      if (String(sql).startsWith('INSERT INTO hrm_users')) {
        const duplicate = new Error("Duplicate entry 'mary.oneil@example.test' for key 'email'");
        duplicate.code = 'ER_DUP_ENTRY';
        throw duplicate;
      }
      return defaultImplementation(sql, params);
    });

    const response = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${token}`)
      .send(validEmployeeInput());

    expect(response.status).toBe(409);
    expect(response.body.message).toBe('An account with that email already exists.');
    expect(employeeConnection.rollback).toHaveBeenCalledOnce();
    expect(employeeConnection.commit).not.toHaveBeenCalled();
  });

  it('normalizes trimmed email to lowercase before saving', async () => {
    const token = await tokenForAdmin();
    poolQuery.mockClear();

    const response = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${token}`)
      .send(validEmployeeInput({ email: '  Mary.Oneil@Example.Test  ' }));

    expect(response.status).toBe(201);
    expect(insertCalls()[0][1]).toContain('mary.oneil@example.test');
    const loginInsert = poolQuery.mock.calls.find(([sql]) => String(sql).startsWith('INSERT INTO hrm_users'));
    expect(loginInsert[1][1]).toBe('mary.oneil@example.test');
  });

  it('returns a safe conflict message for duplicate employee email', async () => {
    const token = await tokenForAdmin();
    poolQuery.mockImplementation(async (sql) => {
      const query = String(sql).replace(/\s+/g, ' ').trim();
      if (query.includes('FROM hrm_users WHERE id = ? LIMIT 1')) return [[admin], []];
      if (query.includes('MAX(CAST(SUBSTRING(employee_code')) return [[{ maxCode: 1000 }], []];
      if (query.startsWith('INSERT INTO hrm_employees')) {
        const duplicate = new Error("Duplicate entry 'mary.oneil@example.test' for key 'email'");
        duplicate.code = 'ER_DUP_ENTRY';
        duplicate.sqlMessage = duplicate.message;
        throw duplicate;
      }
      return [[], []];
    });

    const response = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${token}`)
      .send(validEmployeeInput());

    expect(response.status).toBe(409);
    expect(response.body.message).toBe('An employee with that email already exists.');
    expect(response.body.message).not.toContain('Duplicate entry');
  });
});
