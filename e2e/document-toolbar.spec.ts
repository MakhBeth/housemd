import { expect, test } from './support/app.ts';

test.beforeEach(async ({ app }) => {
  await app.openFolder({ 'a.md': 'Hello world foo', 'b.md': '' });
  await app.openFile('a.md');
});

const counter = (page: import('@playwright/test').Page, app: { t: (key: never) => string }) =>
  page.getByRole('group', { name: app.t('documentTools.label' as never) }).getByRole('button');

test('the counter updates while typing and moving the cursor, and the bar does not overlap the text', async ({ app, page }) => {
  const content = page.getByRole('textbox', { name: app.t('editor.content') });
  const button = counter(page, app);
  await expect(button).toContainText('Characters: 15');
  await content.click();
  await page.keyboard.press('Control+End');
  await expect(button).toContainText('Up to cursor: 15');
  await page.keyboard.type('!!');
  await expect(button).toContainText('Characters: 17');
  await page.keyboard.press('Control+z');
  await expect(button).toContainText('Characters: 15');
  await page.keyboard.press('Control+Home');
  await expect(button).toContainText('Up to cursor: 0');
  const [editor, bar] = await Promise.all([content.boundingBox(), button.boundingBox()]);
  expect(editor!.y + editor!.height).toBeLessThanOrEqual(bar!.y + 1);
});

test('hover and keyboard focus show the total words; Escape closes without leaving the button', async ({ app, page }) => {
  const button = counter(page, app);
  const words = page.getByText(`${app.t('textStats.totalWords' as never)}: 3`);
  await expect(words).toBeHidden();
  await button.hover();
  await expect(words).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(words).toBeHidden();
  await button.focus();
  await expect(words).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(words).toBeHidden();
  await expect(button).toBeFocused();
});

test('the counter follows a file change and shows zero for an empty file', async ({ app, page }) => {
  await app.openFile('b.md');
  await expect(counter(page, app)).toContainText('Characters: 0');
});

test('turning the tool off in Settings removes the bar and keeps the choice after a reload', async ({ app, page }) => {
  await page.getByRole('button', { name: app.t('toolbar.settings') }).click();
  const settings = page.getByRole('region', { name: app.t('settings.title') });
  const box = settings.getByRole('checkbox', { name: app.t('textStats.name' as never) });
  await expect(box).toBeChecked();
  await box.uncheck();
  await settings.getByRole('button', { name: app.t('settings.close') }).click();
  await expect(page.getByRole('group', { name: app.t('documentTools.label' as never) })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('group', { name: app.t('documentTools.label' as never) })).toHaveCount(0);
});

test('in Focus mode the bar stays under the text without scrollbars of its own', async ({ app, page }) => {
  await page.getByRole('button', { name: app.t('toolbar.focus') }).click();
  const button = counter(page, app);
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  const viewport = page.viewportSize()!;
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a narrow viewport keeps the counter inside the panel with no horizontal overflow', async ({ app, page }) => {
  await page.getByRole('button', { name: app.t('sidebar.hide') }).first().click();
  await page.setViewportSize({ width: 320, height: 700 });
  const button = counter(page, app);
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
  const sizes = await page.evaluate(() => {
    const bar = document.querySelector('hmd-document-toolbar')!;
    return { scroll: bar.scrollWidth, client: bar.clientWidth, button: bar.querySelector('button')!.getBoundingClientRect().width, pane: bar.parentElement!.clientWidth };
  });
  expect(sizes.scroll, JSON.stringify(sizes)).toBeLessThanOrEqual(sizes.client);
});

test('a profile that predates the toolbar finds the counter off; turning it on is remembered', async ({ app, page }) => {
  await page.evaluate(() => {
    sessionStorage.setItem('e2e-legacy-profile', '1');
    localStorage.removeItem('housemd:prefsVersion');
    localStorage.removeItem('housemd:documentToolbar');
  });
  await page.reload();
  await expect(page.getByRole('group', { name: app.t('documentTools.label' as never) })).toHaveCount(0);
  await page.getByRole('button', { name: app.t('toolbar.settings') }).click();
  const settings = page.getByRole('region', { name: app.t('settings.title') });
  await settings.getByRole('checkbox', { name: app.t('textStats.name' as never) }).check();
  await settings.getByRole('button', { name: app.t('settings.close') }).click();
  await page.reload();
  await expect(page.getByRole('group', { name: app.t('documentTools.label' as never) })).toHaveCount(1);
});

test('the detail stays open while the pointer crosses to it, and Escape from the editor closes it', async ({ app, page }) => {
  const button = counter(page, app);
  const words = page.getByText(`${app.t('textStats.totalWords' as never)}: 3`);
  await button.hover();
  await expect(words).toBeVisible();
  const box = (await words.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 });
  await expect(words).toBeVisible();
  await page.getByRole('textbox', { name: app.t('editor.content') }).focus();
  await page.keyboard.press('Escape');
  await expect(words).toBeHidden();
});

test('a language change in Settings rewrites the counter', async ({ app, page }) => {
  await page.getByRole('button', { name: app.t('toolbar.settings') }).click();
  const settings = page.getByRole('region', { name: app.t('settings.title') });
  await settings.getByRole('combobox').selectOption('it');
  await page.getByRole('region', { name: 'Impostazioni' }).getByRole('button', { name: 'Chiudi' }).click();
  await expect(page.getByRole('group', { name: 'Strumenti del documento' }).getByRole('button')).toContainText('Fino al cursore');
});
