import { Router } from 'express';
import bcrypt from 'bcryptjs';
import pool, { queryWithDatabaseRetry } from '../db.js';
import { asyncHandler, ApiError } from '../utils.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { PERMISSION_KEYS, ROLE_LABELS } from '../permissions.js';

const router = Router();

const publicUser = (u, permissions = []) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  roleLabel: ROLE_LABELS[u.role] || u.role,
  employeeId: u.employee_id,
  avatarColor: u.avatar_color,
  lastLogin: u.last_login,
  isActive: Number(u.is_active ?? 1) === 1,
  permissions,
});

async function permissionsForRole(role) {
  if (role === 'super_admin') return [...PERMISSION_KEYS];
  const [rows] = await queryWithDatabaseRetry(
    'SELECT permission FROM hrm_role_permissions WHERE role = ?',
    [role]
  );
  return rows.map((r) => r.permission);
}

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) throw new ApiError(400, 'Email and password are required.');

    const [rows] = await queryWithDatabaseRetry('SELECT * FROM hrm_users WHERE email = ? LIMIT 1', [
      String(email).trim().toLowerCase(),
    ]);
    const user = rows[0];
    if (!user) throw new ApiError(401, 'Invalid email or password.');
    if (!Number(user.is_active ?? 1))
      throw new ApiError(403, 'Your account has been deactivated. Contact your administrator.');

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) throw new ApiError(401, 'Invalid email or password.');

    await queryWithDatabaseRetry(
      'UPDATE hrm_users SET last_login = NOW() WHERE id = ?',
      [user.id],
      pool,
      2,
      { retryWrites: true }
    );

    const permissions = await permissionsForRole(user.role);
    const token = signToken(user);
    res.json({ token, user: publicUser(user, permissions) });
  })
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const [rows] = await queryWithDatabaseRetry(
      `SELECT u.*, e.employee_code, e.designation, e.join_date, e.department_id,
              e.email AS employee_email, e.salary, e.father_name, e.mother_name,
              e.emergency_contact_number,
              CONCAT(e.first_name, ' ', e.last_name) AS employee_name,
              d.name AS department_name, d.color AS department_color
       FROM hrm_users u
       LEFT JOIN hrm_employees e ON e.id = u.employee_id
       LEFT JOIN hrm_departments d ON d.id = e.department_id
       WHERE u.id = ?`,
      [req.user.id]
    );
    if (!rows[0]) throw new ApiError(404, 'Account not found.');
    const u = rows[0];
    res.json({
      user: publicUser(u, req.permissions),
      employee: u.employee_id
        ? {
            id: u.employee_id,
            code: u.employee_code,
            designation: u.designation,
            department: u.department_name,
            departmentId: u.department_id,
            departmentColor: u.department_color,
            joinDate: u.join_date,
            role: u.designation,
            companyEmail: u.employee_email,
            stipend: u.salary,
            fatherName: u.father_name,
            motherName: u.mother_name,
            emergencyNumber: u.emergency_contact_number,
          }
        : null,
    });
  })
);

router.patch(
  '/profile',
  authenticate,
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const {
      name,
      avatarColor,
      fatherName,
      motherName,
      emergencyNumber,
      role,
      joiningDate,
      stipend,
      employeeCode,
      department,
    } = body;
    if (Object.prototype.hasOwnProperty.call(body, 'email'))
      throw new ApiError(400, 'Email addresses cannot be changed after account creation.');
    const employeeManagementFields = ['stipend', 'role', 'employeeCode', 'joiningDate', 'department'];
    if (
      employeeManagementFields.some((field) => Object.hasOwn(body, field)) &&
      !req.permissions.includes('employees.manage')
    )
      throw new ApiError(403, 'You do not have permission to change employee details.');
    if (!req.user.employeeId)
      throw new ApiError(400, 'No employee profile is linked to this account.');

    if (name !== undefined && !String(name).trim()) throw new ApiError(400, 'Name cannot be empty.');
    if (name !== undefined && String(name).trim().length > 100)
      throw new ApiError(400, 'Name cannot exceed 100 characters.');

    const employeeFields = [
      ['fatherName', 'father_name', 100],
      ['motherName', 'mother_name', 100],
      ['emergencyNumber', 'emergency_contact_number', 30],
      ['role', 'designation', 100],
      ['joiningDate', 'join_date'],
      ['stipend', 'salary'],
      ['employeeCode', 'employee_code', 20],
      ['department', 'department_id', 80],
    ];
    for (const [field, , maxLength] of employeeFields) {
      if (maxLength && body[field] != null && String(body[field]).length > maxLength)
        throw new ApiError(400, `${field} cannot exceed ${maxLength} characters.`);
    }
    if (employeeCode !== undefined && String(employeeCode).trim() === '' && req.user.employeeId)
      throw new ApiError(400, 'Employee ID cannot be empty.');
    if (joiningDate && !isValidDate(joiningDate))
      throw new ApiError(400, 'Joining date must be a valid date.');
    if (stipend !== undefined && stipend !== '' && (!Number.isFinite(Number(stipend)) || Number(stipend) < 0))
      throw new ApiError(400, 'Stipend must be a non-negative number.');

    const fullName = name === undefined ? req.user.name : String(name).trim();
    const [firstName, ...lastNameParts] = fullName.split(/\s+/);
    const lastName = lastNameParts.join(' ');
    if (firstName.length > 60 || lastName.length > 60)
      throw new ApiError(400, 'First and last names cannot exceed 60 characters each.');

    const nullableValue = (value) => value == null || value === '' ? null : String(value).trim() || null;
    const employeeValues = [
      ['fatherName', 'father_name'],
      ['motherName', 'mother_name'],
      ['emergencyNumber', 'emergency_contact_number'],
      ['role', 'designation'],
      ['joiningDate', 'join_date'],
      ['stipend', 'salary'],
      ['employeeCode', 'employee_code'],
      ['avatarColor', 'avatar_color'],
    ];
    const departmentName = department == null ? '' : String(department).trim();

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query('UPDATE hrm_users SET name = ?, avatar_color = COALESCE(?, avatar_color) WHERE id = ?', [
        fullName,
        avatarColor || null,
        req.user.id,
      ]);

      let departmentId = null;
      if (department !== undefined && departmentName) {
        const [[row]] = await conn.query('SELECT id FROM hrm_departments WHERE name = ? LIMIT 1', [departmentName]);
        if (!row) throw new ApiError(400, 'Department not found. Enter an existing department name.');
        departmentId = row.id;
      }

      const employeeId = req.user.employeeId;
      const updates = employeeValues.filter(([field]) => body[field] !== undefined);
      const assignments = [];
      const values = [];
      if (name !== undefined) {
        assignments.push('first_name = ?', 'last_name = ?');
        values.push(firstName, lastName);
      }
      for (const [field, column] of updates) {
        assignments.push(`${column} = ?`);
        values.push(field === 'stipend' && body[field] !== '' ? Number(body[field]) : nullableValue(body[field]));
      }
      if (department !== undefined) {
        assignments.push('department_id = ?');
        values.push(departmentId);
      }
      if (assignments.length) {
        await conn.query(`UPDATE hrm_employees SET ${assignments.join(', ')} WHERE id = ?`, [...values, employeeId]);
      }

      const [[savedUser]] = await conn.query('SELECT * FROM hrm_users WHERE id = ?', [req.user.id]);
      const [employeeRows] = employeeId
        ? await conn.query(
            `SELECT e.id, e.employee_code, e.designation, e.join_date, e.salary, e.email,
                    e.father_name, e.mother_name, e.emergency_contact_number,
                    e.department_id, d.name AS department_name, d.color AS department_color
             FROM hrm_employees e LEFT JOIN hrm_departments d ON d.id = e.department_id
             WHERE e.id = ?`,
            [employeeId]
          )
        : [[]];
      await conn.commit();
      res.json({
        user: publicUser(savedUser, req.permissions),
        employee: employeeRows[0] ? employeeView(employeeRows[0]) : null,
        message: 'Profile updated.',
      });
    } catch (e) {
      await conn.rollback();
      if (e.code === 'ER_DUP_ENTRY') {
        const duplicateDetails = `${e.sqlMessage || ''} ${e.message || ''}`;
        if (/for key\s+['"`]?[^'"`]*employee_code[^'"`]*['"`]?/i.test(duplicateDetails))
          throw new ApiError(409, 'That Employee ID is already in use.');
        throw new ApiError(409, 'A record with these details already exists.');
      }
      throw e;
    } finally {
      conn.release();
    }
  })
);

function employeeView(row) {
  return {
    id: row.id,
    code: row.employee_code,
    designation: row.designation,
    role: row.designation,
    department: row.department_name,
    departmentId: row.department_id,
    departmentColor: row.department_color,
    joinDate: row.join_date,
    companyEmail: row.email,
    stipend: row.salary,
    fatherName: row.father_name,
    motherName: row.mother_name,
    emergencyNumber: row.emergency_contact_number,
  };
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

router.patch(
  '/password',
  authenticate,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) throw new ApiError(400, 'Both passwords are required.');
    if (String(newPassword).length < 8) throw new ApiError(400, 'New password must be at least 8 characters.');

    const [rows] = await queryWithDatabaseRetry('SELECT password_hash FROM hrm_users WHERE id = ?', [req.user.id]);
    const ok = await bcrypt.compare(currentPassword, rows[0].password_hash);
    if (!ok) throw new ApiError(400, 'Your current password is incorrect.');

    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE hrm_users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
    res.json({ message: 'Password changed successfully.' });
  })
);

export default router;
