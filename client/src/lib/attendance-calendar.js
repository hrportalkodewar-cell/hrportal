const pad = (value) => String(value).padStart(2, '0');

export function buildAttendanceCalendar(month, records, today, startDate, holidays = [], approvedLeaves = [], currentTime = '') {
  const [year, monthNumber] = String(month).split('-').map(Number);
  if (!Number.isInteger(year) || year < 1 || !Number.isInteger(monthNumber) || monthNumber < 1 || monthNumber > 12) {
    return [];
  }

  const firstDay = new Date(year, monthNumber - 1, 1);
  const totalDays = new Date(year, monthNumber, 0).getDate();
  const recordByDate = new Map(
    records.map((record) => [String(record.date).slice(0, 10), record])
  );
  const holidayDates = new Set(Array.isArray(holidays)
    ? holidays.map((holiday) => String(holiday).slice(0, 10))
    : []);
  const leaveRanges = Array.isArray(approvedLeaves) ? approvedLeaves : [];
  const afterAttendanceCutoff = currentTime > '10:00';
  const cells = Array(firstDay.getDay()).fill(null);

  for (let day = 1; day <= totalDays; day += 1) {
    const date = `${year}-${pad(monthNumber)}-${pad(day)}`;
    const weekday = new Date(year, monthNumber - 1, day).getDay();
    const record = recordByDate.get(date);
    let status = null;
    const onApprovedLeave = leaveRanges.some((leave) =>
      date >= leave.startDate && date <= leave.endDate
    );

    if (holidayDates.has(date)) status = 'holiday';
    else if (weekday === 0) status = 'sunday';
    else if (weekday === 6) status = 'saturday';
    else if (date > today) status = 'future';
    else if (onApprovedLeave) status = null;
    else if (date === today && record?.status === 'absent') {
      status = record.check_in || afterAttendanceCutoff ? 'absent' : null;
    }
    else if (date === today && !record?.check_in) status = null;
    else if (record?.status === 'absent') status = 'absent';
    else if (['present', 'late', 'remote', 'half-day'].includes(record?.status)) status = 'present';
    else if (date < today && startDate && date >= String(startDate).slice(0, 10)) status = 'absent';

    cells.push({ date, day, status, attendanceStatus: record?.status || null, isToday: date === today });
  }

  return cells;
}
