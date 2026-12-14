import { useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, Inbox, Loader2, Search, X } from 'lucide-react';

/* ------------------------------------------------------------------ */
/*  Design tokens                                                      */
/* ------------------------------------------------------------------ */
export const TONE = {
  indigo: { soft: 'bg-indigo-50 text-indigo-700 border-indigo-100', dot: 'bg-indigo-500', grad: 'from-indigo-500 to-violet-500', text: 'text-indigo-600', bar: 'bg-indigo-500', light: 'bg-indigo-100' },
  violet: { soft: 'bg-violet-50 text-violet-700 border-violet-100', dot: 'bg-violet-500', grad: 'from-violet-500 to-fuchsia-500', text: 'text-violet-600', bar: 'bg-violet-500', light: 'bg-violet-100' },
  sky: { soft: 'bg-sky-50 text-sky-700 border-sky-100', dot: 'bg-sky-500', grad: 'from-sky-400 to-blue-500', text: 'text-sky-600', bar: 'bg-sky-500', light: 'bg-sky-100' },
  emerald: { soft: 'bg-emerald-50 text-emerald-700 border-emerald-100', dot: 'bg-emerald-500', grad: 'from-emerald-400 to-teal-500', text: 'text-emerald-600', bar: 'bg-emerald-500', light: 'bg-emerald-100' },
  amber: { soft: 'bg-amber-50 text-amber-700 border-amber-100', dot: 'bg-amber-500', grad: 'from-amber-400 to-orange-500', text: 'text-amber-600', bar: 'bg-amber-500', light: 'bg-amber-100' },
  rose: { soft: 'bg-rose-50 text-rose-700 border-rose-100', dot: 'bg-rose-500', grad: 'from-rose-400 to-pink-500', text: 'text-rose-600', bar: 'bg-rose-500', light: 'bg-rose-100' },
  teal: { soft: 'bg-teal-50 text-teal-700 border-teal-100', dot: 'bg-teal-500', grad: 'from-teal-400 to-cyan-500', text: 'text-teal-600', bar: 'bg-teal-500', light: 'bg-teal-100' },
  orange: { soft: 'bg-orange-50 text-orange-700 border-orange-100', dot: 'bg-orange-500', grad: 'from-orange-400 to-red-500', text: 'text-orange-600', bar: 'bg-orange-500', light: 'bg-orange-100' },
  slate: { soft: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400', grad: 'from-slate-400 to-slate-500', text: 'text-slate-600', bar: 'bg-slate-400', light: 'bg-slate-100' },
};

export const STATUS_STYLE = {
  active: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  present: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  paid: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  approved: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  remote: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/15',
  probation: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/15',
  pending: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/15',
  late: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/15',
  'half-day': 'bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-600/15',
  'on-leave': 'bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-600/15',
  absent: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/15',
  inactive: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15',
  rejected: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/15',
  cancelled: 'bg-slate-100 text-slate-500 ring-1 ring-inset ring-slate-500/15',
};

export const capitalize = (s) =>
  String(s || '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

/* ------------------------------------------------------------------ */
/*  Avatar                                                             */
/* ------------------------------------------------------------------ */
const AVATAR_SIZES = {
  xs: 'h-7 w-7 text-[10px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-14 w-14 text-base',
  xl: 'h-20 w-20 text-2xl',
};

export function Avatar({ name, color = 'indigo', size = 'md', className, ring = false }) {
  const initials = name
    ? name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0])
        .join('')
        .toUpperCase()
    : '?';
  const tone = TONE[color] || TONE.indigo;
  return (
    <div
      className={clsx(
        'flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-bold text-white shadow-sm',
        tone.grad,
        AVATAR_SIZES[size],
        ring && 'ring-2 ring-white',
        className
      )}
      title={name}
    >
      {initials}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Button                                                             */
/* ------------------------------------------------------------------ */
const BTN_SIZES = {
  sm: 'px-3 py-2 text-[13px] rounded-lg gap-1.5',
  md: '',
  lg: 'px-5 py-3 text-[15px] rounded-xl',
  icon: 'h-9 w-9 p-0 rounded-xl',
};

export function Button({
  children,
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  loading = false,
  className,
  type = 'button',
  ...props
}) {
  const variants = {
    primary: 'btn-primary',
    secondary: 'btn-secondary',
    ghost: 'btn-ghost',
    danger: 'btn-danger',
    soft: 'btn-soft',
  };
  return (
    <button
      type={type}
      className={clsx(variants[variant] || variants.secondary, BTN_SIZES[size], className)}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading ? <Loader2 size={16} className="animate-spin" /> : Icon ? <Icon size={size === 'sm' ? 15 : 17} /> : null}
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Cards / Badges                                                     */
/* ------------------------------------------------------------------ */
export function Card({ children, className, hover = false }) {
  return <div className={clsx('card', hover && 'card-hover', className)}>{children}</div>;
}

export function Badge({ children, status, tone, dot = true, className }) {
  const cls = status ? STATUS_STYLE[status] : tone ? TONE[tone]?.soft : 'bg-slate-100 text-slate-600';
  return (
    <span className={clsx('badge', cls, className)}>
      {dot && <span className={clsx('h-1.5 w-1.5 rounded-full', status ? (STATUS_STYLE[status]?.includes('emerald') ? 'bg-emerald-500' : STATUS_STYLE[status]?.includes('rose') ? 'bg-rose-500' : STATUS_STYLE[status]?.includes('amber') ? 'bg-amber-500' : STATUS_STYLE[status]?.includes('sky') ? 'bg-sky-500' : STATUS_STYLE[status]?.includes('violet') ? 'bg-violet-500' : 'bg-slate-400') : 'bg-current opacity-60')} />}
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/*  Form                                                               */
/* ------------------------------------------------------------------ */
export function Field({ label, hint, error, errorId, required, children, className, htmlFor }) {
  return (
    <div className={className}>
      {label && (
        <label className="label" htmlFor={htmlFor}>
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
      )}
      {children}
      {error && <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-rose-600">{error}</p>}
      {hint && <p className="mt-1.5 text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

export function Input({ label, icon: Icon, error, hint, required, nativeRequired = false, className, wrapperClass, ...props }) {
  const generatedId = useId();
  const [passwordVisible, setPasswordVisible] = useState(false);
  const id = props.id || generatedId;
  const errorId = `${id}-error`;
  const passwordInput = props.type === 'password';
  return (
    <Field label={label} error={error} errorId={errorId} hint={hint} required={required} className={wrapperClass} htmlFor={id}>
      <div className="relative">
        {Icon && <Icon size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />}
        <input
          {...props}
          id={id}
          type={passwordInput && passwordVisible ? 'text' : props.type}
          required={nativeRequired}
          aria-invalid={error ? 'true' : props['aria-invalid']}
          aria-describedby={error ? errorId : props['aria-describedby']}
          className={clsx('input', Icon && 'pl-10', passwordInput && 'pr-11', error && 'border-rose-300 focus:border-rose-400 focus:ring-rose-500/10', className)}
        />
        {passwordInput && (
          <button
            type="button"
            onClick={() => setPasswordVisible((visible) => !visible)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-ink-700"
            aria-label={passwordVisible ? 'Hide password' : 'Show password'}
            aria-pressed={passwordVisible}
          >
            {passwordVisible ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        )}
      </div>
    </Field>
  );
}

export function Select({ label, children, error, required, className, wrapperClass, ...props }) {
  const generatedId = useId();
  const id = props.id || generatedId;
  return (
    <Field label={label} error={error} required={required} className={wrapperClass} htmlFor={id}>
      <div className="relative">
        <select id={id} className={clsx('input appearance-none pr-9', error && 'border-rose-300', className)} {...props}>
          {children}
        </select>
        <ChevronDownIcon />
      </div>
    </Field>
  );
}

function ChevronDownIcon() {
  return (
    <svg className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 20 20" fill="currentColor">
      <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
    </svg>
  );
}

/**
 * Searchable employee picker.
 *
 * Native <select> dropdowns open as an OS popup that can grow past the
 * surrounding card when there are many employees. This keeps the choices in
 * a flow-laid panel with its own scroll area, so it always stays inside the
 * modal/form that contains it.
 */
export function EmployeePicker({
  employees = [],
  value,
  onChange,
  label = 'Employee',
  required,
  hint,
  placeholder = 'Select an employee…',
  clearable = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const nameOf = (emp) => (emp?.first_name ? `${emp.first_name} ${emp.last_name || ''}`.trim() : emp?.name || '');
  const selected = employees.find((emp) => String(emp.id) === String(value));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((emp) =>
      [nameOf(emp), emp.employee_code, emp.designation, emp.department_name]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q))
    );
  }, [employees, query]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  return (
    <Field label={label} required={required} hint={hint}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={clsx('input flex items-center justify-between gap-3 text-left', open && 'border-brand-300 ring-4 ring-brand-500/10')}
      >
        <span className={clsx('min-w-0 flex-1 truncate', selected ? 'text-ink-800' : 'text-slate-400')}>
          {selected ? `${nameOf(selected)}${selected.employee_code ? ` · ${selected.employee_code}` : ''}` : placeholder}
        </span>
        {clearable && selected ? (
          <span
            role="button"
            tabIndex={0}
            aria-label="Clear selection"
            onClick={(e) => {
              e.stopPropagation();
              onChange?.('');
              close();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                onChange?.('');
                close();
              }
            }}
            className="shrink-0 rounded-md p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X size={15} />
          </span>
        ) : (
          <ChevronDown size={16} className={clsx('shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} />
        )}
      </button>

      {open && (
        <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 p-2">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && close()}
                placeholder="Search name, ID, designation or department…"
                className="input h-9 pl-9 text-[12.5px]"
              />
            </div>
          </div>
          <div className="max-h-52 overflow-y-auto p-1" role="listbox">
            {filtered.length ? (
              filtered.map((emp) => {
                const active = String(emp.id) === String(value);
                return (
                  <button
                    key={emp.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onChange?.(String(emp.id));
                      close();
                    }}
                    className={clsx('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition', active ? 'bg-brand-50' : 'hover:bg-slate-50')}
                  >
                    <Avatar name={nameOf(emp)} color={emp.avatar_color || 'indigo'} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-semibold text-ink-900">{nameOf(emp)}</span>
                      <span className="block truncate text-[10.5px] text-slate-400">
                        {[emp.employee_code, emp.designation, emp.department_name].filter(Boolean).join(' · ') || 'No details'}
                      </span>
                    </span>
                    {emp.status && emp.status !== 'active' && (
                      <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">
                        {emp.status === 'inactive' ? 'Inactive' : emp.status}
                      </span>
                    )}
                    {active && <CheckCircle2 size={15} className="shrink-0 text-brand-600" />}
                  </button>
                );
              })
            ) : (
              <p className="px-3 py-6 text-center text-[12px] text-slate-400">No matching employees</p>
            )}
          </div>
        </div>
      )}
    </Field>
  );
}

export function Textarea({ label, error, className, ...props }) {
  const generatedId = useId();
  const id = props.id || generatedId;
  return (
    <Field label={label} error={error} htmlFor={id}>
      <textarea id={id} className={clsx('input min-h-[96px] resize-y', error && 'border-rose-300', className)} {...props} />
    </Field>
  );
}

/* ------------------------------------------------------------------ */
/*  Search / Modal / Tabs                                              */
/* ------------------------------------------------------------------ */
export function SearchInput({ value, onChange, placeholder = 'Search…', className, id, name }) {
  const generatedId = useId();
  const inputId = id || generatedId;
  return (
    <div className={clsx('relative', className)}>
      <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        id={inputId}
        name={name || inputId}
        type="search"
        aria-label={placeholder}
        className="input pl-10"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

const MODAL_SIZES = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-6xl',
};

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md', icon: Icon, containerClassName }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className={clsx('fixed inset-0 z-[70] flex items-end justify-center p-0 sm:items-center sm:p-6', containerClassName)}>
      <div className="absolute inset-0 bg-ink-900/45 backdrop-blur-sm" onClick={onClose} />
      <div
        className={clsx(
          'relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-scale-in sm:rounded-3xl',
          MODAL_SIZES[size]
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-5">
          <div className="flex items-start gap-3">
            {Icon && (
              <div className="mt-0.5 grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-600">
                <Icon size={19} />
              </div>
            )}
            <div>
              <h2 className="font-display text-lg font-bold tracking-tight text-ink-900">{title}</h2>
              {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
            </div>
          </div>
          <button onClick={onClose} className="icon-btn -mr-2 -mt-1" aria-label="Close">
            <X size={19} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-6">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 bg-slate-50/60 px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

export function Tabs({ items, value, onChange, className }) {
  return (
    <div className={clsx('flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-100/80 p-1 no-scrollbar', className)}>
      {items.map((item) => (
        <button
          key={item.key}
          onClick={() => onChange(item.key)}
          className={clsx(
            'flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-[13px] font-semibold transition',
            value === item.key ? 'bg-white text-ink-900 shadow-sm' : 'text-slate-500 hover:text-ink-700'
          )}
        >
          {item.label}
          {item.count !== undefined && (
            <span className={clsx('rounded-md px-1.5 py-0.5 text-[10px]', value === item.key ? 'bg-brand-50 text-brand-600' : 'bg-slate-200/70 text-slate-500')}>{item.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export function Segmented({ options, value, onChange }) {
  return (
    <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
            value === o.value ? 'bg-ink-900 text-white shadow-sm' : 'text-slate-500 hover:text-ink-800'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Feedback                                                           */
/* ------------------------------------------------------------------ */
export function Spinner({ className }) {
  return <Loader2 className={clsx('animate-spin text-brand-500', className)} size={22} />;
}

export function LoadingBlock({ label = 'Loading…', className }) {
  return (
    <div className={clsx('flex flex-col items-center justify-center gap-3 py-20 text-sm text-slate-400', className)}>
      <Spinner />
      {label}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title = 'Nothing here yet', description, action, className }) {
  return (
    <div className={clsx('flex flex-col items-center justify-center px-6 py-16 text-center', className)}>
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-400">
        <Icon size={24} />
      </div>
      <h3 className="mt-4 font-display text-base font-bold text-ink-900">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function StatCard({ label, value, sub, icon: Icon, tone = 'indigo', trend, loading }) {
  const t = TONE[tone] || TONE.indigo;
  return (
    <Card hover className="relative overflow-hidden p-3 sm:p-5">
      <div className={clsx('pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-gradient-to-br opacity-[0.09]', t.grad)} />
      <div className="flex items-start justify-between gap-2 sm:gap-3">
        <div className="min-w-0 flex-1">
          <p className="break-words text-[11px] font-medium leading-snug text-slate-500 sm:text-[12.5px]">{label}</p>
          {loading ? (
            <div className="skeleton mt-2 h-8 w-20" />
          ) : (
            <p className="mt-1.5 break-words font-display text-[20px] font-bold leading-tight tracking-tight text-ink-900 tabular sm:text-[26px] sm:leading-none">{value}</p>
          )}
          {sub && <p className="mt-2 break-words text-[10px] font-medium leading-snug text-slate-400 sm:text-[11.5px]">{sub}</p>}
        </div>
        <div className={clsx('grid h-9 w-9 shrink-0 place-items-center rounded-lg border sm:h-11 sm:w-11 sm:rounded-xl', t.soft)}>
          <Icon size={17} />
        </div>
      </div>
      {trend && (
        <div className="mt-3 inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-600">
          {trend}
        </div>
      )}
    </Card>
  );
}

export function Progress({ value = 0, tone = 'indigo', className, height = 'h-2' }) {
  const t = TONE[tone] || TONE.indigo;
  return (
    <div className={clsx('w-full overflow-hidden rounded-full bg-slate-100', height, className)}>
      <div className={clsx('h-full rounded-full bg-gradient-to-r transition-all duration-700', t.grad)} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

export function Pagination({ page, pages, total, limit, onChange, className }) {
  if (!pages || pages <= 1) return null;
  const from = (page - 1) * limit + 1;
  const to = Math.min(total, page * limit);
  return (
    <div className={clsx('flex flex-col items-center justify-between gap-3 sm:flex-row', className)}>
      <p className="text-xs text-slate-500">
        Showing <span className="font-semibold text-ink-700">{from}–{to}</span> of <span className="font-semibold text-ink-700">{total}</span>
      </p>
      <div className="flex items-center gap-2">
        <button className="icon-btn border border-slate-200 disabled:opacity-40" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page">
          <ChevronLeft size={16} />
        </button>
        {Array.from({ length: Math.min(pages, 5) }, (_, i) => {
          const start = Math.max(1, Math.min(page - 2, pages - 4));
          const p = start + i;
          if (p > pages) return null;
          return (
            <button
              key={p}
              onClick={() => onChange(p)}
              className={clsx('h-9 min-w-9 rounded-lg px-2 text-xs font-semibold transition', p === page ? 'bg-ink-900 text-white' : 'text-slate-500 hover:bg-slate-100')}
            >
              {p}
            </button>
          );
        })}
        <button className="icon-btn border border-slate-200 disabled:opacity-40" disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label="Next page">
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}

export function SectionTitle({ title, description, action, className }) {
  return (
    <div className={clsx('flex flex-wrap items-end justify-between gap-3', className)}>
      <div>
        <h2 className="font-display text-[17px] font-bold tracking-tight text-ink-900">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-slate-500">{description}</p>}
      </div>
      {action}
    </div>
  );
}
