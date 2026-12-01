import { test as base, expect, type Page } from '@playwright/test';

import { translate } from '../../src/i18n/i18n.ts';
import { stubNoFsa } from '../support/app.ts';
import { messagesFor } from '../support/i18n.ts';

const t = (key: string, params?: Record<string, string>): string => translate(messagesFor('en'), key, params);

/** Ramo provato: senza File System Access (Android/iOS veri), la nota nasce in memoria. */
const test = base.extend<{ phone: Page }>({
  phone: async ({ page }, use) => {
    await stubNoFsa(page);
    await page.addInitScript(() => localStorage.setItem('housemd:locale', JSON.stringify('en')));
    await use(page);
  },
});

test.use({ viewport: { width: 390, height: 700 } });

test('LAB-428 T3: the start screen offers New note (primary) and Open a file, no folder button', async ({ phone }) => {
  await phone.goto('/');
  const buttons = phone.getByRole('main').getByRole('button');
  await expect(buttons).toHaveText([t('mobile.newNote'), t('start.openFile')]);
  await expect(phone.getByRole('button', { name: t('start.openFolder') })).toHaveCount(0);
  await expect(phone.getByRole('heading', { name: t('mobile.recent') })).toHaveCount(0);
});

test('LAB-428 T3: New note opens the editor with the cursor in it, and typing lands in the note', async ({ phone }) => {
  await phone.goto('/');
  await phone.getByRole('button', { name: t('mobile.newNote') }).click();
  const editor = phone.locator('.cm-content');
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await phone.keyboard.type('# Spesa');
  await expect(editor).toContainText('# Spesa');
});

test('LAB-428 T3: Open a file opens the preview, without the cursor in the editor', async ({ phone }) => {
  await phone.goto('/');
  const chooser = phone.waitForEvent('filechooser');
  await phone.getByRole('button', { name: t('start.openFile') }).click();
  await (await chooser).setFiles({ name: 'note.md', mimeType: 'text/markdown', buffer: Buffer.from('# Titolo\n\ncorpo') });
  await expect(phone.getByRole('heading', { name: 'Titolo' })).toBeVisible();
  await expect(phone.locator('.cm-content')).toHaveCount(0);
});

test('LAB-428 T3: a note written and abandoned shows up in Recent and can be resumed', async ({ phone }) => {
  await phone.goto('/');
  await phone.getByRole('button', { name: t('mobile.newNote') }).click();
  await expect(phone.locator('.cm-content')).toBeFocused();
  await phone.keyboard.type('# Bozza');
  // La nota è nella copia in memoria (e nel buffer di emergenza) quando lo stato passa a «Non scaricato».
  await expect(phone.getByText(t('save.notDownloaded'))).toBeVisible();
  await phone.reload();
  await expect(phone.getByRole('heading', { name: t('mobile.recent') })).toBeVisible();
  await phone.getByRole('button', { name: /^Resume / }).first().click();
  await expect(phone.locator('.cm-content')).toContainText('# Bozza');
});
