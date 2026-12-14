import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { Router } from 'express';
import pool from '../db.js';
import { audit } from '../audit.js';
import { ApiError, asyncHandler } from '../utils.js';
import { authenticate, requireAnyPermission, requirePermission } from '../middleware/auth.js';
import { uploadDocumentMiddleware, validateDocumentContent, normalizedMime, safeOriginalName } from '../document-upload.js';
import { putDocument, getDocumentStream, deleteDocumentFile } from '../services/document-store.js';
import {
  HELPDESK_PRIORITIES,
  HELPDESK_REQUEST_TYPES,
  HELPDESK_STATUSES,
  HELPDESK_STATUS_KEYS,
  OPEN_STATUSES,
  assertTicketId,
  cleanText,
  createActivity,
  decorateTicket,
  monthKeys,
  monthLabel,
  nextTicketNumber,
  normalizePriority,
  normalizeRequestType,
  normalizeStatus,
  notifyAssignment,
  notifyMessage,
  notifyNewTicket,
  notifyStatusChange,
  priorityLabel,
  sqlDateTime,
  statusLabel,
  toCsv,
} from '../services/helpdesk.js';

const router = Router();
router.use(authenticate);

const VIEW_ALL = requirePermission('helpdesk.view_all');
const MANAGE = requirePermission('helpdesk.manage');
const ASSIGN = requirePermission('helpdesk.assign');
const INTERNAL = requirePermission('helpdesk.internal_notes');
const CATEGORIES = requirePermission('helpdesk.categories.manage');
const REPORTS = requirePermission('helpdesk.reports');
const SELF_OR_VIEW = requireAnyPermission('helpdesk.self', 'helpdesk.view_all');
const DASHBOARD = requireAnyPermission('helpdesk.dashboard', 'helpdesk.self', 'helpdesk.view_all');
const CATEGORY_READ = requireAnyPermission('helpdesk.self', 'helpdesk.view_all', 'helpdesk.categories.manage');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SUBJECT = 200;
const MAX_DESCRIPTION = 20000;
const MAX_MESSAGE = 10000;

/* ------------------------------------------------------------------ */
/*  Shared helpers                                                     */
/* ------------------------------------------------------------------ */
const TICKET_SELECT = `
  SELECT t.*, c.name AS category_name, c.is_sensitive AS category_sensitive,
    CONCAT(e.first_name, ' ', e.last_name) AS employee_name,
    e.first_name, e.last_name, e.employee_code, e.designation, e.avatar_color,
    e.department_id, d.name AS department_name,
    au.name AS assigned_name, au.email AS assigned_email, au.role AS assigned_role
  FROM helpdesk_tickets t
  JOIN hrm_employees e ON e.id = t.employee_id
  LEFT JOIN hrm_departments d ON d.id = e.department_id
  LEFT JOIN helpdesk_categories c ON c.id = t.category_id
  LEFT JOIN hrm_users au ON au.id = t.assigned_to
`;

const canViewAll = (req) => req.permissions.includes('helpdesk.view_all');
const canViewInternal = (req) => canViewAll(req) && req.permissions.includes('helpdesk.internal_notes');

function flag(value) {
  return ['1', 'true', 'on', 'yes'].includes(String(value ?? '').toLowerCase());
}

function parseDate(value, label) {
  if (value == null || value === '') return null;
  const s = String(value).slice(0, 10);
  if (!DATE_RE.test(s)) throw new ApiError(400, `Please enter a valid ${label}.`);
  return s;
}

async function loadTicket(id) {
  const numeric = assertTicketId(id);
  const [rows] = await pool.query(`${TICKET_SELECT} WHERE t.id = ? LIMIT 1`, [numeric]);
  return rows[0] ? decorateTicket(rows[0]) : null;
}

function assertView(req, ticket) {
  if (!ticket) throw new ApiError(404, 'Request not found.');
  if (req.permissions.includes('helpdesk.self') && Number(req.user.employeeId) === Number(ticket.employee_id)) return;
  if (!canViewAll(req) && !req.permissions.includes('helpdesk.manage')) {
    throw new ApiError(403, 'You can only view your own HR requests.');
  }
  // Sensitive categories (grievances) are limited to HR representatives who
  // can also read internal notes. Leadership visibility never implies access.
  if (Number(ticket.category_sensitive) && !canViewInternal(req) && !req.permissions.includes('helpdesk.manage')) {
    throw new ApiError(403, 'This request is restricted to the HR team.');
  }
}

function buildFilters(query = {}, { employeeId = null, excludeSensitive = false } = {}) {
  const clauses = [];
  const params = [];

  if (employeeId) {
    clauses.push('t.employee_id = ?');
    params.push(Number(employeeId));
  }

  if (excludeSensitive) {
    clauses.push('COALESCE(c.is_sensitive, 0) = 0');
  }

  const search = cleanText(query.search ?? query.q, 160);
  if (search) {
    const like = `%${search}%`;
    clauses.push('(t.ticket_number LIKE ? OR t.subject LIKE ? OR CONCAT(e.first_name, \' \', e.last_name) LIKE ? OR au.name LIKE ?)');
    params.push(like, like, like, like);
  }

  const categoryId = Number(query.categoryId ?? query.category_id);
  if (categoryId) {
    clauses.push('t.category_id = ?');
    params.push(categoryId);
  }

  const requestType = normalizeRequestType(query.requestType ?? query.request_type);
  if (requestType) {
    clauses.push('t.request_type = ?');
    params.push(requestType);
  }

  const priority = normalizePriority(query.priority);
  if (priority) {
    clauses.push('t.priority = ?');
    params.push(priority);
  }

  const status = normalizeStatus(query.status);
  if (status) {
    clauses.push('t.status = ?');
    params.push(status);
  }

  const assignedTo = String(query.assignedTo ?? query.assigned_to ?? '').trim();
  if (assignedTo === 'unassigned') {
    clauses.push('t.assigned_to IS NULL');
  } else if (assignedTo) {
    const numeric = Number(assignedTo);
    if (!Number.isInteger(numeric) || numeric <= 0) throw new ApiError(400, 'Invalid assignee filter.');
    clauses.push('t.assigned_to = ?');
    params.push(numeric);
  }

  const departmentId = Number(query.departmentId ?? query.department_id);
  if (departmentId) {
    clauses.push('e.department_id = ?');
    params.push(departmentId);
  }

  const dateFrom = parseDate(query.dateFrom ?? query.date_from, 'start date');
  if (dateFrom) {
    clauses.push('t.created_at >= ?');
    params.push(`${dateFrom} 00:00:00`);
  }
  const dateTo = parseDate(query.dateTo ?? query.date_to, 'end date');
  if (dateTo) {
    clauses.push('t.created_at < DATE_ADD(?, INTERVAL 1 DAY)');
    params.push(`${dateTo} 00:00:00`);
  }

  return {
    where: clauses.length ? clauses.join(' AND ') : '1 = 1',
    params,
  };
}

function pagination(query, total) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 15));
  return { page, limit, total, pages: Math.ceil(total / limit) || 1 };
}

const SORT_MAP = {
  ticket: 't.ticket_number',
  ticket_number: 't.ticket_number',
  employee: 'e.first_name',
  subject: 't.subject',
  category: 'c.name',
  request_type: 't.request_type',
  priority: "FIELD(t.priority,'urgent','high','normal','low')",
  status: "FIELD(t.status,'reopened','open','in_progress','waiting_for_employee','resolved','closed')",
  assigned: 'au.name',
  created: 't.created_at',
  created_at: 't.created_at',
  updated: 't.updated_at',
  updated_at: 't.updated_at',
};

function sortClause(query) {
  const field = SORT_MAP[String(query.sort || 'updated').toLowerCase()] || 't.updated_at';
  const dir = String(query.dir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  return `${field} ${dir}, t.id DESC`;
}

async function listTickets(query, options) {
  const { where, params } = buildFilters(query, options);
  const [[countRow]] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM helpdesk_tickets t
     JOIN hrm_employees e ON e.id = t.employee_id
     LEFT JOIN helpdesk_categories c ON c.id = t.category_id
     LEFT JOIN hrm_users au ON au.id = t.assigned_to
     WHERE ${where}`,
    params
  );
  const total = Number(countRow?.total) || 0;
  const info = pagination(query, total);
  const [rows] = await pool.query(
    `${TICKET_SELECT} WHERE ${where}
     ORDER BY ${sortClause(query)}
     LIMIT ? OFFSET ?`,
    [...params, info.limit, (info.page - 1) * info.limit]
  );
  return {
    data: rows.map(decorateTicket),
    pagination: info,
  };
}

async function ticketSummary(where, params) {
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS total,
       COALESCE(SUM(t.status = 'open'), 0) AS open_count,
       COALESCE(SUM(t.status = 'in_progress'), 0) AS in_progress_count,
       COALESCE(SUM(t.status = 'waiting_for_employee'), 0) AS waiting_count,
       COALESCE(SUM(t.status = 'resolved'), 0) AS resolved_count,
       COALESCE(SUM(t.status = 'closed'), 0) AS closed_count,
       COALESCE(SUM(t.status = 'reopened'), 0) AS reopened_count,
       COALESCE(SUM(t.status IN ('resolved','closed')), 0) AS completed_count,
       COALESCE(SUM(t.status IN ('open','in_progress','waiting_for_employee','reopened')), 0) AS unresolved_count,
       COALESCE(SUM(t.status IN ('open','in_progress','waiting_for_employee','reopened')
         AND t.created_at < DATE_SUB(NOW(), INTERVAL 3 DAY)), 0) AS overdue_count,
       AVG(CASE WHEN t.resolved_at IS NOT NULL THEN TIMESTAMPDIFF(HOUR, t.created_at, t.resolved_at) END) AS avg_resolution_hours
     FROM helpdesk_tickets t
     JOIN hrm_employees e ON e.id = t.employee_id
     LEFT JOIN helpdesk_categories c ON c.id = t.category_id
     LEFT JOIN hrm_users au ON au.id = t.assigned_to
     WHERE ${where}`,
    params
  );
  return {
    total: Number(row?.total) || 0,
    open: Number(row?.open_count) || 0,
    in_progress: Number(row?.in_progress_count) || 0,
    waiting_for_employee: Number(row?.waiting_count) || 0,
    resolved: Number(row?.resolved_count) || 0,
    closed: Number(row?.closed_count) || 0,
    reopened: Number(row?.reopened_count) || 0,
    completed: Number(row?.completed_count) || 0,
    unresolved: Number(row?.unresolved_count) || 0,
    overdue: Number(row?.overdue_count) || 0,
    avg_resolution_hours: row?.avg_resolution_hours != null ? Math.round(Number(row.avg_resolution_hours) * 10) / 10 : 0,
  };
}

async function groupCounts(selectSql, where, params, order = 'count DESC') {
  const [rows] = await pool.query(
    `${selectSql}
     FROM helpdesk_tickets t
     JOIN hrm_employees e ON e.id = t.employee_id
     LEFT JOIN hrm_departments d ON d.id = e.department_id
     LEFT JOIN helpdesk_categories c ON c.id = t.category_id
     LEFT JOIN hrm_users au ON au.id = t.assigned_to
     WHERE ${where}
     GROUP BY 1
     ORDER BY ${order}`,
    params
  );
  return rows.map((row) => ({ name: row.name || 'Unassigned', count: Number(row.count) || 0 }));
}

async function monthlyCounts(where, params) {
  const keys = monthKeys(6);
  const start = `${keys[0]}-01 00:00:00`;
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(t.created_at, '%Y-%m') AS month, COUNT(*) AS count
     FROM helpdesk_tickets t
     JOIN hrm_employees e ON e.id = t.employee_id
     LEFT JOIN helpdesk_categories c ON c.id = t.category_id
     LEFT JOIN hrm_users au ON au.id = t.assigned_to
     WHERE (${where}) AND t.created_at >= ?
     GROUP BY month
     ORDER BY month`,
    [...params, start]
  );
  const map = new Map(rows.map((row) => [String(row.month), Number(row.count) || 0]));
  return keys.map((key) => ({ month: key, label: monthLabel(key), count: map.get(key) || 0 }));
}

function scopedWhere(req) {
  if (canViewAll(req)) {
    if (!canViewInternal(req) && !req.permissions.includes('helpdesk.manage')) {
      return { where: 'COALESCE(c.is_sensitive, 0) = 0', params: [] };
    }
    return { where: '1 = 1', params: [] };
  }
  if (!req.user.employeeId) return null;
  return { where: 't.employee_id = ?', params: [Number(req.user.employeeId)] };
}

/* ------------------------------------------------------------------ */
/*  Meta & categories                                                  */
/* ------------------------------------------------------------------ */
router.get(
  '/meta',
  CATEGORY_READ,
  asyncHandler(async (req, res) => {
    const [categories] = await pool.query(
      'SELECT id, name, description, active, is_sensitive, sort_order FROM helpdesk_categories WHERE active = 1 ORDER BY sort_order, name'
    );
    let agents = [];
    if (req.permissions.includes('helpdesk.view_all') || req.permissions.includes('helpdesk.assign')) {
      [agents] = await pool.query(
        `SELECT DISTINCT u.id, u.name, u.email, u.role, u.avatar_color
         FROM hrm_users u
         WHERE u.is_active = 1
           AND (u.role = 'super_admin' OR EXISTS (
             SELECT 1 FROM hrm_role_permissions rp
             WHERE rp.role = u.role AND rp.permission IN ('helpdesk.manage','helpdesk.assign')
           ))
         ORDER BY u.name`
      );
    }
    res.json({
      categories,
      agents,
      requestTypes: HELPDESK_REQUEST_TYPES,
      priorities: HELPDESK_PRIORITIES,
      statuses: HELPDESK_STATUSES,
      can: {
        self: req.permissions.includes('helpdesk.self'),
        viewAll: canViewAll(req),
        manage: req.permissions.includes('helpdesk.manage'),
        assign: req.permissions.includes('helpdesk.assign'),
        internalNotes: canViewInternal(req),
        categories: req.permissions.includes('helpdesk.categories.manage'),
        reports: req.permissions.includes('helpdesk.reports'),
      },
    });
  })
);

router.get(
  '/categories',
  CATEGORY_READ,
  asyncHandler(async (req, res) => {
    const withCounts =
      req.permissions.includes('helpdesk.view_all') || req.permissions.includes('helpdesk.categories.manage');
    const includeInactive = withCounts && flag(req.query.all);
    if (!withCounts) {
      const [rows] = await pool.query(
        'SELECT id, name, description, active, is_sensitive, sort_order FROM helpdesk_categories WHERE active = 1 ORDER BY sort_order, name'
      );
      return res.json({ data: rows });
    }
    const [rows] = await pool.query(
      `SELECT c.id, c.name, c.description, c.active, c.is_sensitive, c.sort_order, c.created_at, c.updated_at,
         COUNT(t.id) AS ticket_count,
         COALESCE(SUM(t.status IN ('open','in_progress','waiting_for_employee','reopened')), 0) AS open_count
       FROM helpdesk_categories c
       LEFT JOIN helpdesk_tickets t ON t.category_id = c.id
       ${includeInactive ? '' : 'WHERE c.active = 1'}
       GROUP BY c.id
       ORDER BY c.sort_order, c.name`
    );
    res.json({
      data: rows.map((row) => ({ ...row, ticket_count: Number(row.ticket_count) || 0, open_count: Number(row.open_count) || 0 })),
    });
  })
);

async function validateCategoryPayload(body, { existing = null } = {}) {
  const name = cleanText(body.name, 100);
  if (name.length < 2) throw new ApiError(400, 'Category name must be at least 2 characters.');
  const description = cleanText(body.description, 500) || null;
  const active = body.active == null ? (existing ? Number(existing.active) : 1) : flag(body.active) ? 1 : 0;
  const sensitive = body.isSensitive == null && body.is_sensitive == null
    ? (existing ? Number(existing.is_sensitive) : 0)
    : flag(body.isSensitive ?? body.is_sensitive) ? 1 : 0;
  const sortOrder = Number(body.sortOrder ?? body.sort_order);
  return {
    name,
    description,
    active,
    sensitive,
    sortOrder: Number.isFinite(sortOrder) ? sortOrder : existing?.sort_order || 0,
  };
}

router.post(
  '/categories',
  CATEGORIES,
  asyncHandler(async (req, res) => {
    const payload = await validateCategoryPayload(req.body);
    const [[duplicate]] = await pool.query(
      'SELECT id FROM helpdesk_categories WHERE LOWER(name) = LOWER(?) LIMIT 1',
      [payload.name]
    );
    if (duplicate) throw new ApiError(409, 'A category with that name already exists.');
    const [result] = await pool.query(
      'INSERT INTO helpdesk_categories (name, description, active, is_sensitive, sort_order) VALUES (?,?,?,?,?)',
      [payload.name, payload.description, payload.active, payload.sensitive, payload.sortOrder]
    );
    await audit(req, {
      action: 'helpdesk.category.create',
      entity: 'helpdesk_category',
      entityId: result.insertId,
      details: { name: payload.name },
    });
    const [[created]] = await pool.query('SELECT * FROM helpdesk_categories WHERE id = ?', [result.insertId]);
    res.status(201).json({ message: 'Category created.', category: created });
  })
);

router.patch(
  '/categories/:id',
  CATEGORIES,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ApiError(400, 'Invalid category ID.');
    const [[existing]] = await pool.query('SELECT * FROM helpdesk_categories WHERE id = ? LIMIT 1', [id]);
    if (!existing) throw new ApiError(404, 'Category not found.');
    const payload = await validateCategoryPayload(req.body, { existing });
    const [[duplicate]] = await pool.query(
      'SELECT id FROM helpdesk_categories WHERE LOWER(name) = LOWER(?) AND id <> ? LIMIT 1',
      [payload.name, id]
    );
    if (duplicate) throw new ApiError(409, 'A category with that name already exists.');

    await pool.query(
      'UPDATE helpdesk_categories SET name = ?, description = ?, active = ?, is_sensitive = ?, sort_order = ? WHERE id = ?',
      [payload.name, payload.description, payload.active, payload.sensitive, payload.sortOrder, id]
    );
    await audit(req, {
      action: 'helpdesk.category.update',
      entity: 'helpdesk_category',
      entityId: id,
      details: { name: payload.name, active: payload.active },
    });
    const [[updated]] = await pool.query('SELECT * FROM helpdesk_categories WHERE id = ?', [id]);
    res.json({ message: 'Category updated.', category: updated });
  })
);

router.patch(
  '/categories/:id/active',
  CATEGORIES,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ApiError(400, 'Invalid category ID.');
    const [[existing]] = await pool.query('SELECT * FROM helpdesk_categories WHERE id = ? LIMIT 1', [id]);
    if (!existing) throw new ApiError(404, 'Category not found.');
    const active = req.body.active == null ? (Number(existing.active) ? 0 : 1) : flag(req.body.active) ? 1 : 0;
    await pool.query('UPDATE helpdesk_categories SET active = ? WHERE id = ?', [active, id]);
    await audit(req, {
      action: 'helpdesk.category.toggle',
      entity: 'helpdesk_category',
      entityId: id,
      details: { name: existing.name, active },
    });
    res.json({ message: active ? 'Category activated.' : 'Category deactivated. Historical requests are unchanged.', active });
  })
);

router.get(
  '/agents',
  requireAnyPermission('helpdesk.view_all', 'helpdesk.assign'),
  asyncHandler(async (req, res) => {
    const [rows] = await pool.query(
      `SELECT DISTINCT u.id, u.name, u.email, u.role, u.avatar_color
       FROM hrm_users u
       WHERE u.is_active = 1
         AND (u.role = 'super_admin' OR EXISTS (
           SELECT 1 FROM hrm_role_permissions rp
           WHERE rp.role = u.role AND rp.permission IN ('helpdesk.manage','helpdesk.assign')
         ))
       ORDER BY u.name`
    );
    res.json({ data: rows });
  })
);

/* ------------------------------------------------------------------ */
/*  Dashboard                                                          */
/* ------------------------------------------------------------------ */
router.get(
  '/dashboard',
  DASHBOARD,
  asyncHandler(async (req, res) => {
    const scope = scopedWhere(req);
    if (!scope) {
      return res.json({
        scope: 'mine',
        summary: {
          total: 0, open: 0, in_progress: 0, waiting_for_employee: 0, resolved: 0, closed: 0,
          reopened: 0, completed: 0, unresolved: 0, overdue: 0, avg_resolution_hours: 0,
        },
        byCategory: [], byPriority: [], byStatus: [], recent: [], pending: [], overdue: [],
        monthly: [], needsProfile: true,
      });
    }

    const [summary, byCategory, byPriority, byStatus, recent, pending, overdue, monthly] = await Promise.all([
      ticketSummary(scope.where, scope.params),
      groupCounts('SELECT COALESCE(c.name, \'Uncategorised\') AS name, COUNT(*) AS count', scope.where, scope.params),
      groupCounts('SELECT t.priority AS name, COUNT(*) AS count', scope.where, scope.params, "FIELD(t.priority,'urgent','high','normal','low')"),
      groupCounts('SELECT t.status AS name, COUNT(*) AS count', scope.where, scope.params, "FIELD(t.status,'reopened','open','in_progress','waiting_for_employee','resolved','closed')"),
      pool.query(
        `${TICKET_SELECT} WHERE ${scope.where} ORDER BY t.updated_at DESC, t.id DESC LIMIT 6`,
        scope.params
      ).then(([rows]) => rows.map(decorateTicket)),
      pool.query(
        `${TICKET_SELECT} WHERE (${scope.where}) AND t.status IN ('open','in_progress','reopened')
           AND (t.assigned_to IS NULL OR t.status = 'open')
         ORDER BY FIELD(t.priority,'urgent','high','normal','low'), t.created_at ASC LIMIT 6`,
        scope.params
      ).then(([rows]) => rows.map(decorateTicket)),
      pool.query(
        `${TICKET_SELECT} WHERE (${scope.where}) AND t.status IN ('open','in_progress','waiting_for_employee','reopened')
           AND t.created_at < DATE_SUB(NOW(), INTERVAL 3 DAY)
         ORDER BY t.created_at ASC LIMIT 6`,
        scope.params
      ).then(([rows]) => rows.map(decorateTicket)),
      monthlyCounts(scope.where, scope.params),
    ]);

    res.json({
      scope: canViewAll(req) ? 'all' : 'mine',
      summary,
      byCategory,
      byPriority: byPriority.map((row) => ({ ...row, name: priorityLabel(row.name) })),
      byStatus: byStatus.map((row) => ({ ...row, name: statusLabel(row.name) })),
      recent,
      pending,
      overdue,
      monthly,
    });
  })
);

/* ------------------------------------------------------------------ */
/*  Reports                                                            */
/* ------------------------------------------------------------------ */
async function buildReport(req) {
  const excludeSensitive = !canViewInternal(req) && !req.permissions.includes('helpdesk.manage');
  const { where, params } = buildFilters(req.query, { excludeSensitive });
  const [summary, byCategory, byStatus, byPriority, byDepartment, byEmployee, byAssignee, agingRows, monthly, rows] =
    await Promise.all([
      ticketSummary(where, params),
      groupCounts('SELECT COALESCE(c.name, \'Uncategorised\') AS name, COUNT(*) AS count', where, params),
      groupCounts('SELECT t.status AS name, COUNT(*) AS count', where, params, "FIELD(t.status,'reopened','open','in_progress','waiting_for_employee','resolved','closed')"),
      groupCounts('SELECT t.priority AS name, COUNT(*) AS count', where, params, "FIELD(t.priority,'urgent','high','normal','low')"),
      groupCounts('SELECT COALESCE(d.name, \'No department\') AS name, COUNT(*) AS count', where, params),
      groupCounts('SELECT CONCAT(e.first_name, \' \', e.last_name) AS name, COUNT(*) AS count', where, params),
      groupCounts('SELECT COALESCE(au.name, \'Unassigned\') AS name, COUNT(*) AS count', where, params),
      pool.query(
        `SELECT
           COALESCE(SUM(t.status IN ('open','in_progress','waiting_for_employee','reopened')
             AND DATEDIFF(NOW(), t.created_at) <= 2), 0) AS fresh,
           COALESCE(SUM(t.status IN ('open','in_progress','waiting_for_employee','reopened')
             AND DATEDIFF(NOW(), t.created_at) BETWEEN 3 AND 7), 0) AS week,
           COALESCE(SUM(t.status IN ('open','in_progress','waiting_for_employee','reopened')
             AND DATEDIFF(NOW(), t.created_at) BETWEEN 8 AND 14), 0) AS fortnight,
           COALESCE(SUM(t.status IN ('open','in_progress','waiting_for_employee','reopened')
             AND DATEDIFF(NOW(), t.created_at) > 14), 0) AS stale
         FROM helpdesk_tickets t
         JOIN hrm_employees e ON e.id = t.employee_id
         LEFT JOIN helpdesk_categories c ON c.id = t.category_id
         LEFT JOIN hrm_users au ON au.id = t.assigned_to
         WHERE ${where}`,
        params
      ).then(([result]) => result[0] || {}),
      monthlyCounts(where, params),
      pool.query(
        `${TICKET_SELECT} WHERE ${where} ORDER BY t.created_at DESC LIMIT 5000`,
        params
      ).then(([list]) => list.map(decorateTicket)),
    ]);

  return {
    summary,
    byCategory,
    byStatus: byStatus.map((row) => ({ ...row, name: statusLabel(row.name) })),
    byPriority: byPriority.map((row) => ({ ...row, name: priorityLabel(row.name) })),
    byDepartment,
    byEmployee,
    byAssignee,
    aging: [
      { name: '0–2 days', count: Number(agingRows.fresh) || 0 },
      { name: '3–7 days', count: Number(agingRows.week) || 0 },
      { name: '8–14 days', count: Number(agingRows.fortnight) || 0 },
      { name: '15+ days', count: Number(agingRows.stale) || 0 },
    ],
    monthly,
    tickets: rows,
    filters: {
      dateFrom: req.query.dateFrom || req.query.date_from || null,
      dateTo: req.query.dateTo || req.query.date_to || null,
      categoryId: req.query.categoryId || req.query.category_id || null,
      status: req.query.status || null,
      priority: req.query.priority || null,
      departmentId: req.query.departmentId || req.query.department_id || null,
      assignedTo: req.query.assignedTo || req.query.assigned_to || null,
    },
  };
}

router.get(
  '/reports',
  REPORTS,
  asyncHandler(async (req, res) => {
    res.json(await buildReport(req));
  })
);

router.get(
  '/reports/export',
  REPORTS,
  asyncHandler(async (req, res) => {
    const report = await buildReport(req);
    const csv = toCsv(
      ['Ticket', 'Employee', 'Department', 'Subject', 'Category', 'Type', 'Priority', 'Status', 'Assigned to', 'Created', 'Resolved', 'Closed'],
      report.tickets.map((ticket) => [
        ticket.ticket_number,
        ticket.employee_name,
        ticket.department_name || '',
        ticket.subject,
        ticket.category_name,
        ticket.request_type_label,
        ticket.priority_label,
        ticket.status_label,
        ticket.assigned_name || 'Unassigned',
        ticket.created_at,
        ticket.resolved_at || '',
        ticket.closed_at || '',
      ])
    );
    await audit(req, { action: 'helpdesk.reports.export', entity: 'helpdesk_ticket', details: { rows: report.tickets.length } });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="kodewar-helpdesk-report.csv"');
    res.send(csv);
  })
);

/* ------------------------------------------------------------------ */
/*  Ticket lists                                                       */
/* ------------------------------------------------------------------ */
router.get(
  '/tickets',
  VIEW_ALL,
  asyncHandler(async (req, res) => {
    const options = {
      excludeSensitive: !canViewInternal(req) && !req.permissions.includes('helpdesk.manage'),
    };
    const [result, scope] = await Promise.all([
      listTickets(req.query, options),
      Promise.resolve(buildFilters(req.query, options)),
    ]);
    const summary = await ticketSummary(scope.where, scope.params);
    res.json({ ...result, summary, scope: 'all' });
  })
);

router.get(
  '/my-tickets',
  SELF_OR_VIEW,
  asyncHandler(async (req, res) => {
    if (!req.user.employeeId) {
      return res.json({
        data: [],
        pagination: { page: 1, limit: 15, total: 0, pages: 1 },
        summary: {
          total: 0, open: 0, in_progress: 0, waiting_for_employee: 0, resolved: 0, closed: 0,
          reopened: 0, completed: 0, unresolved: 0, overdue: 0, avg_resolution_hours: 0,
        },
        needsProfile: true,
      });
    }
    const employeeId = Number(req.user.employeeId);
    const [result, scope] = await Promise.all([
      listTickets(req.query, { employeeId }),
      Promise.resolve(buildFilters(req.query, { employeeId })),
    ]);
    const summary = await ticketSummary(scope.where, scope.params);
    res.json({ ...result, summary, scope: 'mine' });
  })
);

/* ------------------------------------------------------------------ */
/*  Create ticket                                                      */
/* ------------------------------------------------------------------ */
async function storeAttachment(file) {
  if (!file) return null;
  const ext = validateDocumentContent(file);
  const now = new Date();
  const key = `helpdesk/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}${ext}`;
  const stored = await putDocument(file.buffer, { key, mimeType: normalizedMime(file) });
  return {
    provider: stored.provider,
    key: stored.key,
    fileId: stored.fileId,
    name: safeOriginalName(file.originalname),
    size: file.size,
    mime: normalizedMime(file),
  };
}

function validateTicketPayload(req) {
  const body = req.body || {};
  const subject = cleanText(body.subject ?? body.title, MAX_SUBJECT);
  const description = cleanText(body.description, MAX_DESCRIPTION);
  const categoryId = Number(body.categoryId ?? body.category_id);
  const requestType = normalizeRequestType(body.requestType ?? body.request_type ?? 'request');
  const priority = normalizePriority(body.priority ?? 'normal');

  if (subject.length < 4) throw new ApiError(400, 'Give your request a clear title (at least 4 characters).');
  if (!Number.isInteger(categoryId) || categoryId <= 0) throw new ApiError(400, 'Choose a request category.');
  if (!requestType) throw new ApiError(400, 'Choose a valid request type.');
  if (description.length < 10) throw new ApiError(400, 'Describe your request in at least 10 characters.');
  if (!priority) throw new ApiError(400, 'Choose a valid priority.');
  if (priority === 'urgent' && !req.permissions.includes('helpdesk.manage')) {
    throw new ApiError(403, 'Urgent priority requires HR authorisation. Please choose Low, Normal or High.');
  }

  let employeeId = req.user.employeeId;
  if (body.employeeId) {
    if (!canViewAll(req)) throw new ApiError(403, 'You cannot raise a request for another employee.');
    employeeId = Number(body.employeeId);
    if (!Number.isInteger(employeeId) || employeeId <= 0) throw new ApiError(400, 'Choose a valid employee.');
  }
  if (!employeeId) throw new ApiError(400, 'Your account is not linked to an employee record.');

  return { subject, description, categoryId, requestType, priority, employeeId: Number(employeeId) };
}

router.post(
  '/tickets',
  SELF_OR_VIEW,
  uploadDocumentMiddleware,
  asyncHandler(async (req, res) => {
    const payload = validateTicketPayload(req);
    const [[category]] = await pool.query(
      'SELECT id, name, active FROM helpdesk_categories WHERE id = ? LIMIT 1',
      [payload.categoryId]
    );
    if (!category) throw new ApiError(400, 'The selected category no longer exists.');
    if (!Number(category.active)) throw new ApiError(400, 'The selected category is inactive. Choose another category.');

    const [[employee]] = await pool.query(
      'SELECT id, first_name, last_name, status FROM hrm_employees WHERE id = ? LIMIT 1',
      [payload.employeeId]
    );
    if (!employee) throw new ApiError(400, 'The selected employee no longer exists.');

    // Guard against accidental double submissions from a double click or refresh.
    const [[duplicate]] = await pool.query(
      `SELECT id, ticket_number FROM helpdesk_tickets
       WHERE employee_id = ? AND subject = ? AND status IN ('open','in_progress','waiting_for_employee','reopened')
         AND created_at >= DATE_SUB(NOW(), INTERVAL 2 MINUTE)
       LIMIT 1`,
      [payload.employeeId, payload.subject]
    );
    if (duplicate) {
      throw new ApiError(409, `A similar request was just submitted (${duplicate.ticket_number}). Please wait before trying again.`);
    }

    const attachment = await storeAttachment(req.file);
    let ticketId = null;
    let ticketNumber = null;

    const conn = await pool.getConnection();
    try {
      let lastError = null;
      for (let attempt = 0; attempt < 5 && !ticketId; attempt += 1) {
        try {
          await conn.beginTransaction();
          ticketNumber = await nextTicketNumber(conn);
          const [result] = await conn.query(
            `INSERT INTO helpdesk_tickets
               (ticket_number, employee_id, subject, category_id, request_type, description,
                priority, status, created_by, updated_by)
             VALUES (?,?,?,?,?,?,?,?,?,?)`,
            [
              ticketNumber,
              payload.employeeId,
              payload.subject,
              payload.categoryId,
              payload.requestType,
              payload.description,
              payload.priority,
              'open',
              req.user.id,
              req.user.id,
            ]
          );
          ticketId = result.insertId;
          await conn.query(
            `INSERT INTO helpdesk_activity
               (ticket_id, performed_by, activity_type, new_value, description)
             VALUES (?,?,?,?,?)`,
            [ticketId, req.user.id, 'created', ticketNumber, `Request created by ${req.user.name}.`]
          );
          if (attachment) {
            await conn.query(
              `INSERT INTO helpdesk_attachments
                 (ticket_id, message_id, uploaded_by, file_name, storage_provider, storage_key, storage_file_id, file_type, file_size)
               VALUES (?,?,?,?,?,?,?,?,?)`,
              [ticketId, null, req.user.id, attachment.name, attachment.provider, attachment.key, attachment.fileId, attachment.mime, attachment.size]
            );
          }
          await conn.commit();
        } catch (err) {
          await conn.rollback();
          ticketId = null;
          lastError = err;
          if (err.code !== 'ER_DUP_ENTRY') throw err;
        }
      }
      if (!ticketId) throw lastError || new ApiError(500, 'Could not allocate a ticket number.');
    } catch (err) {
      if (attachment) {
        await deleteDocumentFile({ provider: attachment.provider, key: attachment.key, fileId: attachment.fileId });
      }
      throw err;
    } finally {
      conn.release();
    }

    const ticket = await loadTicket(ticketId);
    await notifyNewTicket(ticket, { actorUserId: req.user.id });
    await audit(req, {
      action: 'helpdesk.ticket.create',
      entity: 'helpdesk_ticket',
      entityId: ticketId,
      details: { ticket: ticket.ticket_number, priority: ticket.priority, category: category.name },
    });

    res.status(201).json({
      message: `Request ${ticket.ticket_number} submitted. The HR team has been notified.`,
      ticket,
    });
  })
);

/* ------------------------------------------------------------------ */
/*  Messages                                                           */
/* ------------------------------------------------------------------ */
async function postMessage(req, res, { forceInternal = false, forcePublic = false } = {}) {
  const ticket = await loadTicket(req.params.id);
  assertView(req, ticket);

  const isOwner = Number(req.user.employeeId) === Number(ticket.employee_id);
  const isInternal = forceInternal || (!forcePublic && flag(req.body.isInternal ?? req.body.is_internal));
  if (isInternal) {
    if (!canViewInternal(req) || !req.permissions.includes('helpdesk.manage')) {
      throw new ApiError(403, 'Only authorised HR users can add internal notes.');
    }
    if (!canViewAll(req)) throw new ApiError(403, 'You do not have permission to add internal notes.');
  } else if (!isOwner && !req.permissions.includes('helpdesk.manage')) {
    throw new ApiError(403, 'You do not have permission to reply to this request.');
  }

  if (isOwner && !isInternal && ['resolved', 'closed'].includes(ticket.status)) {
    throw new ApiError(400, 'This request is resolved. Reopen it before adding another reply.');
  }
  if (ticket.status === 'closed' && !isInternal && !isOwner && !req.permissions.includes('helpdesk.manage')) {
    throw new ApiError(400, 'This request is closed.');
  }

  const text = cleanText(req.body.message, MAX_MESSAGE);
  if (!text && !req.file) throw new ApiError(400, 'Write a message or attach a file.');

  const attachment = await storeAttachment(req.file);
  let messageId = null;
  const now = sqlDateTime();

  try {
    const [insert] = await pool.query(
      `INSERT INTO helpdesk_messages (ticket_id, sender_id, sender_employee_id, message, is_internal, created_at)
       VALUES (?,?,?,?,?,?)`,
      [ticket.id, req.user.id, req.user.employeeId || null, text || 'Attachment', isInternal ? 1 : 0, now]
    );
    messageId = insert.insertId;

    if (attachment) {
      await pool.query(
        `INSERT INTO helpdesk_attachments
           (ticket_id, message_id, uploaded_by, file_name, storage_provider, storage_key, storage_file_id, file_type, file_size)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [ticket.id, messageId, req.user.id, attachment.name, attachment.provider, attachment.key, attachment.fileId, attachment.mime, attachment.size]
      );
    }
  } catch (err) {
    if (attachment) {
      await deleteDocumentFile({ provider: attachment.provider, key: attachment.key, fileId: attachment.fileId });
    }
    throw err;
  }

  let nextStatus = ticket.status;
  if (!isInternal) {
    if (isOwner && ticket.status === 'waiting_for_employee') nextStatus = 'in_progress';
    if (!isOwner && ['open', 'reopened'].includes(ticket.status)) nextStatus = 'in_progress';
  }
  if (nextStatus !== ticket.status) {
    await pool.query(
      'UPDATE helpdesk_tickets SET status = ?, last_message_at = ?, updated_by = ? WHERE id = ?',
      [nextStatus, now, req.user.id, ticket.id]
    );
    await createActivity(ticket.id, req.user.id, 'status_changed', {
      oldValue: ticket.status,
      newValue: nextStatus,
      description: `Status changed from ${statusLabel(ticket.status)} to ${statusLabel(nextStatus)} after a reply.`,
    });
  } else {
    await pool.query(
      'UPDATE helpdesk_tickets SET last_message_at = ?, updated_by = ? WHERE id = ?',
      [now, req.user.id, ticket.id]
    );
  }

  await createActivity(ticket.id, req.user.id, isInternal ? 'internal_note_added' : 'public_reply', {
    description: isInternal ? 'Internal note added.' : 'Reply added to the conversation.',
  });

  if (!isInternal) {
    const refreshed = await loadTicket(ticket.id);
    await notifyMessage(
      refreshed,
      { sender_employee_id: req.user.employeeId },
      { isInternal, actorUserId: req.user.id, messageId }
    );
    if (nextStatus !== ticket.status) await notifyStatusChange(refreshed, nextStatus, req.user.id);
  }

  const updated = await loadTicket(ticket.id);
  res.status(201).json({
    message: isInternal ? 'Internal note added.' : 'Reply sent.',
    message_id: messageId,
    ticket: updated,
  });
}

router.post(
  '/tickets/:id/messages',
  SELF_OR_VIEW,
  uploadDocumentMiddleware,
  asyncHandler((req, res) => postMessage(req, res))
);

router.post(
  '/tickets/:id/reply',
  MANAGE,
  uploadDocumentMiddleware,
  asyncHandler((req, res) => postMessage(req, res, { forcePublic: true }))
);

router.post(
  '/tickets/:id/internal-notes',
  INTERNAL,
  uploadDocumentMiddleware,
  asyncHandler((req, res) => postMessage(req, res, { forceInternal: true }))
);

/* ------------------------------------------------------------------ */
/*  Assignment / status / priority                                     */
/* ------------------------------------------------------------------ */
router.patch(
  '/tickets/:id/assign',
  ASSIGN,
  asyncHandler(async (req, res) => {
    const ticket = await loadTicket(req.params.id);
    if (!ticket) throw new ApiError(404, 'Request not found.');
    const raw = req.body.assignedTo ?? req.body.assigned_to;
    const assignedTo = raw == null || raw === '' || Number(raw) === 0 ? null : Number(raw);
    if (assignedTo != null && (!Number.isInteger(assignedTo) || assignedTo <= 0)) {
      throw new ApiError(400, 'Choose a valid HR representative.');
    }

    let agent = null;
    if (assignedTo) {
      [[agent]] = await pool.query(
        `SELECT DISTINCT u.id, u.name
         FROM hrm_users u
         WHERE u.id = ? AND u.is_active = 1
           AND (u.role = 'super_admin' OR EXISTS (
             SELECT 1 FROM hrm_role_permissions rp
             WHERE rp.role = u.role AND rp.permission IN ('helpdesk.manage','helpdesk.assign')
           ))
         LIMIT 1`,
        [assignedTo]
      );
      if (!agent) throw new ApiError(400, 'That user is not an authorised helpdesk representative.');
    }

    const now = sqlDateTime();
    await pool.query(
      'UPDATE helpdesk_tickets SET assigned_to = ?, assigned_at = ?, updated_by = ? WHERE id = ?',
      [assignedTo, assignedTo ? now : null, req.user.id, ticket.id]
    );
    const [assignment] = await pool.query(
      `INSERT INTO helpdesk_assignments (ticket_id, assigned_to, assigned_by, assigned_at, note)
       VALUES (?,?,?,?,?)`,
      [ticket.id, assignedTo, req.user.id, now, cleanText(req.body.note, 255) || null]
    );
    await createActivity(ticket.id, req.user.id, assignedTo ? 'assigned' : 'unassigned', {
      oldValue: ticket.assigned_name || null,
      newValue: agent?.name || null,
      description: assignedTo
        ? `Assigned to ${agent.name} by ${req.user.name}.`
        : `Unassigned by ${req.user.name}.`,
    });

    const updated = await loadTicket(ticket.id);
    if (assignedTo) await notifyAssignment(updated, assignment.insertId, agent.name, req.user.id);
    await audit(req, {
      action: 'helpdesk.ticket.assign',
      entity: 'helpdesk_ticket',
      entityId: ticket.id,
      details: { ticket: ticket.ticket_number, assignedTo: agent?.name || null },
    });
    res.json({ message: assignedTo ? `Assigned to ${agent.name}.` : 'Request unassigned.', ticket: updated });
  })
);

const STATUS_TRANSITIONS = {
  open: ['in_progress', 'waiting_for_employee', 'resolved', 'closed'],
  in_progress: ['waiting_for_employee', 'resolved', 'closed'],
  waiting_for_employee: ['in_progress', 'resolved', 'closed'],
  reopened: ['in_progress', 'waiting_for_employee', 'resolved', 'closed'],
  resolved: ['in_progress', 'closed', 'reopened'],
  closed: ['reopened'],
};

router.patch(
  '/tickets/:id/status',
  MANAGE,
  asyncHandler(async (req, res) => {
    const ticket = await loadTicket(req.params.id);
    if (!ticket) throw new ApiError(404, 'Request not found.');
    const status = normalizeStatus(req.body.status);
    if (!status) throw new ApiError(400, 'Choose a valid status.');
    if (status === ticket.status) return res.json({ message: 'Status is already up to date.', ticket });
    if (!(STATUS_TRANSITIONS[ticket.status] || []).includes(status)) {
      throw new ApiError(400, `A ${statusLabel(ticket.status)} request cannot move directly to ${statusLabel(status)}.`);
    }

    const now = sqlDateTime();
    const fields = ['status = ?', 'updated_by = ?'];
    const params = [status, req.user.id];
    if (status === 'resolved') {
      fields.push('resolved_at = ?', 'closed_at = NULL');
      params.push(now);
    } else if (status === 'closed') {
      fields.push('closed_at = ?', 'resolved_at = COALESCE(resolved_at, ?)');
      params.push(now, now);
    } else if (status === 'reopened') {
      fields.push('reopened_at = ?', 'resolved_at = NULL', 'closed_at = NULL');
      params.push(now);
    } else if (['open', 'in_progress', 'waiting_for_employee'].includes(status)) {
      fields.push('resolved_at = NULL', 'closed_at = NULL');
    }
    params.push(ticket.id);

    await pool.query(`UPDATE helpdesk_tickets SET ${fields.join(', ')} WHERE id = ?`, params);
    await createActivity(ticket.id, req.user.id, 'status_changed', {
      oldValue: ticket.status,
      newValue: status,
      description: `Status changed from ${statusLabel(ticket.status)} to ${statusLabel(status)} by ${req.user.name}.`,
    });
    const updated = await loadTicket(ticket.id);
    await notifyStatusChange(updated, status, req.user.id);
    await audit(req, {
      action: 'helpdesk.ticket.status',
      entity: 'helpdesk_ticket',
      entityId: ticket.id,
      details: { ticket: ticket.ticket_number, from: ticket.status, to: status },
    });
    res.json({ message: `Status updated to ${statusLabel(status)}.`, ticket: updated });
  })
);

router.patch(
  '/tickets/:id/priority',
  MANAGE,
  asyncHandler(async (req, res) => {
    const ticket = await loadTicket(req.params.id);
    if (!ticket) throw new ApiError(404, 'Request not found.');
    const priority = normalizePriority(req.body.priority);
    if (!priority) throw new ApiError(400, 'Choose a valid priority.');
    if (priority === ticket.priority) return res.json({ message: 'Priority is already up to date.', ticket });

    await pool.query(
      'UPDATE helpdesk_tickets SET priority = ?, updated_by = ? WHERE id = ?',
      [priority, req.user.id, ticket.id]
    );
    await createActivity(ticket.id, req.user.id, 'priority_changed', {
      oldValue: ticket.priority,
      newValue: priority,
      description: `Priority changed from ${priorityLabel(ticket.priority)} to ${priorityLabel(priority)} by ${req.user.name}.`,
    });
    const updated = await loadTicket(ticket.id);
    await notifyEmployeeUserSafe(updated, {
      title: `Priority updated · ${updated.ticket_number}`,
      message: `The priority of “${updated.subject}” is now ${priorityLabel(priority)}.`,
      dedupe: `hd-priority-${updated.id}-${priority}-${Date.now()}`,
    });
    await audit(req, {
      action: 'helpdesk.ticket.priority',
      entity: 'helpdesk_ticket',
      entityId: ticket.id,
      details: { ticket: ticket.ticket_number, from: ticket.priority, to: priority },
    });
    res.json({ message: `Priority updated to ${priorityLabel(priority)}.`, ticket: updated });
  })
);

async function notifyEmployeeUserSafe(ticket, payload) {
  const [rows] = await pool.query(
    'SELECT id FROM hrm_users WHERE employee_id = ? AND is_active = 1 LIMIT 1',
    [ticket.employee_id]
  );
  if (!rows[0]?.id) return;
  await pool.query(
    `INSERT INTO hrm_notifications
       (recipient_user_id, category, visibility_permission, title, message, related_path, dedupe_key)
     VALUES (?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
    [
      rows[0].id,
      'helpdesk',
      'helpdesk.self',
      payload.title.slice(0, 180),
      payload.message.slice(0, 1000),
      '/helpdesk/my',
      payload.dedupe.slice(0, 191),
    ]
  );
}

router.patch(
  '/tickets/:id',
  MANAGE,
  asyncHandler(async (req, res) => {
    const ticket = await loadTicket(req.params.id);
    if (!ticket) throw new ApiError(404, 'Request not found.');
    const body = req.body || {};
    const subject = body.subject == null ? ticket.subject : cleanText(body.subject, MAX_SUBJECT);
    const description = body.description == null ? ticket.description : cleanText(body.description, MAX_DESCRIPTION);
    const requestType = body.requestType == null && body.request_type == null
      ? ticket.request_type
      : normalizeRequestType(body.requestType ?? body.request_type);
    const categoryId = body.categoryId == null && body.category_id == null
      ? ticket.category_id
      : Number(body.categoryId ?? body.category_id);

    if (subject.length < 4) throw new ApiError(400, 'Subject must be at least 4 characters.');
    if (description.length < 10) throw new ApiError(400, 'Description must be at least 10 characters.');
    if (!requestType) throw new ApiError(400, 'Choose a valid request type.');
    if (!Number.isInteger(Number(categoryId)) || Number(categoryId) <= 0) throw new ApiError(400, 'Choose a request category.');
    const [[category]] = await pool.query('SELECT id FROM helpdesk_categories WHERE id = ? LIMIT 1', [categoryId]);
    if (!category) throw new ApiError(400, 'The selected category no longer exists.');

    await pool.query(
      'UPDATE helpdesk_tickets SET subject = ?, description = ?, request_type = ?, category_id = ?, updated_by = ? WHERE id = ?',
      [subject, description, requestType, categoryId, req.user.id, ticket.id]
    );
    await createActivity(ticket.id, req.user.id, 'updated', { description: `Request details updated by ${req.user.name}.` });
    const updated = await loadTicket(ticket.id);
    await audit(req, { action: 'helpdesk.ticket.update', entity: 'helpdesk_ticket', entityId: ticket.id });
    res.json({ message: 'Request updated.', ticket: updated });
  })
);

/* ------------------------------------------------------------------ */
/*  Reopen (employee)                                                  */
/* ------------------------------------------------------------------ */
router.post(
  '/tickets/:id/reopen',
  requireAnyPermission('helpdesk.self', 'helpdesk.manage'),
  asyncHandler(async (req, res) => {
    const ticket = await loadTicket(req.params.id);
    if (!ticket) throw new ApiError(404, 'Request not found.');
    const isOwner = Number(req.user.employeeId) === Number(ticket.employee_id);
    if (!isOwner && !req.permissions.includes('helpdesk.manage')) {
      throw new ApiError(403, 'You can only reopen your own request.');
    }
    if (!['resolved', 'closed'].includes(ticket.status)) {
      throw new ApiError(400, 'Only resolved or closed requests can be reopened.');
    }
    const reason = cleanText(req.body.reason, 2000);
    if (isOwner && reason.length < 5) {
      throw new ApiError(400, 'Tell us why you need to reopen this request.');
    }
    if (isOwner && ticket.status === 'closed' && ticket.closed_at) {
      const closedAt = new Date(String(ticket.closed_at).replace(' ', 'T')).getTime();
      if (Number.isFinite(closedAt) && Date.now() - closedAt > 14 * 24 * 60 * 60 * 1000) {
        throw new ApiError(400, 'Closed requests can only be reopened within 14 days. Please raise a new request.');
      }
    }

    const now = sqlDateTime();
    await pool.query(
      `UPDATE helpdesk_tickets
       SET status = 'reopened', reopened_at = ?, resolved_at = NULL, closed_at = NULL, updated_by = ?
       WHERE id = ?`,
      [now, req.user.id, ticket.id]
    );
    if (reason) {
      await pool.query(
        `INSERT INTO helpdesk_messages (ticket_id, sender_id, sender_employee_id, message, is_internal, created_at)
         VALUES (?,?,?,?,0,?)`,
        [ticket.id, req.user.id, req.user.employeeId || null, reason, now]
      );
      await pool.query('UPDATE helpdesk_tickets SET last_message_at = ? WHERE id = ?', [now, ticket.id]);
    }
    await createActivity(ticket.id, req.user.id, 'reopened', {
      oldValue: ticket.status,
      newValue: 'reopened',
      description: reason ? `Reopened: ${reason}` : `Request reopened by ${req.user.name}.`,
    });
    const updated = await loadTicket(ticket.id);
    await notifyStatusChange(updated, 'reopened', req.user.id);
    await audit(req, {
      action: 'helpdesk.ticket.reopen',
      entity: 'helpdesk_ticket',
      entityId: ticket.id,
      details: { ticket: ticket.ticket_number, previous: ticket.status },
    });
    res.json({ message: 'Request reopened. The HR team has been notified.', ticket: updated });
  })
);

/* ------------------------------------------------------------------ */
/*  Ticket detail & attachments                                        */
/* ------------------------------------------------------------------ */
router.get(
  '/tickets/:id',
  SELF_OR_VIEW,
  asyncHandler(async (req, res) => {
    const ticket = await loadTicket(req.params.id);
    assertView(req, ticket);
    const internal = canViewInternal(req);

    const messageWhere = internal ? '' : 'AND m.is_internal = 0';
    const [messages] = await pool.query(
      `SELECT m.*, u.name AS sender_name, u.role AS sender_role, u.avatar_color AS sender_avatar,
         CONCAT(e.first_name, ' ', e.last_name) AS sender_employee_name
       FROM helpdesk_messages m
       LEFT JOIN hrm_users u ON u.id = m.sender_id
       LEFT JOIN hrm_employees e ON e.id = m.sender_employee_id
       WHERE m.ticket_id = ? ${messageWhere}
       ORDER BY m.created_at ASC, m.id ASC`,
      [ticket.id]
    );

    const attachmentWhere = internal
      ? ''
      : 'AND (a.message_id IS NULL OR m.is_internal = 0)';
    const [attachments] = await pool.query(
      `SELECT a.*, u.name AS uploaded_by_name
       FROM helpdesk_attachments a
       LEFT JOIN helpdesk_messages m ON m.id = a.message_id
       LEFT JOIN hrm_users u ON u.id = a.uploaded_by
       WHERE a.ticket_id = ? ${attachmentWhere}
       ORDER BY a.created_at ASC, a.id ASC`,
      [ticket.id]
    );

    const publicActivity = ['created', 'assigned', 'unassigned', 'priority_changed', 'status_changed', 'public_reply', 'resolved', 'closed', 'reopened', 'updated'];
    let activityWhere = '';
    let activityParams = [ticket.id];
    if (!internal) {
      // Internal notes never leak to employees or to read-only leadership roles.
      activityWhere = "AND activity_type <> 'internal_note_added'";
      if (!canViewAll(req)) {
        activityWhere += ` AND activity_type IN (${publicActivity.map(() => '?').join(',')})`;
        activityParams = [ticket.id, ...publicActivity];
      }
    }
    const [activity] = await pool.query(
      `SELECT a.*, u.name AS performed_by_name
       FROM helpdesk_activity a
       LEFT JOIN hrm_users u ON u.id = a.performed_by
       WHERE a.ticket_id = ? ${activityWhere}
       ORDER BY a.created_at ASC, a.id ASC`,
      activityParams
    );

    let assignments = [];
    if (canViewAll(req)) {
      [assignments] = await pool.query(
        `SELECT ha.*, au.name AS assigned_name, ab.name AS assigned_by_name
         FROM helpdesk_assignments ha
         LEFT JOIN hrm_users au ON au.id = ha.assigned_to
         LEFT JOIN hrm_users ab ON ab.id = ha.assigned_by
         WHERE ha.ticket_id = ?
         ORDER BY ha.assigned_at DESC, ha.id DESC`,
        [ticket.id]
      );
    }

    res.json({
      ticket,
      messages,
      attachments,
      activity,
      assignments,
      can: {
        manage: req.permissions.includes('helpdesk.manage'),
        assign: req.permissions.includes('helpdesk.assign'),
        internalNotes: internal,
        reopen:
          (Number(req.user.employeeId) === Number(ticket.employee_id) || req.permissions.includes('helpdesk.manage')) &&
          ['resolved', 'closed'].includes(ticket.status),
        reply:
          Number(req.user.employeeId) === Number(ticket.employee_id) || req.permissions.includes('helpdesk.manage'),
      },
    });
  })
);

router.get(
  '/tickets/:id/attachments/:attachmentId/download',
  SELF_OR_VIEW,
  asyncHandler(async (req, res) => {
    const ticket = await loadTicket(req.params.id);
    assertView(req, ticket);
    const attachmentId = Number(req.params.attachmentId);
    if (!Number.isInteger(attachmentId) || attachmentId <= 0) throw new ApiError(400, 'Invalid attachment ID.');
    const [[attachment]] = await pool.query(
      `SELECT a.*, m.is_internal
       FROM helpdesk_attachments a
       LEFT JOIN helpdesk_messages m ON m.id = a.message_id
       WHERE a.id = ? AND a.ticket_id = ?
       LIMIT 1`,
      [attachmentId, ticket.id]
    );
    if (!attachment) throw new ApiError(404, 'Attachment not found.');
    if (Number(attachment.is_internal) && !canViewInternal(req)) {
      throw new ApiError(403, 'You do not have permission to download this attachment.');
    }

    const stored = await getDocumentStream({
      provider: attachment.storage_provider,
      key: attachment.storage_key,
      fileId: attachment.storage_file_id,
    });
    await audit(req, {
      action: 'helpdesk.attachment.download',
      entity: 'helpdesk_attachment',
      entityId: attachment.id,
      details: { ticket: ticket.ticket_number, name: attachment.file_name },
    });
    const safeName = String(attachment.file_name || 'attachment').replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', attachment.file_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(safeName)}"`);
    if (stored.type === 'file') return res.sendFile(stored.path);
    return Readable.fromWeb(stored.response.body).pipe(res);
  })
);

export default router;
