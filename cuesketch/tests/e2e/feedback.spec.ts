import { expect, test } from '@playwright/test';
import { wav } from './fixtures';

test('report a bug: prominent button, details preview without song names, sends to the server', async ({ page }) => {
  const sent: any[] = [];
  await page.route('**/api/feedback', async (route) => {
    sent.push(JSON.parse(route.request().postData()!));
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"id":7}' });
  });
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(10));
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Report a bug' }).click();
  const sheet = page.getByRole('dialog', { name: 'Report a bug' });
  await sheet.getByRole('textbox', { name: /What happened/ }).fill('The marker jumped when I zoomed.');
  await sheet.getByRole('textbox', { name: /What did you expect/ }).fill('It should stay put.');
  await sheet.getByText("See exactly what's included").click();
  const pre = sheet.locator('.report-details pre');
  await expect(pre).toContainText('"version"');
  await expect(pre).toContainText('"markers"');
  await expect(pre).not.toContainText('tone-10s'); // no song or file names
  await sheet.getByRole('button', { name: 'Send' }).click();
  await expect(sheet.getByText('Thanks, it’s been sent.')).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ kind: 'bug', message: 'The marker jumped when I zoomed.', expected: 'It should stay put.', website: '' });
  expect(sent[0].details.project.songs).toBe(1);
  expect(JSON.stringify(sent[0])).not.toContain('tone-10s');
  await sheet.getByRole('button', { name: 'Done' }).click();

  // An idea without technical details or expectation.
  await page.getByRole('button', { name: 'Report a bug' }).click();
  await page.getByRole('radio', { name: 'Idea or request' }).click();
  const fb = page.getByRole('dialog', { name: 'Send feedback' });
  await fb.getByRole('textbox', { name: /What would help/ }).fill('A setlist view please');
  await fb.getByRole('checkbox', { name: /Include technical details/ }).uncheck();
  await fb.getByRole('textbox', { name: /Email/ }).fill('someone@example.com');
  await fb.getByRole('button', { name: 'Send' }).click();
  await expect(fb.getByText(/You may get a reply/)).toBeVisible();
  expect(sent[1]).toEqual({ kind: 'idea', message: 'A setlist view please', contact: 'someone@example.com', website: '' });
});

test('offline: the report waits and sends when back online', async ({ page }) => {
  let up = false;
  const sent: any[] = [];
  await page.route('**/api/feedback', async (route) => {
    if (!up) return route.abort('internetdisconnected');
    sent.push(JSON.parse(route.request().postData()!));
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Report a bug' }).click();
  const sheet = page.getByRole('dialog', { name: 'Report a bug' });
  await sheet.getByRole('textbox', { name: /What happened/ }).fill('Lost connection test');
  await sheet.getByRole('button', { name: 'Send' }).click();
  await expect(sheet.getByText(/It will send when you’re back online/)).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cuesketch.feedbackOutbox')!).length)).toBe(1);
  up = true;
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect.poll(() => sent.length).toBe(1);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cuesketch.feedbackOutbox') ?? '[]').length)).toBe(0);
});

test('the server refusing (e.g. too many reports) shows why and keeps the text', async ({ page }) => {
  await page.route('**/api/feedback', (route) => route.fulfill({ status: 429, contentType: 'application/json', body: '{"error":"Lots of reports from here in the last hour."}' }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Report a bug' }).click();
  const sheet = page.getByRole('dialog', { name: 'Report a bug' });
  await sheet.getByRole('textbox', { name: /What happened/ }).fill('Spam?');
  await sheet.getByRole('button', { name: 'Send' }).click();
  await expect(sheet.getByRole('alert')).toHaveText('Lots of reports from here in the last hour.');
  await expect(sheet.getByRole('textbox', { name: /What happened/ })).toHaveValue('Spam?');
});

test('owner inbox at /#inbox: key, list, mark done', async ({ page }) => {
  const patches: any[] = [];
  await page.route('**/api/feedback', async (route) => {
    const r = route.request();
    if (r.headers()['x-admin-key'] !== 'secret') return route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"Not allowed."}' });
    if (r.method() === 'PATCH') {
      patches.push(JSON.parse(r.postData()!));
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ reports: [{ id: 3, created_at: new Date().toISOString(), kind: 'bug', message: 'Waveform blank on iPad', expected: null, contact: 'a@b.co', details: { version: '0.9.0' }, status: 'new' }] }),
    });
  });
  await page.goto('/#inbox');
  const inbox = page.getByRole('dialog', { name: 'Feedback inbox' });
  await inbox.getByLabel('Inbox key').fill('wrong');
  await inbox.getByRole('button', { name: 'Open inbox' }).click();
  await expect(inbox.getByText('That key isn’t right.')).toBeVisible();
  await inbox.getByLabel('Inbox key').fill('secret');
  await inbox.getByRole('button', { name: 'Open inbox' }).click();
  await expect(inbox.getByText('Waveform blank on iPad')).toBeVisible();
  await expect(inbox.getByRole('link', { name: 'a@b.co' })).toHaveAttribute('href', /^mailto:a@b\.co/);
  await inbox.getByRole('button', { name: 'Mark done' }).click();
  expect(patches).toEqual([{ id: 3, status: 'done' }]);
  await expect(inbox.getByText('Nothing open. 🎉')).toBeVisible();
  // The key is remembered on this device.
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'Feedback inbox' }).getByText('Nothing open', { exact: false }).or(page.getByText('Waveform blank on iPad'))).toBeVisible();
});
