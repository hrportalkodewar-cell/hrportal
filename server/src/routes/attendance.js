import { Router } from 'express';
import pool from '../db.js';
import { asyncHandler, ApiError, isoDate, organizationDateTime, pad } from '../utils.js';
import { authenticate, requireAnyPermission, requirePermission } from '../middleware/auth.js';
import { audit } from '../audit.js';
import { isAfterAttendanceCutoff } from '../attendance-metrics.js';

const router = Router();
router.use(authenticate);


const OFFICE_LOCATION = {
  latitude: 17.726296128062693,
  longitude: 83.31712589554627,
  radius: 200,
  maxAccuracy: 100,
};

function validateOfficeLocation(body) {
  const latitude = Number(body?.latitude);
  const longitude = Number(body?.longitude);
  const accuracy = Number(body?.accuracy);

  if (
    body?.latitude == null ||
    body?.latitude === '' ||
    body?.longitude == null ||
    body?.longitude === '' ||
    body?.accuracy == null ||
    body?.accuracy === '' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(accuracy) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180 ||
    accuracy <= 0
  ) {
    console.error('Invalid attendance location payload:', body);

    throw new ApiError(
      400,
      'Unable to verify your location. Please enable location access.'
    );
  }

  // Keep the rest of your existing accuracy and distance validation here.

  if (accuracy > OFFICE_LOCATION.maxAccuracy) {
    throw new ApiError(
      403,
      'Your location accuracy is insufficient. Please try again with a better GPS signal.'
    );
  }

  const radians = (degrees) => (degrees * Math.PI) / 180;
  const earthRadius = 6371000;

  const lat1 = radians(OFFICE_LOCATION.latitude);
  const lat2 = radians(latitude);
  const deltaLat = radians(latitude - OFFICE_LOCATION.latitude);
  const deltaLon = radians(longitude - OFFICE_LOCATION.longitude);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(deltaLon / 2) ** 2;

  const distance =
    earthRadius * 2 *
    Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  if (distance + accuracy > OFFICE_LOCATION.radius) {
    throw new ApiError(
      403,
      `You are approximately ${Math.round(distance)} metres from the office. You must be within 200 metres to mark attendance.`
    );
  }

  return Math.round(distance);
}


const ATTENDANCE_STATUSES = ['present', 'late', 'remote', 'half-day', 'absent'];

const isValidDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime()) && isoDate(date) === value;
};

const isValidTime = (value) => /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value || '');

const hoursBetween = (start, end) => {
  if (!start || !end) return 0;
  const [sh, sm] = String(start).split(':').map(Number);
  const [eh, em] = String(end).split(':').map(Number);
  let mins = eh * 60 + em - (sh * 60 + sm);
  if (mins < 0) mins += 24 * 60;
  if (mins > 360) mins -= 60; // lunch break
  return Number((mins / 60).toFixed(1));
};

const SELECT = `
  SELECT a.*, e.first_name, e.last_name, e.employee_code, e.designation, e.avatar_color,
         d.name AS department_name, d.color AS department_color
  FROM hrm_attendance a
  JOIN hrm_employees e ON e.id = a.employee_id
  LEFT JOIN hrm_departments d ON d.id = e.department_id
`;

router.get(
  '/me/today',
  requireAnyPermission('attendance.self', 'attendance.manage'),
  asyncHandler(async (req, res) => {
    if (!req.user.employeeId) return res.json({ record: null, date: organizationDateTime().date });
    const { date, time } = organizationDateTime();
    const [rows] = await pool.query(
      `${SELECT} WHERE a.employee_id = ? AND a.date = ?`,
      [req.user.employeeId, date]
    );
    res.json({ record: rows[0] || null, date, now: time });
  })
);

router.get(
  '/me/timesheet',
  requireAnyPermission('attendance.self', 'attendance.manage'),
  asyncHandler(async (req, res) => {
    const { date } = organizationDateTime();
    if (!req.user.employeeId) throw new ApiError(400, 'No employee profile is linked to this account.');
    const [rows] = await pool.query(
      'SELECT work_date, content, updated_at FROM hrm_timesheets WHERE employee_id = ? AND work_date = ?',
      [req.user.employeeId, date]
    );
    res.json({ date, timesheet: rows[0] || null });
  })
);

router.get(
  '/me/timesheets',
  requireAnyPermission('attendance.self', 'attendance.manage'),
  asyncHandler(async (req, res) => {
    if (!req.user.employeeId) throw new ApiError(400, 'No employee profile is linked to this account.');
    const [rows] = await pool.query(
      'SELECT work_date, content, created_at, updated_at FROM hrm_timesheets WHERE employee_id = ? ORDER BY work_date DESC',
      [req.user.employeeId]
    );
    res.json({ timesheets: rows });
  })
);

router.post(
  '/me/timesheet',
  requireAnyPermission('attendance.self', 'attendance.manage'),
  asyncHandler(async (req, res) => {
    const employeeId = req.user.employeeId;
    if (!employeeId) throw new ApiError(400, 'No employee profile is linked to this account.');

    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content) throw new ApiError(400, 'Describe the work you completed today before saving.');
    if (content.length > 5000) throw new ApiError(400, 'The timesheet entry must be 5,000 characters or fewer.');

    const { date } = organizationDateTime();
    const [[attendance]] = await pool.query(
      'SELECT check_out FROM hrm_attendance WHERE employee_id = ? AND date = ?',
      [employeeId, date]
    );
    if (attendance?.check_out) throw new ApiError(409, 'Your timesheet cannot be changed after you check out.');

    await pool.query(
      `INSERT INTO hrm_timesheets (employee_id, work_date, content)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE content = VALUES(content), updated_at = CURRENT_TIMESTAMP`,
      [employeeId, date, content]
    );
    const [[timesheet]] = await pool.query(
      'SELECT work_date, content, updated_at FROM hrm_timesheets WHERE employee_id = ? AND work_date = ?',
      [employeeId, date]
    );
    res.json({ date, timesheet, message: 'Timesheet saved.' });
  })
);

router.get(
  '/',
  requireAnyPermission('attendance.view_all', 'attendance.self'),
  asyncHandler(async (req, res) => {
    const { date = '', month = '', status = '', employeeId = '', departmentId = '' } = req.query;
    const where = [];
    const params = [];
    const canViewAll = req.permissions.includes('attendance.view_all');

    if (!canViewAll) {
      where.push('a.employee_id = ?');
      params.push(req.user.employeeId || 0);
    } else if (employeeId) {
      where.push('a.employee_id = ?');
      params.push(Number(employeeId));
    }
    if (departmentId) {
      where.push('e.department_id = ?');
      params.push(Number(departmentId));
    }
    if (status) {
      where.push('a.status = ?');
      params.push(status);
    }

    let rangeLabel;
    let rangeFirst;
    let rangeLast;
    if (date) {
      where.push('a.date = ?');
      params.push(date);
      rangeLabel = date;
      rangeFirst = date;
      rangeLast = date;
    } else {
      const m = month || organizationDateTime().date.slice(0, 7);
      const [y, mo] = m.split('-').map(Number);
      const first = `${y}-${pad(mo)}-01`;
      const last = isoDate(new Date(y, mo, 0));
      where.push('a.date BETWEEN ? AND ?');
      params.push(first, last);
      rangeLabel = m;
      rangeFirst = first;
      rangeLast = last;
    }

    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    let [rows] = await pool.query(`${SELECT} ${clause} ORDER BY a.date DESC, e.first_name ASC`, params);
    let employeeStartDate = null;
    if (!canViewAll && req.user.employeeId) {
      const [[employee]] = await pool.query(
        'SELECT join_date FROM hrm_employees WHERE id = ?',
        [req.user.employeeId]
      );
      employeeStartDate = employee?.join_date || null;
    }

    let holidayRows = [];
    try {
      [holidayRows] = await pool.query(
        'SELECT holiday_date FROM hrm_public_holidays WHERE holiday_date BETWEEN ? AND ?',
        [rangeFirst, rangeLast]
      );
    } catch (err) {
      if (!['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(err.code)) throw err;
    }
    const holidays = holidayRows.map((row) => String(row.holiday_date).slice(0, 10));
    const { date: organizationDate, time: organizationTime } = organizationDateTime();
    const weekday = date && isValidDate(date)
      ? new Date(`${date}T00:00:00.000Z`).getUTCDay()
      : -1;
    const countUnmarkedAsAbsent = canViewAll
      && (!status || status === 'absent')
      && isValidDate(date)
      && date <= organizationDate
      && (date < organizationDate || isAfterAttendanceCutoff(organizationTime))
      && weekday !== 0
      && weekday !== 6
      && !holidays.includes(date);

    if (countUnmarkedAsAbsent) {
      const departmentClause = departmentId ? 'AND e.department_id = ?' : '';
      const absentParams = [date, date, date];
      if (departmentId) absentParams.push(Number(departmentId));
      absentParams.push(date, date, date);
      const [unmarkedEmployees] = await pool.query(
        `SELECT CONCAT('absent-', e.id, '-', ?) AS id, e.id AS employee_id, ? AS date,
                NULL AS check_in, NULL AS check_out, 'absent' AS status, 0 AS work_hours,
                NULL AS notes, e.first_name, e.last_name, e.employee_code, e.designation,
                e.avatar_color, d.name AS department_name, d.color AS department_color
         FROM hrm_employees e
         LEFT JOIN hrm_departments d ON d.id = e.department_id
         WHERE e.status IN ('active','probation') AND e.join_date <= ?
           ${departmentClause}
           AND NOT EXISTS (
             SELECT 1 FROM hrm_attendance a WHERE a.employee_id = e.id AND a.date = ?
           )
           AND NOT EXISTS (
             SELECT 1 FROM hrm_leaves l
             WHERE l.employee_id = e.id AND l.status = 'approved'
               AND l.start_date <= ? AND l.end_date >= ?
           )
         ORDER BY e.first_name ASC, e.last_name ASC`,
        absentParams
      );
      rows = [...rows, ...unmarkedEmployees];
    }

    if (canViewAll && !date && (!status || status === 'absent')) {
      const lastAbsenceDate = rangeLast < organizationDate ? rangeLast : organizationDate;
      const absentDates = [];
      if (isValidDate(rangeFirst) && isValidDate(lastAbsenceDate) && rangeFirst <= lastAbsenceDate) {
        const current = new Date(`${rangeFirst}T00:00:00.000Z`);
        const end = new Date(`${lastAbsenceDate}T00:00:00.000Z`);
        while (current <= end) {
          const currentDate = current.toISOString().slice(0, 10);
          const currentWeekday = current.getUTCDay();
          const isPastOrAfterCutoff = currentDate < organizationDate
            || isAfterAttendanceCutoff(organizationTime);
          if (
            currentWeekday !== 0
            && currentWeekday !== 6
            && isPastOrAfterCutoff
            && !holidays.includes(currentDate)
          ) {
            absentDates.push(currentDate);
          }
          current.setUTCDate(current.getUTCDate() + 1);
        }
      }

      if (absentDates.length) {
        const dateSelects = absentDates.map(() => 'SELECT ? AS date').join(' UNION ALL ');
        const departmentClause = departmentId ? 'AND e.department_id = ?' : '';
        const absentParams = [...absentDates];
        if (departmentId) absentParams.push(Number(departmentId));
        const [unmarkedEmployees] = await pool.query(
          `SELECT CONCAT('absent-', e.id, '-', absent_dates.date) AS id, e.id AS employee_id,
                  absent_dates.date AS date, NULL AS check_in, NULL AS check_out,
                  'absent' AS status, 0 AS work_hours, NULL AS notes, e.first_name, e.last_name,
                  e.employee_code, e.designation, e.avatar_color,
                  d.name AS department_name, d.color AS department_color
           FROM (${dateSelects}) absent_dates
           JOIN hrm_employees e ON e.status IN ('active','probation') AND e.join_date <= absent_dates.date
           LEFT JOIN hrm_departments d ON d.id = e.department_id
           LEFT JOIN hrm_attendance a ON a.employee_id = e.id AND a.date = absent_dates.date
           WHERE a.employee_id IS NULL ${departmentClause}
             AND NOT EXISTS (
               SELECT 1 FROM hrm_leaves l
               WHERE l.employee_id = e.id AND l.status = 'approved'
                 AND l.start_date <= absent_dates.date AND l.end_date >= absent_dates.date
             )
           ORDER BY absent_dates.date DESC, e.first_name ASC`,
          absentParams
        );
        rows = [...rows, ...unmarkedEmployees].sort((left, right) => {
          const dateOrder = String(right.date).slice(0, 10).localeCompare(String(left.date).slice(0, 10));
          return dateOrder || String(left.first_name || '').localeCompare(String(right.first_name || ''));
        });
      }
    }

    const summary = rows.reduce(
      (acc, r) => {
        acc[r.status] = (acc[r.status] || 0) + 1;
        acc.total += 1;
        return acc;
      },
      { total: 0, present: 0, late: 0, remote: 0, absent: 0, 'half-day': 0 }
    );

    let approvedLeaves = [];
    if (!canViewAll && req.user.employeeId) {
      const [leaveRows] = await pool.query(
        `SELECT start_date, end_date FROM hrm_leaves
         WHERE employee_id = ? AND status = 'approved'
           AND start_date <= ? AND end_date >= ?`,
        [req.user.employeeId, rangeLast, rangeFirst]
      );
      approvedLeaves = leaveRows.map((leave) => ({
        startDate: String(leave.start_date).slice(0, 10),
        endDate: String(leave.end_date).slice(0, 10),
      }));
    }
    res.json({ data: rows, summary, range: rangeLabel, employeeStartDate, holidays, approvedLeaves });
  })
);

router.post(
  '/check-in',
  requireAnyPermission('attendance.self', 'attendance.manage'),
  asyncHandler(async (req, res) => {
    const requestedId = Number(req.body?.employeeId || req.user.employeeId);
    if (requestedId && requestedId !== req.user.employeeId && !req.permissions.includes('attendance.manage'))
      throw new ApiError(403, 'You can only clock in for yourself.');
    const employeeId = requestedId;

    
    
    if (!employeeId) throw new ApiError(400, 'No employee profile is linked to this account.');
    const officeDistance = validateOfficeLocation(req.body);
    const organization = organizationDateTime();
    const date = organization.date;
    const [existing] = await pool.query(
      'SELECT id FROM hrm_attendance WHERE employee_id = ? AND date = ?',
      [employeeId, date]
    );
    if (existing.length) throw new ApiError(409, 'You have already checked in today.');

    const checkIn = organization.time.length === 5 ? `${organization.time}:00` : organization.time;
    const late = isAfterAttendanceCutoff(organization.time);
    const status = late ? 'late' : 'present';
    await pool.query(
      `INSERT INTO hrm_attendance (employee_id, date, check_in, status, work_hours)
       VALUES (?,?,?,?,0)`,
      [employeeId, date, checkIn, status]
    );
    const [rows] = await pool.query(`${SELECT} WHERE a.employee_id = ? AND a.date = ?`, [employeeId, date]);
    // res.status(201).json({ record: rows[0], message: late ? 'Checked in — marked as late.' : 'Checked in. Have a great day!' });
    res.status(201).json({
  record: rows[0],
  distanceFromOffice: officeDistance,
  message: late ? 'Checked in — marked as late.' : 'Checked in. Have a great day!'
});
  })
);

router.post(
  '/check-out',
  requireAnyPermission('attendance.self', 'attendance.manage'),
  asyncHandler(async (req, res) => {
    const requestedId = Number(req.body?.employeeId || req.user.employeeId);
    if (requestedId && requestedId !== req.user.employeeId && !req.permissions.includes('attendance.manage'))
      throw new ApiError(403, 'You can only clock out for yourself.');
    const employeeId = requestedId;

   

    if (!employeeId) throw new ApiError(400, 'No employee profile is linked to this account.');
     const officeDistance = validateOfficeLocation(req.body);
    const organization = organizationDateTime();
    const date = organization.date;
    const [rows] = await pool.query(
      'SELECT * FROM hrm_attendance WHERE employee_id = ? AND date = ?',
      [employeeId, date]
    );
    if (!rows[0] || !rows[0].check_in) throw new ApiError(400, 'You need to check in first.');
    if (rows[0].check_out) throw new ApiError(409, 'You have already checked out today.');

    const [[timesheet]] = await pool.query(
      'SELECT id FROM hrm_timesheets WHERE employee_id = ? AND work_date = ? AND CHAR_LENGTH(TRIM(content)) > 0',
      [employeeId, date]
    );
    if (!timesheet) throw new ApiError(400, 'Please complete and save today’s timesheet before checking out.');

    const checkOut = organization.time.length === 5 ? `${organization.time}:00` : organization.time;
    const workHours = hoursBetween(rows[0].check_in, checkOut);
    const [result] = await pool.query(
      `UPDATE hrm_attendance SET check_out = ?, work_hours = ?
       WHERE id = ? AND check_in IS NOT NULL AND check_out IS NULL
         AND EXISTS (
           SELECT 1 FROM hrm_timesheets
           WHERE employee_id = ? AND work_date = ? AND CHAR_LENGTH(TRIM(content)) > 0
         )`,
      [
        checkOut,
        workHours,
        rows[0].id,
        employeeId,
        date,
      ]
    );
    if (!result.affectedRows) {
      const [[savedTimesheet]] = await pool.query(
        'SELECT id FROM hrm_timesheets WHERE employee_id = ? AND work_date = ? AND CHAR_LENGTH(TRIM(content)) > 0',
        [employeeId, date]
      );
      if (!savedTimesheet) throw new ApiError(400, 'Please complete and save today’s timesheet before checking out.');
      throw new ApiError(409, 'You have already checked out today.');
    }
    const [updated] = await pool.query(`${SELECT} WHERE a.id = ?`, [rows[0].id]);
    // res.json({ record: updated[0], message: `Checked out. ${workHours}h logged today.` });
    res.json({
  record: updated[0],
  distanceFromOffice: officeDistance,
  message: `Checked out. ${workHours}h logged today.`
});
  })
);

router.post(
  '/mark',
  requirePermission('attendance.manage'),
  asyncHandler(async (req, res) => {
    const { employee_id, date, status, check_in, check_out, notes } = req.body || {};
    if (!employee_id || !date || !status) throw new ApiError(400, 'Employee, date and status are required.');
    if (!Number.isInteger(Number(employee_id)) || Number(employee_id) <= 0)
      throw new ApiError(400, 'Choose a valid employee.');
    if (!isValidDate(date))
      throw new ApiError(400, 'Choose a valid attendance date.');
    if (!ATTENDANCE_STATUSES.includes(status))
      throw new ApiError(400, 'Choose a valid attendance status.');
    if (check_in && !isValidTime(check_in))
      throw new ApiError(400, 'Choose a valid check-in time.');
    if (check_out && !isValidTime(check_out))
      throw new ApiError(400, 'Choose a valid check-out time.');
    if (check_in && check_out) {
      const [sh, sm] = check_in.split(':').map(Number);
      const [eh, em] = check_out.split(':').map(Number);
      if (eh * 60 + em < sh * 60 + sm)
        throw new ApiError(400, 'Check-out time cannot be earlier than check-in time.');
    }
    const [[employee]] = await pool.query(
      'SELECT id FROM hrm_employees WHERE id = ?',
      [employee_id]
    );
    if (!employee) throw new ApiError(404, 'Employee not found.');
    const hours = check_in && check_out ? hoursBetween(check_in, check_out) : 0;
    await pool.query(
      `INSERT INTO hrm_attendance (employee_id, date, check_in, check_out, status, work_hours, notes)
       VALUES (?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE check_in = VALUES(check_in), check_out = VALUES(check_out),
         status = VALUES(status), work_hours = VALUES(work_hours), notes = VALUES(notes)`,
      [employee_id, date, check_in || null, check_out || null, status, hours, notes || null]
    );
    await audit(req, {
      action: 'attendance.mark',
      entity: 'attendance',
      entityId: `${employee_id}:${date}`,
      details: { employee_id, date, status, check_in: check_in || null, check_out: check_out || null },
    });
    res.json({ message: 'Attendance saved.' });
  })
);

export default router;
