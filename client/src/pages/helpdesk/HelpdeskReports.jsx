import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownToLine,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Inbox,
  RotateCcw,
  Timer,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../lib/api';
import {
  Button,
  Card,
  EmptyState,
  LoadingBlock,
  Progress,
  SearchInput,
  SectionTitle,
  Select,
} from '../../components/ui';
import { HelpdeskMetricStrip, HelpdeskPageHeader, StatusPill, formatHours, priorityColor } from './helpdesk-ui';

const EMPTY_SUMMARY = {
  total: 0, open: 0, in_progress: 0, waiting_for_employee: 0, resolved: 0, closed: 0,
  reopened: 0, completed: 0, unresolved: 0, overdue: 0, avg_resolution_hours: 0,
};

const emptyReport = {
  summary: EMPTY_SUMMARY,
  byCategory: [], byStatus: [], byPriority: [], byDepartment: [], byEmployee: [], byAssignee: [],
  aging: [], monthly: [], tickets: [],
};

const emptyFilters = {
  search: '',
  dateFrom: '',
  dateTo: '',
  status: '',
  priority: '',
  categoryId: '',
  departmentId: '',
  assignedTo: '',
};

function ChartCard({ title, description, children, action }) {
  return (
    <Card className="p-5 sm:p-6">
      <SectionTitle title={title} description={description} action={action} />
      <div className="mt-4">{children}</div>
    </Card>
  );
}

function CountList({ rows = [], emptyLabel = 'No data for this period.', limit = 8 }) {
  const max = Math.max(1, ...rows.map((row) => Number(row.count) || 0));
  if (!rows.length) return <p className="py-6 text-center text-[11.5px] text-slate-400">{emptyLabel}</p>;
  return (
    <div className="space-y-2.5">
      {rows.slice(0, limit).map((row, index) => (
        <div key={`${row.name}-${index}`}>
          <div className="flex items-center justify-between gap-3 text-[11.5px]">
            <span className="truncate font-medium text-slate-600">{row.name}</span>
            <span className="shrink-0 font-semibold text-ink-800">{row.count}</span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-brand-500/80" style={{ width: `${Math.max(3, (Number(row.count) / max) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function HelpdeskReports() {
  const toast = useToast();
  const { can } = useAuth();
  const [report, setReport] = useState(emptyReport);
  const [meta, setMeta] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [filters, setFilters] = useState(emptyFilters);

  const setFilter = (patch) => setFilters((prev) => ({ ...prev, ...patch }));

  useEffect(() => {
    api.get('/helpdesk/meta').then(setMeta).catch(() => setMeta(null));
    if (can('departments.view')) {
      api.get('/departments').then((res) => setDepartments(res.data || [])).catch(() => setDepartments([]));
    }
  }, [can]);

  const queryString = useCallback(() => {
    const query = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== '' && value != null) query.set(key, value);
    });
    return query.toString();
  }, [filters]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/helpdesk/reports?${queryString()}`);
      setReport({ ...emptyReport, ...res });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [queryString, toast]);

  useEffect(() => {
    const timer = setTimeout(load, filters.search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, filters.search]);

  const summary = report.summary || EMPTY_SUMMARY;
  const total = Number(summary.total) || 0;
  const completionRate = total ? Math.round((Number(summary.completed || 0) / total) * 100) : 0;
  const aging = report.aging || [];
  const agingTotal = aging.reduce((sum, row) => sum + Number(row.count || 0), 0);
  const priorityData = (report.byPriority || []).map((row) => ({ name: row.name, value: row.count }));
  const statusData = (report.byStatus || []).map((row) => ({ name: row.name, value: row.count }));

  const activeFilters = Object.values(filters).filter(Boolean).length;
  const advancedFilterCount = [filters.status, filters.priority, filters.categoryId, filters.departmentId, filters.assignedTo].filter(Boolean).length;
  const clearFilters = () => setFilters(emptyFilters);

  const exportCsv = async () => {
    setExporting(true);
    try {
      await api.download(`/helpdesk/reports/export?${queryString()}`, 'kodewar-helpdesk-report.csv');
      toast.success('Helpdesk report exported.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  };

  const trend = useMemo(() => (report.monthly || []).map((row) => ({ ...row, unresolved: 0 })), [report.monthly]);

  return (
    <div className="space-y-6">
      <HelpdeskPageHeader title="Helpdesk reports" description="Volume, ageing and resolution across categories, teams and HR representatives.">
        <Button variant="primary" icon={ArrowDownToLine} loading={exporting} onClick={exportCsv}>Export CSV</Button>
      </HelpdeskPageHeader>

      <Card className="overflow-hidden p-0">
        <div className="grid grid-cols-1 gap-3 p-4 lg:grid-cols-[minmax(240px,1fr)_160px_160px_auto] lg:items-end sm:p-5">
          <div>
            <label className="label" htmlFor="helpdesk-report-search">Search reports</label>
            <SearchInput id="helpdesk-report-search" value={filters.search} onChange={(value) => setFilter({ search: value })} placeholder="Ticket, subject or employee…" />
          </div>
          <div>
            <label className="label">From</label>
            <input type="date" className="input" value={filters.dateFrom} onChange={(e) => setFilter({ dateFrom: e.target.value })} />
          </div>
          <div>
            <label className="label">To</label>
            <input type="date" className="input" value={filters.dateTo} onChange={(e) => setFilter({ dateTo: e.target.value })} />
          </div>
          {activeFilters > 0 && <Button size="sm" variant="ghost" icon={RotateCcw} onClick={clearFilters}>Clear filters</Button>}
        </div>

        <details className="group border-t border-slate-100">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 sm:px-5 [&::-webkit-details-marker]:hidden">
            <span>Additional filters</span>
            {advancedFilterCount > 0 && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">{advancedFilterCount} active</span>}
            <ChevronDown size={16} className="ml-auto text-slate-400 transition-transform group-open:rotate-180" />
          </summary>
          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 bg-slate-50/50 p-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 sm:p-5">
            <Select label="Status" value={filters.status} onChange={(e) => setFilter({ status: e.target.value })}>
              <option value="">All statuses</option>
              {(meta?.statuses || []).map((status) => <option key={status.key} value={status.key}>{status.label}</option>)}
            </Select>
            <Select label="Priority" value={filters.priority} onChange={(e) => setFilter({ priority: e.target.value })}>
              <option value="">All priorities</option>
              {(meta?.priorities || []).map((priority) => <option key={priority.key} value={priority.key}>{priority.label}</option>)}
            </Select>
            <Select label="Category" value={filters.categoryId} onChange={(e) => setFilter({ categoryId: e.target.value })}>
              <option value="">All categories</option>
              {(meta?.categories || []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </Select>
            {departments.length > 0 && (
              <Select label="Department" value={filters.departmentId} onChange={(e) => setFilter({ departmentId: e.target.value })}>
                <option value="">All departments</option>
                {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
              </Select>
            )}
            <Select label="Assignee" value={filters.assignedTo} onChange={(e) => setFilter({ assignedTo: e.target.value })}>
              <option value="">Anyone</option>
              <option value="unassigned">Unassigned</option>
              {(meta?.agents || []).map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
            </Select>
          </div>
        </details>
      </Card>

      {loading && !report.tickets.length && !total ? (
        <LoadingBlock label="Building helpdesk report…" />
      ) : total === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="No helpdesk data for this period"
          description="Adjust the date range or filters. Reports update as employees raise and HR resolves requests."
          action={activeFilters > 0 ? <Button variant="secondary" icon={RotateCcw} onClick={clearFilters}>Clear filters</Button> : null}
        />
      ) : (
        <>
          <HelpdeskMetricStrip
            columns={6}
            items={[
              { label: 'Total requests', value: summary.total, icon: Inbox, tone: 'indigo' },
              { label: 'Resolved / closed', value: summary.completed, detail: `${completionRate}% completion`, icon: CheckCircle2, tone: 'emerald' },
              { label: 'Unresolved', value: summary.unresolved, detail: `${summary.overdue || 0} overdue`, icon: Clock3, tone: 'amber' },
              { label: 'Reopened', value: summary.reopened, icon: RotateCcw, tone: 'rose' },
              { label: 'Avg resolution', value: formatHours(summary.avg_resolution_hours), icon: Timer, tone: 'violet' },
              { label: 'Waiting on employee', value: summary.waiting_for_employee, icon: Users, tone: 'sky' },
            ]}
            loading={loading}
          />

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <ChartCard title="Requests by category" description="Volume by the category employees selected.">
              <div className="h-[300px]">
                {(report.byCategory || []).length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.byCategory.slice(0, 10)} layout="vertical" margin={{ top: 2, right: 18, left: 6, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10.5, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="name" width={145} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                      <Bar dataKey="count" name="Requests" fill="#8b5cf6" radius={[0, 6, 6, 0]} maxBarSize={18} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : <p className="py-10 text-center text-[11.5px] text-slate-400">No category data.</p>}
              </div>
            </ChartCard>

            <ChartCard title="Resolved vs unresolved" description="Share of requests completed versus still in progress.">
              <div className="flex items-baseline gap-2">
                <p className="font-display text-[32px] font-extrabold text-ink-900">{completionRate}%</p>
                <span className="text-[11.5px] text-slate-400">completion rate</span>
              </div>
              <Progress value={completionRate} tone="emerald" className="mt-3" height="h-2.5" />
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-emerald-50 px-3 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600/80">Resolved</p>
                  <p className="text-[20px] font-extrabold text-emerald-700">{summary.completed}</p>
                </div>
                <div className="rounded-xl bg-amber-50 px-3 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-600/80">Unresolved</p>
                  <p className="text-[20px] font-extrabold text-amber-700">{summary.unresolved}</p>
                </div>
              </div>
              <div className="mt-4">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Status breakdown</p>
                <div className="flex flex-wrap gap-1.5">
                  {statusData.length ? statusData.map((row) => (
                    <span key={row.name} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-1 text-[10.5px] font-medium text-slate-600">
                      {row.name}<span className="font-bold text-ink-800">{row.value}</span>
                    </span>
                  )) : <span className="text-[11px] text-slate-400">No status data.</span>}
                </div>
              </div>
            </ChartCard>

            <ChartCard title="Priority distribution" description="Urgent and high requests need attention first.">
              <div className="mx-auto h-[200px] w-[200px]">
                {priorityData.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={priorityData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={2}>
                        {priorityData.map((entry) => <Cell key={entry.name} fill={priorityColor(entry.name)} />)}
                      </Pie>
                      <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : <div className="grid h-full place-items-center text-[11.5px] text-slate-400">No priority data.</div>}
              </div>
              <div className="mt-2 space-y-1.5">
                {priorityData.map((entry) => (
                  <div key={entry.name} className="flex items-center justify-between text-[11.5px]">
                    <span className="flex items-center gap-2 text-slate-500">
                      <span className="h-2 w-2 rounded-full" style={{ background: priorityColor(entry.name) }} />
                      {entry.name}
                    </span>
                    <span className="font-semibold text-ink-800">{entry.value}</span>
                  </div>
                ))}
              </div>
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <ChartCard title="Monthly request trend" description="Requests received over the last six months.">
              <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                    <Line type="monotone" dataKey="count" name="Requests" stroke="#6366f1" strokeWidth={2.5} dot={{ r: 3, fill: '#6366f1' }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard title="Open request ageing" description={agingTotal ? `${agingTotal} unresolved requests by age.` : 'No unresolved requests.'}>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={aging} margin={{ top: 4, right: 8, left: -22, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                    <Bar dataKey="count" name="Requests" fill="#f59e0b" radius={[6, 6, 0, 0]} maxBarSize={40}>
                      {aging.map((entry, index) => <Cell key={entry.name} fill={index >= 2 ? '#f43f5e' : '#f59e0b'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {agingTotal > 0 && (
                <p className="mt-2 flex items-center gap-1.5 text-[10.5px] text-slate-400">
                  <AlertTriangle size={11} className="text-rose-500" />
                  {aging.filter((row) => /8–14|15\+/.test(row.name)).reduce((sum, row) => sum + Number(row.count || 0), 0)} requests are older than a week.
                </p>
              )}
            </ChartCard>

            <ChartCard title="Requests by department" description="Where helpdesk demand originates.">
              <CountList rows={report.byDepartment || []} limit={7} />
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <ChartCard title="Top employees" description="Employees with the most helpdesk requests.">
              <CountList rows={report.byEmployee || []} limit={8} />
            </ChartCard>
            <ChartCard title="HR representative workload" description="Requests handled by each HR representative.">
              <CountList rows={report.byAssignee || []} limit={8} />
            </ChartCard>
          </div>

          <Card className="overflow-hidden p-0">
            <div className="border-b border-slate-100 p-5">
              <SectionTitle
                title="Request ledger"
                description={`${report.tickets.length} request${report.tickets.length === 1 ? '' : 's'} matching the current filters. The CSV export contains the same rows.`}
                action={<Button size="sm" variant="secondary" icon={ArrowDownToLine} loading={exporting} onClick={exportCsv}>Export</Button>}
              />
            </div>
            <div className="max-h-[560px] overflow-auto">
              <table className="w-full min-w-[960px] text-left">
                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                  <tr className="border-b border-slate-200 text-[10.5px] uppercase tracking-[0.12em] text-slate-500">
                    <th className="px-4 py-3.5 font-semibold">Ticket</th>
                    <th className="px-4 py-3.5 font-semibold">Employee</th>
                    <th className="px-4 py-3.5 font-semibold">Subject</th>
                    <th className="px-4 py-3.5 font-semibold">Category</th>
                    <th className="px-4 py-3.5 font-semibold">Assigned</th>
                    <th className="px-4 py-3.5 font-semibold">Status</th>
                    <th className="px-4 py-3.5 font-semibold">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {report.tickets.map((ticket) => (
                    <tr key={ticket.id} className="border-b border-slate-100/80 text-[13px] transition-colors hover:bg-slate-50">
                      <td className="px-4 py-4 font-semibold text-brand-700">{ticket.ticket_number}</td>
                      <td className="px-4 py-4 text-slate-600">{ticket.employee_name}</td>
                      <td className="max-w-[260px] truncate px-4 py-4 font-medium text-ink-800">{ticket.subject}</td>
                      <td className="px-4 py-4 text-slate-500">{ticket.category_name}</td>
                      <td className="px-4 py-4 text-slate-500">{ticket.assigned_name || 'Unassigned'}</td>
                      <td className="px-4 py-4"><StatusPill status={ticket.status} label={ticket.status_label} /></td>
                      <td className="px-4 py-4 text-[11.5px] text-slate-500">{String(ticket.created_at || '').slice(0, 10)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
