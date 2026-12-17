import { SALARY_MAX, SALARY_MIN } from '../config/employee.js';

const NAME_RE = /^[A-Za-z]+(?:[ '\-][A-Za-z]+)*$/;
const PHONE_RE = /^\d{10}$/;
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

export const sanitizeName = (value) => value.replace(/[^A-Za-z '\-]/g, '');
export const sanitizePhone = (value) => value.replace(/\D/g, '').slice(0, 10);
export const sanitizeSalary = (value) => value.replace(/\D/g, '');

export function validateFirstName(value) {
  const name = value.trim();
  if (!name) return 'First name is required.';
  if (!NAME_RE.test(name)) return 'Name can contain letters only.';
  if (name.length < 2 || name.length > 50) return 'Name must be between 2 and 50 characters.';
  return '';
}

export function validateLastName(value) {
  const name = value.trim();
  if (!name) return 'Last name is required.';
  if (!NAME_RE.test(name)) return 'Name can contain letters only.';
  if (name.length < 2 || name.length > 50) return 'Name must be between 2 and 50 characters.';
  return '';
}

export function validatePhone(value) {
  if (!value) return 'Phone number is required.';
  return PHONE_RE.test(value) ? '' : 'Enter a valid 10-digit phone number.';
}

export function validateEmail(value) {
  const email = value.trim();
  if (!email) return 'Email is required.';
  if (email.length > 120) return 'Email must be 120 characters or fewer.';
  return EMAIL_RE.test(email)
    ? ''
    : 'Enter a valid email address (example: name@company.com).';
}

export function validateSalary(value) {
  if (!String(value).trim()) return 'Salary is required.';
  if (!/^\d+$/.test(String(value))) return 'Salary must be between 1,20,000 and 1,00,00,000.';
  const salary = Number(value);
  return Number.isInteger(salary) && salary >= SALARY_MIN && salary <= SALARY_MAX
    ? ''
    : 'Salary must be between 1,20,000 and 1,00,00,000.';
}

export function validateDesignation(value) {
  return value.trim() ? '' : 'Job title is required.';
}

export function validateJoinDate(value) {
  return value ? '' : 'Start date is required.';
}

export function validateDateOfBirth(value, today = new Date()) {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return 'Enter a valid date of birth.';

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return 'Enter a valid date of birth.';
  }

  let age = today.getFullYear() - year;
  if (
    today.getMonth() + 1 < month ||
    (today.getMonth() + 1 === month && today.getDate() < day)
  ) {
    age -= 1;
  }
  return age >= 18 ? '' : 'Employee must be at least 18 years old.';
}

export function validatePassword(value) {
  if (!value) return 'Password is required.';
  return value.length >= 8 ? '' : 'Password must be at least 8 characters.';
}

export const EMPLOYEE_FORM_VALIDATORS = {
  first_name: validateFirstName,
  last_name: validateLastName,
  email: validateEmail,
  phone: validatePhone,
  date_of_birth: validateDateOfBirth,
  salary: validateSalary,
  designation: validateDesignation,
  join_date: validateJoinDate,
};

export function validateEmployeeForm(values, { partial = false } = {}) {
  const errors = {};
  for (const [field, validate] of Object.entries(EMPLOYEE_FORM_VALIDATORS)) {
    if (partial && !Object.prototype.hasOwnProperty.call(values, field)) continue;
    const error = validate(String(values[field] ?? ''));
    if (error) errors[field] = error;
  }
  if (!partial || Object.prototype.hasOwnProperty.call(values, 'password')) {
    const error = validatePassword(String(values.password ?? ''));
    if (error) errors.password = error;
  }
  return errors;
}

export function getChangedEmployeeFields(values, baseline) {
  return Object.fromEntries(
    Object.entries(values).filter(([field, value]) => {
      const baselineValue = baseline[field];
      return String(value ?? '') !== String(baselineValue ?? '');
    })
  );
}

export function formatIndianSalary(value) {
  const salary = String(value ?? '');
  if (!/^\d+$/.test(salary)) return salary;
  return Number(salary).toLocaleString('en-IN');
}
