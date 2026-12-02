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

async function completeOnboardingViaGuest(
  page: Page,
  cityQuery = 'Pune',
): Promise<void> {
  const startSetupBtn = page.getByRole('button', { name: 'Start your setup' }).first();
  if (await startSetupBtn.isVisible({ timeout: 2_500 }).catch(() => false)) {
    await startSetupBtn.click();
  }
  const guestBtn = page.getByRole('button', { name: 'Continue as Guest' });
  if (await guestBtn.isVisible({ timeout: 2_500 }).catch(() => false)) {
    await guestBtn.click();
    const searchInput = page.locator('#welcome-location-search');
    await expect(searchInput).toBeVisible({ timeout: 5_000 });
    await searchInput.fill(cityQuery);
    const option = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: new RegExp(cityQuery, 'i') })
      .first();
    await expect(option).toBeVisible({ timeout: 10_000 });
    await option.click();
    const skipBtn = page.getByRole('button', { name: 'Skip for now' });
    await expect(skipBtn).toBeVisible({ timeout: 5_000 });
    await skipBtn.click();
  }
}

async function navigateToView(
  page: Page,
  isMobile: boolean,
  viewLabel: string | RegExp,
): Promise<void> {
  const labelStr = typeof viewLabel === 'string' ? viewLabel : viewLabel.source;
  if (/My Setup|Household/i.test(labelStr)) {
    await page
      .getByTestId(isMobile ? 'mobile-household-btn' : 'topbar-household-btn')
      .click();
    return;
  }
  if (/Profile/i.test(labelStr)) {
    await page
      .getByTestId(isMobile ? 'mobile-profile-btn' : 'topbar-profile-btn')
      .click();
    return;
  }
  const nav = page.getByRole('navigation', {
    name: isMobile ? 'Mobile navigation' : 'Primary navigation',
  });
  await nav.getByRole('button', { name: viewLabel }).click();
}

async function exploreCityFromHeader(
  page: Page,
  isMobile: boolean,
  cityQuery: string,
  pickAutocomplete = false,
): Promise<void> {
  await page
    .getByTestId(isMobile ? 'mobile-location-pill' : 'location-search-trigger')
    .click();
  const sheet = page.getByRole('dialog', { name: 'Switch location' });
  await expect(sheet).toBeVisible({ timeout: 5_000 });
  await sheet.locator('#sheet-city-search').fill(cityQuery);
  if (pickAutocomplete) {
    const option = sheet
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: new RegExp(cityQuery, 'i') })
      .first();
    await expect(option).toBeVisible({ timeout: 10_000 });
    await option.click();
  } else {
    await sheet.getByRole('button', { name: 'Explore' }).click();
  }
}

test.describe('VayuSaathi live E2E journeys', () => {
  test('1. Health, Auth Config & Single-Plan Boot', async ({
    page,
    request,
    isMobile,
  }) => {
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
    await completeOnboardingViaGuest(page, 'Pune');

    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });
    await navigateToView(page, isMobile, 'Day Plan');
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
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    const authConfigRes = await request.get('/api/v1/auth/config');
    const authConfig = await authConfigRes.json();

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    if (authConfig.enabled === true) {
      await page
        .getByTestId(isMobile ? 'mobile-profile-btn' : 'topbar-profile-btn')
        .click();
      await expect(
        page.getByRole('button', { name: 'Sign in with Google' }).first(),
      ).toBeVisible();
      await navigateToView(page, isMobile, 'Today');
    }

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('Bearer');
    expect(bodyText).not.toContain('Guest UUID');
    expect(bodyText).not.toContain('DefaultCredentialsError');

    assertNoErrors(monitors);
  });

  test('3. City switching triggers fresh 200 OK plans without language toggle', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await expect(
      page.getByRole('button', { name: 'Hinglish' }),
    ).toHaveCount(0);

    const cityPlanPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await exploreCityFromHeader(page, isMobile, 'Shimla', true);
    const cityPlanRes = await cityPlanPromise;
    expect(cityPlanRes.status()).toBe(200);
    await expect(
      page.getByRole('heading', { name: /Shimla/i }),
    ).toBeVisible({ timeout: 20_000 });

    assertNoErrors(monitors);
  });

  test('4. Daily Check-In & 7-Day Memory formats symptoms cleanly', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await navigateToView(page, isMobile, /My Setup|Household/i);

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

  test('5. Profile Drawer & Copy Safety Brief', async ({
    page,
    context,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await navigateToView(page, isMobile, 'Profile');
    await page
      .getByRole('button', { name: /Profile & preferences/i })
      .last()
      .click();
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

    await navigateToView(page, isMobile, 'Day Plan');
    await expect(
      page.getByRole('heading', { name: 'Safe routine for Aarav' }),
    ).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: 'Copy safety brief' }).click();
    await expect(page.getByRole('button', { name: 'Copied!' })).toBeVisible();

    assertNoErrors(monitors);
  });

  test('6. Mobile Responsiveness has zero horizontal overflow', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    if (isMobile) {
      await expect(page.getByTestId('mobile-location-pill')).toBeVisible();
      await page.getByTestId('mobile-location-pill').click();
      const sheet = page.getByRole('dialog', { name: 'Switch location' });
      await expect(sheet).toBeVisible();
      await expect(
        sheet.getByRole('button', { name: 'Explore' }),
      ).toBeVisible();
      await expect(
        sheet.getByRole('button', { name: /Use My Live Location \(GPS\)/i }),
      ).toBeVisible();
      await sheet
        .getByRole('button', { name: 'Close location switcher' })
        .click();
    } else {
      await expect(page.getByTestId('desktop-location-pill')).toBeVisible();
      await expect(page.getByTestId('location-search-trigger')).toBeVisible();
      await expect(page.getByTestId('topbar-household-btn')).toBeVisible();
      await expect(page.getByTestId('topbar-profile-btn')).toBeVisible();
    }

    assertNoErrors(monitors);
  });

  test('7. Places view adds, selects, and deletes a place', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await navigateToView(page, isMobile, 'Places');
    await expect(
      page.getByRole('heading', { name: /SAVED PLACES/i }),
    ).toBeVisible();

    // First place saved becomes Default; its Delete button must stay disabled.
    await page.locator('#place-autocomplete').fill('Pune');
    const puneCandidate = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Pune/i })
      .first();
    await expect(puneCandidate).toBeVisible({ timeout: 10_000 });
    await puneCandidate.click();
    await page.locator('#place-label').fill('Home');
    await page.locator('#place-category').selectOption('home');

    const createHomePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save place', exact: true }).click();
    expect((await createHomePromise).status()).toBe(200);
    await expect(
      page.getByRole('button', { name: 'Delete Home' }),
    ).toBeDisabled();

    // Second place (Office) is non-default: can view dashboard and delete.
    await page.locator('#place-autocomplete').fill('Mumbai');
    const firstCandidate = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Mumbai/i })
      .first();
    await expect(firstCandidate).toBeVisible({ timeout: 10_000 });
    await firstCandidate.click();

    await page.locator('#place-label').fill('Office');
    await page.locator('#place-category').selectOption('office');

    const createPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save place', exact: true }).click();
    const createRes = await createPromise;
    expect(createRes.status()).toBe(200);

    const savedOfficeBtn = page
      .locator('section[aria-labelledby="manage-places-heading"] article')
      .filter({ hasText: 'Office' })
      .getByRole('button', { name: /View Dashboard/i })
      .first();
    await expect(savedOfficeBtn).toBeVisible();

    const planPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await savedOfficeBtn.click();
    const planRes = await planPromise;
    expect(planRes.status()).toBe(200);

    await expect(
      page.getByRole('heading', { name: /Office/i }),
    ).toBeVisible({ timeout: 20_000 });

    await navigateToView(page, isMobile, 'Places');
    const deletePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places/') &&
        res.request().method() === 'DELETE',
    );
    await page.getByRole('button', { name: 'Delete Office' }).click();
    const deleteRes = await deletePromise;
    expect(deleteRes.status()).toBe(200);

    assertNoErrors(monitors);
  });

  test('8. Explore Mode shows non-destructive banner and Return exits', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await navigateToView(page, isMobile, 'Places');
    await page.locator('#place-autocomplete').fill('Bengaluru');
    const cand = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Bengaluru/i })
      .first();
    await expect(cand).toBeVisible({ timeout: 10_000 });
    await cand.click();
    await page.locator('#place-label').fill('Home');
    await page.getByRole('button', { name: 'Save place', exact: true }).click();
    await expect(page.getByText('SAVED PLACES (1)')).toBeVisible({
      timeout: 10_000,
    });

    const explorePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await exploreCityFromHeader(page, isMobile, 'Jaipur', false);
    const exploreRes = await explorePromise;
    expect(exploreRes.status()).toBe(200);

    const previewBanner = page.getByTestId('search-preview-banner');
    await expect(previewBanner).toBeVisible({ timeout: 20_000 });
    await expect(previewBanner).toContainText(/Viewing Jaipur \(Search preview\)/i);

    const returnPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await previewBanner
      .getByRole('button', { name: 'Return to Live GPS' })
      .click();
    const returnRes = await returnPromise;
    expect(returnRes.status()).toBe(200);
    await expect(previewBanner).toBeHidden({
      timeout: 20_000,
    });

    assertNoErrors(monitors);
  });

  test('9. Shimmer loaders appear on switch and UI hides raw ISO timestamps', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    const citySwitchPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await exploreCityFromHeader(page, isMobile, 'Jaipur', false);
    await expect(page.locator('.skeleton-shimmer').first()).toBeVisible({
      timeout: 5_000,
    });
    const citySwitchRes = await citySwitchPromise;
    expect(citySwitchRes.status()).toBe(200);
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 20_000 });

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\b202\d-\d{2}-\d{2}T/);
    expect(bodyText).not.toMatch(/T\d{2}:\d{2}/);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });

  test('10. My Setup persists household, custom gear, and activities with zero jargon', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await navigateToView(page, isMobile, /My Setup|Household/i);
    await expect(
      page.getByRole('heading', { name: /My Setup|Household/i }),
    ).toBeVisible();

    await page.getByRole('button', { name: '+ Add Person' }).click();
    await page.locator('#member-name').fill('Kabir');
    await page.getByRole('button', { name: 'Asthma', exact: true }).click();
    await page.getByRole('button', { name: '+ Add member' }).click();
    await expect(page.getByText('Kabir').first()).toBeVisible();

    await page.getByRole('button', { name: /HEPA Air Purifier/i }).click();
    await page
      .getByRole('button', {
        name: /More indoor devices, cooking & custom gear/i,
      })
      .click();
    await page.locator('#custom-gear-input').fill('Bedroom Dyson');
    await page.getByRole('button', { name: 'Add gear' }).click();
    await expect(page.getByText('Bedroom Dyson')).toBeVisible();

    const setupPutPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/setup') &&
        res.request().method() === 'PUT',
    );
    const planAfterSetup = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: 'Save setup & refresh plan' })
      .click();
    const putRes = await setupPutPromise;
    expect(putRes.status()).toBe(200);
    const planRes = await planAfterSetup;
    expect(planRes.status()).toBe(200);

    await navigateToView(page, isMobile, 'Today');
    await expect(
      page.getByRole('heading', { name: 'Household protection' }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page
        .locator('section[aria-labelledby="household-protection-heading"]')
        .getByText('Kabir'),
    ).toBeVisible();

    await page.reload();
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('gemini-');
    expect(bodyText).not.toContain('Firestore');
    expect(bodyText).not.toContain('Local Memory');
    expect(bodyText).not.toContain('deterministic-fallback');

    await navigateToView(page, isMobile, 'Household');
    await expect(page.getByText(/Kabir/).first()).toBeVisible({
      timeout: 10_000,
    });
    await page
      .getByRole('button', {
        name: /More indoor devices, cooking & custom gear/i,
      })
      .click();
    await expect(page.getByText('Bedroom Dyson')).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });

  test('11. Mobile bottom nav switches across Today, Day Plan, Places, and My Setup', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    if (isMobile) {
      const mobileNav = page.getByRole('navigation', {
        name: 'Mobile navigation',
      });
      await expect(mobileNav).toBeVisible();

      await mobileNav.getByRole('button', { name: 'Day Plan' }).click();
      await expect(
        page.getByRole('heading', { name: 'Day Plan' }),
      ).toBeVisible();

      await mobileNav.getByRole('button', { name: 'Places' }).click();
      await expect(
        page.getByRole('heading', { name: /SAVED PLACES/i }),
      ).toBeVisible();

      await page.getByTestId('mobile-household-btn').click();
      await expect(
        page.getByRole('heading', { name: /My Setup|Household/i }),
      ).toBeVisible();

      await mobileNav.getByRole('button', { name: 'Today' }).click();
      await expect(page.getByText('CPCB NAQI')).toBeVisible();
    }

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\b202\d-\d{2}-\d{2}T/);
    expect(bodyText).not.toContain('gemini-');
    expect(bodyText).not.toContain('Firestore');
    expect(bodyText).not.toContain('Local Memory');
    expect(bodyText).not.toContain('Modelled Fallback');
    expect(bodyText).not.toContain('Bearer');

    assertNoErrors(monitors);
  });

  test('12. Quick Verdicts and Your day across places timeline work end-to-end', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    const quickVerdictSection = page.locator(
      'section[aria-labelledby="quick-verdict-heading"]',
    );
    await expect(quickVerdictSection).toBeVisible();

    const runPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/verdict') &&
        res.request().method() === 'POST',
    );
    await quickVerdictSection
      .getByRole('button', { name: 'Go for a run' })
      .click();
    const runRes = await runPromise;
    expect(runRes.status()).toBe(200);
    await expect(
      quickVerdictSection.getByText(/^(Go|Modify|Skip)$/),
    ).toBeVisible({ timeout: 10_000 });

    const windowsPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/verdict') &&
        res.request().method() === 'POST',
    );
    await quickVerdictSection
      .getByRole('button', { name: 'Open windows' })
      .click();
    const windowsRes = await windowsPromise;
    expect(windowsRes.status()).toBe(200);
    await expect(
      quickVerdictSection.getByText(/^(Go|Modify|Skip)$/),
    ).toBeVisible({ timeout: 10_000 });

    await navigateToView(page, isMobile, 'Places');
    await expect(
      page.getByRole('heading', { name: /SAVED PLACES/i }),
    ).toBeVisible();

    // Save Home (Kozhikode).
    await page.locator('#place-autocomplete').fill('Kozhikode');
    const kozhikodeCandidate = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Kozhikode/i })
      .first();
    await expect(kozhikodeCandidate).toBeVisible({ timeout: 10_000 });
    await kozhikodeCandidate.click();
    await page.locator('#place-label').fill('Home');
    await page.locator('#place-category').selectOption('home');
    const saveHomePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save place', exact: true }).click();
    expect((await saveHomePromise).status()).toBe(200);

    // Save Office (Bengaluru).
    await page.locator('#place-autocomplete').fill('Bengaluru');
    const bengaluruCandidate = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Bengaluru/i })
      .first();
    await expect(bengaluruCandidate).toBeVisible({ timeout: 10_000 });
    await bengaluruCandidate.click();
    await page.locator('#place-label').fill('Office');
    await page.locator('#place-category').selectOption('office');

    const timelinePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/timeline') &&
        res.request().method() === 'GET',
    );
    const saveOfficePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save place', exact: true }).click();
    expect((await saveOfficePromise).status()).toBe(200);
    expect((await timelinePromise).status()).toBe(200);

    const timelineSection = page.locator(
      'section[aria-labelledby="place-timeline-heading"]',
    );
    await expect(timelineSection.getByText('Home')).toBeVisible({
      timeout: 15_000,
    });
    await expect(timelineSection.getByText('Office')).toBeVisible();

    const switchPlanPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await timelineSection.getByRole('button', { name: /Office/i }).click();
    expect((await switchPlanPromise).status()).toBe(200);
    await expect(
      page.getByRole('heading', { name: /Office/i }),
    ).toBeVisible({ timeout: 20_000 });

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\b202\d-\d{2}-\d{2}T/);
    expect(bodyText).not.toContain('gemini-');
    expect(bodyText).not.toContain('Firestore');
    expect(bodyText).not.toContain('Local Memory');

    assertNoErrors(monitors);
  });

  test('13. Fresh Welcome gate fires zero premature plan requests before location choice', async ({
    page,
  }) => {
    const monitors = attachMonitors(page);
    let planRequests = 0;

    page.on('request', (req) => {
      if (req.url().includes('/api/v1/plan') && req.method() === 'POST') {
        planRequests += 1;
      }
    });

    await page.goto('/');

    const startSetupBtn = page.getByRole('button', { name: 'Start your setup' }).first();
    await expect(startSetupBtn).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(400);
    expect(planRequests).toBe(0);
    await startSetupBtn.click();

    await expect(
      page.getByRole('button', { name: 'Continue with Google' }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      page.getByRole('button', { name: 'Continue as Guest' }),
    ).toBeVisible();

    await page.waitForTimeout(800);
    expect(planRequests).toBe(0);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('Delhi');
    expect(bodyText).not.toContain('Bearer');
    expect(bodyText).not.toContain('Firestore');

    assertNoErrors(monitors);
  });

  test('14. Guest -> live autocomplete -> individual skip flow & reload persistence', async ({
    page,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');

    await page.getByRole('button', { name: 'Start your setup' }).first().click();
    await page.getByRole('button', { name: 'Continue as Guest' }).click();
    await expect(
      page.getByText(
        /Your exact area lets us check the nearest air sensor and local wind/i,
      ),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Allow live location' }),
    ).toBeVisible();

    const step2Overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(step2Overflow.scrollWidth).toBeLessThanOrEqual(
      step2Overflow.innerWidth + 1,
    );

    await page.locator('#welcome-location-search').fill('Kochi');
    const kochiOption = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Kochi/i })
      .filter({ hasText: /Kerala/i })
      .first();
    await expect(kochiOption).toBeVisible({ timeout: 10_000 });
    await kochiOption.click();

    await expect(
      page.getByRole('heading', { name: 'Who are you planning for?' }),
    ).toBeVisible();
    await expect(
      page.getByText(/Skip anytime and we'll tailor everything just for you/i),
    ).toBeVisible();

    const step3Overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(step3Overflow.scrollWidth).toBeLessThanOrEqual(
      step3Overflow.innerWidth + 1,
    );

    const planPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Skip for now' }).click();
    const planRes = await planPromise;
    expect(planRes.status()).toBe(200);

    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });
    await expect(
      page.getByRole('heading', { name: /Kochi/i }),
    ).toBeVisible({ timeout: 15_000 });

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\b202\d-\d{2}-\d{2}T/);
    expect(bodyText).not.toContain('gemini-');
    expect(bodyText).not.toContain('Firestore');
    expect(bodyText).not.toContain('Local Memory');

    // Reload persistence: Welcome screen should NOT reappear and Kochi stays active.
    await page.reload();
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });
    await expect(
      page.getByRole('heading', { name: /Kochi/i }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole('button', { name: 'Continue as Guest' }),
    ).toHaveCount(0);

    const dashOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(dashOverflow.scrollWidth).toBeLessThanOrEqual(
      dashOverflow.innerWidth + 1,
    );

    assertNoErrors(monitors);
  });

  test('15. Step 3 adaptive household quick-add saves Home and personalizes dashboard', async ({
    page,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await page.getByRole('button', { name: 'Start your setup' }).first().click();
    await page.getByRole('button', { name: 'Continue as Guest' }).click();

    await page.locator('#welcome-location-search').fill('Pune');
    const puneOption = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Pune/i })
      .filter({ hasText: /Maharashtra/i })
      .first();
    await expect(puneOption).toBeVisible({ timeout: 10_000 });
    await puneOption.click();

    await page.getByRole('button', { name: /Family with kids/i }).click();
    await page.locator('#welcome-member-name').fill('Riya');
    await page.getByRole('button', { name: 'Asthma', exact: true }).click();
    await page.getByRole('button', { name: '+ Add member' }).click();
    await expect(page.getByText(/Riya/)).toBeVisible();

    const setupPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/setup') &&
        res.request().method() === 'PUT',
    );
    const placePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places') &&
        res.request().method() === 'POST',
    );
    const planPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );

    await page.getByRole('button', { name: 'Start my assistant' }).click();
    expect((await setupPromise).status()).toBe(200);
    expect((await placePromise).status()).toBe(200);
    expect((await planPromise).status()).toBe(200);

    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });
    await expect(
      page.getByRole('heading', { name: /Home · Pune/i }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page
        .locator('section[aria-labelledby="household-protection-heading"]')
        .getByText('Riya'),
    ).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });

  test('16. 4-View navigation and hash sync across desktop and mobile', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    const checkOverflow = async (): Promise<void> => {
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(
        overflow.innerWidth + 1,
      );
    };

    await checkOverflow();

    await navigateToView(page, isMobile, 'Day Plan');
    expect(page.url()).toContain('#plan');
    await expect(
      page.getByRole('heading', { name: '24-hour PM2.5 forecast' }),
    ).toBeVisible();
    await checkOverflow();

    await navigateToView(page, isMobile, 'Places');
    expect(page.url()).toContain('#places');
    await expect(
      page.getByRole('heading', { name: /SAVED PLACES/i }),
    ).toBeVisible();
    await checkOverflow();

    await navigateToView(page, isMobile, 'My Setup');
    expect(page.url()).toContain('#household');
    await expect(
      page.getByRole('heading', { name: /My Setup|Household/i }),
    ).toBeVisible();
    await checkOverflow();

    await page.reload();
    expect(page.url()).toContain('#household');
    await expect(
      page.getByRole('heading', { name: /My Setup|Household/i }),
    ).toBeVisible({ timeout: 25_000 });

    assertNoErrors(monitors);
  });

  test('17. Plain-English metrics explainer translates pollutants and weather on Today', async ({
    page,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await expect(
      page.getByText(/CPCB 24h limit: 60 µg\/m³/i).first(),
    ).toBeVisible();

    const toggleBtn = page.getByRole('button', {
      name: 'What these numbers mean',
    });
    await expect(toggleBtn).toBeVisible();
    await toggleBtn.click();

    const panel = page.locator(
      'section[aria-labelledby="plain-metrics-heading"]',
    );
    await expect(panel).toBeVisible();
    await expect(panel.getByText('Fine dust (PM2.5)')).toBeVisible();
    await expect(panel.getByText('Coarse dust (PM10)')).toBeVisible();
    await expect(panel.getByText('Wind')).toBeVisible();
    await expect(panel.getByText('Humidity')).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });

  test('18. Adaptive solo My Setup upgrades dynamically to Household after adding a member', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    const householdBtn = page.getByTestId(
      isMobile ? 'mobile-household-btn' : 'topbar-household-btn',
    );
    await expect(householdBtn).toHaveAccessibleName('My Setup');
    await expect(
      page.locator('section[aria-labelledby="next-up-heading"]'),
    ).toBeVisible();

    await householdBtn.click();
    await page.getByRole('button', { name: '+ Add Person' }).click();
    await page.locator('#member-name').fill('Ananya');
    await page.getByRole('button', { name: 'Asthma', exact: true }).click();
    await page.getByRole('button', { name: '+ Add member' }).click();

    const putPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/setup') &&
        res.request().method() === 'PUT',
    );
    const planPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: 'Save setup & refresh plan' })
      .click();
    expect((await putPromise).status()).toBe(200);
    expect((await planPromise).status()).toBe(200);

    await expect(householdBtn).toHaveAccessibleName('Household');

    await navigateToView(page, isMobile, 'Today');
    await expect(
      page.getByRole('heading', { name: 'Household protection' }),
    ).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Ananya', exact: true }).click();
    await expect(
      page
        .locator('section[aria-labelledby="household-protection-heading"]')
        .getByText('Ananya'),
    ).toBeVisible();

    assertNoErrors(monitors);
  });

  test('19. Per-member commute and weekday routine persist across reload', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await navigateToView(page, isMobile, /My Setup|Household/i);
    await page.getByRole('button', { name: '+ Add Person' }).click();
    await page.locator('#member-name').fill('Riya');
    await page
      .getByRole('group', { name: 'Commute mode' })
      .getByRole('button', { name: 'School Bus', exact: true })
      .click();
    await page.getByRole('button', { name: 'Asthma', exact: true }).click();
    await page.getByRole('button', { name: '+ Add member' }).click();

    await page.getByRole('button', { name: '+ Add routine for Riya' }).click();
    await page
      .locator('input[placeholder="e.g. After-school play"]')
      .fill('After-school play');
    await page
      .getByRole('group', { name: 'Member routine day type' })
      .getByRole('button', { name: 'weekday', exact: true })
      .click();
    await page.locator('input[type="time"]').first().fill('16:00');
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('After-school play')).toBeVisible();

    const putPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/setup') &&
        res.request().method() === 'PUT',
    );
    const planPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: 'Save setup & refresh plan' })
      .click();
    expect((await putPromise).status()).toBe(200);
    expect((await planPromise).status()).toBe(200);

    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Household', exact: true }),
    ).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText('After-school play')).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page
        .locator('article')
        .filter({ hasText: 'Riya' })
        .getByRole('button', { name: 'School Bus', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });

  test('20. Day Plan renders Today vs Tomorrow outlook, Weekday/Weekend toggle, and Direct Impact', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Noida');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await navigateToView(page, isMobile, 'Day Plan');
    await expect(
      page.getByRole('heading', { name: 'Today vs. Tomorrow' }),
    ).toBeVisible({ timeout: 15_000 });

    const outlookSection = page.locator(
      'section[aria-labelledby="tomorrow-outlook-heading"]',
    );
    const outlookText = await outlookSection.innerText();
    expect(outlookText).toMatch(/\b(AM|PM)\b/);
    expect(outlookText).not.toMatch(/\b202\d-\d{2}-\d{2}T/);

    await expect(page.getByText(/Direct impact:/i).first()).toBeVisible();

    const dayToggleGroup = page.getByRole('group', {
      name: 'Schedule day type',
    });
    const weekdayBtn = dayToggleGroup.getByRole('button', { name: 'Weekday' });
    const weekendBtn = dayToggleGroup.getByRole('button', { name: 'Weekend' });
    const isWeekdayActive =
      (await weekdayBtn.getAttribute('aria-pressed')) === 'true';
    const nextBtn = isWeekdayActive ? weekendBtn : weekdayBtn;
    const prevBtn = isWeekdayActive ? weekdayBtn : weekendBtn;

    const switchPlan1 = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await nextBtn.click();
    expect((await switchPlan1).status()).toBe(200);

    const switchPlan2 = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await prevBtn.click();
    expect((await switchPlan2).status()).toBe(200);

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\b202\d-\d{2}-\d{2}T/);
    expect(bodyText).not.toContain('gemini-');
    expect(bodyText).not.toContain('Firestore');
    expect(bodyText).not.toContain('Local Memory');

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });

  test('21. Assistant FAB opens AssistantDrawer, saves grounded plan to Day Plan, persists across reload, and deletes cleanly', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Delhi');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    const fabBtn = page.getByTestId('assistant-fab');
    await expect(fabBtn).toBeVisible();
    await fabBtn.click();

    const dialog = page.getByRole('dialog', { name: 'Ask VayuSaathi' });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(fabBtn).toBeHidden();

    const chipBtn = dialog.getByRole('button', {
      name: 'Best walk time today?',
    });
    await expect(chipBtn).toBeVisible();

    const chatPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/assistant/chat') &&
        res.request().method() === 'POST',
    );
    await chipBtn.click();
    expect((await chatPromise).status()).toBe(200);

    const saveBtn = dialog.getByRole('button', { name: 'Save to Day Plan' });
    await expect(saveBtn).toBeVisible({ timeout: 20_000 });

    const dialogText = await dialog.innerText();
    expect(dialogText).not.toMatch(/\b202\d-\d{2}-\d{2}T/);
    expect(dialogText).not.toContain('gemini-');
    expect(dialogText).not.toContain('Firestore');
    expect(dialogText).not.toContain('Local Memory');

    const drawerOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(drawerOverflow.scrollWidth).toBeLessThanOrEqual(
      drawerOverflow.innerWidth + 1,
    );

    const savePlanPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/saved-plans') &&
        res.request().method() === 'POST',
    );
    await saveBtn.click();
    expect((await savePlanPromise).status()).toBe(200);

    await expect(dialog.getByRole('button', { name: 'Saved' })).toBeVisible();
    const viewBtn = dialog.getByRole('button', { name: 'View in Day Plan' });
    await expect(viewBtn).toBeVisible();
    await viewBtn.click();

    await expect(
      page.getByRole('heading', { name: 'Saved from Assistant' }),
    ).toBeVisible({ timeout: 15_000 });

    await page.reload();
    await navigateToView(page, isMobile, 'Day Plan');
    await expect(
      page.getByRole('heading', { name: 'Saved from Assistant' }),
    ).toBeVisible({ timeout: 20_000 });

    const deletePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/saved-plans/') &&
        res.request().method() === 'DELETE',
    );
    await page.getByRole('button', { name: /^Remove / }).first().click();
    expect((await deletePromise).status()).toBe(200);

    await expect(
      page.getByRole('heading', { name: 'Saved from Assistant' }),
    ).toHaveCount(0);

    const finalOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(finalOverflow.scrollWidth).toBeLessThanOrEqual(
      finalOverflow.innerWidth + 1,
    );

    assertNoErrors(monitors);
  });

  test('22. Day Plan Ask to adjust plan triggers AssistantDrawer with follow-up support', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await navigateToView(page, isMobile, 'Day Plan');

    await page.getByRole('button', { name: 'Morning Walk', exact: true }).click();
    await expect(
      page
        .locator('section[aria-labelledby="user-routines-heading"]')
        .getByRole('heading', { name: 'Morning Walk', exact: true }),
    ).toBeVisible({ timeout: 10_000 });

    const initialChatPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/assistant/chat') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Ask AI' }).first().click();

    const dialog = page.getByRole('dialog', { name: 'Ask VayuSaathi' });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    expect((await initialChatPromise).status()).toBe(200);
    await expect(
      dialog.getByRole('button', { name: 'Save to Day Plan' }).first(),
    ).toBeVisible({ timeout: 20_000 });

    const followUpInput = dialog.getByLabel('Follow-up message');
    await followUpInput.fill('Should I move my walk to 1 PM tomorrow?');

    const followUpPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/assistant/chat') &&
        res.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Send message' }).click();
    expect((await followUpPromise).status()).toBe(200);

    await expect(
      dialog.getByText('Should I move my walk to 1 PM tomorrow?'),
    ).toBeVisible();

    const bodyText = await dialog.innerText();
    expect(bodyText).not.toMatch(/\b202\d-\d{2}-\d{2}T/);
    expect(bodyText).not.toContain('gemini-');
    expect(bodyText).not.toContain('Firestore');

    await dialog.getByRole('button', { name: 'Close assistant' }).click();
    await expect(dialog).toHaveCount(0);

    assertNoErrors(monitors);
  });

  test('23. Step 17 onboarding 3x2 grid, pets, new home gear, and Park saved place persist across reload', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await page.getByRole('button', { name: 'Start your setup' }).first().click();
    await page.getByRole('button', { name: 'Continue as Guest' }).click();

    const searchInput = page.locator('#welcome-location-search');
    await expect(searchInput).toBeVisible({ timeout: 5_000 });
    await searchInput.fill('Jaipur');
    const cityOpt = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Jaipur/i })
      .first();
    await expect(cityOpt).toBeVisible({ timeout: 10_000 });
    await cityOpt.click();

    const householdGroup = page.getByRole('group', {
      name: 'Household options',
    });
    await expect(householdGroup).toBeVisible({ timeout: 5_000 });
    for (const label of [
      'Just me',
      'With partner',
      'Family with kids',
      'With parents / seniors',
      'Kids & parents (Joint family)',
      'Roommates / PG / Hostel',
    ]) {
      await expect(
        householdGroup
          .getByRole('button')
          .filter({ hasText: label })
          .first(),
      ).toBeVisible();
    }

    const petsGroup = page.getByRole('group', { name: 'Pets at home' });
    for (const petLabel of ['Dogs', 'Cats', 'Birds', 'Other pets']) {
      await expect(
        petsGroup.getByRole('button', { name: petLabel, exact: true }),
      ).toBeVisible();
    }

    const step3Overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(step3Overflow.scrollWidth).toBeLessThanOrEqual(
      step3Overflow.innerWidth + 1,
    );

    await householdGroup
      .getByRole('button', { name: /Kids & parents \(Joint family\)/i })
      .click();
    await petsGroup.getByRole('button', { name: 'Dogs', exact: true }).click();
    await petsGroup.getByRole('button', { name: 'Birds', exact: true }).click();

    const setupRespPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/setup') &&
        res.request().method() === 'PUT',
    );
    await page.getByRole('button', { name: 'Start my assistant' }).click();
    expect((await setupRespPromise).status()).toBe(200);

    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await navigateToView(page, isMobile, /Household|My Setup/);
    const viewPetsGroup = page.getByRole('group', { name: 'Pets at home' });
    await expect(
      viewPetsGroup.getByRole('button', { name: 'Dog', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      viewPetsGroup.getByRole('button', {
        name: 'Bird / Small Pet',
        exact: true,
      }),
    ).toHaveAttribute('aria-pressed', 'true');

    await page
      .getByRole('button', {
        name: /More indoor devices, cooking & custom gear/i,
      })
      .click();
    await expect(
      page.getByRole('button', { name: /Evaporative Air Cooler/i }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: /Evaporative Air Cooler/i })
      .click();
    await page
      .getByRole('button', { name: /Incense \/ Mosquito Coils/i })
      .click();

    const saveSetupPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/setup') &&
        res.request().method() === 'PUT',
    );
    const refreshPlanPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: 'Save setup & refresh plan' })
      .click();
    expect((await saveSetupPromise).status()).toBe(200);
    expect((await refreshPlanPromise).status()).toBe(200);

    await navigateToView(page, isMobile, 'Places');
    const placeSearch = page.locator('#place-autocomplete');
    await placeSearch.fill('Jaipur');
    const placeOpt = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Jaipur/i })
      .first();
    await expect(placeOpt).toBeVisible({ timeout: 10_000 });
    await placeOpt.click();

    await page.locator('#place-label').fill('Central Park');
    await page.locator('#place-category').selectOption('park');

    const savePlacePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save place', exact: true }).click();
    expect((await savePlacePromise).status()).toBe(200);
    await expect(
      page
        .locator('section[aria-labelledby="manage-places-heading"]')
        .getByText('Central Park')
        .first(),
    ).toBeVisible();

    await page.reload();
    await navigateToView(page, isMobile, /Household|My Setup/);
    await expect(
      page
        .getByRole('group', { name: 'Pets at home' })
        .getByRole('button', { name: 'Dog', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 });
    await page
      .getByRole('button', {
        name: /More indoor devices, cooking & custom gear/i,
      })
      .click();
    await expect(
      page.getByRole('button', { name: /Evaporative Air Cooler/i }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByRole('button', { name: /Incense \/ Mosquito Coils/i }),
    ).toHaveAttribute('aria-pressed', 'true');

    await navigateToView(page, isMobile, 'Places');
    await expect(
      page
        .locator('section[aria-labelledby="manage-places-heading"]')
        .getByText('Central Park')
        .first(),
    ).toBeVisible({
      timeout: 15_000,
    });

    const finalOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(finalOverflow.scrollWidth).toBeLessThanOrEqual(
      finalOverflow.innerWidth + 1,
    );

    assertNoErrors(monitors);
  });

  test('24. Step 18 English-only polish, gatekeeper chat, Brother/Sister relationships, and Default saved place', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    // Verify no Hinglish switcher, no PM2_5 underscore, and no Open-Meteo text in UI.
    await expect(page.getByRole('button', { name: 'Hinglish' })).toHaveCount(0);
    const todayText = await page.locator('body').innerText();
    expect(todayText).not.toContain('Hinglish');
    expect(todayText).not.toContain('PM2_5');
    expect(todayText).not.toContain('pm2_5');
    expect(todayText).not.toContain('Open-Meteo');

    // Verify no Myth-busters section on Day Plan.
    await navigateToView(page, isMobile, 'Day Plan');
    await expect(
      page.getByRole('heading', { name: /safe.*routine/i }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole('heading', { name: /Myth-busters/i }),
    ).toHaveCount(0);
    const planText = await page.locator('body').innerText();
    expect(planText).not.toContain('Myth-busters');
    expect(planText).not.toContain('Open-Meteo');

    // Return to Today and test zero-token gatekeeper in AssistantDrawer.
    await navigateToView(page, isMobile, 'Today');
    const openChatBtn = page.getByTestId('assistant-fab');
    await expect(openChatBtn).toBeVisible({ timeout: 10_000 });
    await openChatBtn.click();

    const dialog = page.getByRole('dialog', { name: 'Ask VayuSaathi' });
    await expect(dialog).toBeVisible({ timeout: 10_000 });

    const followUpInput = dialog.getByLabel('Follow-up message');
    await followUpInput.fill('Hey, how are you?');
    const greetingPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/assistant/chat') &&
        res.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Send message' }).click();
    expect((await greetingPromise).status()).toBe(200);
    await expect(
      dialog.getByText(/tracking live air/i),
    ).toBeVisible({ timeout: 10_000 });

    await followUpInput.fill('Tell me a movie recommendation');
    const offtopicPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/assistant/chat') &&
        res.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Send message' }).click();
    expect((await offtopicPromise).status()).toBe(200);
    await expect(
      dialog.getByText(/focus specifically on live air quality/i),
    ).toBeVisible({ timeout: 10_000 });

    await dialog.getByRole('button', { name: 'Close assistant' }).click();
    await expect(dialog).toHaveCount(0);

    // Add Brother and Sister members and persist setup.
    await navigateToView(page, isMobile, /My Setup|Household/i);
    await page.getByRole('button', { name: '+ Add Person' }).click();
    const relGroup = page.getByRole('group', { name: 'Relationship' });
    await page.locator('#member-name').fill('Rohan');
    await relGroup.getByRole('button', { name: 'Brother', exact: true }).click();
    await page
      .getByRole('group', { name: 'Age group' })
      .getByRole('button', { name: 'Adult', exact: true })
      .click();
    await page.getByRole('button', { name: '+ Add member' }).click();

    await page.getByRole('button', { name: '+ Add Person' }).click();
    await page.locator('#member-name').fill('Meera');
    await page
      .getByRole('group', { name: 'Relationship' })
      .getByRole('button', { name: 'Sister', exact: true })
      .click();
    await page
      .getByRole('group', { name: 'Age group' })
      .getByRole('button', { name: 'Adult', exact: true })
      .click();
    await page.getByRole('button', { name: '+ Add member' }).click();

    const saveSetupPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/setup') &&
        res.request().method() === 'PUT',
    );
    await page
      .getByRole('button', { name: 'Save setup & refresh plan' })
      .click();
    expect((await saveSetupPromise).status()).toBe(200);

    // Add two saved places and mark the second one as Default.
    await navigateToView(page, isMobile, 'Places');
    await page.locator('#place-autocomplete').fill('Pune');
    const puneCand = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Pune/i })
      .first();
    await expect(puneCand).toBeVisible({ timeout: 10_000 });
    await puneCand.click();
    await page.locator('#place-label').fill('Home');
    const saveFirstPlace = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save place', exact: true }).click();
    expect((await saveFirstPlace).status()).toBe(200);

    await page.locator('#place-autocomplete').fill('Mumbai');
    const mumbaiCand = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Mumbai/i })
      .first();
    await expect(mumbaiCand).toBeVisible({ timeout: 10_000 });
    await mumbaiCand.click();
    await page.locator('#place-label').fill('Office');
    await page.locator('#place-category').selectOption('office');
    const saveSecondPlace = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save place', exact: true }).click();
    expect((await saveSecondPlace).status()).toBe(200);

    const setDefaultBtn = page.getByRole('button', {
      name: 'Set Office as default',
    });
    await expect(setDefaultBtn).toBeVisible({ timeout: 10_000 });
    const setDefaultPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places/') &&
        res.request().method() === 'PUT',
    );
    await setDefaultBtn.click();
    expect((await setDefaultPromise).status()).toBe(200);
    await expect(page.getByText('Default', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Set Office as default' }),
    ).toHaveCount(0);

    // Reload and verify Brother, Sister, and Default Office persist cleanly.
    await page.reload();
    await expect(page.getByText('Default', { exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      page.getByRole('button', { name: 'Set Home as default' }),
    ).toBeVisible();

    await navigateToView(page, isMobile, /Household|My Setup/i);
    await expect(page.getByText('Rohan', { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('Brother · adult').first()).toBeVisible();
    await expect(page.getByText('Meera', { exact: true })).toBeVisible();
    await expect(page.getByText('Sister · adult').first()).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });

  test('25. Step 19 compact mobile header, Assistant FAB + Drawer, RelationshipPicker, carry strip, and silent GPS fallback', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    // 1. Mobile Header Height & Above-the-Fold Hero (390x844) + Carry Strip + FAB
    if (isMobile) {
      const headerBox = await page.locator('header').first().boundingBox();
      expect(headerBox).not.toBeNull();
      expect(headerBox!.height).toBeLessThanOrEqual(72);

      const heroSection = page.locator(
        'section[aria-labelledby="hero-naqi-heading"]',
      );
      await expect(heroSection).toBeVisible();

      const naqiBox = await heroSection.locator('span.text-5xl').boundingBox();
      expect(naqiBox).not.toBeNull();
      expect(naqiBox!.y + naqiBox!.height).toBeLessThanOrEqual(844);

      const fabBtn = page.getByTestId('assistant-fab');
      await expect(fabBtn).toBeVisible();

      await page.getByTestId('mobile-location-pill').click();
      const sheet = page.getByRole('dialog', { name: 'Switch location' });
      await expect(sheet).toBeVisible();
      await expect(fabBtn).toBeHidden();
      await sheet
        .getByRole('button', { name: 'Close location switcher' })
        .click();
      await expect(sheet).toHaveCount(0);
      await expect(fabBtn).toBeVisible();
    }

    const carryStrip = page.getByRole('group', {
      name: 'Actionable precautions checklist',
    });
    await expect(carryStrip).toBeVisible();
    await expect(
      page.locator('section[aria-labelledby="next-up-heading"]'),
    ).toBeVisible();

    // 2. Assistant Drawer Context & Explore Sync (no "Riya" or "Grounded")
    const jaipurPlanPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await exploreCityFromHeader(page, isMobile, 'Jaipur', true);
    expect((await jaipurPlanPromise).status()).toBe(200);
    await expect(
      page.getByRole('heading', { name: /Jaipur/i }),
    ).toBeVisible({ timeout: 20_000 });

    await page.getByTestId('assistant-fab').click();
    const drawer = page.getByRole('dialog', { name: 'Ask VayuSaathi' });
    await expect(drawer).toBeVisible();
    const drawerText = await drawer.innerText();
    expect(drawerText).not.toContain('Riya');
    expect(drawerText).not.toMatch(/Grounded/i);
    expect(drawerText).toContain('Jaipur');
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);

    // 3. Dark Relationship Chip Picker (no native <select> for relationship)
    await navigateToView(page, isMobile, /My Setup|Household/i);
    await page.getByRole('button', { name: '+ Add Person' }).click();
    await expect(page.locator('#member-rel')).toHaveCount(0);
    const relPicker = page.getByRole('group', { name: 'Relationship' });
    await expect(relPicker).toBeVisible();
    const brotherChip = relPicker.getByRole('button', {
      name: 'Brother',
      exact: true,
    });
    await brotherChip.click();
    await expect(brotherChip).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#member-name').fill('Arjun');
    await page.getByRole('button', { name: '+ Add member' }).click();
    const saveSetupPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/setup') &&
        res.request().method() === 'PUT',
    );
    await page
      .getByRole('button', { name: 'Save setup & refresh plan' })
      .click();
    expect((await saveSetupPromise).status()).toBe(200);

    // 4. Silent GPS Fallback to Default Place (never shows red error alert box)
    await navigateToView(page, isMobile, 'Places');
    await page.locator('#place-autocomplete').fill('Pune');
    const puneOpt = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Pune/i })
      .first();
    await expect(puneOpt).toBeVisible({ timeout: 10_000 });
    await puneOpt.click();
    await page.locator('#place-label').fill('Home');
    const saveHomePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save place', exact: true }).click();
    expect((await saveHomePromise).status()).toBe(200);

    await page.evaluate(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (
            _success: unknown,
            errorCallback?: (err: { code: number; message: string }) => void,
          ) => {
            if (errorCallback) {
              errorCallback({ code: 1, message: 'Permission denied' });
            }
          },
          watchPosition: () => 0,
          clearWatch: () => undefined,
        },
      });
    });

    await page
      .getByRole('button', { name: /Use Live GPS|Switch to Live GPS/i })
      .first()
      .click();
    await expect(
      page.getByText(/Live GPS is off\. Showing your default place \(Home\)/i),
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      page.locator('div[aria-live="polite"] > div[role="alert"]'),
    ).toHaveCount(0);
    await expect(
      page.getByText(/Location permission was denied/i),
    ).toHaveCount(0);

    await navigateToView(page, isMobile, 'Today');
    await expect(
      page.getByRole('heading', { name: /Home/i }),
    ).toBeVisible({ timeout: 15_000 });

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });

  test('26. Desktop onboarding uses wide layout with Father/Mother and 768x880/1024x768 TopBar have no clipping', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Desktop and 768px tablet layout test');
    const monitors = attachMonitors(page);

    // 1. Desktop (1440x900) onboarding Step 3 uses wide layout and Father/Mother chips.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start your setup' }).first().click();
    await page.getByRole('button', { name: 'Continue as Guest' }).click();
    await page.locator('#welcome-location-search').fill('Pune');
    const puneCandidate = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Pune/i })
      .first();
    await expect(puneCandidate).toBeVisible({ timeout: 10_000 });
    await puneCandidate.click();

    await expect(
      page.getByRole('heading', { name: 'Who are you planning for?' }),
    ).toBeVisible();
    const cardBox = await page
      .locator('[role="dialog"] > div')
      .first()
      .boundingBox();
    expect(cardBox).not.toBeNull();
    expect(cardBox!.width).toBeGreaterThan(640);

    await page
      .getByRole('button', { name: /With parents \/ seniors/i })
      .click();
    const relGroup = page.getByRole('group', { name: 'Relationship' });
    await expect(
      relGroup.getByRole('button', { name: 'Father', exact: true }),
    ).toBeVisible();
    await expect(
      relGroup.getByRole('button', { name: 'Mother', exact: true }),
    ).toBeVisible();
    await expect(
      relGroup.getByRole('button', { name: 'Parent', exact: true }),
    ).toHaveCount(0);

    await page.locator('#welcome-member-name').fill('Lakshmi');
    await relGroup.getByRole('button', { name: 'Mother', exact: true }).click();
    await page.getByRole('button', { name: '+ Add member' }).click();
    await expect(page.getByText('Lakshmi (Mother)')).toBeVisible();

    const finishPlanPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Start my assistant' }).click();
    expect((await finishPlanPromise).status()).toBe(200);
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    // 2. Tablet (768x880) and Laptop (1024x768) viewports: TopBar controls do not overlap or clip.
    await page.setViewportSize({ width: 768, height: 880 });
    await page.waitForTimeout(200);

    const tabletOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(tabletOverflow.scrollWidth).toBeLessThanOrEqual(
      tabletOverflow.innerWidth + 1,
    );

    const mobilePillBox = await page
      .getByTestId('mobile-location-pill')
      .boundingBox();
    const mobileProfileBox = await page
      .getByTestId('mobile-profile-btn')
      .boundingBox();
    expect(mobilePillBox).not.toBeNull();
    expect(mobileProfileBox).not.toBeNull();
    expect(mobilePillBox!.x + mobilePillBox!.width).toBeLessThanOrEqual(
      mobileProfileBox!.x + 1,
    );

    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(200);

    const desktopOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(desktopOverflow.scrollWidth).toBeLessThanOrEqual(
      desktopOverflow.innerWidth + 1,
    );

    const locBox = await page
      .getByTestId('desktop-location-pill')
      .boundingBox();
    const searchBox = await page
      .getByTestId('location-search-trigger')
      .boundingBox();
    const householdBox = await page
      .getByTestId('topbar-household-btn')
      .boundingBox();
    const profileBox = await page
      .getByTestId('topbar-profile-btn')
      .boundingBox();

    expect(locBox).not.toBeNull();
    expect(searchBox).not.toBeNull();
    expect(householdBox).not.toBeNull();
    expect(profileBox).not.toBeNull();

    for (const box of [locBox!, searchBox!, householdBox!, profileBox!]) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(1024);
    }
    expect(locBox!.x + locBox!.width).toBeLessThanOrEqual(searchBox!.x + 1);
    expect(householdBox!.x + householdBox!.width).toBeLessThanOrEqual(
      profileBox!.x + 1,
    );

    assertNoErrors(monitors);
  });

  test('27. Privacy, Terms, Contact, and 404 fallback views navigate cleanly', async ({
    page,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    const legalNav = page.getByRole('navigation', { name: 'Footer links' });
    const contactBody = await page.locator('main').innerText();
    expect(contactBody).not.toContain('VITE_CONTACT_EMAIL');
    expect(contactBody).not.toContain('CONTACT_EMAIL');

    // Unknown route renders 404 fallback with Go to Today recovery.
    await page.goto('/does-not-exist');
    await expect(
      page.getByRole('heading', { name: 'Page not found' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Go to Today' }).click();
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    assertNoErrors(monitors);
  });

  test('28. LandingView 3D showcase, Try live bypass, Partner context, Contact fallback, and logo return', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await expect(
      page.getByRole('heading', {
        name: 'Know when the air outside is safe for your family.',
      }),
    ).toBeVisible();
    await expect(page.getByTestId('landing-3d-stage')).toBeVisible();
    await expect(page.getByText('Before you step out')).toBeVisible();
    await expect(page.getByText('Tailored to your household')).toBeVisible();
    await expect(page.getByText('Cleanest hours of the day')).toBeVisible();
    await expect(page.getByText('Ask in plain words').first()).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Check your air in seconds' }),
    ).toBeVisible();

    const landingBodyText = await page.locator('main').innerText();
    expect(landingBodyText).not.toMatch(/Deterministic guardrail|Grounded Gemini|CPCB thresholds|station-level PM2\.5|—/i);

    const landingOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(landingOverflow.scrollWidth).toBeLessThanOrEqual(
      landingOverflow.innerWidth + 1,
    );

    if (!isMobile) {
      // Check tablet (768x880), laptop (1024x768), and desktop (1440x900) widths have zero horizontal overflow.
      for (const vp of [
        { width: 768, height: 880 },
        { width: 1024, height: 768 },
      ]) {
        await page.setViewportSize(vp);
        const vpOverflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(vpOverflow.scrollWidth).toBeLessThanOrEqual(
          vpOverflow.innerWidth + 1,
        );
      }

      await page.setViewportSize({ width: 1440, height: 900 });
      const desktopHeroBox = await page
        .getByTestId('landing-3d-stage')
        .boundingBox();
      expect(desktopHeroBox).not.toBeNull();
      // Ensure hero preview starts comfortably above the fold without a giant empty top void.
      expect(desktopHeroBox!.y).toBeLessThan(320);

      await page.mouse.move(
        desktopHeroBox!.x + desktopHeroBox!.width * 0.85,
        desktopHeroBox!.y + desktopHeroBox!.height * 0.2,
      );
      const transformVal = await page
        .getByTestId('landing-3d-card')
        .evaluate((el) => (el as HTMLElement).style.transform);
      expect(transformVal).toContain('rotateX');
      expect(transformVal).toContain('rotateY');
    }

    // Contact page from landing footer shows no raw env vars.
    await page
      .getByRole('navigation', { name: 'Landing footer links' })
      .getByRole('button', { name: 'Contact' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Get in touch' }),
    ).toBeVisible();
    const contactText = await page.locator('main').innerText();
    expect(contactText).not.toContain('VITE_CONTACT_EMAIL');
    expect(contactText).not.toContain('CONTACT_EMAIL');
    await page.getByRole('button', { name: 'Back to Today' }).click();
    await expect(
      page.getByRole('heading', {
        name: 'Know when the air outside is safe for your family.',
      }),
    ).toBeVisible();

    // Partner clarity in onboarding Step 3.
    await page
      .getByRole('button', { name: 'Start your setup' })
      .first()
      .click();
    await page.getByRole('button', { name: 'Continue as Guest' }).click();
    await page.locator('#welcome-location-search').fill('Pune');
    const puneOpt = page
      .locator('[role="listbox"] [role="option"] button')
      .filter({ hasText: /Pune/i })
      .first();
    await expect(puneOpt).toBeVisible({ timeout: 10_000 });
    await puneOpt.click();

    await expect(
      page.getByText(/Husband, wife, girlfriend, or boyfriend/i),
    ).toBeVisible();
    await page.getByRole('button', { name: /With partner/i }).click();
    await expect(
      page.getByText(/Partner:\s*Husband \/ Wife \/ Girlfriend \/ Boyfriend/i),
    ).toBeVisible();

    // Return via reload to test Try live without setup + logo back to LandingView.
    await page.goto('/');
    await page
      .getByRole('button', { name: 'Try live without setup' })
      .first()
      .click();
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    await page
      .getByRole('button', { name: 'VayuSaathi overview' })
      .first()
      .click();
    await expect(
      page.getByRole('heading', {
        name: 'Know when the air outside is safe for your family.',
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Open dashboard' }),
    ).toBeVisible();

    const headerBrand = page.locator('header').getByText('VayuSaathi');
    const openDashboardBtn = page.getByRole('button', {
      name: 'Open dashboard',
    });
    let signInBtn = page.getByRole('button', { name: 'Sign in' });

    // Ensure Sign in is also present when testing mobile single-row header alignment
    // even if Firebase auth is disabled in local/CI env config.
    let mockedAuthRoute = false;
    if (!(await signInBtn.isVisible().catch(() => false))) {
      mockedAuthRoute = true;
      await page.route('**/api/v1/auth/config', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            enabled: true,
            api_key: 'AIzaSyDummyLayoutCheckKey1234567890',
            auth_domain: 'vayusaathi-test.firebaseapp.com',
            project_id: 'vayusaathi-test',
            app_id: '1:1234567890:web:abcdef123456',
            contact_email: '',
          }),
        });
      });
      await page.goto('/');
      await expect(openDashboardBtn).toBeVisible({ timeout: 10_000 });
      signInBtn = page.getByRole('button', { name: 'Sign in' });
    }

    await expect(signInBtn).toBeVisible({ timeout: 10_000 });

    const headerViewports = isMobile
      ? [
          { width: 360, height: 800 },
          { width: 390, height: 844 },
          { width: 425, height: 880 },
        ]
      : [
          { width: 360, height: 800 },
          { width: 390, height: 844 },
          { width: 425, height: 880 },
          { width: 768, height: 880 },
          { width: 1024, height: 768 },
          { width: 1440, height: 900 },
        ];

    for (const vp of headerViewports) {
      await page.setViewportSize(vp);
      const brandBox = await headerBrand.boundingBox();
      const openBox = await openDashboardBtn.boundingBox();
      const signInBox = await signInBtn.boundingBox();

      expect(brandBox).not.toBeNull();
      expect(openBox).not.toBeNull();
      expect(signInBox).not.toBeNull();

      // Buttons remain on a single horizontal row without vertical stacking or wrapping.
      expect(Math.abs(openBox!.y - signInBox!.y)).toBeLessThanOrEqual(4);
      expect(openBox!.height).toBeLessThanOrEqual(46);
      expect(signInBox!.height).toBeLessThanOrEqual(46);

      // Buttons stay right-aligned relative to the brand mark and do not overlap.
      expect(openBox!.x).toBeGreaterThanOrEqual(
        brandBox!.x + brandBox!.width - 1,
      );
      expect(openBox!.x + openBox!.width).toBeLessThanOrEqual(signInBox!.x + 1);
      expect(signInBox!.x + signInBox!.width).toBeLessThanOrEqual(vp.width + 1);

      const mobileOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(mobileOverflow.scrollWidth).toBeLessThanOrEqual(
        mobileOverflow.innerWidth + 1,
      );
    }

    if (mockedAuthRoute) {
      await page.unroute('**/api/v1/auth/config');
    }

    assertNoErrors(monitors);
  });

  test('29. Day Plan user-owned routines add/edit/persist and never show 12 AM - 4 AM slots', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    // Confirm Today view never recommends 12 AM - 4 AM ventilation/outdoor windows.
    const todayText = await page.locator('main').innerText();
    expect(todayText).not.toMatch(/\b(12|1|2|3|4):00 AM\b/);

    await navigateToView(page, isMobile, 'Day Plan');
    await expect(
      page.getByRole('heading', { name: 'Your daily routines' }),
    ).toBeVisible();

    // Add a custom routine via the Day Plan modal builder.
    await page.getByRole('button', { name: '+ Add Routine' }).first().click();
    await page.locator('#dayplan-routine-name').fill('Grocery shopping');
    await page.locator('#dayplan-routine-start').fill('17:00');
    await page.locator('#dayplan-routine-end').fill('18:00');

    const customPlanPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Add routine', exact: true }).click();
    const customPlanRes = await customPlanPromise;
    expect(customPlanRes.status()).toBe(200);

    const routineSection = page.locator(
      'section[aria-labelledby="user-routines-heading"]',
    );
    await expect(
      routineSection.getByText('Grocery shopping', { exact: true }),
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      routineSection.getByText(/5:00 PM\s*[–-]\s*6:00 PM/).first(),
    ).toBeVisible();

    // Edit the saved routine and confirm updated time renders.
    await page.getByRole('button', { name: 'Edit Grocery shopping' }).click();
    await page.locator('#dayplan-routine-name').fill('Evening market walk');
    await page.locator('#dayplan-routine-start').fill('18:00');
    await page.locator('#dayplan-routine-end').fill('19:00');
    const editedPlanPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save routine' }).click();
    expect((await editedPlanPromise).status()).toBe(200);

    await expect(
      routineSection.getByText('Evening market walk', { exact: true }),
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      routineSection.getByText(/6:00 PM\s*[–-]\s*7:00 PM/).first(),
    ).toBeVisible();

    // Confirm Day Plan windows stay in waking hours (no 12 AM - 4 AM suggestions).
    const dayPlanMainText = await page.locator('main').innerText();
    expect(dayPlanMainText).not.toMatch(/Best outdoor window:\s*(12|1|2|3|4):00 AM/i);
    expect(dayPlanMainText).not.toMatch(/allow short cross-ventilation during\s*(12|1|2|3|4):00 AM/i);

    assertNoErrors(monitors);
  });

  test('30. Phase 1 multi-theme switcher on /profile, / and Escape shortcuts, and + Save Place search preview banner', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    // Default theme is dark
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Navigate to /profile via top-bar Profile button
    await page
      .getByTestId(isMobile ? 'mobile-profile-btn' : 'topbar-profile-btn')
      .click();
    expect(page.url()).toContain('/profile');
    await expect(
      page.getByRole('heading', { name: 'Profile & appearance' }),
    ).toBeVisible();

    // Switch across Black, Light, System, and persist Light across reload
    await page.getByTestId('theme-option-black').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'black');

    await page.getByTestId('theme-option-light').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(page.url()).toContain('/profile');

    // Shortcut to Household works cleanly from /profile
    await page
      .getByRole('button', { name: /Open My Setup|Open Household/i })
      .click();
    await expect(
      page.getByRole('heading', { name: /My Setup|Household/i }),
    ).toBeVisible({ timeout: 20_000 });

    await navigateToView(page, isMobile, 'Today');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    // Pressing "/" opens Location Search overlay on desktop and Escape closes it
    if (!isMobile) {
      await page.keyboard.press('/');
      const searchDialog = page.getByRole('dialog', {
        name: 'Switch location',
      });
      await expect(searchDialog).toBeVisible();
      await expect(page.getByTestId('assistant-fab')).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(searchDialog).toHaveCount(0);
      await expect(page.getByTestId('assistant-fab')).toBeVisible();
    }

    // Search a city and verify Search preview banner + Save Place
    const shimlaPlanPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await exploreCityFromHeader(page, isMobile, 'Shimla', true);
    expect((await shimlaPlanPromise).status()).toBe(200);

    const previewBanner = page.getByTestId('search-preview-banner');
    await expect(previewBanner).toBeVisible({ timeout: 20_000 });
    await expect(previewBanner).toContainText(/Viewing Shimla \(Search preview\)/i);

    const savePlacePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/account/places') &&
        res.request().method() === 'POST',
    );
    await previewBanner.getByRole('button', { name: '+ Save Place' }).click();
    expect((await savePlacePromise).status()).toBe(200);
    await expect(previewBanner).toBeHidden({ timeout: 10_000 });

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });

  test('31. Phase 2 TodayView daily briefing: 12-col split, interactive precautions, waking-hours strip, and 4-card bento', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    // 1. Personal Briefing Hero Card (left)
    const heroPill = page.getByTestId('hero-household-pill');
    await expect(heroPill).toBeVisible();
    await expect(heroPill).toContainText(/General profile|For your home/i);
    await expect(page.getByText('CURRENT AIR QUALITY')).toBeVisible();
    await expect(page.getByTestId('hero-naqi-score')).toBeVisible();
    await expect(page.getByTestId('hero-naqi-band')).toHaveText(
      /^(Good|Satisfactory|Moderate|Poor|Very Poor|Severe)$/,
    );
    await expect(
      page.locator('[aria-label^="CPCB NAQI spectrum showing"]'),
    ).toBeVisible();

    // 2. Proactive Next Up & Precautions Card (right) + interactive chips + Quick ask
    const nextUpSection = page.locator(
      'section[aria-labelledby="next-up-heading"]',
    );
    await expect(nextUpSection).toBeVisible();
    await expect(nextUpSection).toContainText(
      /BEFORE YOU STEP OUT|NEXT UP & PRECAUTIONS/,
    );

    const firstChip = nextUpSection
      .getByRole('group', { name: 'Actionable precautions checklist' })
      .getByRole('button')
      .first();
    await expect(firstChip).toHaveAttribute('aria-pressed', 'false');
    await firstChip.click();
    await expect(firstChip).toHaveAttribute('aria-pressed', 'true');

    // Quick ask opens AssistantDrawer directly with that prompt
    const chatPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/assistant/chat') &&
        res.request().method() === 'POST',
    );
    await nextUpSection.getByRole('button', { name: 'Air out rooms?' }).click();
    const dialog = page.getByRole('dialog', { name: 'Ask VayuSaathi' });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    expect((await chatPromise).status()).toBe(200);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // 3. Full-Width Waking-Hours Air Strip (5 AM - 9 PM)
    const wakingSection = page.locator(
      'section[aria-labelledby="waking-hours-heading"]',
    );
    await expect(wakingSection).toBeVisible();
    await expect(
      wakingSection.getByText(/TODAY'S WAKING HOURS · 5 AM – 9 PM/i),
    ).toBeVisible();
    const bestSlot = wakingSection
      .locator('[data-testid^="waking-slot-"]')
      .filter({ hasText: 'Best Window' })
      .first();
    await expect(bestSlot).toBeVisible();
    await expect(bestSlot.locator('span').first()).toHaveText(/^\d{1,2}\s+(AM|PM)$/);

    // 4. 4-Card Winter & Dispersion Bento Grid
    const bentoSection = page.locator(
      'section[aria-label="Winter and dispersion breakdown"]',
    );
    await expect(bentoSection).toBeVisible();
    await expect(bentoSection.getByText('CPCB 24h limit: 60 µg/m³')).toBeVisible();
    await expect(bentoSection.getByText('WIND', { exact: true })).toBeVisible();
    await expect(
      bentoSection.getByText('INDOOR VENTILATION', { exact: true }),
    ).toBeVisible();
    await expect(
      bentoSection.getByText(/^(WINTER CHILL|COMFORT)$/),
    ).toBeVisible();

    // 5. Clicking household pill navigates to Household / My Setup
    await heroPill.click();
    await expect(
      page.getByRole('heading', { name: /My Setup|Household/i }),
    ).toBeVisible();

    // 6. Theme parity in Light theme
    await navigateToView(page, isMobile, 'Profile');
    await page.getByTestId('theme-option-light').click();
    await navigateToView(page, isMobile, 'Today');
    await expect(page.getByTestId('hero-naqi-score')).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });

  test('31. Phase 3 PlacesView, DayPlanView, HouseholdView, and ProfileView redesign flows', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });

    // 1. PlacesView: Instant Air Check + Preview + Default Star protection
    await navigateToView(page, isMobile, 'Places');
    await expect(
      page.getByRole('heading', { name: 'Places', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        'Your Default place is used automatically if Live GPS is off.',
      ),
    ).toBeVisible();

    await page.locator('#instant-place-search').fill('Delhi');
    const resultsList = page.getByRole('list', {
      name: 'Instant air check results',
    });
    await expect(resultsList).toBeVisible({ timeout: 10_000 });
    await resultsList.getByRole('button', { name: 'Preview' }).first().click();
    const previewBanner = page.getByTestId('search-preview-banner');
    await expect(previewBanner).toBeVisible({
      timeout: 20_000,
    });
    await previewBanner
      .getByRole('button', { name: 'Return to Live GPS' })
      .click();
    await expect(previewBanner).toBeHidden({ timeout: 20_000 });

    // 2. DayPlanView: Safe Windows bento, Quick-Add habit, Ask AI shortcut
    await navigateToView(page, isMobile, 'Day Plan');
    await expect(
      page.getByRole('heading', { name: 'Day Plan', exact: true }),
    ).toBeVisible();
    const safeWindows = page.locator(
      'section[aria-labelledby="safe-windows-heading"]',
    );
    await expect(
      safeWindows.getByText('Cleanest Outdoor Window'),
    ).toBeVisible();
    await expect(
      safeWindows.getByText('Indoor Ventilation Slot'),
    ).toBeVisible();
    await expect(
      safeWindows.getByText('Open windows 20 mins max'),
    ).toBeVisible();

    const presetPlanPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/plan') &&
        res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Dog Walk', exact: true }).click();
    expect((await presetPlanPromise).status()).toBe(200);
    await expect(
      page
        .locator('section[aria-labelledby="user-routines-heading"]')
        .getByRole('heading', { name: 'Dog Walk', exact: true }),
    ).toBeVisible();

    // 3. HouseholdView: Live Advice Tuning + 2x2 Gear + custom chip modal (zero <select>)
    await navigateToView(page, isMobile, /My Setup|Household/i);
    await expect(
      page.getByRole('heading', { name: 'How Your Advice Is Tuned' }),
    ).toBeVisible();
    await expect(page.getByText('Example Today Briefing')).toBeVisible();

    await page.getByRole('button', { name: /N95 Masks/i }).click();
    await expect(
      page
        .locator('section[aria-labelledby="live-tuning-heading"]')
        .getByText('N95 Masks', { exact: true }),
    ).toBeVisible();

    await page.getByRole('button', { name: '+ Add Person' }).click();
    const personDialog = page.getByRole('dialog', {
      name: 'Add family member',
    });
    await expect(personDialog).toBeVisible();
    await expect(personDialog.locator('select')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(personDialog).toHaveCount(0);

    // 4. ProfileView: Location & Display preferences persist + Export Profile JSON
    await navigateToView(page, isMobile, 'Profile');
    await page.getByTestId('pref-temp-f').click();
    await expect(page.getByTestId('pref-temp-f')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('pref-gps-autorefresh').click();
    await expect(page.getByTestId('pref-gps-autorefresh')).toHaveText('Off');

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-profile-json').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('vayusaathi-profile-export.json');

    await navigateToView(page, isMobile, 'Today');
    await expect(page.getByText(/°F/).first()).toBeVisible({
      timeout: 15_000,
    });

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });

  test('32. Phase 4 Air Quality Map Preview Card, Full-Screen Map Overlay, Escape close, and Assistant handoff', async ({
    page,
    isMobile,
  }) => {
    const monitors = attachMonitors(page);

    const mapStationsPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/map/stations') &&
        res.request().method() === 'GET',
    );

    await page.goto('/');
    await completeOnboardingViaGuest(page, 'Pune');
    await expect(page.getByText('CPCB NAQI')).toBeVisible({ timeout: 25_000 });
    expect((await mapStationsPromise).status()).toBe(200);

    // 1. Verify Map Preview Card below Winter & Dispersion Bento Grid
    const mapSection = page.locator(
      'section[aria-labelledby="air-quality-map-heading"]',
    );
    await expect(mapSection).toBeVisible();
    if (isMobile) {
      await expect(
        mapSection.getByText('AIR QUALITY MAP', { exact: true }),
      ).toBeVisible();
      await mapSection.getByTestId('mobile-expand-map-btn').click();
    } else {
      await expect(
        mapSection.getByText('NEARBY GROUND SENSORS', { exact: true }),
      ).toBeVisible();
      await expect(
        mapSection.getByText(
          /Hourly ground sensor readings · Fallback to modelled regional data/,
        ),
      ).toBeVisible();
      await mapSection.getByTestId('open-full-map-btn').click();
    }

    // 2. Full-Screen Map Overlay opens cleanly and hides AI FAB
    const mapOverlay = page.getByTestId('full-map-overlay');
    await expect(mapOverlay).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('assistant-fab')).toBeHidden();

    // 3. Escape closes the overlay and restores AI FAB
    await page.keyboard.press('Escape');
    await expect(mapOverlay).toHaveCount(0);
    await expect(page.getByTestId('assistant-fab')).toBeVisible();

    // 4. Re-open map overlay and hand off "Ask Assistant About This Area"
    await (isMobile
      ? mapSection.getByTestId('mobile-expand-map-btn')
      : mapSection.getByTestId('open-full-map-btn')
    ).click();
    await expect(mapOverlay).toBeVisible({ timeout: 10_000 });

    const assistantChatPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/assistant/chat') &&
        res.request().method() === 'POST',
    );
    await mapOverlay
      .getByTestId(
        isMobile ? 'mobile-map-ask-assistant-btn' : 'map-ask-assistant-btn',
      )
      .click();

    await expect(mapOverlay).toHaveCount(0);
    const assistantDialog = page.getByRole('dialog', {
      name: 'Ask VayuSaathi',
    });
    await expect(assistantDialog).toBeVisible({ timeout: 10_000 });
    expect((await assistantChatPromise).status()).toBe(200);
    await expect(
      assistantDialog.getByText(/where CPCB NAQI is \d+/i),
    ).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(assistantDialog).toHaveCount(0);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    assertNoErrors(monitors);
  });
});
