import { expect, test } from './support/app.ts';

test.beforeEach(async ({ app }) => {
  await app.openFolder({ 'note.md': '# Note\n' });
  await app.openFile('note.md');
});

test('a save error can be closed with the × button and with Esc; the focus goes back to the editor, the draft stays', async ({ app, page }) => {
  await app.setFlags({ failWrites: true });
  await app.typeAtEnd('mine');
  await page.keyboard.press('Control+s');
  const close = page.getByRole('button', { name: /^Chiudi avviso|^Close notice/ });
  await expect(close).toBeVisible();
  await close.click();
  await expect(close).toHaveCount(0);
  await expect(app.editor()).toBeFocused();
  await expect(app.editor()).toContainText('mine');

  await page.keyboard.press('Control+s');
  await expect(close).toBeVisible();
  await close.focus();
  await page.keyboard.press('Escape');
  await expect(close).toHaveCount(0);
  await expect(app.editor()).toBeFocused();
  await expect(app.editor()).toContainText('mine');
});

test('new file: a visible confirmation in the sidebar, announced once, focus on the new editor', async ({ app, page }) => {
  await page.getByRole('button', { name: app.t('file.new') }).first().click();
  const dialog = page.getByRole('dialog', { name: app.t('file.new') });
  await dialog.getByRole('textbox').fill('nuovo');
  await dialog.getByRole('button', { name: app.t('dialog.create') }).click();
  const message = app.t('notice.fileCreated', { name: 'nuovo.md' });
  await expect(page.getByText(message)).toHaveCount(1);
  await expect(page.getByText(message)).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: message })).toHaveCount(0);
  await expect(app.editor()).toBeFocused();

  // Neutral, compact row: text and × in the same container, vertically centred, no danger accent.
  const row = page.locator('hmd-banner .confirm');
  await expect(row.getByRole('button')).toBeVisible();
  const [text, button] = await Promise.all([row.locator('p').boundingBox(), row.getByRole('button').boundingBox()]);
  expect(Math.abs(text!.y + text!.height / 2 - (button!.y + button!.height / 2))).toBeLessThanOrEqual(2);
  expect(button!.width).toBeLessThanOrEqual(32);
  expect(await row.evaluate((node) => getComputedStyle(node).borderLeftColor)).not.toBe(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--c-danger')));
  await row.getByRole('button').click();
  await expect(row).toHaveCount(0);
});

test('new file: the confirmation closes by itself after about 5 s', async ({ app, page }) => {
  await page.clock.install();
  await page.getByRole('button', { name: app.t('file.new') }).first().click();
  const dialog = page.getByRole('dialog', { name: app.t('file.new') });
  await dialog.getByRole('textbox').fill('auto');
  await dialog.getByRole('button', { name: app.t('dialog.create') }).click();
  const row = page.locator('hmd-banner .confirm');
  await expect(row).toHaveCount(1);
  await page.clock.runFor(5500);
  await expect(row).toHaveCount(0);
});

test('the confirmation timing out does not move the focus from a save error', async ({ app, page }) => {
  await page.clock.install();
  await page.getByRole('button', { name: app.t('file.new') }).first().click();
  const dialog = page.getByRole('dialog', { name: app.t('file.new') });
  await dialog.getByRole('textbox').fill('auto');
  await dialog.getByRole('button', { name: app.t('dialog.create') }).click();
  await expect(page.locator('hmd-banner .confirm')).toHaveCount(1);
  await app.setFlags({ failWrites: true });
  await app.typeAtEnd('mine');
  await page.keyboard.press('Control+s');
  const close = page.locator('hmd-banner .close:not([hidden])');
  await close.focus();
  await page.clock.runFor(5500);
  await expect(page.locator('hmd-banner .confirm')).toHaveCount(0);
  await expect(close).toBeFocused();
});

test('new file from Preview: the editor becomes visible and takes the focus', async ({ app, page }) => {
  await page.getByRole('button', { name: app.t('mode.preview') }).click();
  await expect(app.previewPane()).toBeVisible();
  await page.getByRole('button', { name: app.t('file.new') }).first().click();
  const dialog = page.getByRole('dialog', { name: app.t('file.new') });
  await dialog.getByRole('textbox').fill('fresh');
  await dialog.getByRole('button', { name: app.t('dialog.create') }).click();
  await expect(app.editor()).toBeFocused();
});
