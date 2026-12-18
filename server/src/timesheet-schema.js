export const TIMESHEET_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS hrm_timesheets (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_id INT NOT NULL,
    work_date DATE NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_hrm_timesheets_employee_date (employee_id, work_date),
    INDEX idx_hrm_timesheets_work_date (work_date)
  )`,
];
