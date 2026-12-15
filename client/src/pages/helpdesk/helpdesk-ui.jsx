import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Download,
  Eye,
  FileText,
  Flag,
  Headphones,
  Lock,
  MessageSquare,
  Paperclip,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  UploadCloud,
  UserCheck,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  Badge,
  Button,
  Card,
  EmployeePicker,
  Field,
  Input,
  LoadingBlock,
  Modal,
  Select,
  Tabs,
  Textarea,
  TONE,
} from '../../components/ui';

export const STATUS_META = {
  open: { label: 'Open', status: 'pending' },
  in_progress: { label: 'In Progress', tone: 'indigo' },
  waiting_for_employee: { label: 'Waiting for Employee', status: 'pending' },
  resolved: { label: 'Resolved', status: 'approved' },
  closed: { label: 'Closed', status: 'inactive' },
  reopened: { label: 'Reopened', status: 'rejected' },
};

export const PRIORITY_META = {
  low: { label: 'Low', tone: 'slate' },
  normal: { label: 'Normal', tone: 'sky' },
  high: { label: 'High', tone: 'amber' },
  urgent: { label: 'Urgent', tone: 'rose' },
};
const PRIORITY_COLORS = { low: '#94a3b8', normal: '#60a5fa', high: '#f59e0b', urgent: '#ef4444' };
export const priorityColor = (name) => PRIORITY_COLORS[String(name).toLowerCase()] || '#64748b';

export const TYPE_META = {
  question: { label: 'Question', icon: MessageSquare },
  request: { label: 'Request', icon: FileText },
  issue: { label: 'Issue', icon: AlertTriangle },
  complaint: { label: 'Complaint', icon: ShieldCheck },
  assistance: { label: 'Assistance', icon: Headphones },
};

export const statusMeta = (key) => STATUS_META[key] || STATUS_META.open;
export const priorityMeta = (key) => PRIORITY_META[key] || PRIORITY_META.normal;
export const typeMeta = (key) => TYPE_META[key] || TYPE_META.request;

export function StatusPill({ status, label }) {
  const meta = statusMeta(status);
  return (
    <Badge status={meta.status} tone={meta.tone} dot>
      {label || meta.label}
    </Badge>
  );
}

export function PriorityPill({ priority, label }) {
  const meta = priorityMeta(priority);
  return (
    <span className={clsx('badge', TONE[meta.tone]?.soft || TONE.slate.soft)}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {label || meta.label}
    </span>
  );
}

export function TypePill({ requestType, label }) {
  const meta = typeMeta(requestType);
  const Icon = meta.icon;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600">
      <Icon size={11} /> {label || meta.label}
    </span>
  );
}

const HELP_DESK_TIME_ZONE = 'Asia/Kolkata';

function parseHelpdeskDateTime(value) {
  const normalized = String(value || '').trim().replace(' ', 'T');
  if (!normalized) return new Date(Number.NaN);
  const hasTimeZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
  return new Date(hasTimeZone ? normalized : `${normalized}Z`);
}

export const fmtDateTime = (value) => {
  if (!value) return '—';
  const date = parseHelpdeskDateTime(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: HELP_DESK_TIME_ZONE,
  });
};

export const fmtShortDate = (value) => {
  if (!value) return '—';
  const date = parseHelpdeskDateTime(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: HELP_DESK_TIME_ZONE,
  });
};

export const formatBytes = (bytes) => {
  const n = Number(bytes) || 0;
  if (!n) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
};

export const formatHours = (hours) => {
  const value = Number(hours) || 0;
  if (!value) return '—';
  if (value < 24) return `${value.toFixed(1)}h`;
  return `${(value / 24).toFixed(1)}d`;
};

export const isOverdue = (ticket) =>
  ['open', 'in_progress', 'waiting_for_employee', 'reopened'].includes(ticket?.status) &&
  ticket?.created_at &&
  Date.now() - parseHelpdeskDateTime(ticket.created_at).getTime() > 3 * 24 * 60 * 60 * 1000;

const METRIC_TONES = {
  indigo: 'bg-indigo-50 text-indigo-600',
  sky: 'bg-sky-50 text-sky-600',
  violet: 'bg-violet-50 text-violet-600',
  amber: 'bg-amber-50 text-amber-600',
  emerald: 'bg-emerald-50 text-emerald-600',
  rose: 'bg-rose-50 text-rose-600',
  slate: 'bg-slate-100 text-slate-600',
};

export function HelpdeskPageHeader({ title, description, children }) {
  return (
    <div className="flex flex-col gap-4 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-600">
          <Headphones size={13} strokeWidth={2.2} />
          Employee Helpdesk
        </p>
        <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-3xl text-sm leading-6 text-slate-500">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function HelpdeskMetricStrip({ items, columns = 4, loading = false }) {
  const columnClass = columns === 6 ? 'grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6' : 'grid-cols-2 sm:grid-cols-4';

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-200/70 shadow-sm">
      <div className={clsx('grid gap-px', columnClass)}>
        {items.map(({ label, value, detail, icon: Icon, tone = 'slate' }) => (
          <div key={label} className="flex min-w-0 items-center gap-3 bg-white px-4 py-4 sm:px-5">
            {Icon && (
              <span className={clsx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', METRIC_TONES[tone] || METRIC_TONES.slate)}>
                <Icon size={16} strokeWidth={1.9} />
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-slate-500">{label}</p>
              {loading ? (
                <div className="skeleton mt-1.5 h-6 w-16" />
              ) : (
                <p className="mt-1 font-display text-xl font-bold leading-none tracking-tight text-ink-900 tabular">{value}</p>
              )}
              {detail && <p className="mt-1.5 truncate text-[11px] text-slate-400">{detail}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const ACCEPTED = '.pdf,.jpg,.jpeg,.png,.doc,.docx';

/* ------------------------------------------------------------------ */
/*  Create request                                                     */
/* ------------------------------------------------------------------ */
export function TicketFormModal({ open, onClose, onSaved, meta = null, defaultEmployeeId = '' }) {
  const toast = useToast();
  const { can } = useAuth();
  const [metaState, setMetaState] = useState(meta);
  const [employees, setEmployees] = useState([]);
  const [form, setForm] = useState({
    subject: '',
    categoryId: '',
    requestType: 'request',
    priority: 'normal',
    description: '',
    employeeId: defaultEmployeeId,
  });
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setFile(null);
    setForm({ subject: '', categoryId: '', requestType: 'request', priority: 'normal', description: '', employeeId: defaultEmployeeId || '' });
    if (meta) setMetaState(meta);
    else {
      api.get('/helpdesk/meta').then((res) => setMetaState(res)).catch((err) => setError(err.message));
    }
    if (can('helpdesk.view_all')) {
      api.get('/employees/options').then((res) => setEmployees(res.data || [])).catch(() => setEmployees([]));
    }
  }, [open, meta, defaultEmployeeId, can]);

  const categories = metaState?.categories || [];
  const priorities = metaState?.priorities || Object.entries(PRIORITY_META).map(([key, value]) => ({ key, ...value }));
  const requestTypes = metaState?.requestTypes || Object.entries(TYPE_META).map(([key, value]) => ({ key, label: value.label }));
  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const validateFile = (selected) => {
    if (!selected) return true;
    const ext = `.${String(selected.name).split('.').pop().toLowerCase()}`;
    if (!ACCEPTED.split(',').includes(ext)) {
      setError('Attachments must be PDF, JPG, JPEG, PNG, DOC or DOCX files.');
      return false;
    }
    if (selected.size > 25 * 1024 * 1024) {
      setError('Attachments must be 25 MB or smaller.');
      return false;
    }
    return true;
  };

  const submit = async () => {
    setError('');
    if (form.subject.trim().length < 4) return setError('Give your request a clear title (at least 4 characters).');
    if (!form.categoryId) return setError('Choose a request category.');
    if (!form.requestType) return setError('Choose a request type.');
    if (form.description.trim().length < 10) return setError('Describe your request in at least 10 characters.');
    if (file && !validateFile(file)) return undefined;

    const fd = new FormData();
    fd.append('subject', form.subject.trim());
    fd.append('categoryId', form.categoryId);
    fd.append('requestType', form.requestType);
    fd.append('priority', form.priority);
    fd.append('description', form.description.trim());
    if (form.employeeId) fd.append('employeeId', form.employeeId);
    if (file) fd.append('file', file);

    setSaving(true);
    try {
      const res = await api.upload('/helpdesk/tickets', fd);
      toast.success(res.message || 'Request submitted.');
      onSaved?.(res.ticket);
      onClose?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Raise an HR request"
      subtitle="Tell the people team what you need. Your ticket number is generated automatically."
      icon={Headphones}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Send} loading={saving} onClick={submit}>Submit request</Button>
        </>
      }
    >
      <div className="space-y-5">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-100 bg-rose-50 px-3.5 py-2.5 text-[12px] text-rose-700">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" /> {error}
          </div>
        )}

        <Input
          label="Request title"
          required
          maxLength={200}
          value={form.subject}
          onChange={(e) => update('subject', e.target.value)}
          placeholder="e.g. Payslip missing January bonus"
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select label="Category" required value={form.categoryId} onChange={(e) => update('categoryId', e.target.value)}>
            <option value="">Select a category…</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </Select>
          <Select label="Request type" required value={form.requestType} onChange={(e) => update('requestType', e.target.value)}>
            {requestTypes.map((type) => (
              <option key={type.key} value={type.key}>{type.label}</option>
            ))}
          </Select>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="Priority"
            required
            value={form.priority}
            onChange={(e) => update('priority', e.target.value)}
            hint={can('helpdesk.manage') ? 'Urgent requests alert the HR team immediately.' : 'Choose Low, Normal or High. Urgent needs HR authorisation.'}
          >
            {priorities
              .filter((priority) => can('helpdesk.manage') || priority.key !== 'urgent')
              .map((priority) => (
                <option key={priority.key} value={priority.key}>{priority.label}</option>
              ))}
          </Select>
          {can('helpdesk.view_all') && (
            <EmployeePicker
              employees={employees}
              value={form.employeeId}
              onChange={(value) => update('employeeId', value)}
              label="Related employee"
              hint="Leave blank to raise this request for yourself."
              clearable
            />
          )}
        </div>

        <Textarea
          label="Description"
          required
          rows={6}
          maxLength={20000}
          value={form.description}
          onChange={(e) => update('description', e.target.value)}
          placeholder="Include the details the HR team needs to help you. Do not share passwords or bank details."
        />

        <Field label="Attachment (optional)" hint="PDF, JPG, JPEG, PNG, DOC or DOCX up to 25 MB. Stored privately.">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPTED}
              className="hidden"
              onChange={(e) => {
                const selected = e.target.files?.[0] || null;
                if (selected && !validateFile(selected)) return;
                setFile(selected);
              }}
            />
            <Button variant="secondary" icon={UploadCloud} onClick={() => fileRef.current?.click()}>
              {file ? 'Change file' : 'Choose file'}
            </Button>
            {file && (
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-600">
                <Paperclip size={12} /> {file.name} · {formatBytes(file.size)}
                <button type="button" className="text-slate-400 hover:text-rose-600" onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ''; }}>
                  <X size={13} />
                </button>
              </span>
            )}
          </div>
        </Field>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Ticket table                                                       */
/* ------------------------------------------------------------------ */
export function TicketTable({ rows = [], showEmployee = true, onOpen, sort, dir, onSort }) {
  const columns = [
    { key: 'subject', label: 'Request' },
    ...(showEmployee ? [{ key: 'employee', label: 'Employee' }] : []),
    { key: 'category', label: 'Category' },
    { key: 'priority', label: 'Priority' },
    { key: 'assigned', label: 'Assigned to' },
    { key: 'status', label: 'Status' },
    { key: 'updated', label: 'Timeline' },
  ];
  const sortIcon = (key) => (sort === key ? <ArrowDownUp size={11} className="text-brand-500" /> : null);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1080px] text-left">
        <thead className="bg-slate-50">
          <tr className="border-b border-slate-200 text-[10px] uppercase tracking-[0.1em] text-slate-500">
            {columns.map((column) => (
              <th key={column.key} className="whitespace-nowrap px-3 py-3 font-semibold sm:px-4">
                {onSort ? (
                  <button type="button" onClick={() => onSort(column.key)} className="inline-flex items-center gap-1.5 transition hover:text-ink-900 focus-visible:outline-none focus-visible:text-brand-700">
                    {column.label} {sortIcon(column.key)}
                  </button>
                ) : column.label}
              </th>
            ))}
            <th className="whitespace-nowrap px-3 py-3 text-right font-semibold sm:px-4">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => {
            const overdue = isOverdue(row);
            return (
              <tr
                key={row.id}
                className={clsx('text-[13px] transition-colors hover:bg-slate-50/80', overdue && 'bg-rose-50/30')}
              >
                <td className="max-w-[280px] px-3 py-3.5 sm:px-4">
                  <button onClick={() => onOpen?.(row)} className="block max-w-full truncate text-left font-semibold text-ink-800 transition hover:text-brand-700 focus-visible:outline-none focus-visible:text-brand-700">
                    {row.subject}
                  </button>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <button onClick={() => onOpen?.(row)} className="font-mono text-[10.5px] font-medium text-brand-700 hover:underline focus-visible:outline-none focus-visible:underline">
                      {row.ticket_number}
                    </button>
                    {overdue && <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600"><Clock3 size={10} /> Overdue</span>}
                  </div>
                </td>
                {showEmployee && (
                  <td className="max-w-[170px] px-3 py-3.5 sm:px-4">
                    <p className="truncate font-medium text-ink-800">{row.employee_name}</p>
                    <p className="mt-0.5 text-[10.5px] text-slate-400">{row.employee_code || '—'}</p>
                  </td>
                )}
                <td className="max-w-[150px] px-3 py-3.5 text-[12px] text-slate-600 sm:px-4">
                  <span className="line-clamp-2">{row.category_name || '—'}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-3.5 sm:px-4"><PriorityPill priority={row.priority} label={row.priority_label} /></td>
                <td className="max-w-[160px] px-3 py-3.5 text-[12px] text-slate-600 sm:px-4">
                  <span className="block truncate">{row.assigned_name || <span className="text-slate-400">Unassigned</span>}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-3.5 sm:px-4"><StatusPill status={row.status} label={row.status_label} /></td>
                <td className="whitespace-nowrap px-3 py-3.5 sm:px-4">
                  <p className="text-[11px] text-slate-700">{fmtDateTime(row.updated_at)}</p>
                  <p className="mt-1 text-[10px] text-slate-400">Created {fmtShortDate(row.created_at)}</p>
                </td>
                <td className="whitespace-nowrap px-3 py-3.5 text-right sm:px-4">
                  <Button size="sm" variant="ghost" icon={Eye} aria-label="View request" title="View request" onClick={() => onOpen?.(row)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Detail                                                             */
/* ------------------------------------------------------------------ */
function Info({ label, children }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-3.5 py-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400">{label}</p>
      <div className="mt-1 text-[13px] font-medium leading-5 text-ink-800">{children || '—'}</div>
    </div>
  );
}

const ACTIVITY_META = {
  created: { icon: Plus, tone: 'text-brand-600 bg-brand-50' },
  assigned: { icon: UserCheck, tone: 'text-violet-600 bg-violet-50' },
  unassigned: { icon: UserCheck, tone: 'text-slate-500 bg-slate-100' },
  priority_changed: { icon: Flag, tone: 'text-amber-600 bg-amber-50' },
  status_changed: { icon: Activity, tone: 'text-sky-600 bg-sky-50' },
  public_reply: { icon: MessageSquare, tone: 'text-brand-600 bg-brand-50' },
  internal_note_added: { icon: Lock, tone: 'text-amber-700 bg-amber-50' },
  resolved: { icon: CheckCircle2, tone: 'text-emerald-600 bg-emerald-50' },
  closed: { icon: CheckCircle2, tone: 'text-slate-500 bg-slate-100' },
  reopened: { icon: RotateCcw, tone: 'text-rose-600 bg-rose-50' },
  updated: { icon: FileText, tone: 'text-slate-500 bg-slate-100' },
};

export function TicketDetailModal({ open, id, onClose, onChanged }) {
  const toast = useToast();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [reply, setReply] = useState('');
  const [file, setFile] = useState(null);
  const [internalMode, setInternalMode] = useState(false);
  const [statusDraft, setStatusDraft] = useState('');
  const [priorityDraft, setPriorityDraft] = useState('');
  const [assignDraft, setAssignDraft] = useState('');
  const [reopenMode, setReopenMode] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const [detail, metaRes] = await Promise.all([
        api.get(`/helpdesk/tickets/${encodeURIComponent(id)}`),
        api.get('/helpdesk/meta').catch(() => null),
      ]);
      setData(detail);
      if (metaRes) setMeta(metaRes);
      setStatusDraft(detail.ticket.status);
      setPriorityDraft(detail.ticket.priority);
      setAssignDraft(detail.ticket.assigned_to ? String(detail.ticket.assigned_to) : '');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (open && id) load();
    if (!open) {
      setData(null);
      setError('');
      setReply('');
      setFile(null);
      setInternalMode(false);
      setReopenMode(false);
      setReopenReason('');
    }
  }, [open, id, load]);

  const act = async (key, fn, success) => {
    setBusy(key);
    try {
      const res = await fn();
      toast.success(res?.message || success);
      await load();
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy('');
    }
  };

  const sendReply = async () => {
    if (!reply.trim() && !file) return toast.error('Write a message or attach a file.');
    const fd = new FormData();
    fd.append('message', reply.trim());
    if (file) fd.append('file', file);
    const path = internalMode ? 'internal-notes' : 'messages';
    setBusy('reply');
    try {
      const res = await api.upload(`/helpdesk/tickets/${data.ticket.id}/${path}`, fd);
      toast.success(res.message || 'Reply sent.');
      setReply('');
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      await load();
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy('');
    }
  };

  const download = async (attachment) => {
    try {
      await api.download(`/helpdesk/tickets/${data.ticket.id}/attachments/${attachment.id}/download`, attachment.file_name);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const ticket = data?.ticket;
  const attachments = data?.attachments || [];
  const messages = data?.messages || [];
  const activity = data?.activity || [];
  const assignments = data?.assignments || [];
  const can = data?.can || {};
  const attachmentsFor = (messageId) => attachments.filter((attachment) => Number(attachment.message_id || 0) === Number(messageId || 0));
  const ticketAttachments = attachmentsFor(0);
  const statusOptions = meta?.statuses || Object.entries(STATUS_META).map(([key, value]) => ({ key, label: value.label }));
  const priorityOptions = meta?.priorities || Object.entries(PRIORITY_META).map(([key, value]) => ({ key, label: value.label }));
  const agents = useMemo(() => meta?.agents || [], [meta]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={ticket ? ticket.ticket_number : 'Request details'}
      subtitle={ticket ? ticket.subject : 'Loading request…'}
      icon={Headphones}
      size="full"
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}
    >
      {loading && !data ? (
        <LoadingBlock label="Loading request…" />
      ) : error ? (
        <div className="rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">{error}</div>
      ) : ticket ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)]">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={ticket.status} label={ticket.status_label} />
              <PriorityPill priority={ticket.priority} label={ticket.priority_label} />
              <TypePill requestType={ticket.request_type} label={ticket.request_type_label} />
              {isOverdue(ticket) && <Badge status="rejected" dot>Overdue</Badge>}
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 sm:p-5">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-slate-400">Description</p>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{ticket.description}</p>
              {ticketAttachments.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {ticketAttachments.map((attachment) => (
                    <button
                      key={attachment.id}
                      onClick={() => download(attachment)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:border-brand-200 hover:text-brand-600"
                    >
                      <Paperclip size={12} /> {attachment.file_name}
                      <Download size={11} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-ink-900">Conversation</h3>
                <span className="text-xs text-slate-400">{messages.filter((m) => !Number(m.is_internal)).length} public message{messages.filter((m) => !Number(m.is_internal)).length === 1 ? '' : 's'}</span>
              </div>
              <div className="space-y-3">
                {messages.length ? messages.map((message) => {
                  const internal = Number(message.is_internal);
                  const mine = Number(message.sender_id) === Number(user?.id);
                  const messageFiles = attachmentsFor(message.id);
                  return (
                    <div
                      key={message.id}
                      className={clsx(
                        'rounded-2xl border px-4 py-3.5',
                        internal
                          ? 'border-amber-200 bg-amber-50/70'
                          : mine
                            ? 'border-brand-100 bg-brand-50/40'
                            : 'border-slate-100 bg-white'
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-bold text-ink-900">{message.sender_name || 'System'}</span>
                        {message.sender_role && <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">{String(message.sender_role).replace('_', ' ')}</span>}
                        {internal && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700"><Lock size={9} /> Internal note — not visible to the employee</span>}
                        <span className="ml-auto text-[11px] text-slate-400">{fmtDateTime(message.created_at)}</span>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{message.message}</p>
                      {messageFiles.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {messageFiles.map((attachment) => (
                            <button
                              key={attachment.id}
                              onClick={() => download(attachment)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-medium text-slate-600 hover:border-brand-200 hover:text-brand-600"
                            >
                              <Paperclip size={11} /> {attachment.file_name} <Download size={10} />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }) : (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-sm text-slate-500">No messages yet. Start the conversation below.</div>
                )}
              </div>
            </div>

            {can.reply && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                {can.internalNotes && (
                  <div className="mb-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setInternalMode(false)}
                      className={clsx('rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition', !internalMode ? 'bg-ink-900 text-white' : 'bg-slate-100 text-slate-500 hover:text-ink-800')}
                    >
                      Public reply
                    </button>
                    <button
                      type="button"
                      onClick={() => setInternalMode(true)}
                      className={clsx('inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition', internalMode ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-500 hover:text-ink-800')}
                    >
                      <Lock size={11} /> Internal note
                    </button>
                  </div>
                )}
                <Textarea
                  label={internalMode ? 'Internal note' : 'Reply to employee'}
                  rows={3}
                  maxLength={10000}
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder={internalMode ? 'Visible only to authorised HR and administrators.' : 'Write a clear, helpful response…'}
                  className={internalMode ? 'border-amber-200 bg-amber-50/40' : ''}
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept={ACCEPTED}
                    className="hidden"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                  <Button size="sm" variant="secondary" icon={UploadCloud} onClick={() => fileRef.current?.click()}>
                    {file ? 'Change file' : 'Attach file'}
                  </Button>
                  {file && (
                    <span className="inline-flex items-center gap-1 text-[10.5px] text-slate-500">
                      <Paperclip size={11} /> {file.name}
                      <button type="button" onClick={() => setFile(null)}><X size={12} /></button>
                    </span>
                  )}
                  <Button
                    className="ml-auto"
                    size="sm"
                    variant={internalMode ? 'primary' : 'primary'}
                    icon={internalMode ? Lock : Send}
                    loading={busy === 'reply'}
                    onClick={sendReply}
                  >
                    {internalMode ? 'Add internal note' : 'Send reply'}
                  </Button>
                </div>
              </div>
            )}

            {reopenMode && (
              <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-3.5">
                <p className="text-[12px] font-semibold text-rose-700">Reopen this request</p>
                <p className="mt-0.5 text-[11px] text-rose-600/80">Explain why the issue is not resolved. The HR team will be notified.</p>
                <Textarea
                  label="Reason"
                  rows={2}
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  placeholder="The issue is still happening because…"
                  className="mt-2"
                />
                <div className="mt-2 flex justify-end gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setReopenMode(false)}>Cancel</Button>
                  <Button
                    size="sm"
                    variant="danger"
                    icon={RotateCcw}
                    loading={busy === 'reopen'}
                    onClick={() => act('reopen', () => api.post(`/helpdesk/tickets/${ticket.id}/reopen`, { reason: reopenReason }), 'Request reopened.')}
                  >
                    Confirm reopen
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <Card className="p-4 sm:p-5">
              <h3 className="font-display text-[15px] font-bold text-ink-900">Ticket information</h3>
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Info label="Ticket number">{ticket.ticket_number}</Info>
                <Info label="Category">{ticket.category_name}</Info>
                <Info label="Request type">{ticket.request_type_label}</Info>
                <Info label="Priority">{ticket.priority_label}</Info>
                <Info label="Created">{fmtDateTime(ticket.created_at)}</Info>
                <Info label="Updated">{fmtDateTime(ticket.updated_at)}</Info>
                <Info label="Resolved">{ticket.resolved_at ? fmtDateTime(ticket.resolved_at) : '—'}</Info>
                <Info label="Closed">{ticket.closed_at ? fmtDateTime(ticket.closed_at) : '—'}</Info>
              </div>
            </Card>

            <Card className="p-4 sm:p-5">
              <h3 className="font-display text-[15px] font-bold text-ink-900">Employee</h3>
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Info label="Name">{ticket.employee_name}</Info>
                <Info label="Employee ID">{ticket.employee_code}</Info>
                <Info label="Department">{ticket.department_name}</Info>
                <Info label="Designation">{ticket.designation}</Info>
              </div>
            </Card>

            <Card className="p-4 sm:p-5">
              <h3 className="font-display text-[15px] font-bold text-ink-900">Assignment</h3>
              <div className="mt-4 space-y-3">
                <Info label="Assigned HR representative">{ticket.assigned_name || 'Unassigned'}</Info>
                <Info label="Assigned on">{ticket.assigned_at ? fmtDateTime(ticket.assigned_at) : '—'}</Info>
                {can.assign && (
                  <div className="flex flex-wrap items-end gap-2">
                    <Select label="Assign to" value={assignDraft} onChange={(e) => setAssignDraft(e.target.value)} wrapperClass="min-w-[190px] flex-1">
                      <option value="">Unassigned</option>
                      {agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
                    </Select>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={UserCheck}
                      loading={busy === 'assign'}
                      onClick={() => act('assign', () => api.patch(`/helpdesk/tickets/${ticket.id}/assign`, { assignedTo: assignDraft || null }), 'Assignment updated.')}
                    >
                      Save
                    </Button>
                  </div>
                )}
                {assignments.length > 0 && (
                  <div className="rounded-lg border border-slate-100 bg-slate-50/60 p-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Assignment history</p>
                    <div className="mt-1.5 space-y-1.5">
                      {assignments.map((assignment) => (
                        <p key={assignment.id} className="text-[10.5px] text-slate-500">
                          {assignment.assigned_name || 'Unassigned'} · {fmtDateTime(assignment.assigned_at)}
                          {assignment.assigned_by_name ? ` · by ${assignment.assigned_by_name}` : ''}
                        </p>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </Card>

            {can.manage && (
              <Card className="p-4 sm:p-5">
                <h3 className="font-display text-[15px] font-bold text-ink-900">Manage workflow</h3>
                <div className="mt-4 space-y-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <Select label="Status" value={statusDraft} onChange={(e) => setStatusDraft(e.target.value)} wrapperClass="min-w-[170px] flex-1">
                      {statusOptions.map((status) => <option key={status.key} value={status.key}>{status.label}</option>)}
                    </Select>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Activity}
                      loading={busy === 'status'}
                      onClick={() => act('status', () => api.patch(`/helpdesk/tickets/${ticket.id}/status`, { status: statusDraft }), 'Status updated.')}
                    >
                      Update
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <Select label="Priority" value={priorityDraft} onChange={(e) => setPriorityDraft(e.target.value)} wrapperClass="min-w-[170px] flex-1">
                      {priorityOptions.map((priority) => <option key={priority.key} value={priority.key}>{priority.label}</option>)}
                    </Select>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Flag}
                      loading={busy === 'priority'}
                      onClick={() => act('priority', () => api.patch(`/helpdesk/tickets/${ticket.id}/priority`, { priority: priorityDraft }), 'Priority updated.')}
                    >
                      Update
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {['resolved', 'closed'].includes(ticket.status) && (
                      <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => setReopenMode((value) => !value)}>
                        Reopen request
                      </Button>
                    )}
                    {ticket.status === 'resolved' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={CheckCircle2}
                        loading={busy === 'close'}
                        onClick={() => act('close', () => api.patch(`/helpdesk/tickets/${ticket.id}/status`, { status: 'closed' }), 'Request closed.')}
                      >
                        Close ticket
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            )}

            {can.reopen && !can.manage && !reopenMode && (
              <Button variant="secondary" icon={RotateCcw} onClick={() => setReopenMode(true)}>Reopen this request</Button>
            )}

            <Card className="p-4 sm:p-5">
              <h3 className="font-display text-[15px] font-bold text-ink-900">Activity timeline</h3>
              <div className="mt-4 space-y-3">
                {activity.length ? activity.map((item) => {
                  const metaItem = ACTIVITY_META[item.activity_type] || ACTIVITY_META.updated;
                  const Icon = metaItem.icon;
                  return (
                    <div key={item.id} className="flex gap-2.5">
                      <span className={clsx('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg', metaItem.tone)}>
                        <Icon size={12} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11.5px] font-medium text-ink-800">{item.description || String(item.activity_type).replace(/_/g, ' ')}</p>
                        <p className="text-[10px] text-slate-400">
                          {item.performed_by_name || 'System'} · {fmtDateTime(item.created_at)}
                        </p>
                      </div>
                    </div>
                  );
                }) : <p className="text-[11.5px] text-slate-400">No activity recorded yet.</p>}
              </div>
            </Card>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
