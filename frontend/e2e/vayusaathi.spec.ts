import { expect, test, type Page } from '@playwright/test';

interface ErrorMonitors {
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
}

function attachMonitors(page: Page): ErrorMonitors {
  const monitors: ErrorMonitors = {
    pageErrors: [],
    consoleErrors: [],
    serverErrors: [],
  };

  page.on('pageerror', (err) => {
    monitors.pageErrors.push(err.message);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      monitors.consoleErrors.push(msg.text());
    }
  });

  page.on('response', (res) => {
    if (res.status() >= 500) {
      monitors.serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return monitors;
}

function assertNoErrors(monitors: ErrorMonitors): void {
  expect(monitors.pageErrors, 'Uncaught page errors').toEqual([]);
  expect(monitors.consoleErrors, 'Console errors').toEqual([]);
  expect(monitors.serverErrors, 'HTTP 5xx responses').toEqual([]);
}

async function dismissOnboardingIfVisible(page: Page): Promise<void> {
  const skipBtn = page.getByRole('button', { name: 'Skip for now' });
  if (await skipBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await skipBtn.click();
  }
}

test.describe('VayuSaathi live E2E journeys', () => {
  test('1. Health, Auth Config & Single-Plan Boot', async ({ page, request }) => {
    const monitors = attachMonitors(page);

    const healthRes = await request.get('/health');
    expect(healthRes.status()).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.status).toBe('ok');

    const authConfigRes = await request.get('/api/v1/auth/config');
    expect(authConfigRes.status()).toBe(200);

    let planRequests = 0;
    page.on('request', (req) => {
      if (req.url().includes('/api/v1/plan') && req.method() === 'POST') {
        planRequests += 1;
      }
    });

    await page.goto('/');
    await dismissOnboardingIfVisible(page);

    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });
    await expect(
      page.getByRole('heading', { name: '24-hour PM2.5 forecast' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /safe.*routine/i }),
    ).toBeVisible();
    expect(planRequests).toBeLessThanOrEqual(1);

    assertNoErrors(monitors);
  });

  test('2. Guest Mode & Auth Controls without developer jargon', async ({
    page,
    request,
  }) => {
    const monitors = attachMonitors(page);

    const authConfigRes = await request.get('/api/v1/auth/config');
    const authConfig = await authConfigRes.json();

    await page.goto('/');
    await dismissOnboardingIfVisible(page);
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    if (authConfig.enabled === true) {
      await expect(
        page.getByRole('button', { name: 'Sign in with Google' }),
      ).toBeVisible();
    }

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('Bearer');
    expect(bodyText).not.toContain('Guest UUID');
    expect(bodyText).not.toContain('DefaultCredentialsError');

    assertNoErrors(monitors);
  });

  test('3. City & Language Switching triggers fresh 200 OK plans', async ({
    page,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await dismissOnboardingIfVisible(page);
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    const cityPlanPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Shimla' }).click();
    const cityPlanRes = await cityPlanPromise;
    expect(cityPlanRes.status()).toBe(200);
    await expect(
      page.getByRole('heading', { name: /Shimla/i }),
    ).toBeVisible({ timeout: 20_000 });

    const hinglishPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Hinglish' }).click();
    const hinglishRes = await hinglishPromise;
    expect(hinglishRes.status()).toBe(200);
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 20_000 });

    const enPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    const enRes = await enPromise;
    expect(enRes.status()).toBe(200);
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 20_000 });

    assertNoErrors(monitors);
  });

  test('4. Daily Check-In & 7-Day Memory formats symptoms cleanly', async ({
    page,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await dismissOnboardingIfVisible(page);
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await page.getByRole('button', { name: 'Eye irritation' }).click();
    await page.getByRole('button', { name: 'Cough' }).click();

    const checkinPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/memory/') &&
        res.url().includes('/checkin') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save daily check-in' }).click();
    const checkinRes = await checkinPromise;
    expect(checkinRes.status()).toBe(200);

    await expect(page.getByText('Recent symptoms:')).toBeVisible({
      timeout: 20_000,
    });
    const memoryCardText = await page
      .locator('section[aria-labelledby="exposure-memory-heading"]')
      .innerText();
    expect(memoryCardText).toContain('Eye irritation');
    expect(memoryCardText).toContain('Cough');
    expect(memoryCardText).not.toContain('eye_irritation');

    assertNoErrors(monitors);
  });

  test('5. Profile Drawer & Copy Safety Brief', async ({ page, context }) => {
    const monitors = attachMonitors(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

    await page.goto('/');
    await dismissOnboardingIfVisible(page);
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await page.getByRole('button', { name: /Profile/i }).click();
    await expect(
      page.getByRole('heading', { name: 'Profile & preferences' }),
    ).toBeVisible();

    await page.locator('#drawer-name').fill('Aarav');
    const planAfterSave = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save & refresh plan' }).click();
    const saveRes = await planAfterSave;
    expect(saveRes.status()).toBe(200);

    await expect(
      page.getByRole('heading', { name: 'Safe routine for Aarav' }),
    ).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: 'Copy safety brief' }).click();
    await expect(page.getByRole('button', { name: 'Copied!' })).toBeVisible();

    assertNoErrors(monitors);
  });

  test('6. Mobile Responsiveness has zero horizontal overflow', async ({
    page,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await dismissOnboardingIfVisible(page);
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    await expect(
      page.getByRole('button', { name: 'Explore' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Near me' }),
    ).toBeVisible();

    assertNoErrors(monitors);
  });
});
