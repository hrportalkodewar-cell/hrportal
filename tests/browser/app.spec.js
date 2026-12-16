import { expect, test } from '@playwright/test';
import { DEFAULT_ROLE_PERMISSIONS } from '../../server/src/permissions.js';

const roleNames = {
  super_admin: 'Super Admin',
  ceo: 'CEO',
  administration: 'Administration',
  hr: 'HR',
  employee: 'Employee',
};

const routes = [
  { path: '/', permission: ['dashboard.view'] },
  { path: '/employees', permission: ['employees.view'] },
  { path: '/departments', permission: ['departments.view'] },
  { path: '/attendance', permission: ['attendance.view_all', 'attendance.self'] },
  { path: '/leaves', permission: ['leaves.view_all', 'leaves.self'] },
  { path: '/payroll', permission: ['payroll.view_all', 'payroll.self'] },
  { path: '/recruitment', permission: ['recruitment.view'] },
  { path: '/recruitment/offers', permission: ['recruitment.offers.view'] },
  { path: '/onboarding', permission: ['onboarding.view', 'onboarding.manage', 'onboarding.self'] },
  { path: '/offboarding/resignations', permission: ['offboarding.view', 'offboarding.manage', 'offboarding.self'] },
  { path: '/expenses', permission: ['expenses.dashboard', 'expenses.self'] },
  { path: '/expenses/approvals', permission: ['expenses.approve'] },
  { path: '/expenses/reimbursements', permission: ['expenses.reimburse'] },
  { path: '/expenses/reports', permission: ['expenses.reports'] },
  { path: '/performance', permission: ['performance.dashboard', 'performance.goals.self'] },
  { path: '/notifications', permission: ['dashboard.view'] },
  { path: '/performance/goals', permission: ['performance.goals.view', 'performance.goals.manage', 'performance.goals.self'] },
  { path: '/performance/review-cycles', permission: ['performance.reviews.view', 'performance.reviews.manage'] },
  { path: '/performance/reports', permission: ['performance.reports'] },
  { path: '/announcements', permission: ['announcements.view', 'announcements.self'] },
  { path: '/announcements/all', permission: ['announcements.view'] },
  { path: '/announcements/my', permission: ['announcements.self'] },
  { path: '/announcements/reports', permission: ['announcements.reports'] },
  { path: '/helpdesk', permission: ['helpdesk.dashboard', 'helpdesk.self', 'helpdesk.view_all'] },
  { path: '/helpdesk/my', permission: ['helpdesk.self', 'helpdesk.view_all'] },
  { path: '/helpdesk/requests', permission: ['helpdesk.view_all'] },
  { path: '/helpdesk/categories', permission: ['helpdesk.categories.manage'] },
  { path: '/helpdesk/reports', permission: ['helpdesk.reports'] },
];

function isAllowed(role, permissions) {
  return permissions.some((permission) => (DEFAULT_ROLE_PERMISSIONS[role] || []).includes(permission));
}

async function mockApi(page, role, { onEmployeeCreate, onLeaveCreate, leaveBalance = null } = {}) {
  const user = {
    id: role === 'super_admin' ? 1 : 2,
    name: `${roleNames[role]} Test`,
    email: `${role}@example.test`,
    role,
    roleLabel: roleNames[role],
    employeeId: role === 'employee' ? 1005 : null,
    permissions: DEFAULT_ROLE_PERMISSIONS[role],
  };
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/employees' && route.request().method() === 'POST') {
      onEmployeeCreate?.(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { message: 'Employee added successfully.' } });
    }
    if (url.pathname === '/api/auth/login') {
      return route.fulfill({ json: { token: 'browser-only-token', user } });
    }
    if (url.pathname === '/api/auth/me') {
      return route.fulfill({ json: { user, employee: null } });
    }
    if (url.pathname === '/api/leaves') {
      if (route.request().method() === 'GET') {
        return route.fulfill({ json: { data: [], stats: null, balance: leaveBalance } });
      }
      onLeaveCreate?.(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { message: 'Leave request submitted for approval.' } });
    }
    if (url.pathname === '/api/notifications') {
      if (route.request().method() === 'GET') {
        const allItems = [
          { id: 501, type: 'leave', title: 'Leave request update', body: 'Your leave request is awaiting review.', to: '/leaves', readAt: null, createdAt: '2026-11-01' },
          { id: 502, type: 'success', title: 'Welcome update', body: 'A new team member joined.', to: '/employees', readAt: '2026-10-30', createdAt: '2026-10-30' },
        ];
        const items = url.searchParams.get('filter') === 'unread'
          ? allItems.filter((item) => !item.readAt)
          : allItems;
        return route.fulfill({ json: { items, count: items.length, unreadCount: 1 } });
      }
      return route.fulfill({ json: { message: 'Notification updated.' } });
    }
    if (url.pathname === '/api/notifications/unread-count') {
      return route.fulfill({ json: { count: 1 } });
    }
    if (url.pathname === '/api/dashboard') {
      return route.fulfill({
        json: {
          role: role === 'employee' ? 'employee' : 'manager',
          stats: {
            attendanceRate: null,
            markedToday: 0,
            pendingLeaves: 0,
            totalEmployees: 0,
            newHires: 0,
            presentToday: 0,
            lateToday: 0,
            remoteToday: 0,
            notMarked: 0,
            approvedLeaves: 0,
            monthlyPayroll: 0,
            payrollPaid: 0,
            payrollPending: 0,
            activeEmployees: 0,
          },
          attendanceToday: { present: 0, late: 0, remote: 0, halfDay: 0, notMarked: 0 },
          headcountTrend: [],
          departmentDistribution: [],
          weeklyAttendance: [],
          pendingLeaves: [],
          recentHires: [],
          birthdays: [],
          employee: { designation: 'Test employee', department_name: 'Test department' },
          my: {
            today: null,
            attendanceRate: null,
            attended: 0,
            daysRecorded: 0,
            eligibleWorkingDays: 0,
            late: 0,
            absent: 0,
            avgHours: 0,
            leave: { annualRemaining: 24, annualUsed: 0, annualTotal: 24, pending: 0 },
            latestPayroll: null,
          },
        },
      });
    }
    if (url.pathname === '/api/performance/dashboard') {
      const personal = role === 'employee';
      return route.fulfill({
        json: {
          scope: personal ? 'personal' : 'organisation',
          range: { from: null, to: null },
          stats: {
            ...(personal ? {} : { totalEmployees: 32 }),
            totalGoals: personal ? 2 : 9,
            inProgress: personal ? 1 : 4,
            completed: personal ? 1 : 3,
            pending: 0,
            overdue: 0,
            cancelled: 0,
            activeReviewCycles: personal ? 1 : 2,
            completedReviewCycles: personal ? 0 : 1,
          },
          statusBreakdown: [
            { status: 'in_progress', count: personal ? 1 : 4 },
            { status: 'completed', count: personal ? 1 : 3 },
          ],
          monthly: [],
          byDepartment: personal
            ? []
            : [{ name: 'Engineering', color: 'indigo', total: 4, completed: 2 }],
          recentActivities: personal
            ? [{
                id: 1,
                action: 'progress_updated',
                goal_title: 'My personal goal',
                description: 'Progress updated from 10% to 40%.',
                created_at: '2026-11-01',
                user_name: 'Employee Test',
              }]
            : [{
                id: 2,
                action: 'progress_updated',
                goal_title: 'Organisation goal',
                description: 'Progress updated from 10% to 40%.',
                created_at: '2026-11-01',
                user_name: 'HR Test',
              }],
        },
      });
    }
    if (url.pathname === '/api/departments') {
      return route.fulfill({
        json: {
          data: [{
            id: 1,
            name: 'Customer Success',
            description: 'Onboarding and long-term customer happiness.',
            color: 'indigo',
            head_id: 1005,
            head_name: 'Zoe Nguyen',
            head_color: 'violet',
            employee_count: 2,
            avg_salary: 120000,
          }],
        },
      });
    }
    if (url.pathname === '/api/departments/1') {
      return route.fulfill({
        json: {
          department: {
            id: 1,
            name: 'Customer Success',
            description: 'Onboarding and long-term customer happiness.',
            color: 'indigo',
            head_id: 1005,
            head_name: 'Zoe Nguyen',
          },
          members: [{
            id: 1005,
            first_name: 'Zoe',
            last_name: 'Nguyen',
            designation: 'Customer Success Lead',
            email: 'zoe@example.test',
            status: 'active',
            avatar_color: 'violet',
          }],
        },
      });
    }
    if (route.request().method() === 'GET') {
      return route.fulfill({
        json: {
          data: [],
          rows: [],
          stats: {},
          summary: {},
          pagination: { page: 1, limit: 10, total: 0, pages: 0 },
          total: 0,
          pages: 0,
          departments: [],
          employees: [],
          notifications: [],
        },
      });
    }
    return route.fulfill({ status: 201, json: { id: 9001, message: 'Test fixture saved.' } });
  });
}

for (const [role, canManage] of [['administration', true], ['ceo', false], ['hr', false]]) {
  test(`${roleNames[role]} sees department actions only with manage permission`, async ({ page }) => {
    await mockApi(page, role);
    await signIn(page, role);
    await page.goto('/departments');

    const main = page.getByRole('main');
    const addButton = main.getByRole('button', { name: 'Add department', exact: true });
    if (canManage) {
      await expect(addButton).toBeVisible();
    } else {
      await expect(addButton).toHaveCount(0);
    }

    await main.getByRole('button', { name: 'View team' }).click();
    await expect(page.getByRole('heading', { name: 'Customer Success' }).last()).toBeVisible();
    const editButton = page.getByRole('button', { name: 'Edit department', exact: true });
    if (canManage) {
      await expect(editButton).toBeVisible();
      await editButton.click();
      await expect(page.getByRole('heading', { name: 'Edit department', exact: true })).toBeVisible();
    } else {
      await expect(editButton).toHaveCount(0);
    }
  });
}

async function signIn(page, role) {
  await page.goto('/login');
  await page.getByPlaceholder('you@company.com').fill(`${role}@example.test`);
  await page.getByPlaceholder('Enter your password').fill('browser-test-password');
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page).toHaveURL('/');
}

test('login, sidebar navigation, and logout work against API fixtures', async ({ page }) => {
  await mockApi(page, 'hr');
  await signIn(page, 'hr');
  await page.getByRole('button', { name: /HR Test/ }).click();
  await expect(page.getByRole('button', { name: 'Sign out' }).last()).toBeVisible();
  await page.goto('/performance/goals');
  await expect(page.getByRole('main').getByRole('heading', { name: 'Goal management' })).toBeVisible();
  const searchRequest = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === '/api/performance/goals' && url.searchParams.get('search') === 'regression';
  });
  await page.getByPlaceholder('Search goals or employees…').fill('regression');
  await searchRequest;
  await page.getByRole('main').getByRole('button', { name: 'Assign goal' }).first().click();
  await expect(page.getByRole('heading', { name: 'Assign a goal' })).toBeVisible();
  await page.getByRole('button', { name: 'Assign goal', exact: true }).last().click();
  await expect(page.getByText('Please enter a goal title.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: /HR Test/ }).click();
  await page.getByRole('button', { name: 'Sign out' }).last().click();
  await expect(page).toHaveURL(/\/login$/);
});

test('login validation and rejected credentials remain on the sign-in page', async ({ page }) => {
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({ status: 401, json: { message: 'Invalid email or password.' } })
  );
  await page.goto('/login');
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page.getByText('Enter your email and password to continue.')).toBeVisible();
  await page.getByPlaceholder('you@company.com').fill('user@example.test');
  await page.getByPlaceholder('Enter your password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(page.getByText('Invalid email or password.')).toBeVisible();
});

test('login is session-only by default and legacy persistent sessions require a fresh sign-in', async ({ page }) => {
  await mockApi(page, 'hr');
  await page.addInitScript(() => {
    if (!localStorage.getItem('test-legacy-session-seeded')) {
      localStorage.setItem('aurora_token', 'legacy-persistent-token');
      localStorage.setItem('aurora_user', JSON.stringify({ role: 'super_admin', name: 'Old Session' }));
      localStorage.setItem('test-legacy-session-seeded', 'true');
    }
  });

  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.getItem('aurora_token'))).toBeNull();

  await expect(page.getByLabel('Keep me signed in')).not.toBeChecked();
  await signIn(page, 'hr');
  expect(await page.evaluate(() => sessionStorage.getItem('aurora_token'))).toBe('browser-only-token');
  expect(await page.evaluate(() => localStorage.getItem('aurora_token'))).toBeNull();

  const context = page.context();
  await page.close();
  const reopenedPage = await context.newPage();
  await reopenedPage.goto('/');
  await expect(reopenedPage).toHaveURL(/\/login$/);

  await mockApi(reopenedPage, 'hr');
  await reopenedPage.getByLabel('Keep me signed in').check();
  await reopenedPage.getByPlaceholder('you@company.com').fill('hr@example.test');
  await reopenedPage.getByPlaceholder('Enter your password').fill('browser-test-password');
  await reopenedPage.getByRole('button', { name: 'Sign in to workspace' }).click();
  await expect(reopenedPage).toHaveURL('/');
  expect(await reopenedPage.evaluate(() => localStorage.getItem('aurora_token'))).toBe('browser-only-token');
  expect(await reopenedPage.evaluate(() => sessionStorage.getItem('aurora_token'))).toBeNull();
});

test('Add Employee validates fields, controls salary changes, and submits normalized values', async ({ page }) => {
  let submittedEmployee;
  await mockApi(page, 'hr', {
    onEmployeeCreate: (employee) => { submittedEmployee = employee; },
  });
  await signIn(page, 'hr');
  await page.goto('/employees');
  await page.getByRole('button', { name: 'Add employee', exact: true }).click();

  const firstName = page.getByLabel('First name');
  const email = page.getByLabel('Work email');
  const initialPassword = page.getByLabel('Initial password');
  await expect(page.locator('form')).toHaveAttribute('autocomplete', 'off');
  await expect(email).toHaveAttribute('autocomplete', 'off');
  await expect(initialPassword).toHaveAttribute('autocomplete', 'new-password');
  await expect(page.locator('#employee-create-login')).toHaveCount(0);
  await expect(email).toHaveAttribute('required', '');
  await expect(initialPassword).toHaveAttribute('required', '');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(initialPassword).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(initialPassword).toHaveAttribute('type', 'password');
  await expect(page.getByText('Email is required.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add employee', exact: true }).last()).toBeDisabled();
  await page.locator('form').evaluate((form) => form.requestSubmit());
  await expect(page.getByText('Email is required.')).toBeVisible();
  await expect(page.getByText('Password is required.')).toBeVisible();
  await expect(firstName).toBeFocused();

  await firstName.fill('John1');
  await expect(firstName).toHaveValue('John');
  await firstName.fill('John--');
  await page.getByLabel('Last name').focus();
  await expect(page.getByText('Name can contain letters only.')).toBeVisible();
  await firstName.fill('John');
  await expect(page.getByText('Name can contain letters only.')).toHaveCount(0);
  await firstName.fill('');
  await firstName.evaluate((input) => {
    const clipboard = new DataTransfer();
    clipboard.setData('text', 'Jo!hn');
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true }));
  });
  await expect(firstName).toHaveValue('John');

  const phone = page.getByLabel('Phone');
  await phone.fill('abc');
  await expect(phone).toHaveValue('');
  await phone.evaluate((input) => {
    const clipboard = new DataTransfer();
    clipboard.setData('text', '+1 (415) 555-0100');
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true }));
  });
  await expect(phone).toHaveValue('1415555010');
  await phone.fill('');
  await phone.pressSequentially('12345abc678901');
  await expect(phone).toHaveValue('1234567890');
  await phone.fill('12345');
  await page.getByLabel('Work email').focus();
  await expect(page.getByText('Enter a valid 10-digit phone number.')).toBeVisible();
  await phone.fill('4155550100');
  await expect(page.getByText('Enter a valid 10-digit phone number.')).toHaveCount(0);

  await email.fill('abc@');
  await page.getByLabel('City').focus();
  await expect(page.getByText('Enter a valid email address (example: name@company.com).')).toBeVisible();
  await email.fill('  JOHN@EXAMPLE.COM  ');
  await expect(page.getByText('Enter a valid email address (example: name@company.com).')).toHaveCount(0);

  const salary = page.getByLabel('Annual salary (INR)');
  await salary.fill('');
  await page.getByLabel('Start date').focus();
  await expect(page.getByText('Salary is required.')).toBeVisible();
  await salary.fill('50abc000');
  await expect(salary).toHaveValue('50000');
  await page.getByLabel('Start date').focus();
  await expect(page.getByText('Salary must be between 1,20,000 and 1,00,00,000.')).toBeVisible();
  await salary.focus();
  await expect(salary).toHaveValue('50000');
  await salary.fill('120000');
  await page.getByLabel('Start date').focus();
  await expect(salary).toHaveValue('1,20,000');
  await expect(page.getByRole('button', { name: 'Decrease salary' })).toBeDisabled();
  await salary.focus();
  await expect(salary).toHaveValue('120000');
  await page.getByRole('button', { name: 'Increase salary' }).click();
  await expect(salary).toHaveValue('1,25,000');
  await page.getByRole('button', { name: 'Decrease salary' }).click();
  await expect(salary).toHaveValue('1,20,000');
  await expect(page.getByRole('button', { name: 'Decrease salary' })).toBeDisabled();
  await salary.focus();
  await expect(salary).toHaveValue('120000');
  await salary.fill('10000000');
  await page.getByLabel('Start date').focus();
  await expect(salary).toHaveValue('1,00,00,000');
  await expect(page.getByRole('button', { name: 'Increase salary' })).toBeDisabled();
  await salary.focus();
  await salary.dispatchEvent('wheel');
  await expect(salary).toHaveValue('1,00,00,000');

  await page.getByLabel('Job title').fill('Designer');
  await page.getByLabel('Last name').fill("O'Neil");
  await email.fill('  JOHN@EXAMPLE.COM  ');
  await initialPassword.fill('temporary-password');
  await page.locator('form').evaluate((form) => form.requestSubmit());
  await expect.poll(() => submittedEmployee).toBeTruthy();
  expect(submittedEmployee.email).toBe('john@example.com');
  expect(submittedEmployee.password).toBe('temporary-password');
  expect(submittedEmployee.salary).toBe(10000000);
  expect(submittedEmployee.phone).toBe('4155550100');
});

for (const role of Object.keys(roleNames)) {
  test(`${roleNames[role]} route access follows the frontend permission matrix`, async ({ page }) => {
    test.setTimeout(120_000);
    await mockApi(page, role);
    await signIn(page, role);

    for (const route of routes) {
      await page.goto(route.path);
      if (isAllowed(role, route.permission)) {
        await expect.poll(() => new URL(page.url()).pathname).toBe(route.path);
        await expect(page.locator('header h1')).toBeVisible();
      } else {
        await expect.poll(() => new URL(page.url()).pathname).toBe('/');
      }
    }

    const navLabels = await page.locator('aside').innerText();
    if (role === 'employee') {
      expect(navLabels).not.toContain('Performance reports');
      expect(navLabels).not.toContain('Expense reports');
    }
  });
}

test('employee performance dashboard shows only personal metrics', async ({ page }) => {
  await mockApi(page, 'employee');
  await signIn(page, 'employee');
  await page.goto('/performance');

  const main = page.getByRole('main');
  await expect(main.getByText('My assigned goals')).toBeVisible();
  await expect(main.getByText('My active review cycles')).toBeVisible();
  await expect(main.getByText('My completed review cycles')).toBeVisible();
  await expect(main.getByText('My monthly goal completion')).toBeVisible();
  await expect(main.getByText('My goal status distribution')).toBeVisible();
  await expect(main.getByText('My recent activity')).toBeVisible();
  await expect(main.getByText('My personal goal')).toBeVisible();

  await expect(main.getByText('Total employees')).toHaveCount(0);
  await expect(main.getByText('Active employees')).toHaveCount(0);
  await expect(main.getByText('Department-wise goal progress')).toHaveCount(0);
  await expect(main.getByText('Organisation goal')).toHaveCount(0);
});

test('employee dashboard shows a no-record attendance state instead of 100 percent', async ({ page }) => {
  await mockApi(page, 'employee');
  await signIn(page, 'employee');

  const main = page.getByRole('main');
  await expect(main.getByText('Attendance rate', { exact: true })).toBeVisible();
  await expect(main.getByText('— %', { exact: true })).toBeVisible();
  await expect(main.getByText('No attendance records yet', { exact: true })).toBeVisible();
  await expect(main.getByText('100%', { exact: true })).toHaveCount(0);
});

test('leave usage reminder shows the dynamically calculated resulting year total', async ({ page }) => {
  const year = new Date().getFullYear();
  let submittedLeave;
  await mockApi(page, 'employee', {
    leaveBalance: { annualRemaining: 17, annualUsed: 7, annualTotal: 24, sickUsed: 0, cumulativeDays: 7, cumulativeYear: year },
    onLeaveCreate: (leave) => { submittedLeave = leave; },
  });
  await signIn(page, 'employee');
  await page.goto('/leaves');
  await page.getByRole('button', { name: 'Request leave' }).click();

  const date = new Date();
  date.setDate(date.getDate() + 1);
  while (date.getDay() === 0 || date.getDay() === 6) date.setDate(date.getDate() + 1);
  const leaveDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  await page.getByLabel('From').fill(leaveDate);
  await page.getByLabel('To').fill(leaveDate);
  await page.getByLabel('Reason').fill('Personal matter');
  await page.getByRole('button', { name: 'Submit request' }).click();

  await expect(page.getByText(new RegExp(`currently total 7 days in ${year}\\. This request will bring your total to 8 days\\.`))).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect.poll(() => submittedLeave).toMatchObject({ startDate: leaveDate, endDate: leaveDate });
});

test('employee attendance calendar navigates months and stays responsive', async ({ page }) => {
  await mockApi(page, 'employee');
  await signIn(page, 'employee');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/attendance');

  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Attendance calendar' })).toBeVisible();
  await expect(main.getByRole('columnheader')).toHaveCount(7);
  for (const label of ['Present', 'Absent', 'Saturday', 'Sunday', 'Future working day']) {
    await expect(main.getByText(label, { exact: true })).toBeVisible();
  }

  const calendar = main.getByRole('grid');
  const now = new Date();
  await expect(calendar.getByRole('gridcell')).toHaveCount(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate());
  const legendColors = {
    Present: 'rgb(34, 197, 94)',
    Absent: 'rgb(239, 68, 68)',
    Saturday: 'rgb(59, 130, 246)',
    Sunday: 'rgb(139, 92, 246)',
    'Future working day': 'rgb(229, 231, 235)',
  };
  for (const [label, color] of Object.entries(legendColors)) {
    await expect(main.getByText(label, { exact: true }).locator('span[aria-hidden="true"]')).toHaveCSS('background-color', color);
  }
  const previousMonth = await calendar.getAttribute('aria-label');
  await main.getByRole('button', { name: 'Next month' }).click();
  await expect(calendar).not.toHaveAttribute('aria-label', previousMonth);
  const dimensions = await page.locator('html').evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);
});

test('employee document upload hides relieving and experience letter categories', async ({ page }) => {
  await mockApi(page, 'employee');
  await page.route('**/api/documents/categories', (route) => route.fulfill({
    json: {
      data: [
        { id: 1, name: 'Relieving Letter', slug: 'relieving-letter', group_name: 'Employment Documents', is_active: 1 },
        { id: 2, name: 'Experience Letter', slug: 'experience-letter', group_name: 'Employment Documents', is_active: 1 },
        { id: 3, name: 'Photograph', slug: 'photograph', group_name: 'Identity Documents', is_active: 1 },
      ],
    },
  }));
  await signIn(page, 'employee');
  await page.goto('/documents/my');
  await page.getByRole('button', { name: 'Upload document' }).first().click();

  const category = page.getByLabel('Document category');
  await expect(category.locator('option[value="1"]')).toHaveCount(0);
  await expect(category.locator('option[value="2"]')).toHaveCount(0);
  await expect(category.locator('option[value="3"]')).toHaveCount(1);
});

test('pending verification employee upload opens with the selected employee', async ({ page }) => {
  let uploadedEmployeeId = '';
  await mockApi(page, 'super_admin');
  await page.route('**/api/documents/directory**', (route) => route.fulfill({
    json: {
      data: [{
        employee_id: 1005,
        employee_name: 'King Kong',
        employee_code: 'EMP-1031',
        department_name: 'Marketing',
        pending: 1,
        total: 1,
      }],
      totalEmployees: 1,
      totalDocuments: 1,
    },
  }));
  await page.route('**/api/documents/categories', (route) => route.fulfill({
    json: { data: [{ id: 1, name: 'Photograph', slug: 'photograph', group_name: 'Identity Documents', is_active: 1 }] },
  }));
  await page.route('**/api/documents/employee/1005/summary', (route) => route.fulfill({
    json: { summary: { total: 1, verified: 0, pending: 1, missing: 0 }, documents: [], required: [] },
  }));
  await page.route('**/api/documents', async (route) => {
    const body = route.request().postDataBuffer().toString();
    uploadedEmployeeId = body.match(/name="employeeId"\r\n\r\n([^\r\n]+)/)?.[1] || '';
    await route.fulfill({ json: { message: 'Document uploaded.', document: {} } });
  });
  await signIn(page, 'super_admin');
  await page.goto('/documents/pending-verification');

  await page.getByRole('button', { name: /King Kong/ }).click();
  await page.getByRole('button', { name: 'Upload document', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Upload document' })).toBeVisible();
  await page.getByLabel('Document category').selectOption('1');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'proof.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('test document'),
  });
  await page.getByRole('button', { name: 'Upload document', exact: true }).click();
  await expect.poll(() => uploadedEmployeeId).toBe('1005');
});

test('document reports employee upload uses the selected employee', async ({ page }) => {
  let uploadedEmployeeId = '';
  await mockApi(page, 'super_admin');
  await page.route('**/api/documents/reports', (route) => route.fulfill({
    json: {
      summary: {},
      byCategory: [],
      byStatus: [],
      byDepartment: [],
      expiryEmployees: [{
        employee_id: 1005,
        employee_name: 'King Kong',
        employee_code: 'EMP-1031',
        department_name: 'Marketing',
        total: 1,
        expired: 0,
        expiring: 1,
      }],
      rejectedEmployees: [],
      missingEmployees: [],
    },
  }));
  await page.route('**/api/documents/categories', (route) => route.fulfill({
    json: { data: [{ id: 1, name: 'Photograph', slug: 'photograph', group_name: 'Identity Documents', is_active: 1 }] },
  }));
  await page.route('**/api/documents/employee/1005/summary', (route) => route.fulfill({
    json: { summary: { total: 1, verified: 0, pending: 0, missing: 0 }, documents: [], required: [] },
  }));
  await page.route('**/api/documents', async (route) => {
    const body = route.request().postDataBuffer().toString();
    uploadedEmployeeId = body.match(/name="employeeId"\r\n\r\n([^\r\n]+)/)?.[1] || '';
    await route.fulfill({ json: { message: 'Document uploaded.', document: {} } });
  });
  await signIn(page, 'super_admin');
  await page.goto('/documents/reports');

  await page.getByRole('button', { name: /King Kong/ }).click();
  await page.getByRole('button', { name: 'Upload document', exact: true }).click();
  await page.getByLabel('Document category').selectOption('1');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'proof.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('test document'),
  });
  await page.getByRole('button', { name: 'Upload document', exact: true }).click();

  await expect.poll(() => uploadedEmployeeId).toBe('1005');
});

test('helpdesk request timestamps display in the organization timezone', async ({ page }) => {
  await mockApi(page, 'employee');
  await page.route('**/api/helpdesk/my-tickets**', (route) => route.fulfill({
    json: {
      data: [{
        id: 1,
        ticket_number: 'HR-2026-0003',
        subject: 'Salary not credited',
        category_name: 'Payroll & Salary',
        status: 'open',
        status_label: 'Open',
        priority: 'high',
        priority_label: 'High',
        created_at: '2026-12-15 06:07:00',
        updated_at: '2026-12-15 06:07:00',
      }],
      summary: { total: 1, open: 1, unresolved: 1 },
      pagination: { page: 1, pages: 1, total: 1, limit: 15 },
    },
  }));
  await signIn(page, 'employee');
  await page.goto('/helpdesk/my');

  await expect(page.getByText(/Submitted Dec 15, 2026, 11:37 AM/)).toBeVisible();
});

test('employee attendance average excludes records with no completed work hours', async ({ page }) => {
  await mockApi(page, 'employee');
  await page.route('**/api/attendance**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/attendance/me/today') {
      return route.fulfill({ json: { record: null } });
    }

    const month = new Date();
    const monthKey = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
    return route.fulfill({
      json: {
        data: [
          { id: 1, date: `${monthKey}-01`, status: 'present', work_hours: 2.2 },
          { id: 2, date: `${monthKey}-02`, status: 'present', work_hours: 0 },
        ],
        employeeStartDate: `${monthKey}-01`,
        holidays: [],
        approvedLeaves: [],
      },
    });
  });
  await signIn(page, 'employee');
  await page.goto('/attendance');

  await expect(
    page.getByText('Avg. hours', { exact: true }).locator('..').getByText('2.2h', { exact: true })
  ).toBeVisible();
});

for (const role of ['super_admin', 'ceo', 'administration', 'hr']) {
  test(`${roleNames[role]} performance dashboard keeps organisation-wide metrics`, async ({ page }) => {
    await mockApi(page, role);
    await signIn(page, role);
    await page.goto('/performance');

    const main = page.getByRole('main');
    await expect(main.getByText(/A live view of organisation/i)).toBeVisible();
    await expect(main.getByText('Goals assigned')).toBeVisible();
    await expect(main.getByText('Department-wise goal progress')).toBeVisible();
    await expect(main.getByText('Monthly goal completion')).toBeVisible();
    await expect(main.getByText('Goal status distribution')).toBeVisible();
    await expect(main.getByText('Recent activity')).toBeVisible();
    await expect(main.getByText('Total employees')).toBeVisible();
    await expect(main.getByText('Active review cycles')).toBeVisible();
    await expect(main.getByText('Completed review cycles')).toBeVisible();
  });
}

test('primary pages stay within common responsive viewports', async ({ page }) => {
  test.setTimeout(180_000);
  await mockApi(page, 'hr');
  await signIn(page, 'hr');
  const sizes = [
    { width: 1920, height: 1080 },
    { width: 1366, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
  ];

  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const path of ['/', '/employees', '/attendance', '/leaves', '/payroll', '/recruitment', '/expenses', '/performance', '/announcements', '/announcements/my', '/helpdesk', '/helpdesk/requests', '/helpdesk/reports']) {
      await page.goto(path);
      await expect(page).not.toHaveURL(/\/login$/);
      const dimensions = await page.locator('html').evaluate((element) => ({
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
      }));
      const overflowingElements = await page.locator('body').evaluate((body) => {
        const width = document.documentElement.clientWidth;
        return [...body.querySelectorAll('*')]
          .map((element) => ({ tag: element.tagName, className: String(element.className || '').slice(0, 100), right: Math.round(element.getBoundingClientRect().right) }))
          .filter((element) => element.right > width + 1)
          .slice(0, 5);
      });
      expect(
        dimensions.scrollWidth,
        `Horizontal overflow at ${size.width}x${size.height} on ${path}: ${JSON.stringify({ dimensions, overflowingElements })}`
      ).toBeLessThanOrEqual(dimensions.clientWidth + 1);
    }
  }
});

test('Reports read-only insights control scrolls to report data', async ({ page }) => {
  await mockApi(page, 'super_admin');
  await signIn(page, 'super_admin');
  await page.goto('/reports');

  await page.getByRole('button', { name: 'Read-only insights' }).click();
  await expect(page.locator('#report-insights')).toBeInViewport();
});

test('all registered authenticated pages render for a Super Admin using API fixtures', async ({ page }) => {
  test.setTimeout(180_000);
  await mockApi(page, 'super_admin');
  await signIn(page, 'super_admin');

  const paths = [
    '/',
    '/employees',
    '/departments',
    '/attendance',
    '/leaves',
    '/payroll',
    '/reports',
    '/access',
    '/audit',
    '/settings',
    '/recruitment',
    '/recruitment/jobs',
    '/recruitment/jobs/1',
    '/recruitment/candidates',
    '/recruitment/candidates/1',
    '/recruitment/pipeline',
    '/recruitment/applications',
    '/recruitment/interviews',
    '/recruitment/offers',
    '/recruitment/offers/1',
    '/recruitment/reports',
    '/onboarding',
    '/onboarding/records/1',
    '/onboarding/templates',
    '/offboarding/resignations',
    '/offboarding/notice-periods',
    '/offboarding/exit-documents',
    '/expenses',
    '/expenses/my',
    '/expenses/claims',
    '/expenses/approvals',
    '/expenses/reimbursements',
    '/expenses/categories',
    '/expenses/reports',
    '/expenses/settings',
    '/performance',
    '/performance/goals',
    '/performance/progress',
    '/performance/review-cycles',
    '/performance/review-history',
    '/performance/reports',
    '/announcements',
    '/announcements/all',
    '/announcements/my',
    '/announcements/reports',
    '/helpdesk',
    '/helpdesk/my',
    '/helpdesk/requests',
    '/helpdesk/categories',
    '/helpdesk/reports',
    '/notifications',
  ];
  const pageErrors = [];
  const consoleErrors = [];
  const failedApiResponses = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.url().includes('/api/') && response.status() >= 400) {
      failedApiResponses.push(`${response.status()} ${response.url()}`);
    }
  });

  for (const path of paths) {
    await page.goto(path);
    await expect(page.locator('header h1'), `${path} should render its page heading`).toBeVisible();
  }

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
  expect(failedApiResponses).toEqual([]);
});

test('candidate portal explains that a token is required', async ({ page }) => {
  await page.goto('/portal/candidate');
  await expect(page.getByText('No candidate authorization token provided in the URL.')).toBeVisible();
});

for (const role of Object.keys(roleNames)) {
  test(`${roleNames[role]} sees leave dashboard wording appropriate to their permission`, async ({ page }) => {
    await mockApi(page, role);
    await signIn(page, role);
    if (role === 'employee') {
      await expect(page.getByRole('button', { name: /Review leaves|View leave requests/ })).toHaveCount(0);
      return;
    }
    const label = DEFAULT_ROLE_PERMISSIONS[role].includes('leaves.manage')
      ? 'Review leaves'
      : 'View leave requests';
    await expect(page.getByRole('button', { name: new RegExp(label) })).toBeVisible();
    if (!DEFAULT_ROLE_PERMISSIONS[role].includes('leaves.manage')) {
      await expect(page.getByRole('button', { name: /Approve|Reject/ })).toHaveCount(0);
    }
  });
}

test('notification inbox filters unread items and marks notifications read', async ({ page }) => {
  const updated = [];
  await mockApi(page, 'hr');
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().includes('/api/notifications/')) {
      updated.push(new URL(request.url()).pathname);
    }
  });
  await signIn(page, 'hr');
  await page.goto('/notifications');
  await expect(page.locator('main').getByRole('heading', { name: 'Notifications' })).toBeVisible();
  await expect(page.getByText('Leave request update')).toBeVisible();
  await page.getByRole('tab', { name: 'Unread' }).click();
  await expect(page.getByText('Welcome update')).toHaveCount(0);
  await page.getByRole('button', { name: 'Mark read' }).click();
  await expect.poll(() => updated).toContain('/api/notifications/501/read');
  await page.getByRole('tab', { name: 'All' }).click();
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect.poll(() => updated).toContain('/api/notifications/read-all');
});

test('notification bell shows unread items while the inbox keeps read history', async ({ page }) => {
  const notificationRequests = [];
  await mockApi(page, 'hr');
  page.on('request', (request) => {
    if (request.method() === 'GET' && request.url().includes('/api/notifications?')) {
      notificationRequests.push(new URL(request.url()));
    }
  });
  await signIn(page, 'hr');

  await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  await expect(page.getByText('Leave request update')).toBeVisible();
  await expect(page.getByText('Welcome update')).toHaveCount(0);
  expect(notificationRequests.some((url) => url.searchParams.get('filter') === 'unread')).toBe(true);

  await page.getByRole('button', { name: 'View all notifications' }).click();
  await expect(page.locator('main').getByText('Welcome update')).toBeVisible();
});

test('marking notifications read updates the bell without a browser refresh', async ({ page }) => {
  let readAt = null;
  const notification = {
    id: 501,
    type: 'leave',
    title: 'Leave request update',
    body: 'Your leave request is awaiting review.',
    to: '/leaves',
    createdAt: '2026-11-01',
  };
  await mockApi(page, 'hr');
  await page.route('**/api/notifications**', async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'PATCH') {
      readAt = new Date().toISOString();
      return route.fulfill({ json: { message: 'Notification marked as read.' } });
    }

    if (url.pathname === '/api/notifications/unread-count') {
      return route.fulfill({ json: { count: readAt ? 0 : 1 } });
    }

    const isUnread = url.searchParams.get('filter') === 'unread';
    const items = isUnread && readAt ? [] : [{ ...notification, readAt }];
    return route.fulfill({ json: { items, count: items.length, unreadCount: readAt ? 0 : 1 } });
  });
  await signIn(page, 'hr');

  await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  await expect(page.getByText('Leave request update')).toBeVisible();
  await page.getByRole('button', { name: 'View all notifications' }).click();
  await page.getByRole('button', { name: 'Mark all as read' }).click();

  const bell = page.getByRole('button', { name: 'Notifications, 0 unread' });
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(page.getByText('You’re all caught up.')).toBeVisible();
});
