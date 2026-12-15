import bcrypt from 'bcryptjs';
import { Router } from 'express';
import pool from '../db.js';
import { asyncHandler, ApiError, isoDate, isoTime } from '../utils.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { audit } from '../audit.js';
import {
  EMPLOYEE_FIELDS as FIELDS,
  EMPLOYEE_SELECT as SELECT,
  employeeDuplicateError,
  insertEmployee,
} from '../services/employees.js';
import { isKnownRole } from '../permissions.js';
import { validateEmployeeInput } from '../validators/employee.js';
import { calculateAttendanceMetrics } from '../attendance-metrics.js';

const router = Router();
router.use(authenticate);

router.get(
  '/options',
  requirePermission('employees.view'),
  asyncHandler(async (req, res) => {
    const includeInactive = String(req.query.includeInactive || '') === '1';
    const [rows] = await pool.query(
      `SELECT e.id, e.employee_code, e.first_name, e.last_name, e.designation, e.status, e.avatar_color, e.department_id,
              d.name AS department_name
       FROM hrm_employees e LEFT JOIN hrm_departments d ON d.id = e.department_id
       ${includeInactive ? '' : "WHERE e.status <> 'inactive'"} ORDER BY e.first_name`
    );
    res.json({ data: rows });
  })
);

router.get(
  '/',
  requirePermission('employees.view'),
  asyncHandler(async (req, res) => {
    const { search = '', department = '', status = '', sort = 'newest' } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 9));
    const offset = (page - 1) * limit;

    const where = [];
    const params = [];
    if (search.trim()) {
      where.push('(LOWER(e.first_name) LIKE LOWER(?) OR LOWER(e.last_name) LIKE LOWER(?) OR LOWER(e.email) LIKE LOWER(?) OR LOWER(e.employee_code) LIKE LOWER(?) OR LOWER(e.designation) LIKE LOWER(?) OR LOWER(CONCAT(e.first_name, " ", e.last_name)) LIKE LOWER(?))');
      const q = `%${search.trim()}%`;
      params.push(q, q, q, q, q, q);
    }
    if (department) {
      where.push('e.department_id = ?');
      params.push(Number(department));
    }
    if (status) {
      where.push('e.status = ?');
      params.push(status);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderBy =
      sort === 'name'
        ? 'e.first_name ASC, e.last_name ASC'
        : sort === 'oldest'
          ? 'e.join_date ASC'
          : 'e.join_date DESC, e.id DESC';

    const [countResult, dataResult, statsResult] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) AS total FROM hrm_employees e ${clause}`,
        params
      ),
      pool.query(
        `${SELECT} ${clause} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      ),
      pool.query(`
        SELECT COUNT(*) AS total,
               COALESCE(SUM(status = 'active'), 0) AS active,
               COALESCE(SUM(status = 'on-leave'), 0) AS on_leave,
               COALESCE(SUM(status = 'probation'), 0) AS probation,
               COALESCE(SUM(join_date >= DATE_FORMAT(CURDATE(), '%Y-%m-01') AND join_date <= CURDATE()
                            AND join_date < DATE_ADD(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 1 MONTH)), 0) AS new_this_month
        FROM hrm_employees
      `),
    ]);
    const countRow = countResult[0][0];
    const data = dataResult[0];
    const stats = statsResult[0][0];

    if (!req.permissions.includes('payroll.view_all')) {
      for (const row of data) delete row.salary;
    }

    res.json({
      data,
      pagination: { page, limit, total: Number(countRow.total), pages: Math.ceil(countRow.total / limit) || 1 },
      stats,
    });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!req.permissions.includes('employees.view') && req.user.employeeId !== id)
      throw new ApiError(403, 'You can only view your own profile.');

    const [rows] = await pool.query(`${SELECT} WHERE e.id = ?`, [id]);
    if (!rows[0]) throw new ApiError(404, 'Employee not found.');

    const [attendance] = await pool.query(
      `SELECT * FROM hrm_attendance WHERE employee_id = ? ORDER BY date DESC LIMIT 8`,
      [id]
    );
    const periodEnd = isoDate();
    const periodStart = `${periodEnd.slice(0, 7)}-01`;
    const [attendanceRows] = await pool.query(
      `SELECT date, status, check_in, work_hours FROM hrm_attendance
       WHERE employee_id = ? AND date BETWEEN ? AND ?`,
      [id, periodStart, periodEnd]
    );
    const [approvedLeaveRows] = await pool.query(
      `SELECT start_date, end_date, status FROM hrm_leaves
       WHERE employee_id = ? AND status = 'approved'
         AND start_date <= ? AND end_date >= ?`,
      [id, periodEnd, periodStart]
    );
    let holidayRows = [];
    try {
      [holidayRows] = await pool.query(
        'SELECT holiday_date FROM hrm_public_holidays WHERE holiday_date BETWEEN ? AND ?',
        [periodStart, periodEnd]
      );
    } catch (err) {
      if (!['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(err.code)) throw err;
    }
    const attendanceMetrics = calculateAttendanceMetrics({
      joinDate: rows[0].join_date,
      periodStart,
      periodEnd,
      currentDate: periodEnd,
      currentTime: isoTime(),
      attendanceRows,
      leaveRows: approvedLeaveRows,
      holidays: holidayRows.map((row) => row.holiday_date),
    });
    const workHours = attendanceRows
      .map((row) => Number(row.work_hours))
      .filter((hours) => Number.isFinite(hours) && hours > 0);
    const averageHours = workHours.length
      ? Number((workHours.reduce((sum, hours) => sum + hours, 0) / workHours.length).toFixed(1))
      : 0;
    const attendanceStats = {
      days: attendanceMetrics.daysRecorded,
      daysRecorded: attendanceMetrics.daysRecorded,
      attended: attendanceMetrics.presentDays,
      eligibleWorkingDays: attendanceMetrics.eligibleWorkingDays,
      attendanceRate: attendanceMetrics.attendanceRate,
      late: attendanceMetrics.late,
      absent: attendanceMetrics.absent,
      avg_hours: averageHours,
    };
    const [leaves] = await pool.query(
      `SELECT * FROM hrm_leaves WHERE employee_id = ? ORDER BY created_at DESC LIMIT 8`,
      [id]
    );
    const [payroll] = await pool.query(
      `SELECT * FROM hrm_payroll WHERE employee_id = ? ORDER BY month DESC LIMIT 6`,
      [id]
    );
    const [leaveTotals] = await pool.query(
      `SELECT type, COALESCE(SUM(days), 0) AS days FROM hrm_leaves
       WHERE employee_id = ? AND status = 'approved' AND YEAR(start_date) = YEAR(CURDATE())
       GROUP BY type`,
      [id]
    );

    const canViewPay = req.permissions.includes('payroll.view_all') || req.user.employeeId === id;
    if (!canViewPay) {
      delete rows[0].salary;
    }

    res.json({
      employee: rows[0],
      attendance,
      attendanceStats,
      leaves,
      payroll: canViewPay ? payroll : [],
      leaveTotals,
    });
  })
);

router.post(
  '/',
  requirePermission('employees.manage'),
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const loginPassword = String(body.password || '');
    if (!loginPassword) {
      throw new ApiError(400, 'Login password is required.', { password: 'Password is required.' });
    }
    if (loginPassword.length < 8) {
      throw new ApiError(400, 'Login password must be at least 8 characters.');
    }
    const hash = await bcrypt.hash(loginPassword, 10);
    const loginRole = 'employee';
    const fullName = `${body.first_name} ${body.last_name}`.trim();
    const loginEmail = String(body.email).trim().toLowerCase();
    const conn = await pool.getConnection();
    let transactionStarted = false;
    let created;
    let employee;
    try {
      await conn.beginTransaction();
      transactionStarted = true;
      created = await insertEmployee(conn, body);
      const [rows] = await conn.query(`${SELECT} WHERE e.id = ?`, [created.id]);
      employee = rows[0];
      await conn.query(
        `INSERT INTO hrm_users (name, email, password_hash, role, employee_id, avatar_color, is_active)
         VALUES (?,?,?,?,?,?,1)`,
        [fullName, loginEmail, hash, loginRole, created.id, body.avatar_color || 'indigo']
      );
      await conn.commit();
      transactionStarted = false;
    } catch (err) {
      if (transactionStarted) await conn.rollback();
      if (err.code === 'ER_DUP_ENTRY') {
        throw new ApiError(409, 'An account with that email already exists.');
      }
      throw err;
    } finally {
      conn.release();
    }

    await audit(req, {
      action: 'user.create',
      entity: 'user',
      details: { name: fullName, email: loginEmail, role: loginRole, employeeId: created.id },
    });

    await audit(req, {
      action: 'employee.create',
      entity: 'employee',
      entityId: created.id,
      details: { name: `${body.first_name} ${body.last_name}`, email: body.email, code: created.employeeCode },
    });
    res.status(201).json({ employee, message: 'Employee added successfully.' });
  })
);

router.put(
  '/:id',
  requirePermission('employees.manage'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const body = req.body || {};
    const { values: employee, errors } = validateEmployeeInput(body, { partial: true });
    if (Object.keys(errors).length) {
      throw new ApiError(400, 'Please correct the highlighted fields.', errors);
    }

    const sets = [];
    const params = [];
    for (const f of FIELDS) {
      if (employee[f] === undefined) continue;
      sets.push(`${f} = ?`);
      let v = employee[f];
      if (v === '') v = null;
      if (f === 'salary') v = v == null ? null : Number(v);
      if (f === 'department_id') v = v == null ? null : Number(v) || null;
      params.push(v);
    }
    if (!sets.length) throw new ApiError(400, 'Nothing to update.');
    params.push(id);
    try {
      const [result] = await pool.query(
        `UPDATE hrm_employees SET ${sets.join(', ')} WHERE id = ?`,
        params
      );
      if (!result.affectedRows) throw new ApiError(404, 'Employee not found.');
    } catch (err) {
      const conflict = employeeDuplicateError(err);
      if (conflict) throw conflict;
      throw err;
    }
    const [rows] = await pool.query(`${SELECT} WHERE e.id = ?`, [id]);
    await audit(req, {
      action: 'employee.update',
      entity: 'employee',
      entityId: id,
      details: { fields: Object.keys(body) },
    });
    res.json({ employee: rows[0], message: 'Employee updated.' });
  })
);

router.delete(
  '/:id',
  requirePermission('employees.manage'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (req.user.employeeId === id) throw new ApiError(400, 'You cannot deactivate your own employee record.');

    const conn = await pool.getConnection();
    let inTransaction = false;
    let existing;
    try {
      await conn.beginTransaction();
      inTransaction = true;
      const [[employee]] = await conn.query(
        'SELECT first_name, last_name FROM hrm_employees WHERE id = ? FOR UPDATE',
        [id]
      );
      if (!employee) throw new ApiError(404, 'Employee not found.');

      const [[linkedAdmins]] = await conn.query(
        `SELECT COUNT(*) AS count FROM hrm_users
         WHERE employee_id = ? AND role = 'super_admin' AND is_active = 1`,
        [id]
      );
      if (Number(linkedAdmins.count)) {
        const [[activeAdmins]] = await conn.query(
          "SELECT COUNT(*) AS count FROM hrm_users WHERE role = 'super_admin' AND is_active = 1"
        );
        if (Number(activeAdmins.count) <= Number(linkedAdmins.count)) {
          throw new ApiError(400, 'You cannot deactivate the last active Super Admin account.');
        }
      }

      existing = employee;
      await conn.query("UPDATE hrm_employees SET status = 'inactive' WHERE id = ?", [id]);
      await conn.query('UPDATE hrm_users SET is_active = 0 WHERE employee_id = ?', [id]);
      await conn.commit();
      inTransaction = false;
    } catch (err) {
      if (inTransaction) await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    await audit(req, {
      action: 'employee.deactivate',
      entity: 'employee',
      entityId: id,
      details: existing ? { name: `${existing.first_name} ${existing.last_name}` } : null,
    });
    res.json({ message: 'Employee deactivated.' });
  })
);

export default router;
