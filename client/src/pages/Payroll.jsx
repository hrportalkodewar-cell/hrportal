import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import {
  BadgeCheck,
  Banknote,
  CalendarDays,
  Check,
  CircleDollarSign,
  Clock3,
  FileText,
  Plus,
  Receipt,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, currentMonth, fmtDate, fmtMoney, fmtTime, monthLabel } from '../lib/api';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  LoadingBlock,
  Modal,
  SectionTitle,
  StatCard,
  capitalize,
} from '../components/ui';

export default function Payroll() {
  const { can } = useAuth();
  return can('payroll.view_all') ? <ManagerPayroll /> : <EmployeePayroll />;
}

/* ------------------------------------------------------------------ */
/*  Manager                                                            */
/* ------------------------------------------------------------------ */
function ManagerPayroll() {
  const toast = useToast();
  const { can } = useAuth();
  const canManage = can('payroll.manage');
  const canApprove = can('payroll.approve') || canManage;
  const [month, setMonth] = useState(currentMonth());
  const [data, setData] = useState({ data: [], totals: {} });
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [paying, setPaying] = useState(null);
  const [slipId, setSlipId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [eligible, setEligible] = useState([]);
  const [cutoffReached, setCutoffReached] = useState(false);
  const [cutoffDate, setCutoffDate] = useState(null);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState([]);
  const [draftEdit, setDraftEdit] = useState(null);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [holidayOpen, setHolidayOpen] = useState(false);
  const [readinessLoading, setReadinessLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({ month });
      if (statusFilter) params.set('status', statusFilter);
      const res = await api.get(`/payroll?${params}`);
      setData(res);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [month, statusFilter, toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!canManage) return;
    setReadinessLoading(true);
    api.get(`/payroll/eligible?month=${month}`)
      .then((res) => {
        setEligible(res.employees || []);
        setSelectedEmployeeIds((res.employees || []).map((employee) => employee.id));
        setCutoffReached(Boolean(res.cutoffReached));
        setCutoffDate(res.cutoffDate || null);
        setReadinessLoading(false);
      })
      .catch((err) => {
        setEligible([]);
        setCutoffReached(false);
        setReadinessLoading(false);
        toast.error(err.message);
      });
  }, [month, canManage, toast]);

  const totals = data.totals || {};
  const rows = data.data || [];
  const canGeneratePayroll = month <= currentMonth();
  const generationDisabledReason = canGeneratePayroll
    ? undefined
    : 'Payroll can only be generated for the current or a previous month.';

  const generate = async () => {
    if (!readinessLoading && eligible.length && !selectedEmployeeIds.length) {
      toast.error('Select at least one eligible employee.');
      return;
    }
    setGenerating(true);
    try {
      const res = await api.post('/payroll/generate', {
        month,
        employeeIds: readinessLoading ? [] : selectedEmployeeIds,
      });
      toast.success(res.message);
      setGenerateOpen(false);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setGenerating(false);
    }
  };

  const previewEarnings = async () => {
    setPreviewLoading(true);
    try {
      setPreview(await api.get('/payroll/preview'));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPreviewLoading(false);
    }
  };

  const saveDraft = async (event) => {
    event?.preventDefault();
    try {
      await api.patch(`/payroll/${draftEdit.id}/draft`, draftEdit);
      toast.success('Draft payroll recalculated.');
      setDraftEdit(null);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const pay = async (row) => {
    const paymentReference = window.prompt('Enter payment reference', '');
    if (!paymentReference?.trim()) return;
    setPaying(row.id);
    try {
      await api.patch(`/payroll/${row.id}/pay`, { paymentReference: paymentReference.trim() });
      toast.success(`Payslip for ${row.first_name} marked as paid.`);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPaying(null);
    }
  };
  const approve = async (row) => {
    setPaying(row.id);
    try {
      await api.patch(`/payroll/${row.id}/approve`);
      toast.success(`Payslip for ${row.first_name} approved.`);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPaying(null);
    }
  };
  const approvalDisabledReason = (row) => {
    if (row.month >= currentMonth())
      return 'Payroll can only be approved after the selected month has completed.';
    return undefined;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-500">Compensation</p>
          <h1 className="mt-1 font-display text-[24px] font-extrabold tracking-tight text-ink-900">Payroll</h1>
          <p className="mt-1 text-[13px] text-slate-500">Generate payslips, track payments and keep compensation crystal clear.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <input id="payroll-month" name="month" aria-label="Payroll month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="input w-auto py-2.5 text-[13px]" />
          {canManage && (
            <>
              <Button variant="secondary" icon={CircleDollarSign} loading={previewLoading} onClick={previewEarnings}>Preview through today</Button>
              <Button variant="secondary" icon={CalendarDays} onClick={() => setHolidayOpen(true)}>Public holidays</Button>
              <Button variant="primary" icon={Plus} disabled={!canGeneratePayroll} title={generationDisabledReason} onClick={() => setGenerateOpen(true)}>Generate payroll</Button>
            </>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Total payroll" value={fmtMoney(totals.net, true)} sub={`${monthLabel(month)} · net`} icon={Wallet} tone="indigo" />
        <StatCard label="Gross pay" value={fmtMoney(totals.gross, true)} sub={`${totals.count || 0} employees`} icon={Banknote} tone="emerald" />
        <StatCard label="Paid" value={totals.paid || 0} sub="Payslips completed" icon={BadgeCheck} tone="sky" />
        <StatCard label="Pending" value={totals.pending || 0} sub="Awaiting payment" icon={Clock3} tone="amber" />
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { key: '', label: 'All payslips' },
              { key: 'paid', label: 'Paid' },
              { key: 'approved', label: 'Approved' },
              { key: 'draft', label: 'Draft' },
            ].map((f) => (
              <button
                key={f.key}
                onClick={() => setStatusFilter(f.key)}
                className={clsx('rounded-lg px-3 py-1.5 text-[11.5px] font-semibold transition', statusFilter === f.key ? 'bg-ink-900 text-white' : 'bg-slate-100 text-slate-500 hover:text-ink-800')}
              >
                {f.label}
              </button>
            ))}
          </div>
          <p className="text-[11.5px] text-slate-400">
            Deductions this month <span className="ml-1 font-semibold text-ink-700">{fmtMoney(totals.deductions)}</span>
          </p>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4">
          <SectionTitle title={`${monthLabel(month)} payslips`} description={`${rows.length} employee${rows.length === 1 ? '' : 's'} on this run`} />
          <div className="hidden items-center gap-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[10.5px] font-bold uppercase tracking-wide text-emerald-600 sm:flex">
            <TrendingUp size={12} /> {totals.count ? Math.round((totals.paid / totals.count) * 100) : 0}% paid
          </div>
        </div>
        {loading ? (
          <LoadingBlock label="Loading payroll…" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title="No payroll for this month"
            description={`Payroll hasn’t been generated for ${monthLabel(month)} yet. Create it in one click based on current salaries.`}
            action={canManage ? <Button variant="primary" icon={Sparkles} disabled={!canGeneratePayroll} title={generationDisabledReason} onClick={() => setGenerateOpen(true)}>Generate payroll</Button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px]">
              <thead className="border-y border-slate-100 bg-slate-50/60">
                <tr>
                  <th className="table-head">Employee</th>
                  <th className="table-head">Department</th>
                  <th className="table-head">Basic</th>
                  <th className="table-head">Allowances</th>
                  <th className="table-head">Bonus</th>
                  <th className="table-head">LOP days</th>
                  <th className="table-head">LOP deduction</th>
                  <th className="table-head">Deductions</th>
                  <th className="table-head">Net pay</th>
                  <th className="table-head">Status</th>
                  <th className="table-head text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((p) => (
                  <tr key={p.id} className="group transition hover:bg-slate-50/60">
                    <td className="table-cell">
                      <div className="flex items-center gap-3">
                        <Avatar name={`${p.first_name} ${p.last_name}`} color={p.avatar_color} size="sm" />
                        <div>
                          <p className="text-[13px] font-semibold text-ink-900">{p.first_name} {p.last_name}</p>
                          <p className="text-[11px] text-slate-400">{p.employee_code}</p>
                        </div>
                      </div>
                    </td>
                    <td className="table-cell">{p.department_name || '—'}</td>
                    <td className="table-cell">{fmtMoney(p.basic)}</td>
                    <td className="table-cell text-emerald-600">+{fmtMoney(p.allowances)}</td>
                    <td className="table-cell text-emerald-600">{Number(p.bonus) ? `+${fmtMoney(p.bonus)}` : '—'}</td>
                    <td className="table-cell">{Number(p.lop_days || 0)}</td>
                    <td className="table-cell text-rose-500">{fmtMoney(p.lop_deduction || 0)}</td>
                    <td className="table-cell text-rose-500">−{fmtMoney(p.deductions)}</td>
                    <td className="table-cell"><span className="font-display text-[14px] font-bold text-ink-900">{fmtMoney(p.net_pay)}</span></td>
                    <td className="table-cell">
                      <Badge status={p.status}>{capitalize(p.status)}</Badge>
                      {p.status === 'draft' && Number(p.unresolved_attendance_days) > 0 && (
                        <p className="mt-1 text-[10px] font-semibold text-amber-700">
                          {p.unresolved_attendance_days} attendance day(s) not recorded
                        </p>
                      )}
                    </td>
                    <td className="table-cell">
                      <div className="flex items-center justify-end gap-1.5">
                        <button onClick={() => setSlipId(p.id)} className="icon-btn h-8 w-8" title="View payslip"><FileText size={14} /></button>
                        {p.status === 'draft' && canManage && (
                          <button
                            onClick={() => setDraftEdit({
                              ...p,
                              hra: p.monthly_hra_snapshot ?? p.hra,
                              special_allowance: p.monthly_special_allowance_snapshot ?? p.special_allowance,
                              other_allowance: p.monthly_other_allowance_snapshot ?? p.other_allowance,
                            })}
                            className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-ink-700 transition hover:bg-slate-200"
                            title="Edit draft amounts"
                          >
                            <TrendingUp size={14} />
                          </button>
                        )}
                        {p.status === 'draft' && canApprove && (
                          <button
                            onClick={() => approve(p)}
                            disabled={paying === p.id || Boolean(approvalDisabledReason(p))}
                            className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-700 transition hover:bg-brand-100 disabled:opacity-50"
                            title={approvalDisabledReason(p) || 'Approve payroll'}
                          >
                            <BadgeCheck size={14} />
                          </button>
                        )}
                        {p.status === 'approved' && canManage && (
                          <button
                            onClick={() => pay(p)}
                            disabled={paying === p.id}
                            className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
                            title="Mark as paid"
                          >
                            <Check size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(draftEdit)}
        onClose={() => setDraftEdit(null)}
        title="Edit draft payroll"
        subtitle="Correct authorized earnings and deductions, then recalculate."
        icon={Wallet}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDraftEdit(null)}>Cancel</Button>
            <Button variant="primary" onClick={saveDraft}>Save & recalculate</Button>
          </>
        }
      >
        {draftEdit && (
          <form onSubmit={saveDraft} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              ['hra', 'Monthly HRA'],
              ['special_allowance', 'Monthly special allowance'],
              ['other_allowance', 'Monthly other allowance'],
              ['bonus', 'Bonus'],
              ['incentives', 'Incentives'],
              ['overtime', 'Overtime pay'],
              ['pf', 'Provident Fund'],
              ['esi', 'ESI'],
              ['professional_tax', 'Professional Tax'],
              ['tds', 'TDS'],
              ['loan_deduction', 'Loan / Advance'],
              ['other_deduction', 'Other deduction'],
            ].map(([field, label]) => (
              <label key={field} className="text-[11.5px] font-semibold text-slate-600">
                {label}
                <input
                  type="number"
                  min="0"
                  step={field === 'lop_percent' ? '0.01' : '1'}
                  value={draftEdit[field] ?? 0}
                  onChange={(e) => setDraftEdit((current) => ({ ...current, [field]: e.target.value }))}
                  className="input mt-1"
                />
              </label>
            ))}
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        title="Earnings preview"
        subtitle="Estimated basic earnings through today; this preview is not a payslip."
        icon={CircleDollarSign}
        size="lg"
      >
        {preview && (
          <div className="space-y-3">
            <div className="rounded-xl bg-brand-50 p-4 text-[12px] text-brand-800">
              Cutoff: <strong>{preview.cutoffDate}</strong> · {preview.month} · {preview.scheduledWorkingDays} scheduled working days in the full month
            </div>
            <div className="max-h-[55vh] space-y-2 overflow-y-auto">
              {preview.employees.map((employee) => (
                <div key={employee.employee_id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[12px] font-semibold text-ink-800">
                        {employee.first_name} {employee.last_name} · {employee.employee_code}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {employee.payable_days} payable of {employee.scheduled_working_days} weekdays
                        {employee.public_holiday_days ? ` · ${employee.public_holiday_days} public holiday(s)` : ''}
                        {employee.paid_leave_days ? ` · ${employee.paid_leave_days} paid leave day(s)` : ''}
                      </p>
                    </div>
                    <span className="text-[13px] font-bold text-ink-900">{fmtMoney(employee.estimated_basic)}</span>
                  </div>
                  {employee.missing_attendance_days > 0 && (
                    <p className="mt-2 text-[11px] text-amber-700">
                      {employee.missing_attendance_days} missing attendance day(s): {employee.missing_attendance_dates.join(', ')}
                    </p>
                  )}
                </div>
              ))}
              {preview.employees.length === 0 && <p className="py-6 text-center text-[12px] text-slate-500">No eligible employees for this preview.</p>}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        title="Generate payroll"
        subtitle={`Create payslips for ${monthLabel(month)}`}
        icon={Sparkles}
        size="sm"
        footer={<><Button variant="secondary" onClick={() => setGenerateOpen(false)}>Cancel</Button><Button variant="primary" loading={generating} disabled={!canGeneratePayroll} title={generationDisabledReason} onClick={generate} icon={Sparkles}>Generate payslips</Button></>}
      >
        <p className="text-[13px] leading-relaxed text-slate-500">
          This creates a draft for the selected month using the current salary. Unrecorded attendance dates are provisionally treated as paid and flagged for review; confirmed absences and unpaid leave reduce pay. Recalculate and resolve attendance and pending leave before approval after month-end. Payment is also available only after month-end.
        </p>
        <div className="mt-4 rounded-xl bg-brand-50 p-4">
          <div className="flex items-center justify-between text-[12px]"><span className="text-brand-700">Payroll month</span><span className="font-bold text-brand-800">{monthLabel(month)}</span></div>
          <div className="mt-2 flex items-center justify-between text-[12px]"><span className="text-brand-700">Calculated through</span><span className="font-bold text-brand-800">{cutoffDate || '—'} · {cutoffReached ? 'available' : 'future month'}</span></div>
          <div className="mt-2 flex items-center justify-between text-[12px]"><span className="text-brand-700">Eligible employees</span><span className="font-bold text-brand-800">{eligible.length}</span></div>
        </div>
        <div className="mt-4 max-h-48 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
          <label className="flex items-center gap-2 text-[12px] font-semibold text-ink-700">
            <input
              type="checkbox"
              checked={eligible.length > 0 && selectedEmployeeIds.length === eligible.length}
              onChange={(e) => setSelectedEmployeeIds(e.target.checked ? eligible.map((employee) => employee.id) : [])}
              className="h-4 w-4 rounded"
            />
            Select all eligible employees
          </label>
          {eligible.map((employee) => (
            <label key={employee.id} className="flex items-center gap-2 text-[12px] text-slate-600">
              <input
                type="checkbox"
                checked={selectedEmployeeIds.includes(employee.id)}
                onChange={(e) => setSelectedEmployeeIds((current) =>
                  e.target.checked ? [...current, employee.id] : current.filter((id) => id !== employee.id)
                )}
                className="h-4 w-4 rounded"
              />
              {employee.first_name} {employee.last_name} · {employee.employee_code}
            </label>
          ))}
        </div>
      </Modal>

      <PublicHolidayManager open={holidayOpen} onClose={() => setHolidayOpen(false)} />
      {slipId && <PayslipModal id={slipId} onClose={() => setSlipId(null)} />}
    </div>
  );
}

function PublicHolidayManager({ open, onClose }) {
  const toast = useToast();
  const [holidays, setHolidays] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [holidayDate, setHolidayDate] = useState('');
  const [name, setName] = useState('');

  const loadHolidays = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get('/payroll/holidays');
      setHolidays(response.data || []);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (open) loadHolidays();
  }, [open, loadHolidays]);

  const addHoliday = async (event) => {
    event.preventDefault();
    if (!holidayDate || !name.trim()) {
      toast.error('Enter a holiday date and name.');
      return;
    }
    setSaving(true);
    try {
      await api.post('/payroll/holidays', { holidayDate, name: name.trim() });
      toast.success('Public holiday added.');
      setHolidayDate('');
      setName('');
      await loadHolidays();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const removeHoliday = async (holiday) => {
    const date = String(holiday.holiday_date).slice(0, 10);
    if (!window.confirm(`Remove ${holiday.name} (${date}) from the holiday calendar?`)) return;
    try {
      await api.del(`/payroll/holidays/${holiday.id}`);
      toast.success('Public holiday removed.');
      await loadHolidays();
    } catch (error) {
      toast.error(error.message);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Public holidays"
      subtitle="Weekday holidays are paid and included in the monthly divisor."
      icon={CalendarDays}
      size="md"
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}
    >
      <form onSubmit={addHoliday} className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1.5fr_auto] sm:items-end">
        <label className="text-[11.5px] font-semibold text-slate-600">
          Holiday date
          <input
            type="date"
            value={holidayDate}
            onChange={(event) => setHolidayDate(event.target.value)}
            className="input mt-1"
            required
          />
        </label>
        <label className="text-[11.5px] font-semibold text-slate-600">
          Holiday name
          <input
            type="text"
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="input mt-1"
            placeholder="Public holiday"
            required
          />
        </label>
        <Button type="submit" variant="primary" loading={saving}>Add holiday</Button>
      </form>

      <div className="mt-5 max-h-72 space-y-2 overflow-y-auto">
        {loading ? (
          <LoadingBlock label="Loading holidays…" />
        ) : holidays.length ? (
          holidays.map((holiday) => (
            <div key={holiday.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5">
              <div>
                <p className="text-[12.5px] font-semibold text-ink-800">{holiday.name}</p>
                <p className="text-[11px] text-slate-500">{String(holiday.holiday_date).slice(0, 10)}</p>
              </div>
              <button
                type="button"
                onClick={() => removeHoliday(holiday)}
                className="icon-btn h-8 w-8 hover:bg-rose-50 hover:text-rose-600"
                title={`Remove ${holiday.name}`}
                aria-label={`Remove ${holiday.name}`}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))
        ) : (
          <p className="rounded-xl bg-slate-50 p-4 text-center text-[12px] text-slate-500">
            No public holidays have been added.
          </p>
        )}
      </div>
      <p className="mt-3 text-[10.5px] leading-relaxed text-slate-400">
        Holiday changes affect draft payroll when recalculated. Approved and paid payslips are not changed.
      </p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Employee                                                           */
/* ------------------------------------------------------------------ */
function EmployeePayroll() {
  const [month, setMonth] = useState(currentMonth());
  const [data, setData] = useState({ data: [], totals: {} });
  const [loading, setLoading] = useState(true);
  const [slipId, setSlipId] = useState(null);

  useEffect(() => {
    setLoading(true);
    api.get(`/payroll?month=${month}`).then(setData).catch(() => {}).finally(() => setLoading(false));
  }, [month]);

  const slip = data.data?.[0];
  const gross = slip ? Number(slip.gross_salary ?? (Number(slip.basic) + Number(slip.allowances) + Number(slip.bonus))) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-500">Compensation</p>
          <h1 className="mt-1 font-display text-[24px] font-extrabold tracking-tight text-ink-900">My payroll</h1>
          <p className="mt-1 text-[13px] text-slate-500">Your earnings, allowances and payslips — clear and simple.</p>
        </div>
        <input id="my-payroll-month" name="month" aria-label="Payroll month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="input w-auto py-2.5 text-[13px]" />
      </div>

      {loading ? (
        <LoadingBlock label="Loading your payslip…" />
      ) : !slip ? (
        <Card><EmptyState icon={Receipt} title="No payslip for this month" description={`Payroll for ${monthLabel(month)} hasn’t been processed yet. Check back soon.`} /></Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card className="relative overflow-hidden bg-gradient-to-br from-ink-900 via-ink-800 to-brand-900 p-6 text-white lg:col-span-2">
              <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-brand-500/25 blur-3xl" />
              <div className="pointer-events-none absolute inset-0 opacity-[0.05] surface-grid" />
              <div className="relative">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.16em] text-white/40">{monthLabel(slip.month)} payslip</p>
                    <p className="mt-3 font-display text-[38px] font-extrabold leading-none">{fmtMoney(slip.net_pay)}</p>
                    <p className="mt-2 text-[12px] text-white/50">Net pay · {slip.status === 'paid' ? `paid ${fmtDate(slip.paid_at, { month: 'short', day: 'numeric' })}` : 'payment pending'}</p>
                  </div>
                  <div className={clsx('rounded-xl px-3 py-1.5 text-[11px] font-bold', slip.status === 'paid' ? 'bg-emerald-400/15 text-emerald-300' : 'bg-amber-400/15 text-amber-300')}>
                    {capitalize(slip.status)}
                  </div>
                </div>
                <div className="mt-6 grid grid-cols-3 gap-3 border-t border-white/10 pt-4">
                  <div><p className="text-[10px] uppercase tracking-wider text-white/35">Gross</p><p className="mt-1 font-display text-[15px] font-bold">{fmtMoney(gross)}</p></div>
                  <div><p className="text-[10px] uppercase tracking-wider text-white/35">Deductions</p><p className="mt-1 font-display text-[15px] font-bold">{fmtMoney(slip.deductions)}</p></div>
                  <div><p className="text-[10px] uppercase tracking-wider text-white/35">Employee</p><p className="mt-1 font-display text-[15px] font-bold">{slip.employee_code}</p></div>
                </div>
              </div>
            </Card>

            <Card className="p-6">
              <SectionTitle title="Breakdown" description="How this month adds up" />
              <div className="mt-5 space-y-4">
                {[
                  { label: 'Basic salary', value: slip.basic, color: '#6366f1' },
                  { label: 'Allowances', value: slip.allowances, color: '#10b981' },
                  { label: 'Bonus', value: slip.bonus, color: '#8b5cf6' },
                  { label: 'Deductions', value: -slip.deductions, color: '#fb7185' },
                ].map((b) => (
                  <div key={b.label}>
                    <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
                      <span className="flex items-center gap-1.5 text-slate-500"><span className="h-2 w-2 rounded-full" style={{ background: b.color }} />{b.label}</span>
                      <span className={clsx('font-semibold', Number(b.value) < 0 ? 'text-rose-500' : 'text-ink-800')}>{Number(b.value) < 0 ? '−' : ''}{fmtMoney(Math.abs(Number(b.value)))}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full" style={{ width: `${Math.min(100, (Math.abs(Number(b.value)) / (gross || 1)) * 100)}%`, background: b.color }} />
                    </div>
                  </div>
                ))}
              </div>
              <Button variant="primary" className="mt-6 w-full" icon={FileText} onClick={() => setSlipId(slip.id)}>View full payslip</Button>
            </Card>
          </div>

          <Card className="p-5 sm:p-6">
            <SectionTitle title="Payment details" description="Everything on this run" />
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                { icon: Wallet, label: 'Net pay', value: fmtMoney(slip.net_pay) },
                { icon: Banknote, label: 'Basic', value: fmtMoney(slip.basic) },
                { icon: CircleDollarSign, label: 'Allowances', value: fmtMoney(slip.allowances) },
                { icon: Clock3, label: 'Payment date', value: slip.paid_at ? fmtDate(slip.paid_at) : 'Pending' },
              ].map((x) => (
                <div key={x.label} className="rounded-xl bg-slate-50 p-3.5">
                  <x.icon size={16} className="text-brand-500" />
                  <p className="mt-2 font-display text-[14px] font-bold text-ink-900">{x.value}</p>
                  <p className="text-[10.5px] text-slate-400">{x.label}</p>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}

      {slipId && <PayslipModal id={slipId} onClose={() => setSlipId(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Payslip                                                            */
/* ------------------------------------------------------------------ */
function PayslipModal({ id, onClose }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get(`/payroll/${id}/payslip`).then(setData).catch(() => {});
  }, [id]);

  const slip = data?.payslip;
  const emp = data?.employee;
  const gross = slip ? Number(slip.gross_salary ?? (Number(slip.basic) + Number(slip.allowances) + Number(slip.bonus))) : 0;
  const printPayslip = () => {
    const previousTitle = document.title;
    const employeeName = `${emp?.first_name || ''} ${emp?.last_name || ''}`.trim();
    const restoreTitle = () => {
      document.title = previousTitle;
      document.body.classList.remove('payslip-printing');
      window.removeEventListener('afterprint', restoreTitle);
    };

    document.title = `Payslip - ${employeeName} - ${monthLabel(slip.month)}`;
    document.body.classList.add('payslip-printing');
    window.addEventListener('afterprint', restoreTitle, { once: true });
    try {
      window.print();
    } catch (error) {
      restoreTitle();
      throw error;
    }
  };

  return (
    <Modal open onClose={onClose} size="md" title="Payslip" subtitle={slip ? `${monthLabel(slip.month)} · ${emp?.first_name} ${emp?.last_name}` : 'Loading…'} icon={Receipt} containerClassName="payslip-print-container"
      footer={<><Button variant="secondary" onClick={onClose}>Close</Button>{slip && <Button variant="primary" icon={FileText} onClick={printPayslip}>Print / Save PDF</Button>}</>}
    >
      {!data ? (
        <LoadingBlock label="Preparing payslip…" />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 print-area">
          <div className="relative bg-ink-900 px-6 py-5 text-white">
            <div className="pointer-events-none absolute -right-6 -top-10 h-32 w-32 rounded-full bg-brand-500/30 blur-2xl" />
            <div className="relative flex items-start justify-between">
              <div>
                <p className="font-display text-[17px] font-extrabold">Kodewar <span className="text-brand-400">Technologies</span></p>
                <p className="mt-0.5 text-[10.5px] text-white/40">Kodewar Technologies · HR Workspace</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] uppercase tracking-wider text-white/40">Payslip</p>
                <p className="mt-0.5 text-[12px] font-semibold">{monthLabel(slip.month)}</p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 border-b border-slate-100 px-6 py-4">
            <div>
              <p className="text-[10px] uppercase tracking-wide text-slate-400">Employee</p>
              <p className="mt-0.5 text-[13px] font-semibold text-ink-900">{emp?.first_name} {emp?.last_name}</p>
              <p className="text-[11px] text-slate-500">{emp?.designation} · {emp?.employee_code}</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-wide text-slate-400">Period</p>
              <p className="mt-0.5 text-[13px] font-semibold text-ink-900">{monthLabel(slip.month)}</p>
              <p className="text-[11px] capitalize text-slate-500">{slip.status}{slip.paid_at ? ` · ${fmtDate(slip.paid_at)}` : ''}</p>
            </div>
          </div>
          <div className="px-6 py-4">
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Attendance & leave</p>
            <div className="mb-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-slate-50 p-3 text-[11px]">
              {[
                ['Department', slip.department_name || 'Unassigned'],
                ['Joining date', slip.join_date ? fmtDate(slip.join_date) : '—'],
                ['Working days', slip.total_working_days ?? '—'],
                ['Present days', slip.present_days ?? '—'],
                ['Absent days', slip.absent_days ?? '—'],
                ['Weekly offs', slip.weekly_offs ?? '—'],
                ['Public holidays', slip.public_holidays ?? '—'],
                ['Paid leave', slip.paid_leave_days ?? '—'],
                ['Unpaid leave / LOP', slip.lop_leave_days ?? '—'],
                ['Payable days', slip.total_payable_days ?? '—'],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-2">
                  <span className="text-slate-400">{label}</span>
                  <span className="font-semibold text-ink-700">{value}</span>
                </div>
              ))}
            </div>
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Earnings</p>
            <div className="space-y-2.5">
              {[
                ['Basic salary', slip.basic],
                ['HRA', slip.hra],
                ['Special allowance', slip.special_allowance],
                ['Other allowance', slip.other_allowance],
                ['Bonus', slip.bonus],
                ['Incentives', slip.incentives],
                ['Overtime pay', slip.overtime],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between text-[12.5px]">
                  <span className="text-slate-500">{label}</span>
                  <span className="font-semibold text-ink-800">{fmtMoney(value)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-dashed border-slate-200 pt-2.5 text-[12.5px]">
                <span className="font-semibold text-ink-700">Gross earnings</span>
                <span className="font-bold text-ink-900">{fmtMoney(gross)}</span>
              </div>
            </div>
            <p className="mb-3 mt-5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Deductions</p>
            <div className="space-y-2.5">
              {[
                ['Provident Fund', slip.pf],
                ['ESI', slip.esi],
                ['Professional Tax', slip.professional_tax],
                ['TDS', slip.tds],
                [`LOP (${slip.lop_days ? 'prorated through unpaid days' : 'no LOP'})`, slip.lop_deduction],
                ['Loan / Advance', slip.loan_deduction],
                ['Other deductions', slip.other_deduction],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between text-[12.5px]">
                  <span className="text-slate-500">{label}</span>
                  <span className="font-semibold text-rose-500">{Number(value) ? `−${fmtMoney(value)}` : '₹0 / N/A'}</span>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-dashed border-slate-200 pt-2.5 text-[12.5px]">
                <span className="font-semibold text-ink-700">Total deductions</span>
                <span className="font-bold text-rose-500">−{fmtMoney(slip.deductions)}</span>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-between rounded-xl bg-brand-50 px-4 py-3">
              <span className="text-[12.5px] font-semibold text-brand-800">Net pay</span>
              <span className="font-display text-[19px] font-extrabold text-brand-900">{fmtMoney(slip.net_pay)}</span>
            </div>
            {/* <div className="mt-3 flex items-center justify-between text-[10.5px] text-slate-400">
              <span>Payment: <strong className="capitalize text-slate-600">{slip.status}</strong></span>
              <span>Reference: <strong className="text-slate-600">{slip.payment_reference || '—'}</strong></span>
            </div> */}
            {/* <p className="mt-3 text-center text-[10px] leading-relaxed text-slate-400">
              Basic pay = monthly salary ÷ weekdays in month × payable days. Weekday public holidays and approved sick/annual/personal/maternity leave count as payable. Unpaid leave and confirmed absences reduce the payable-day ratio.
            </p> */}
            {/* <p className="mt-4 text-center text-[9.5px] text-slate-400">This is a system-generated payslip from Kodewar Technologies HR. No signature required.</p> */}
          </div>
        </div>
      )}
    </Modal>
  );
}
