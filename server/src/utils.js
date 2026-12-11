export const pad = (n) => String(n).padStart(2, '0');

export const isoDate = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const isoTime = (d = new Date()) =>
  `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

export const organizationDateTime = (
  d = new Date(),
  timeZone = process.env.APP_TIME_ZONE || 'Asia/Kolkata'
) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const values = Object.fromEntries(
    parts.filter(({ type }) => type !== 'literal').map(({ type, value }) => [type, value])
  );
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}:${values.second}`,
  };
};

export const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

const TEMPORARY_DATABASE_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'ER_CON_COUNT_ERROR',
  'ER_SERVER_SHUTDOWN',
  'ER_CONNECTION_TIMEOUT',
  'CR_CONNECTION_ERROR',
  'CR_SERVER_LOST',
]);

export const isTemporaryDatabaseError = (err) =>
  Boolean(
    (err?.code && TEMPORARY_DATABASE_ERROR_CODES.has(err.code)) ||
      err?.message === 'Queue limit reached.'
  );

export const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);

export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export class ApiError extends Error {
  constructor(status, message, errors = null) {
    super(message);
    this.status = status;
    if (errors) this.errors = errors;
  }
}

export const isManager = (user) =>
  ['super_admin', 'ceo', 'administration', 'hr'].includes(user?.role);

export const initials = (first = '', last = '') =>
  `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
