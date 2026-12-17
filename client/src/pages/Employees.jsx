import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import {
  ArrowUpRight,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  Clock3,
  FileText,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, fmtDate, fmtDateRange, fmtMoney, fmtTime } from '../lib/api';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  Pagination,
  Progress,
  SearchInput,
  Select,
  StatCard,
  Tabs,
  TONE,
  capitalize,
} from '../components/ui';
import { DocumentDetailModal, DocumentRow } from './documents/document-ui';
import { SALARY_MAX, SALARY_MIN, SALARY_STEP } from '../config/employee';
import {
  EMPLOYEE_FORM_VALIDATORS,
  formatIndianSalary,
  sanitizeName,
  sanitizePhone,
  sanitizeSalary,
  getChangedEmployeeFields,
  validateEmployeeForm,
  validatePassword,
} from '../lib/employee-validation';

const STATUSES = ['active', 'probation', 'on-leave', 'inactive'];
const EMP_TYPES = ['full-time', 'part-time', 'contract', 'intern'];
const COLORS = ['indigo', 'violet', 'sky', 'emerald', 'amber', 'rose', 'teal', 'orange'];

const emptyForm = {
  first_name: '',
  last_name: '',
  email: '',
  phone: '',
  gender: 'other',
  date_of_birth: '',
  address: '',
  city: '',
  country: '',
  department_id: '',
  designation: '',
  employment_type: 'full-time',
  status: 'active',
  join_date: '',
  salary: '',
  avatar_color: 'indigo',
  bio: '',
  password: '',
};

const normalizeDate = (value) => {
  if (!value) return '';
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : text.slice(0, 10);
};

const maxDateOfBirth = () => {
  const today = new Date();
  const latestDate = new Date(today.getFullYear() - 18, today.getMonth(), today.getDate());
  return `${latestDate.getFullYear()}-${String(latestDate.getMonth() + 1).padStart(2, '0')}-${String(latestDate.getDate()).padStart(2, '0')}`;
};

const employeeFormFromRecord = (record) => ({
  ...emptyForm,
  ...Object.fromEntries(
    Object.keys(emptyForm).map((key) => [key, record[key] ?? emptyForm[key]])
  ),
  date_of_birth: normalizeDate(record.date_of_birth),
  join_date: normalizeDate(record.join_date),
  salary: record.salary == null || record.salary === ''
    ? ''
    : String(Number(record.salary)),
  department_id: record.department_id ?? '',
  phone: record.phone == null ? '' : String(record.phone),
  password: '',
});

const normalizeEmployeeForm = (form) => ({
  first_name: form.first_name.trim(),
  last_name: form.last_name.trim(),
  email: form.email.trim().toLowerCase(),
  phone: form.phone || null,
  salary: form.salary === '' ? '' : Number(form.salary),
  department_id: form.department_id ? Number(form.department_id) : null,
  gender: form.gender,
  date_of_birth: normalizeDate(form.date_of_birth) || null,
  address: form.address || null,
  city: form.city || null,
  country: form.country || null,
  designation: form.designation.trim(),
  employment_type: form.employment_type,
  status: form.status,
  join_date: normalizeDate(form.join_date),
  avatar_color: form.avatar_color,
  bio: form.bio || null,
});

export default function Employees() {
  const { can } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('newest');
  const [view, setView] = useState('grid');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ data: [], pagination: null, stats: null });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [departments, setDepartments] = useState([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deactivating, setDeactivating] = useState(null);
  const [profileId, setProfileId] = useState(null);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const currentRequestId = ++requestId.current;
    try {
      setRefreshing(true);
      const params = new URLSearchParams({ page, limit: 9, sort });
      if (search.trim()) params.set('search', search.trim());
      if (department) params.set('department', department);
      if (status) params.set('status', status);
      const res = await api.get(`/employees?${params}`);
      if (currentRequestId === requestId.current) setData(res);
    } catch (err) {
      if (currentRequestId === requestId.current) toast.error(err.message);
    } finally {
      if (currentRequestId === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [page, sort, search, department, status, toast]);

  useEffect(() => {
    const t = setTimeout(load, search ? 320 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  useEffect(() => {
    api.get('/departments').then((d) => setDepartments(d.data || [])).catch(() => {});
  }, []);

  const resetFilters = () => {
    setSearch('');
    setDepartment('');
    setStatus('');
    setSort('newest');
    setPage(1);
  };

  const openAdd = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = async (emp) => {
    try {
      const detail = await api.get(`/employees/${emp.id}`);
      setEditing(detail.employee ? detail.employee : emp);
    } catch {
      setEditing(emp);
    }
    setFormOpen(true);
  };

  const deactivate = async () => {
    try {
      await api.del(`/employees/${deactivating.id}`);
      toast.success(`${deactivating.first_name} ${deactivating.last_name} was deactivated.`);
      setDeactivating(null);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const stats = data.stats || {};
  const filtered = search || department || status;
  const manager = can('employees.manage');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-500">People directory</p>
          <h1 className="mt-1 font-display text-[24px] font-extrabold tracking-tight text-ink-900">Your team, all in one place</h1>
          <p className="mt-1 text-[13px] text-slate-500">Find anyone, keep records tidy, and make every new hire feel at home.</p>
        </div>
        {manager && (
          <Button variant="primary" icon={Plus} onClick={openAdd}>
            Add employee
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Total people" value={stats.total ?? 0} sub="Across all departments" icon={Users} tone="indigo" />
        <StatCard label="Active" value={stats.active ?? 0} sub="Currently working" icon={UserCheck} tone="emerald" />
        <StatCard label="On leave" value={stats.on_leave ?? 0} sub={`${stats.probation ?? 0} on probation`} icon={UserMinus} tone="amber" />
        <StatCard label="New this month" value={stats.new_this_month ?? 0} sub="Recently onboarded" icon={UserPlus} tone="violet" />
      </div>

      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search name, role, email or ID…" className="flex-1" />
          <div className="flex flex-wrap items-center gap-2.5">
            <Select id="employees-department" name="department" aria-label="Filter by department" value={department} onChange={(e) => { setDepartment(e.target.value); setPage(1); }} className="w-auto min-w-[150px] py-2.5 text-[13px]">
              <option value="">All departments</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
            <Select id="employees-status" name="status" aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-auto min-w-[120px] py-2.5 text-[13px]">
              <option value="">Any status</option>
              {STATUSES.map((s) => <option key={s} value={s}>{capitalize(s)}</option>)}
            </Select>
            <Select id="employees-sort" name="sort" aria-label="Sort employees" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }} className="w-auto min-w-[130px] py-2.5 text-[13px]">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name">Name A–Z</option>
            </Select>
            <div className="ml-auto flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button onClick={() => setView('grid')} className={clsx('grid h-8 w-8 place-items-center rounded-lg transition', view === 'grid' ? 'bg-white text-ink-900 shadow-sm' : 'text-slate-400 hover:text-ink-700')} title="Grid view">
                <LayoutGrid size={15} />
              </button>
              <button onClick={() => setView('table')} className={clsx('grid h-8 w-8 place-items-center rounded-lg transition', view === 'table' ? 'bg-white text-ink-900 shadow-sm' : 'text-slate-400 hover:text-ink-700')} title="Table view">
                <List size={15} />
              </button>
            </div>
          </div>
        </div>
        {filtered && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-[11px] font-medium text-slate-400">Active filters:</span>
            {search && <FilterChip label={`“${search}”`} onClear={() => { setSearch(''); setPage(1); }} />}
            {department && <FilterChip label={departments.find((d) => String(d.id) === department)?.name} onClear={() => setDepartment('')} />}
            {status && <FilterChip label={capitalize(status)} onClear={() => setStatus('')} />}
            <button onClick={resetFilters} className="text-[11px] font-semibold text-brand-600 hover:text-brand-700">Clear all</button>
          </div>
        )}
      </Card>

      {refreshing && !loading && (
        <p role="status" className="text-right text-xs text-slate-400">Updating results…</p>
      )}

      {loading ? (
        <LoadingBlock label="Loading your team…" />
      ) : data.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={Users}
            title={filtered ? 'No one matches those filters' : 'Your team starts here'}
            description={filtered ? 'Try a different search, department or status.' : 'Add your first employee to start building your people directory.'}
            action={filtered ? <Button onClick={resetFilters}>Clear filters</Button> : manager ? <Button variant="primary" icon={Plus} onClick={openAdd}>Add your first employee</Button> : null}
          />
        </Card>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.data.map((emp) => (
            <GridView
              key={emp.id}
              emp={emp}
              manager={manager}
              onView={() => setProfileId(emp.id)}
              onEdit={() => openEdit(emp)}
              onDeactivate={() => setDeactivating(emp)}
            />
          ))}
        </div>
      ) : (
        <TableView data={data.data} manager={manager} onView={setProfileId} onEdit={openEdit} onDeactivate={setDeactivating} />
      )}

      {data.pagination && (
        <Pagination page={data.pagination.page} pages={data.pagination.pages} total={data.pagination.total} limit={data.pagination.limit} onChange={setPage} />
      )}

      <EmployeeForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        departments={departments}
        onSaved={() => { setFormOpen(false); load(); }}
      />

      <Modal
        open={Boolean(deactivating)}
        onClose={() => setDeactivating(null)}
        title="Deactivate employee"
        subtitle="Disable their account while preserving their records."
        icon={UserMinus}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeactivating(null)}>Cancel</Button>
            <Button variant="danger" onClick={deactivate} icon={UserMinus}>Deactivate employee</Button>
          </>
        }
      >
        {deactivating && (
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-4">
            <Avatar name={`${deactivating.first_name} ${deactivating.last_name}`} color={deactivating.avatar_color} size="md" />
            <div>
              <p className="text-sm font-semibold text-ink-900">{deactivating.first_name} {deactivating.last_name}</p>
              <p className="text-xs text-slate-500">{deactivating.designation} · {deactivating.department_name}</p>
            </div>
          </div>
        )}
        <p className="mt-4 text-[13px] leading-relaxed text-slate-500">
          This disables the employee and any linked login. Their attendance, leave, payroll, and document history will be kept.
        </p>
      </Modal>

      {profileId && <ProfileModal id={profileId} onClose={() => setProfileId(null)} onEdit={(emp) => { setProfileId(null); openEdit(emp); }} manager={manager} />}
    </div>
  );
}

function FilterChip({ label, onClear }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 px-2 py-1 text-[11px] font-semibold text-brand-700">
      {label}
      <button onClick={onClear} className="text-brand-400 hover:text-brand-700">×</button>
    </span>
  );
}

function GridView({ emp, manager, onView, onEdit, onDeactivate }) {
  return (
    <Card hover className="group relative flex flex-col p-5">
      <div className="flex items-start justify-between">
        <Avatar name={`${emp.first_name} ${emp.last_name}`} color={emp.avatar_color} size="lg" />
        <div className="flex items-center gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
          {manager && (
            <>
              <button onClick={onEdit} className="icon-btn h-8 w-8 bg-slate-50" title="Edit employee"><Pencil size={14} /></button>
              <button onClick={onDeactivate} className="icon-btn h-8 w-8 bg-slate-50 hover:bg-rose-50 hover:text-rose-600" title="Deactivate employee"><UserMinus size={14} /></button>
            </>
          )}
        </div>
      </div>
      <button onClick={onView} className="mt-3.5 text-left">
        <h3 className="font-display text-[16px] font-bold tracking-tight text-ink-900 group-hover:text-brand-700">{emp.first_name} {emp.last_name}</h3>
        <p className="mt-0.5 text-[12px] text-slate-500">{emp.designation}</p>
      </button>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Badge tone={emp.department_color || 'indigo'} dot={false}>{emp.department_name || 'Unassigned'}</Badge>
        <Badge status={emp.status}>{capitalize(emp.status)}</Badge>
      </div>
      <div className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-[12px]">
        <p className="flex items-center gap-2 text-slate-500"><Mail size={13} className="text-slate-300" /><span className="truncate">{emp.email}</span></p>
        <p className="flex items-center gap-2 text-slate-500"><Phone size={13} className="text-slate-300" />{emp.phone || '—'}</p>
        <p className="flex items-center gap-2 text-slate-500"><CalendarDays size={13} className="text-slate-300" />Joined {fmtDate(emp.join_date, { month: 'short', year: 'numeric' })}</p>
      </div>
      <button onClick={onView} className="mt-4 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-[11.5px] font-semibold text-ink-600 transition group-hover:bg-brand-50 group-hover:text-brand-700">
        <span>View profile</span>
        <ArrowUpRight size={14} />
      </button>
    </Card>
  );
}

function TableView({ data, manager, onView, onEdit, onDeactivate }) {
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px]">
          <thead className="border-b border-slate-100 bg-slate-50/60">
            <tr>
              <th className="table-head">Employee</th>
              <th className="table-head">Employee ID</th>
              <th className="table-head">Department</th>
              <th className="table-head">Type</th>
              <th className="table-head">Joined</th>
              <th className="table-head">Status</th>
              <th className="table-head text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((emp) => (
              <tr key={emp.id} className="group transition hover:bg-slate-50/60">
                <td className="table-cell">
                  <button onClick={() => onView(emp.id)} className="flex items-center gap-3 text-left">
                    <Avatar name={`${emp.first_name} ${emp.last_name}`} color={emp.avatar_color} size="sm" />
                    <div>
                      <p className="text-[13px] font-semibold text-ink-900 group-hover:text-brand-700">{emp.first_name} {emp.last_name}</p>
                      <p className="text-[11px] text-slate-400">{emp.designation}</p>
                    </div>
                  </button>
                </td>
                <td className="table-cell font-mono text-[11.5px] text-slate-500">{emp.employee_code}</td>
                <td className="table-cell"><Badge tone={emp.department_color || 'indigo'} dot={false}>{emp.department_name || '—'}</Badge></td>
                <td className="table-cell capitalize">{emp.employment_type}</td>
                <td className="table-cell">{fmtDate(emp.join_date, { month: 'short', day: 'numeric', year: 'numeric' })}</td>
                <td className="table-cell"><Badge status={emp.status}>{capitalize(emp.status)}</Badge></td>
                <td className="table-cell">
                  <div className="flex items-center justify-end gap-1">
                    <button onClick={() => onView(emp.id)} className="icon-btn h-8 w-8" title="View"><ArrowUpRight size={15} /></button>
                    {manager && (
                      <>
                        <button onClick={() => onEdit(emp)} className="icon-btn h-8 w-8" title="Edit"><Pencil size={14} /></button>
                        <button onClick={() => onDeactivate(emp)} className="icon-btn h-8 w-8 hover:bg-rose-50 hover:text-rose-600" title="Deactivate"><UserMinus size={14} /></button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Add / edit employee                                                */
/* ------------------------------------------------------------------ */
function EmployeeForm({ open, onClose, editing, departments, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(emptyForm);
  const [baselineForm, setBaselineForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [touched, setTouched] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [salaryFocused, setSalaryFocused] = useState(false);
  const normalized = normalizeEmployeeForm(form);
  const changedFields = editing ? getChangedEmployeeFields(normalized, baselineForm) : null;
  const formErrors = validateEmployeeForm(
    editing ? changedFields : form,
    { partial: Boolean(editing) }
  );
  const formIsValid = Object.keys(formErrors).length === 0;
  const formFields = Object.keys(emptyForm);

  useEffect(() => {
    if (!open) return;
    setError('');
    setFieldErrors({});
    setTouched({});
    setSalaryFocused(false);
    if (editing) {
      const populated = employeeFormFromRecord(editing);
      setForm(populated);
      setBaselineForm(populated);
    } else {
      setForm({ ...emptyForm, join_date: new Date().toISOString().slice(0, 10) });
    }
  }, [open, editing]);

  const errorFor = (field) => touched[field] ? fieldErrors[field] || '' : '';
  const sanitize = (field, value) => {
    if (field === 'first_name' || field === 'last_name') return sanitizeName(value);
    if (field === 'phone') return sanitizePhone(value);
    if (field === 'salary') return sanitizeSalary(value);
    return value;
  };
  const updateField = (field, rawValue) => {
    const value = sanitize(field, rawValue);
    setForm((current) => ({ ...current, [field]: value }));
    if (touched[field]) {
      const validate = EMPLOYEE_FORM_VALIDATORS[field] ||
        (field === 'password' ? validatePassword : null);
      if (validate) setFieldErrors((current) => ({ ...current, [field]: validate(value) }));
    }
  };
  const set = (key) => (e) => updateField(key, e.target.value);
  const touchField = (field) => () => {
    setTouched((current) => ({ ...current, [field]: true }));
    const validate = EMPLOYEE_FORM_VALIDATORS[field] ||
      (field === 'password' ? validatePassword : null);
    if (validate) setFieldErrors((current) => ({ ...current, [field]: validate(form[field] || '') }));
  };
  const pasteSanitized = (field) => (e) => {
    e.preventDefault();
    const input = e.currentTarget;
    const currentValue = form[field] || '';
    const start = input.selectionStart ?? currentValue.length;
    const end = input.selectionEnd ?? currentValue.length;
    const inserted = sanitize(field, e.clipboardData.getData('text'));
    const nextValue = sanitize(
      field,
      `${currentValue.slice(0, start)}${inserted}${currentValue.slice(end)}`
    );
    updateField(field, nextValue);
    const caret = start + inserted.length;
    requestAnimationFrame(() => input.setSelectionRange(caret, caret));
  };
  const adjustSalary = (direction) => {
    const current = form.salary === '' ? null : Number(form.salary);
    const next = current === null
      ? SALARY_MIN
      : Math.min(SALARY_MAX, Math.max(SALARY_MIN, current + direction * SALARY_STEP));
    updateField('salary', String(next));
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const payload = editing ? changedFields : null;
    const validationErrors = validateEmployeeForm(
      editing ? payload : form,
      { partial: Boolean(editing) }
    );
    setTouched(Object.fromEntries(formFields.map((field) => [field, true])));
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length) {
      const firstInvalid = Object.keys(EMPLOYEE_FORM_VALIDATORS).find((field) => validationErrors[field]) ||
        (validationErrors.password ? 'password' : null);
      if (firstInvalid) document.getElementById(`employee-${firstInvalid}`)?.focus();
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        if (Object.keys(payload).length === 0) {
          toast.success('No changes to save.');
          onSaved();
          return;
        }
        await api.put(`/employees/${editing.id}`, payload);
        toast.success('Employee details updated.');
      } else {
        await api.post('/employees', { ...form, ...normalized });
        toast.success('Employee added to your team.');
      }
      onSaved();
    } catch (err) {
      setError(err.message);
      if (err.errors) {
        const backendErrors = err.errors;
        const invalidFields = Object.keys(backendErrors);
        setTouched((current) => ({
          ...current,
          ...Object.fromEntries(invalidFields.map((field) => [field, true])),
        }));
        setFieldErrors((current) => ({ ...current, ...backendErrors }));
        const firstInvalid = Object.keys(EMPLOYEE_FORM_VALIDATORS).find((field) => backendErrors[field]) ||
          (backendErrors.password ? 'password' : null);
        if (firstInvalid) requestAnimationFrame(() => document.getElementById(`employee-${firstInvalid}`)?.focus());
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit employee' : 'Add a new employee'}
      subtitle={editing ? `Update ${editing.first_name}’s details.` : 'Create a complete employee record in one go.'}
      icon={editing ? Pencil : UserPlus}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} loading={saving} disabled={!formIsValid} icon={editing ? undefined : Plus}>
            {editing ? 'Save changes' : 'Add employee'}
          </Button>
        </>
      }
    >
      <form noValidate autoComplete="off" onSubmit={submit} className="space-y-6">
        {error && <div className="rounded-xl bg-rose-50 px-4 py-3 text-[12.5px] font-medium text-rose-600">{error}</div>}

        <div>
          <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Personal information</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              id="employee-first_name"
              label="First name"
              required
              value={form.first_name}
              onChange={set('first_name')}
              onPaste={pasteSanitized('first_name')}
              onBlur={touchField('first_name')}
              error={errorFor('first_name')}
              placeholder="Sarah"
            />
            <Input
              id="employee-last_name"
              label="Last name"
              required
              value={form.last_name}
              onChange={set('last_name')}
              onPaste={pasteSanitized('last_name')}
              onBlur={touchField('last_name')}
              error={errorFor('last_name')}
              placeholder="Chen"
            />
            <Input
              id="employee-email"
              label="Work email"
              type="email"
              autoComplete="off"
              maxLength={120}
              required
              nativeRequired
              icon={Mail}
              value={form.email}
              onChange={set('email')}
              onBlur={touchField('email')}
              error={errorFor('email')}
              placeholder="sarah@aurorahr.com"
            />
            <Input
              id="employee-phone"
              label="Phone"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              icon={Phone}
              value={form.phone}
              onChange={set('phone')}
              onPaste={pasteSanitized('phone')}
              onBlur={touchField('phone')}
              error={errorFor('phone')}
              placeholder="4155550100"
            />
            <Select label="Gender" value={form.gender} onChange={set('gender')}>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </Select>
            <Input
              id="employee-date_of_birth"
              label="Date of birth"
              type="date"
              max={maxDateOfBirth()}
              value={form.date_of_birth}
              onChange={set('date_of_birth')}
              onBlur={touchField('date_of_birth')}
              error={errorFor('date_of_birth')}
            />
            <Input label="City" value={form.city} onChange={set('city')} placeholder="San Francisco" />
            <Input label="Country" value={form.country} onChange={set('country')} />
            <Input label="Address" wrapperClass="sm:col-span-2" value={form.address} onChange={set('address')} placeholder="123 Market Street" />
          </div>
        </div>

        <div>
          <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Role & employment</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select label="Department" value={form.department_id} onChange={set('department_id')}>
              <option value="">Unassigned</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
            <Input
              id="employee-designation"
              label="Job title"
              required
              value={form.designation}
              onChange={set('designation')}
              onBlur={touchField('designation')}
              error={errorFor('designation')}
              placeholder="Product Designer"
            />
            <Select label="Employment type" value={form.employment_type} onChange={set('employment_type')}>
              {EMP_TYPES.map((t) => <option key={t} value={t}>{capitalize(t)}</option>)}
            </Select>
            <Select label="Status" value={form.status} onChange={set('status')}>
              {STATUSES.map((s) => <option key={s} value={s}>{capitalize(s)}</option>)}
            </Select>
            <Input
              id="employee-join_date"
              label="Start date"
              type="date"
              required
              value={form.join_date}
              onChange={set('join_date')}
              onBlur={touchField('join_date')}
              error={errorFor('join_date')}
            />
            <Field
              label="Annual salary (INR)"
              required
              htmlFor="employee-salary"
              error={errorFor('salary')}
              errorId="employee-salary-error"
              hint={`Allowed range: ${formatIndianSalary(SALARY_MIN)} – ${formatIndianSalary(SALARY_MAX)}.`}
            >
              <div className="flex items-center gap-2">
                <input
                  id="employee-salary"
                  type="text"
                  inputMode="numeric"
                  className={clsx(
                    'input',
                    errorFor('salary') && 'border-rose-300 focus:border-rose-400 focus:ring-rose-500/10'
                  )}
                  value={salaryFocused ? form.salary : formatIndianSalary(form.salary)}
                  onFocus={() => setSalaryFocused(true)}
                  onChange={set('salary')}
                  onPaste={pasteSanitized('salary')}
                  onBlur={() => {
                    touchField('salary')();
                    setSalaryFocused(false);
                  }}
                  onWheel={(e) => e.currentTarget.blur()}
                  aria-invalid={errorFor('salary') ? 'true' : undefined}
                  aria-describedby={errorFor('salary') ? 'employee-salary-error' : undefined}
                  placeholder="5000"
                />
                <button
                  type="button"
                  className="btn-secondary h-10 w-10 shrink-0 p-0 text-lg"
                  aria-label="Decrease salary"
                  disabled={!form.salary || Number(form.salary) <= SALARY_MIN}
                  onClick={() => adjustSalary(-1)}
                >
                  −
                </button>
                <button
                  type="button"
                  className="btn-secondary h-10 w-10 shrink-0 p-0 text-lg"
                  aria-label="Increase salary"
                  disabled={Boolean(form.salary) && Number(form.salary) >= SALARY_MAX}
                  onClick={() => adjustSalary(1)}
                >
                  +
                </button>
              </div>
            </Field>
          </div>
        </div>

        <div>
          <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">About & avatar</h3>
          <Field label="Short bio" htmlFor="employee-bio">
            <textarea id="employee-bio" name="bio" className="input min-h-[84px] resize-y" value={form.bio} onChange={set('bio')} placeholder="A sentence or two about this person…" />
          </Field>
          <div className="mt-4">
            <p className="label">Avatar colour</p>
            <div className="flex flex-wrap gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, avatar_color: c }))}
                  className={clsx('h-8 w-8 rounded-full bg-gradient-to-br transition', TONE[c].grad, form.avatar_color === c ? 'ring-2 ring-ink-900 ring-offset-2' : 'opacity-70 hover:opacity-100')}
                  aria-label={c}
                />
              ))}
            </div>
          </div>
        </div>

        {!editing && (
          <div className="rounded-2xl border border-violet-100 bg-violet-50/50 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="grid h-8 w-8 place-items-center rounded-xl bg-violet-600 text-white shadow-sm">
                  <KeyRound size={15} />
                </div>
                <div>
                  <h3 className="text-[12.5px] font-bold text-ink-900">Workspace login required</h3>
                  <p className="text-[11px] text-slate-500">Every employee can sign in with their work email and password</p>
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 border-t border-violet-100/80 pt-3.5 sm:grid-cols-2">
              <div>
                <Input
                  label="Initial password"
                  type="password"
                  autoComplete="new-password"
                  icon={Lock}
                  id="employee-password"
                  required
                  nativeRequired
                  value={form.password}
                  onChange={set('password')}
                  onBlur={touchField('password')}
                  error={errorFor('password')}
                  placeholder="Min. 8 characters"
                />
              </div>
              <div>
                <div>
                  <p className="label">Workspace role</p>
                  <div className="flex h-10 items-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-[13px] font-semibold text-ink-800">
                    Employee (Self-service only)
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 sm:col-span-2">
                Login will use their work email: <strong className="text-ink-800">{form.email || '—'}</strong>.
              </p>
            </div>
          </div>
        )}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Profile drawer                                                     */
/* ------------------------------------------------------------------ */
function ProfileModal({ id, onClose, onEdit, manager }) {
  const { can } = useAuth();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [docSummary, setDocSummary] = useState(null);
  const [docUid, setDocUid] = useState(null);

  useEffect(() => {
    api.get(`/employees/${id}`).then(setData).catch(() => {}).finally(() => setLoading(false));
  }, [id]);

  const canViewDocuments = can('documents.view');

  useEffect(() => {
    if (tab !== 'documents' || !canViewDocuments) return;
    let cancelled = false;
    api
      .get(`/documents/employee/${id}/summary`)
      .then((res) => !cancelled && setDocSummary(res))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tab, id, canViewDocuments]);

  const emp = data?.employee;
  const att = data?.attendanceStats;

  return (
    <>
    <Modal open onClose={onClose} size="xl" title={emp ? `${emp.first_name} ${emp.last_name}` : 'Employee profile'} subtitle={emp ? `${emp.designation} · ${emp.department_name || 'Unassigned'}` : 'Loading…'} icon={Users}
      footer={manager && emp ? <Button variant="primary" icon={Pencil} onClick={() => onEdit(emp)}>Edit employee</Button> : null}
    >
      {loading || !emp ? (
        <LoadingBlock label="Loading profile…" className="py-16" />
      ) : (
        <div className="space-y-5">
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-ink-900 via-ink-800 to-brand-900 p-5 text-white">
            <div className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-brand-500/30 blur-3xl" />
            <div className="relative flex flex-wrap items-center gap-4">
              <Avatar name={`${emp.first_name} ${emp.last_name}`} color={emp.avatar_color} size="xl" ring />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-xl font-bold">{emp.first_name} {emp.last_name}</h3>
                  <Badge status={emp.status}>{capitalize(emp.status)}</Badge>
                </div>
                <p className="mt-1 text-[12.5px] text-white/60">{emp.designation} · {emp.department_name || 'Unassigned'}</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-white/50">
                  <span className="flex items-center gap-1.5"><Mail size={12} /> {emp.email}</span>
                  <span className="flex items-center gap-1.5"><Phone size={12} /> {emp.phone || '—'}</span>
                  <span className="flex items-center gap-1.5"><MapPin size={12} /> {emp.city || '—'}, {emp.country}</span>
                </div>
              </div>
              <div className="text-right">
                <p className="text-[10px] uppercase tracking-wider text-white/40">Employee ID</p>
                <p className="font-mono text-[12px] font-semibold text-white/80">{emp.employee_code}</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              {
                label: 'Attendance rate',
                value: Number(att.eligibleWorkingDays) === 0 ? 'N/A' : att.attendanceRate == null ? '— %' : `${att.attendanceRate}%`,
                sub: Number(att.eligibleWorkingDays) === 0
                    ? 'No eligible working days this month'
                    : Number(att.daysRecorded) === 0
                      ? 'No attendance records yet'
                    : `${att.attended} of ${att.eligibleWorkingDays} eligible days this month`,
                icon: Clock3,
                tone: 'text-emerald-600 bg-emerald-50',
              },
              { label: 'Avg. hours', value: `${att.avg_hours}h`, sub: 'per working day', icon: BriefcaseBusiness, tone: 'text-brand-600 bg-brand-50' },
              { label: 'Annual salary', value: fmtMoney(emp.salary, true), sub: emp.employment_type, icon: Wallet, tone: 'text-violet-600 bg-violet-50' },
              { label: 'Tenure', value: `${Math.max(0, Math.floor((new Date() - new Date(emp.join_date)) / 31557600000))}y`, sub: `since ${fmtDate(emp.join_date, { month: 'short', year: 'numeric' })}`, icon: CalendarDays, tone: 'text-amber-600 bg-amber-50' },
            ].map((x) => (
              <div key={x.label} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3.5">
                <div className={clsx('mb-2 grid h-8 w-8 place-items-center rounded-lg', x.tone)}><x.icon size={15} /></div>
                <p className="font-display text-[15px] font-bold text-ink-900">{x.value}</p>
                <p className="text-[10.5px] text-slate-400">{x.label} · {x.sub}</p>
              </div>
            ))}
          </div>

          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { key: 'overview', label: 'Overview' },
              { key: 'attendance', label: 'Attendance', count: data.attendance.length },
              { key: 'leaves', label: 'Leave', count: data.leaves.length },
              { key: 'payroll', label: 'Payroll', count: data.payroll.length },
              ...(canViewDocuments ? [{ key: 'documents', label: 'Documents', count: docSummary?.summary?.total ?? 0 }] : []),
            ]}
          />

          {tab === 'overview' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-3.5 rounded-xl border border-slate-100 p-4">
                <h4 className="text-[12px] font-bold uppercase tracking-wide text-slate-400">Details</h4>
                {[
                  ['Department', emp.department_name || 'Unassigned'],
                  ['Employment', capitalize(emp.employment_type)],
                  ['Joined', fmtDate(emp.join_date)],
                  ['Date of birth', fmtDate(emp.date_of_birth)],
                  ['Gender', capitalize(emp.gender)],
                  ['Address', [emp.address, emp.city, emp.country].filter(Boolean).join(', ') || '—'],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-start justify-between gap-4 text-[12.5px]">
                    <span className="text-slate-400">{k}</span>
                    <span className="text-right font-medium text-ink-700">{v}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-slate-100 p-4">
                <h4 className="text-[12px] font-bold uppercase tracking-wide text-slate-400">About</h4>
                <p className="mt-3 text-[13px] leading-relaxed text-slate-500">{emp.bio || 'No bio added yet.'}</p>
                <div className="mt-5">
                  <div className="mb-2 flex items-center justify-between text-[11.5px]">
                    <span className="font-medium text-slate-500">Leave taken this year</span>
                    <span className="font-semibold text-ink-700">{(data.leaveTotals || []).reduce((a, b) => a + Number(b.days), 0)} days</span>
                  </div>
                  <Progress value={Math.min(100, ((data.leaveTotals || []).reduce((a, b) => a + Number(b.days), 0) / 24) * 100)} />
                </div>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {(data.leaveTotals || []).map((l) => <Badge key={l.type} tone="indigo" dot={false}>{capitalize(l.type)} · {l.days}d</Badge>)}
                </div>
              </div>
            </div>
          )}

          {tab === 'attendance' && (
            <div className="overflow-hidden rounded-xl border border-slate-100">
              <table className="w-full">
                <thead className="bg-slate-50"><tr>
                  <th className="table-head">Date</th><th className="table-head">Check in</th><th className="table-head">Check out</th><th className="table-head">Hours</th><th className="table-head">Status</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.attendance.length === 0 && <tr><td colSpan="5" className="px-5 py-8 text-center text-sm text-slate-400">No attendance recorded yet.</td></tr>}
                  {data.attendance.map((a) => (
                    <tr key={a.id}>
                      <td className="table-cell">{fmtDate(a.date, { weekday: 'short', month: 'short', day: 'numeric' })}</td>
                      <td className="table-cell">{fmtTime(a.check_in)}</td>
                      <td className="table-cell">{fmtTime(a.check_out)}</td>
                      <td className="table-cell font-semibold text-ink-800">{a.work_hours ? `${a.work_hours}h` : '—'}</td>
                      <td className="table-cell"><Badge status={a.status}>{capitalize(a.status)}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'leaves' && (
            <div className="space-y-2.5">
              {data.leaves.length === 0 && <p className="py-8 text-center text-sm text-slate-400">No leave history.</p>}
              {data.leaves.map((l) => (
                <div key={l.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-100 p-3.5">
                  <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-50 text-brand-600"><CalendarDays size={16} /></div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-semibold capitalize text-ink-800">{l.type} leave</p>
                    <p className="text-[11px] text-slate-400">{fmtDateRange(l.start_date, l.end_date)} · {l.days}d</p>
                  </div>
                  <Badge status={l.status}>{l.status}</Badge>
                </div>
              ))}
            </div>
          )}

          {tab === 'payroll' && (
            <div className="overflow-hidden rounded-xl border border-slate-100">
              <table className="w-full">
                <thead className="bg-slate-50"><tr>
                  <th className="table-head">Month</th><th className="table-head">Basic</th><th className="table-head">Allowances</th><th className="table-head">Deductions</th><th className="table-head">Net</th><th className="table-head">Status</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.payroll.length === 0 && <tr><td colSpan="6" className="px-5 py-8 text-center text-sm text-slate-400">No payslips yet.</td></tr>}
                  {data.payroll.map((p) => (
                    <tr key={p.id}>
                      <td className="table-cell font-medium text-ink-800">{p.month}</td>
                      <td className="table-cell">{fmtMoney(p.basic)}</td>
                      <td className="table-cell text-emerald-600">+{fmtMoney(p.allowances)}</td>
                      <td className="table-cell text-rose-500">−{fmtMoney(p.deductions)}</td>
                      <td className="table-cell font-semibold text-ink-900">{fmtMoney(p.net_pay)}</td>
                      <td className="table-cell"><Badge status={p.status}>{p.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'documents' && (
            <div className="space-y-4">
              {!docSummary ? (
                <LoadingBlock label="Loading documents…" className="py-12" />
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[
                      ['Total', docSummary.summary.total, 'text-ink-900'],
                      ['Verified', docSummary.summary.verified, 'text-emerald-600'],
                      ['Pending', docSummary.summary.pending, 'text-amber-600'],
                      ['Expired', docSummary.summary.expired, 'text-rose-600'],
                      ['Missing', docSummary.summary.missing, 'text-slate-600'],
                    ].map(([label, value, tone]) => (
                      <div key={label} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
                        <p className={clsx('mt-0.5 font-display text-[18px] font-extrabold', tone)}>{value}</p>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-[12px] font-bold text-ink-900"><FileText size={14} /> Central document history</p>
                    {docSummary.summary.complete ? (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10.5px] font-semibold text-emerald-700">Required file complete</span>
                    ) : (
                      <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10.5px] font-semibold text-amber-700">Required file incomplete</span>
                    )}
                  </div>

                  <div className="space-y-2">
                    {docSummary.documents?.length ? (
                      docSummary.documents.slice(0, 20).map((doc) => (
                        <DocumentRow key={doc.uid} doc={doc} showEmployee={false} onOpen={(d) => setDocUid(d.uid)} />
                      ))
                    ) : (
                      <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-[12px] text-slate-400">No documents recorded for this employee yet.</p>
                    )}
                  </div>

                  {docSummary.required?.length > 0 && (
                    <div className="rounded-xl border border-slate-100 p-4">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Required documents</p>
                      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {docSummary.required.map((row) => (
                          <div key={row.category_id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-2">
                            <span className="truncate text-[11.5px] text-ink-700">{row.category_name}</span>
                            <Badge status={row.status === 'verified' ? 'active' : row.status === 'pending' ? 'pending' : 'inactive'}>{row.status}</Badge>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <Link to="/documents/my" className="btn-secondary px-3 py-2 text-[11.5px]">Open my documents</Link>
                    {can('documents.manage') && <Link to="/documents/all" className="btn-secondary px-3 py-2 text-[11.5px]">All documents</Link>}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
    <DocumentDetailModal open={Boolean(docUid)} uid={docUid} onClose={() => setDocUid(null)} />
    </>
  );
}
