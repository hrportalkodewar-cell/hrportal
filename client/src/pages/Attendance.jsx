import { useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import {
  ArrowDownToLine,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileText,
  LogIn,
  LogOut,
  MapPin,
  Timer,
  Users,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, currentMonth, fmtDate, fmtTime, monthLabel, todayISO } from '../lib/api';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  LoadingBlock,
  Pagination,
  SectionTitle,
  Segmented,
  Select,
  StatCard,
  Modal,
  Textarea,
  capitalize,
} from '../components/ui';
import { buildAttendanceCalendar } from '../lib/attendance-calendar';

const CALENDAR_STATUS_COLORS = {
  present: '#22C55E',
  absent: '#EF4444',
  saturday: '#3B82F6',
  sunday: '#8B5CF6',
  holiday: '#F59E0B',
  future: '#E5E7EB',
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const STATUS_FILTERS = [
  { value: '', label: 'All' },
  { value: 'present', label: 'Present' },
  { value: 'late', label: 'Late' },
  { value: 'remote', label: 'Remote' },
  { value: 'absent', label: 'Absent' },
];

export default function Attendance() {
  const { user, can } = useAuth();
  return can('attendance.view_all') ? <ManagerAttendance /> : <EmployeeAttendance user={user} />;
}

/* ------------------------------------------------------------------ */
/*  Manager                                                            */
/* ------------------------------------------------------------------ */
function ManagerAttendance() {
  const toast = useToast();
  const [mode, setMode] = useState('today');
  const [date, setDate] = useState(todayISO());
  const [month, setMonth] = useState(currentMonth());
  const [status, setStatus] = useState('');
  const [department, setDepartment] = useState('');
  const [departments, setDepartments] = useState([]);
  const [data, setData] = useState({ data: [], summary: {} });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  useEffect(() => {
    api.get('/departments').then((d) => setDepartments(d.data || [])).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (mode === 'today') params.set('date', date);
      else params.set('month', month);
      if (status) params.set('status', status);
      if (department) params.set('departmentId', department);
      const res = await api.get(`/attendance?${params}`);
      setData(res);
      setPage(1);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [mode, date, month, status, department, toast]);

  useEffect(() => { load(); }, [load]);

  const summary = data.summary || {};
  const rows = data.data || [];
  const perPage = 10;
  const pages = Math.ceil(rows.length / perPage) || 1;
  const visible = rows.slice((page - 1) * perPage, page * perPage);

  const exportCsv = () => {
    const header = ['Employee', 'Employee ID', 'Department', 'Date', 'Check in', 'Check out', 'Hours', 'Status'];
    const lines = rows.map((r) => [r.first_name + ' ' + r.last_name, r.employee_code, r.department_name || '', r.date, r.check_in || '', r.check_out || '', r.work_hours, r.status]);
    const csv = [header, ...lines].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kodewar-attendance-${mode === 'today' ? date : month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Attendance exported to CSV.');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-500">Time & presence</p>
          <h1 className="mt-1 font-display text-[24px] font-extrabold tracking-tight text-ink-900">Attendance overview</h1>
          <p className="mt-1 text-[13px] text-slate-500">Track who’s in, working remotely, or taking a well-earned break.</p>
        </div>
        <Button variant="secondary" icon={ArrowDownToLine} onClick={exportCsv} disabled={!rows.length}>Export CSV</Button>
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Present" value={summary.present || 0} sub="On time today" icon={CheckCircle2} tone="emerald" />
        <StatCard label="Late arrivals" value={summary.late || 0} sub="After 10:00 AM" icon={Clock3} tone="amber" />
        <StatCard label="Remote" value={summary.remote || 0} sub="Working off-site" icon={MapPin} tone="sky" />
        <StatCard label="Absent" value={summary.absent || 0} sub={`${rows.length} records logged`} icon={XCircle} tone="rose" />
      </div>

      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <Segmented options={[{ value: 'today', label: 'Daily view' }, { value: 'month', label: 'Monthly view' }]} value={mode} onChange={setMode} />
          {mode === 'today' ? (
            <input id="attendance-date" name="date" aria-label="Attendance date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input w-auto py-2.5 text-[13px]" />
          ) : (
            <input id="attendance-month" name="month" aria-label="Attendance month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="input w-auto py-2.5 text-[13px]" />
          )}
          <Select id="attendance-department" name="department" aria-label="Department" value={department} onChange={(e) => setDepartment(e.target.value)} className="w-auto min-w-[155px] py-2.5 text-[13px]">
            <option value="">All departments</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
          <div className="flex flex-wrap gap-1.5 lg:ml-auto">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value}
                onClick={() => setStatus(f.value)}
                className={clsx('rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition', status === f.value ? 'bg-ink-900 text-white' : 'bg-slate-100 text-slate-500 hover:text-ink-800')}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4">
          <SectionTitle title={mode === 'today' ? 'Today’s records' : `${monthLabel(month)} records`} description={`${rows.length} attendance ${rows.length === 1 ? 'entry' : 'entries'}`} />
          <span className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[10.5px] font-bold uppercase tracking-wide text-emerald-600">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Live
          </span>
        </div>
        {loading ? (
          <LoadingBlock label="Loading attendance…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={CalendarCheck2} title="No attendance records" description="No one has clocked in for this period yet, or your filters are too narrow." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px]">
                <thead className="border-y border-slate-100 bg-slate-50/60">
                  <tr>
                    <th className="table-head">Employee</th>
                    <th className="table-head">Department</th>
                    <th className="table-head">Date</th>
                    <th className="table-head">Check in</th>
                    <th className="table-head">Check out</th>
                    <th className="table-head">Hours</th>
                    <th className="table-head">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visible.map((r) => (
                    <tr key={r.id} className="transition hover:bg-slate-50/60">
                      <td className="table-cell">
                        <div className="flex items-center gap-3">
                          <Avatar name={`${r.first_name} ${r.last_name}`} color={r.avatar_color} size="sm" />
                          <div>
                            <p className="text-[13px] font-semibold text-ink-900">{r.first_name} {r.last_name}</p>
                            <p className="text-[11px] text-slate-400">{r.designation}</p>
                          </div>
                        </div>
                      </td>
                      <td className="table-cell">{r.department_name || '—'}</td>
                      <td className="table-cell">{fmtDate(r.date, { month: 'short', day: 'numeric', year: 'numeric' })}</td>
                      <td className="table-cell">{fmtTime(r.check_in)}</td>
                      <td className="table-cell">{fmtTime(r.check_out)}</td>
                      <td className="table-cell">
                        <span className="font-semibold text-ink-800">{Number(r.work_hours) ? `${r.work_hours}h` : '—'}</span>
                      </td>
                      <td className="table-cell"><Badge status={r.status}>{capitalize(r.status)}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-slate-100 px-5 py-3.5">
              <Pagination page={page} pages={pages} total={rows.length} limit={perPage} onChange={setPage} />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Employee                                                           */
/* ------------------------------------------------------------------ */
function EmployeeAttendance({ user }) {
  const toast = useToast();

  const OFFICE = {
    latitude: 17.726296128062693,
    longitude: 83.31712589554627,
    radius: 200,
  };

  const [location, setLocation] = useState(null);
  const [locationError, setLocationError] = useState('');
  const [locating, setLocating] = useState(false);

  const calculateDistance = (latitude, longitude) => {
    const radians = (degrees) => degrees * Math.PI / 180;
    const earthRadius = 6371000;

    const lat1 = radians(OFFICE.latitude);
    const lat2 = radians(latitude);
    const deltaLat = radians(latitude - OFFICE.latitude);
    const deltaLon = radians(longitude - OFFICE.longitude);

    const a =
      Math.sin(deltaLat / 2) ** 2 +
      Math.cos(lat1) *
        Math.cos(lat2) *
        Math.sin(deltaLon / 2) ** 2;

    return earthRadius * 2 *
      Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const getCurrentLocation = () =>
    new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Location services are not supported by this browser.'));
        return;
      }

      setLocating(true);
      setLocationError('');

      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude, accuracy } = position.coords;
          const distance = calculateDistance(latitude, longitude);

          if (accuracy > 100) {
            const message = 'Location accuracy is too low. Please try again outdoors or with better GPS reception.';
            setLocationError(message);
            setLocation(null);
            setLocating(false);
            reject(new Error(message));
            return;
          }

          const result = {
            latitude,
            longitude,
            accuracy,
            distance: Math.round(distance),
            inside: distance + accuracy <= OFFICE.radius,
          };

          setLocation(result);
          setLocating(false);
          resolve(result);
        },
        (error) => {
          const messages = {
            1: 'Location permission denied. Please allow location access in your browser settings.',
            2: 'Your current location is unavailable. Please try again.',
            3: 'Location request timed out. Please try again.',
          };

          const message = messages[error.code] || 'Unable to detect your location.';
          setLocationError(message);
          setLocation(null);
          setLocating(false);
          reject(new Error(message));
        },
        {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 0,
        }
      );
    });

  const [month, setMonth] = useState(currentMonth());
  const [today, setToday] = useState(null);
  const [todayDate, setTodayDate] = useState(todayISO());
  const [timesheet, setTimesheet] = useState(null);
  const [timesheetDraft, setTimesheetDraft] = useState('');
  const [timesheetOpen, setTimesheetOpen] = useState(false);
  const [timesheetHistory, setTimesheetHistory] = useState([]);
  const [timesheetHistoryOpen, setTimesheetHistoryOpen] = useState(false);
  const [loadingTimesheetHistory, setLoadingTimesheetHistory] = useState(false);
  const [savingTimesheet, setSavingTimesheet] = useState(false);
  const [rows, setRows] = useState([]);
  const [employeeStartDate, setEmployeeStartDate] = useState(null);
  const [holidays, setHolidays] = useState([]);
  const [approvedLeaves, setApprovedLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(new Date());
  const [page, setPage] = useState(1);
useEffect(() => {
  getCurrentLocation().catch(() => {});
}, []);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [t, list, daySheet] = await Promise.all([
        api.get('/attendance/me/today'),
        api.get(`/attendance?month=${month}`),
        api.get('/attendance/me/timesheet'),
      ]);
      setToday(t.record);
      setTodayDate(daySheet.date || t.date || todayISO());
      setTimesheet(daySheet.timesheet);
      setTimesheetDraft(daySheet.timesheet?.content || '');
      setRows(list.data || []);
      setEmployeeStartDate(list.employeeStartDate || null);
      setHolidays(list.holidays || []);
      setApprovedLeaves(list.approvedLeaves || []);
      setPage(1);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [month, toast]);

  useEffect(() => { load(); }, [load]);

  const checkedIn = Boolean(today?.check_in);
  const checkedOut = Boolean(today?.check_out);
  const hasSavedTimesheet = Boolean(timesheet?.content?.trim());

  const saveTimesheet = async () => {
    setSavingTimesheet(true);
    try {
      const response = await api.post('/attendance/me/timesheet', { content: timesheetDraft });
      setTimesheet(response.timesheet);
      setTimesheetDraft(response.timesheet.content);
      setTimesheetHistory((history) => {
        const next = history.filter((entry) => entry.work_date !== response.timesheet.work_date);
        return [response.timesheet, ...next].sort((a, b) => b.work_date.localeCompare(a.work_date));
      });
      toast.success(response.message);
      setTimesheetOpen(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingTimesheet(false);
    }
  };

  const openTimesheetHistory = async () => {
    setTimesheetHistoryOpen(true);
    setLoadingTimesheetHistory(true);
    try {
      const response = await api.get('/attendance/me/timesheets');
      setTimesheetHistory(response.timesheets || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingTimesheetHistory(false);
    }
  };

  const clock = async () => {
    if (checkedIn && !hasSavedTimesheet) {
      toast.error('Please complete and save today’s timesheet before checking out.');
      return;
    }
    if (checkedIn && !window.confirm('Are you sure you want to clock out?')) {
      return;
    }


    setBusy(true);

    try {
      // Always get a fresh location immediately before attendance.
      const currentLocation = await getCurrentLocation();

      if (!currentLocation.inside) {
        throw new Error(
          `You are ${currentLocation.distance} metres away from the office. You must be within 200 metres.`
        );
      }

      const endpoint = checkedIn
        ? '/attendance/check-out'
        : '/attendance/check-in';


      console.log('Location being sent:', {
  latitude: currentLocation.latitude,
  longitude: currentLocation.longitude,
  accuracy: currentLocation.accuracy,
});

      const res = await api.post(endpoint, {
        latitude: currentLocation.latitude,
        longitude: currentLocation.longitude,
        accuracy: currentLocation.accuracy,
      });

      setToday(res.record);
      toast.success(res.message);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };


  const calendarCells = useMemo(
    () => buildAttendanceCalendar(
      month,
      rows,
      todayISO(),
      employeeStartDate,
      holidays,
      approvedLeaves,
      now.toTimeString().slice(0, 5)
    ),
    [month, rows, employeeStartDate, holidays, approvedLeaves, now]
  );
  const calendarRows = useMemo(() => {
    const result = [];
    for (let index = 0; index < calendarCells.length; index += 7) {
      result.push(calendarCells.slice(index, index + 7));
    }
    return result;
  }, [calendarCells]);

  const stats = useMemo(() => {
    const counts = rows.reduce((acc, r) => { acc[r.status] = (acc[r.status] || 0) + 1; return acc; }, {});
    const workDays = calendarCells.filter((cell) => cell?.status === 'present' || cell?.status === 'absent');
    const attended = workDays.reduce((total, cell) => {
      if (cell.status !== 'present') return total;
      return total + (cell.attendanceStatus === 'half-day' ? 0.5 : 1);
    }, 0);
    const workHours = rows
      .map((row) => Number(row.work_hours))
      .filter((hours) => Number.isFinite(hours) && hours > 0);
    return {
      rate: workDays.length ? Math.round((attended / workDays.length) * 100) : null,
      attended,
      late: counts.late || 0,
      absent: workDays.filter((cell) => cell.status === 'absent').length,
      avg: workHours.length
        ? (workHours.reduce((total, hours) => total + hours, 0) / workHours.length).toFixed(1)
        : '0.0',
      total: rows.length,
    };
  }, [calendarCells, rows]);

  const perPage = 8;
  const pages = Math.ceil(rows.length / perPage) || 1;
  const visible = rows.slice((page - 1) * perPage, page * perPage);
  const firstName = user?.name?.split(' ')[0] || 'there';
  const changeMonth = (amount) => {
    const [year, monthNumber] = month.split('-').map(Number);
    const next = new Date(year, monthNumber - 1 + amount, 1);
    setMonth(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`);
  };

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-500">Time & presence</p>
        <h1 className="mt-1 font-display text-[24px] font-extrabold tracking-tight text-ink-900">My attendance</h1>
        <p className="mt-1 text-[13px] text-slate-500">Clock in, clock out, and keep an eye on your month at a glance.</p>
      </div>



<div className="rounded-xl border border-slate-200 bg-white p-4">
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div className="flex items-center gap-3">
      <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-600">
        <MapPin size={20} />
      </div>

      <div>
        <p className="text-sm font-semibold text-ink-900">
          Office location verification
        </p>

        <p className="text-xs text-slate-500">
          {locating
            ? 'Detecting your current location...'
            : locationError
              ? locationError
              : location
                ? location.inside
                  ? `You are ${location.distance} metres from the office.`
                  : `You are ${location.distance} metres away. Move closer to the office.`
                : 'Location permission is required.'}
        </p>
      </div>
    </div>

    <div className="flex items-center gap-2">
      {location?.inside ? (
        <span className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
          Inside office radius
        </span>
      ) : (
        <span className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
          Outside / Unverified
        </span>
      )}

      <button
        type="button"
        onClick={() => getCurrentLocation().catch(() => {})}
        disabled={locating || busy}
        className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-ink-800 hover:bg-slate-50 disabled:opacity-50"
      >
        {locating ? 'Checking...' : 'Refresh location'}
      </button>
    </div>
  </div>

  {location && (
    <p className="mt-2 text-[11px] text-slate-400">
      GPS accuracy: approximately {Math.round(location.accuracy)} metres.
    </p>
  )}
</div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="relative overflow-hidden bg-gradient-to-br from-ink-900 via-ink-800 to-brand-900 p-6 text-white lg:col-span-2">
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-brand-500/25 blur-3xl" />
          <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-white/40">{fmtDate(new Date(), { weekday: 'long', month: 'long', day: 'numeric' })}</p>
              <p className="mt-2 font-display text-[40px] font-extrabold leading-none tabular">
                {now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}
                <span className="ml-2 text-[15px] font-medium text-white/40">{now.getSeconds().toString().padStart(2, '0')}s</span>
              </p>
              <p className="mt-2 text-[12.5px] text-white/55">Hi {firstName}, ready when you are.</p>
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <span className="rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2 text-[11.5px]">
                  In <span className="ml-1 font-semibold text-white">{fmtTime(today?.check_in)}</span>
                </span>
                <span className="rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2 text-[11.5px]">
                  Out <span className="ml-1 font-semibold text-white">{fmtTime(today?.check_out)}</span>
                </span>
                <span className={clsx('rounded-lg px-3 py-2 text-[11.5px] font-semibold', checkedOut ? 'bg-slate-500/20 text-slate-300' : checkedIn ? 'bg-amber-400/15 text-amber-300' : 'bg-emerald-400/15 text-emerald-300')}>
                  {checkedOut ? 'Day complete' : checkedIn ? 'Currently clocked in' : 'Not clocked in yet'}
                </span>
              </div>
            </div>
            <button
              onClick={clock}
              // disabled={busy || checkedOut}
              disabled={busy || checkedOut || !location?.inside || locating || (checkedIn && !hasSavedTimesheet)}
             className={clsx(
  'flex h-[124px] w-[124px] shrink-0 flex-col items-center justify-center gap-2 self-start rounded-full border border-white/10 text-white transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 sm:self-center',
  checkedIn
    ? 'bg-gradient-to-br from-rose-500 to-orange-500 shadow-lg shadow-rose-500/20'
    : 'bg-white/10 backdrop-blur hover:bg-white/15'
)}
            >
              {busy ? <span className="h-7 w-7 animate-spin rounded-full border-2 border-white/30 border-t-white" /> : checkedIn ? <LogOut size={24} /> : <LogIn size={24} />}
              <span className="text-[13px] font-bold">{checkedOut ? 'Completed' : checkedIn ? 'Clock out' : 'Clock in'}</span>
              {/* <span className="text-[10px] text-white/50">{today?.status ? capitalize(today.status) : 'Tap to begin'}</span> */}
              <span className="text-[10px] text-white/60">
  {locating
    ? 'Checking location...'
    : !location
      ? 'Location required'
      : !location.inside
        ? 'Outside office radius'
        : checkedOut
          ? 'Attendance completed'
          : checkedIn
            ? hasSavedTimesheet
  ? 'Within office radius'
  : 'Save time sheet to clock out'
            : 'Ready to clock in'}
</span>
            </button>
          </div>
        </Card>

        <Card className="p-6">
          <SectionTitle title="Month summary" description={monthLabel(month)} action={<Timer size={18} className="text-brand-400" />} />
          <div className="mt-5 grid grid-cols-2 gap-4">
            {[
              { label: 'Attendance', value: stats.rate == null ? 'N/A' : `${stats.rate}%`, tone: 'text-emerald-600' },
              { label: 'Days present', value: stats.attended, tone: 'text-ink-900' },
              { label: 'Late arrivals', value: stats.late, tone: 'text-amber-600' },
              { label: 'Avg. hours', value: `${stats.avg}h`, tone: 'text-brand-600' },
            ].map((x) => (
              <div key={x.label} className="rounded-xl bg-slate-50 p-3.5">
                <p className={clsx('font-display text-xl font-bold', x.tone)}>{x.value}</p>
                <p className="mt-0.5 text-[10.5px] text-slate-400">{x.label}</p>
              </div>
            ))}
          </div>
          <div className="mt-5 flex items-center gap-3 rounded-xl border border-slate-100 p-3">
            <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-50 text-brand-600"><Users size={16} /></div>
            <div>
              <p className="text-[11.5px] font-semibold text-ink-800">{stats.total} days recorded</p>
              <p className="text-[10.5px] text-slate-400">{stats.absent} absences this month</p>
            </div>
          </div>
        </Card>
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-600">
            <FileText size={19} />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-ink-900">Daily time sheet</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {hasSavedTimesheet
                ? 'Your work summary is saved for today.'
                : 'Record the work you completed today before checking out.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            icon={FileText}
            onClick={openTimesheetHistory}
          >
            View time sheets
          </Button>
          <Button
            variant={hasSavedTimesheet ? 'secondary' : 'primary'}
            icon={FileText}
            onClick={() => setTimesheetOpen(true)}
          >
            {checkedOut ? 'View today' : hasSavedTimesheet ? 'View / edit today' : 'Fill time sheet'}
          </Button>
        </div>
      </Card>

      <Card className="p-2.5 sm:p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 sm:flex-nowrap">
          <div>
            <h2 className="font-display text-[15px] font-bold text-ink-900">Attendance calendar</h2>
            <p className="mt-0.5 text-[11px] text-slate-400">Your attendance by day</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              aria-label="Previous month"
              className="grid h-7 w-7 place-items-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-ink-800"
            >
              <ChevronLeft size={15} />
            </button>
            <p className="min-w-[110px] text-center text-[13px] font-semibold tracking-tight text-ink-800">{monthLabel(month)}</p>
            <button
              type="button"
              onClick={() => changeMonth(1)}
              aria-label="Next month"
              className="grid h-7 w-7 place-items-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-ink-800"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>

        <div role="grid" aria-label={`${monthLabel(month)} attendance`}>
          <div role="row" className="grid grid-cols-7 border-b border-slate-100 pb-1.5">
            {WEEKDAYS.map((weekday) => (
              <div key={weekday} role="columnheader" className="text-center text-[10px] font-medium tracking-wide text-slate-500">
                {weekday}
              </div>
            ))}
          </div>
          <div>
            {calendarRows.map((row, rowIndex) => (
              <div key={rowIndex} role="row" className="grid grid-cols-7 border-b border-slate-100 py-0.5 last:border-b-0 sm:py-1">
                {row.map((cell, columnIndex) => (
                  cell ? (
                    <div
                      key={cell.date}
                      role="gridcell"
                      aria-label={`${fmtDate(cell.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}${cell.status ? `, ${cell.status === 'future' ? 'future working day' : cell.status}` : ''}${cell.isToday ? ', today' : ''}`}
                      className="flex min-h-[34px] items-center justify-center sm:min-h-[36px]"
                    >
                      <span className={clsx(
                        'grid h-7 w-7 place-items-center rounded-full text-[12px] font-medium tabular-nums transition-colors',
                        cell.isToday && 'ring-2 ring-inset ring-brand-300',
                        cell.status && cell.status !== 'future'
                          ? 'text-white'
                          : cell.status === 'future' ? 'text-slate-400' : 'text-ink-800'
                      )} style={cell.status && cell.status !== 'future'
                        ? { backgroundColor: CALENDAR_STATUS_COLORS[cell.status] }
                        : undefined}>
                        {cell.day}
                      </span>
                    </div>
                  ) : (
                    <div key={`empty-${rowIndex}-${columnIndex}`} aria-hidden="true" className="min-h-[34px] sm:min-h-[36px]" />
                  )
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-slate-100 pt-1.5 sm:gap-x-4">
          {[
            ['Present', CALENDAR_STATUS_COLORS.present],
            ['Absent', CALENDAR_STATUS_COLORS.absent],
            ['Saturday', CALENDAR_STATUS_COLORS.saturday],
            ['Sunday', CALENDAR_STATUS_COLORS.sunday],
            ['Holiday', CALENDAR_STATUS_COLORS.holiday],
            ['Future working day', CALENDAR_STATUS_COLORS.future],
          ].map(([label, color]) => (
            <span key={label} className="inline-flex items-center gap-1 text-[10px] text-slate-500">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
              {label}
            </span>
          ))}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <SectionTitle title="Attendance history" description="Your recent days at Kodewar Technologies" />
          <input id="attendance-history-month" name="history_month" aria-label="Attendance history month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="input w-auto py-2 text-[12.5px]" />
        </div>
        {loading ? (
          <LoadingBlock label="Loading your attendance…" />
        ) : rows.length === 0 ? (
          <EmptyState icon={CalendarDays} title="A quiet month" description="No attendance records for this month yet." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px]">
                <thead className="border-y border-slate-100 bg-slate-50/60">
                  <tr>
                    <th className="table-head">Date</th>
                    <th className="table-head">Check in</th>
                    <th className="table-head">Check out</th>
                    <th className="table-head">Work hours</th>
                    <th className="table-head">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visible.map((r) => (
                    <tr key={r.id} className="transition hover:bg-slate-50/60">
                      <td className="table-cell font-medium text-ink-800">{fmtDate(r.date, { weekday: 'short', month: 'short', day: 'numeric' })}</td>
                      <td className="table-cell">{fmtTime(r.check_in)}</td>
                      <td className="table-cell">{fmtTime(r.check_out)}</td>
                      <td className="table-cell font-semibold text-ink-800">{Number(r.work_hours) ? `${r.work_hours}h` : '—'}</td>
                      <td className="table-cell"><Badge status={r.status}>{capitalize(r.status)}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-slate-100 px-5 py-3.5">
              <Pagination page={page} pages={pages} total={rows.length} limit={perPage} onChange={setPage} />
            </div>
          </>
        )}
      </Card>

      <Modal
        open={timesheetOpen}
        onClose={() => setTimesheetOpen(false)}
        title="Daily time sheet"
        subtitle="Summarize what you worked on today. Save it before checking out."
        icon={FileText}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setTimesheetOpen(false)} disabled={savingTimesheet}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={saveTimesheet}
              loading={savingTimesheet}
              disabled={!timesheetDraft.trim() || timesheetDraft.length > 5000 || checkedOut}
            >
              Save time sheet
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="timesheet-work-date" className="label">Date</label>
            <input
              id="timesheet-work-date"
              type="date"
              value={timesheet?.work_date || todayDate}
              readOnly
              className="input bg-slate-50"
            />
          </div>
          <Textarea
            id="timesheet-content"
            label="What did you work on?"
            placeholder="Describe the tasks, meetings, or progress you made today..."
            rows={7}
            maxLength={5000}
            value={timesheetDraft}
            onChange={(event) => setTimesheetDraft(event.target.value)}
            disabled={checkedOut}
          />
          <p className="text-right text-xs text-slate-400">{timesheetDraft.length}/5000</p>
        </div>
      </Modal>

      <Modal
        open={timesheetHistoryOpen}
        onClose={() => setTimesheetHistoryOpen(false)}
        title="Time sheet history"
        subtitle="View your saved daily time sheets. Previous entries are read-only."
        icon={FileText}
        size="lg"
      >
        {loadingTimesheetHistory ? (
          <LoadingBlock label="Loading time sheets…" />
        ) : timesheetHistory.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No time sheets saved"
            description="Your saved daily time sheets will appear here."
          />
        ) : (
          <div className="max-h-[520px] space-y-3 overflow-y-auto pr-1">
            {timesheetHistory.map((entry) => (
              <div key={entry.work_date} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-ink-900">
                    {fmtDate(`${entry.work_date}T00:00:00`, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })}
                  </p>
                  {entry.work_date === todayDate && (
                    <Badge status="present">Today</Badge>
                  )}
                </div>
                <p className="whitespace-pre-wrap text-[13px] leading-6 text-slate-700">{entry.content}</p>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
