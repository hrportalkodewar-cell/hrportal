import { describe, expect, it } from 'vitest';
import { buildAttendanceCalendar } from '../../client/src/lib/attendance-calendar.js';

const byDate = (cells) => Object.fromEntries(cells.filter(Boolean).map((cell) => [cell.date, cell.status]));

describe('employee attendance calendar status calculation', () => {
  it('marks weekends by weekday and maps recorded attendance statuses', () => {
    const cells = buildAttendanceCalendar(
      '2026-11',
      [
        { date: '2026-11-02', status: 'late' },
        { date: '2026-11-03', status: 'absent' },
        { date: '2026-11-07', status: 'absent' },
      ],
      '2026-11-28',
      '2026-01-01'
    );
    const statuses = byDate(cells);

    expect(statuses['2026-11-01']).toBe('sunday');
    expect(statuses['2026-11-02']).toBe('present');
    expect(statuses['2026-11-03']).toBe('absent');
    expect(statuses['2026-11-07']).toBe('saturday');
    expect(statuses['2026-11-09']).toBe('absent');
  });

  it('preserves half-day attendance detail for percentage calculations', () => {
    const cells = buildAttendanceCalendar(
      '2026-11',
      [{ date: '2026-11-02', status: 'half-day' }],
      '2026-11-28',
      '2026-01-01'
    );
    const halfDay = cells.find((cell) => cell?.date === '2026-11-02');

    expect(halfDay).toMatchObject({ status: 'present', attendanceStatus: 'half-day' });
  });

  it('does not count future dates, weekly offs, or pre-employment days as absences', () => {
    const statuses = byDate(buildAttendanceCalendar(
      '2026-12',
      [{ date: '2026-12-01', status: 'absent' }],
      '2026-11-28',
      '2026-12-02'
    ));

    expect(statuses['2026-12-01']).toBe('future');
    expect(statuses['2026-12-02']).toBe('future');
    expect(statuses['2026-12-05']).toBe('saturday');
    expect(statuses['2026-12-06']).toBe('sunday');
    expect(statuses['2026-12-07']).toBe('future');
  });

  it('does not infer absences when the employment start date is unavailable', () => {
    const statuses = byDate(buildAttendanceCalendar('2026-11', [], '2026-11-28', null));
    expect(statuses['2026-11-27']).toBeNull();
  });

  it('counts today only after check-in or a post-cutoff absent mark and excludes approved leave', () => {
    const records = [
      { date: '2026-12-02', status: 'present', check_in: '09:55:00' },
      { date: '2026-12-03', status: 'absent' },
      { date: '2026-12-04', status: 'absent' },
    ];
    const leaves = [{ startDate: '2026-12-02', endDate: '2026-12-02' }];

    const beforeCutoff = byDate(buildAttendanceCalendar(
      '2026-12', records, '2026-12-04', '2026-12-01', [], leaves, '09:59'
    ));
    expect(beforeCutoff['2026-12-02']).toBeNull();
    expect(beforeCutoff['2026-12-03']).toBe('absent');
    expect(beforeCutoff['2026-12-04']).toBeNull();

    const afterCutoff = byDate(buildAttendanceCalendar(
      '2026-12', records, '2026-12-04', '2026-12-01', [], leaves, '10:01'
    ));
    expect(afterCutoff['2026-12-04']).toBe('absent');
  });
});
