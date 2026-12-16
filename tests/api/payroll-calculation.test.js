import { describe, expect, it } from 'vitest';
import {
  assessAttendanceForPeriod,
  calculatePayroll,
} from '../../server/src/routes/payroll.js';

const decemberWeekdays = () => {
  const dates = [];
  for (let day = 1; day <= 31; day++) {
    const date = `2026-12-${String(day).padStart(2, '0')}`;
    if (![0, 6].includes(new Date(`${date}T00:00:00`).getDay())) dates.push(date);
  }
  return dates;
};

const attendanceSummary = ({
  cutoff = '2026-12-31',
  attendanceRows = [],
  leaveRows = [],
  holidays = new Set(),
} = {}) =>
  assessAttendanceForPeriod({
    employee: { salary: 245004, join_date: '2026-01-01' },
    first: '2026-12-01',
    last: '2026-12-31',
    cutoff,
    attendanceRows,
    leaveRows,
    holidays,
  });

describe('payroll calculations', () => {
  it('uses no default allowance or deduction components', () => {
    const result = calculatePayroll({ annualSalary: 240000 });
    expect(result.basic).toBe(20000);
    expect(result.allowances).toBe(0);
    expect(result.bonus).toBe(0);
    expect(result.incentives).toBe(0);
    expect(result.gross).toBe(20000);
    expect(result.deductions).toBe(0);
    expect(result.net).toBe(20000);
  });

  it('deducts full-day LOP using the calendar-day daily salary', () => {
    const result = calculatePayroll({
      annualSalary: 240000,
      lopDays: 2,
      calendarDays: 30,
    });
    expect(result.gross).toBe(20000);
    expect(result.lop).toBe(1333.33);
    expect(result.net).toBe(18666.67);
  });

  it('prorates salary for joining or leaving mid-month', () => {
    const result = calculatePayroll({
      annualSalary: 240000,
      prorationFactor: 0.5,
    });
    expect(result.basic).toBe(10000);
    expect(result.gross).toBe(10000);
  });

  it('uses the full-precision workday ratio when prorating basic pay and allowances', () => {
    const result = calculatePayroll({
      annualSalary: 5000,
      prorationFactor: 10 / 22,
      components: { hra: 6000 },
    });
    expect(result.basic).toBe(4545.45);
    expect(result.hra).toBe(2727.27);
  });

  it('previews one payable day on December 1 against the full month denominator', () => {
    const summary = attendanceSummary({
      cutoff: '2026-12-01',
      attendanceRows: [{ date: '2026-12-01', status: 'present' }],
    });
    const result = calculatePayroll({
      annualSalary: 245004,
      prorationFactor: summary.earningsRatio,
      lopDays: 0,
    });

    expect(summary.totalCalendarDays).toBe(31);
    expect(summary.payableDays).toBe(1);
    expect(result.basic).toBe(658.61);
  });

  it('prorates one unpaid weekday without a duplicate absence penalty', () => {
    const dates = decemberWeekdays();
    expect(dates).toHaveLength(23);
    const fullMonth = attendanceSummary({
      attendanceRows: dates.map((date) => ({ date, status: 'present' })),
    });
    const oneUnpaidDay = attendanceSummary({
      attendanceRows: dates.map((date, index) => ({
        date,
        status: index === 22 ? 'absent' : 'present',
      })),
    });
    const fullPay = calculatePayroll({
      annualSalary: 245004,
      prorationFactor: fullMonth.earningsRatio,
      lopDays: fullMonth.lopDays,
    });
    const proratedPay = calculatePayroll({
      annualSalary: 245004,
      prorationFactor: oneUnpaidDay.earningsRatio,
      lopDays: oneUnpaidDay.lopDays,
    });

    expect(fullPay.basic).toBe(20417);
    expect(proratedPay.basic).toBe(19758.39);
    expect(proratedPay.lop).toBe(658.61);
    expect(proratedPay.net).toBe(19099.78);
  });

  it('counts weekday public holidays as paid and excludes them from attendance review', () => {
    const summary = attendanceSummary({
      cutoff: '2026-12-01',
      holidays: new Set(['2026-12-01']),
    });

    expect(summary.publicHolidayDays).toBe(1);
    expect(summary.payableDays).toBe(1);
    expect(summary.unresolvedDates).not.toContain('2026-12-01');
  });

  it('does not turn a public holiday into unpaid leave when leave overlaps it', () => {
    const summary = attendanceSummary({
      cutoff: '2026-12-01',
      holidays: new Set(['2026-12-01']),
      leaveRows: [{
        type: 'unpaid',
        start_date: '2026-12-01',
        end_date: '2026-12-01',
        status: 'approved',
      }],
    });

    expect(summary.publicHolidayDays).toBe(1);
    expect(summary.payableDays).toBe(1);
    expect(summary.lopDays).toBe(0);
    expect(summary.lopLeaveDays).toBe(0);
  });

  it('counts all approved non-unpaid leave as paid within the scheduled period', () => {
    const dates = decemberWeekdays().slice(0, 3);
    const summary = attendanceSummary({
      cutoff: dates[2],
      leaveRows: dates.map((date) => ({
        type: 'annual',
        start_date: date,
        end_date: date,
        status: 'approved',
      })),
    });

    expect(summary.paidLeaveDays).toBe(3);
    expect(summary.payableDays).toBe(3);
    expect(summary.lopDays).toBe(0);
    expect(summary.lopLeaveDays).toBe(0);
    expect(summary.unresolvedDates).toHaveLength(0);
  });

  it('counts approved paid leave once, counts a half-day as half payable, and flags missing attendance', () => {
    const paidLeave = attendanceSummary({
      cutoff: '2026-12-01',
      attendanceRows: [{ date: '2026-12-01', status: 'present' }],
      leaveRows: [{
        type: 'annual',
        start_date: '2026-12-01',
        end_date: '2026-12-01',
        status: 'approved',
      }],
    });
    const halfDay = attendanceSummary({
      cutoff: '2026-12-01',
      attendanceRows: [{ date: '2026-12-01', status: 'half-day' }],
    });
    const missing = attendanceSummary({ cutoff: '2026-12-01' });

    expect(paidLeave.payableDays).toBe(1);
    expect(paidLeave.unresolvedDates).not.toContain('2026-12-01');
    expect(halfDay.payableDays).toBe(0.5);
    expect(halfDay.lopDays).toBe(0.5);
    expect(missing.payableDays).toBe(0);
    expect(missing.unresolvedDates).toContain('2026-12-01');
  });

  it('applies PF only when enabled and caps the PF wage at 15000', () => {
    const eligible = calculatePayroll({ annualSalary: 240000, pfEnabled: true });
    const ineligible = calculatePayroll({ annualSalary: 240000, pfEnabled: false });
    expect(eligible.pf).toBe(1800);
    expect(ineligible.pf).toBe(0);
  });

  it('applies ESI only for eligible gross pay', () => {
    const eligible = calculatePayroll({
      annualSalary: 240000,
      esiEnabled: true,
      prorationFactor: 0.8,
    });
    expect(eligible.esi).toBe(120);

    const ineligible = calculatePayroll({
      annualSalary: 360000,
      esiEnabled: true,
    });
    expect(ineligible.esi).toBe(0);
  });

  it('does not allow negative salary or net pay', () => {
    expect(() => calculatePayroll({ annualSalary: -1000 })).not.toThrow();
    expect(() => calculatePayroll({
      annualSalary: 12000,
      lopDays: 1,
      otherDeduction: 2000,
    })).toThrow();
  });
});
