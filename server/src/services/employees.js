import pool from '../db.js';
import { ApiError } from '../utils.js';
import { validateEmployeeInput } from '../validators/employee.js';

/**
 * Shared employee creation helpers.
 *
 * Both Employee Management and recruitment conversion use these so the
 * department-based ID convention and column handling stay in a single place.
 */

export const EMPLOYEE_FIELDS = [
  'first_name', 'last_name', 'email', 'phone', 'gender', 'date_of_birth', 'address', 'city', 'country',
  'department_id', 'designation', 'employment_type', 'status', 'join_date', 'salary', 'avatar_color', 'bio',
];

export const EMPLOYEE_SELECT = `
  SELECT e.*, d.name AS department_name, d.color AS department_color
  FROM hrm_employees e
  LEFT JOIN hrm_departments d ON d.id = e.department_id
`;

export function departmentEmployeePrefix(departmentName) {
  const name = String(departmentName || '').trim().toLowerCase();
  if (name === 'interns') return 'INT';
  if (name === 'managers') return 'MAN';
  if (name === 'hr') return 'HRO';
  return 'EMP';
}

export async function nextEmployeeCode(db = pool, departmentId = null) {
  let departmentName = '';
  if (departmentId) {
    const [[department]] = await db.query(
      'SELECT name FROM hrm_departments WHERE id = ?',
      [departmentId]
    );
    departmentName = department?.name || '';
  }

  const prefix = departmentEmployeePrefix(departmentName);
  const [[row]] = await db.query(
    `SELECT COALESCE(MAX(CAST(SUBSTRING(employee_code, ?) AS UNSIGNED)), 0) AS maxCode
     FROM hrm_employees WHERE employee_code LIKE ?`,
    [prefix.length + 2, `${prefix}-%`]
  );
  return `${prefix}-${String(Number(row?.maxCode || 0) + 1).padStart(4, '0')}`;
}

export function employeeDuplicateError(err) {
  if (err.code !== 'ER_DUP_ENTRY') return null;
  const details = `${err.sqlMessage || ''} ${err.message || ''}`;
  const key = details.match(/for key\s+['"`]?([^'"`\s]+)['"`]?/i)?.[1]?.split('.').pop();
  return new ApiError(
    409,
    key === 'email'
      ? 'An employee with that email already exists.'
      : 'An employee with these details already exists.'
  );
}

/**
 * Insert an employee. `db` may be the pool or an open transaction connection.
 * Returns { id, employeeCode }.
 */
export async function insertEmployee(db, body = {}) {
  const { values: employee, errors } = validateEmployeeInput(body);
  if (Object.keys(errors).length) {
    throw new ApiError(400, 'Please correct the highlighted fields.', errors);
  }

  const code = await nextEmployeeCode(db, employee.department_id);

  const values = EMPLOYEE_FIELDS.map((f) => {
    if (employee[f] === undefined || employee[f] === '') return null;
    if (f === 'salary') return Number(employee[f]);
    if (f === 'department_id') return Number(employee[f]) || null;
    return employee[f];
  });

  try {
    const [result] = await db.query(
      `INSERT INTO hrm_employees (employee_code, ${EMPLOYEE_FIELDS.join(', ')})
       VALUES (?, ${EMPLOYEE_FIELDS.map(() => '?').join(', ')})`,
      [code, ...values]
    );
    return { id: result.insertId, employeeCode: code };
  } catch (err) {
    const conflict = employeeDuplicateError(err);
    if (conflict) throw conflict;
    throw err;
  }
}
