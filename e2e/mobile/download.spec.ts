import { test as base, expect, type Page } from '@playwright/test';

import { translate } from '../../src/i18n/i18n.ts';
import { stubNoFsa } from '../support/app.ts';
import { messagesFor } from '../support/i18n.ts';

const t = (key: string, params?: Record<string, string>): string => translate(messagesFor('en'), key, params);

const test = base.extend<{ phone: Page }>({
  phone: async ({ page }, use) => {
    await page.addInitScript(() => localStorage.setItem('housemd:locale', JSON.stringify('en')));
    await use(page);
  },
});

test.use({ viewport: { width: 390, height: 700 } });

test.describe('without File System Access (iOS, Android): the note downloads', () => {
  test.beforeEach(({ phone }) => stubNoFsa(phone));

  test('LAB-428 T4: New note, type a title, Download: the file is named after the first line (2 taps)', async ({ phone }) => {
    await phone.goto('/');
    await phone.getByRole('button', { name: t('mobile.newNote') }).click();
    await expect(phone.locator('.cm-content')).toBeFocused();
    await phone.keyboard.type('# Spesa');
    const download = phone.waitForEvent('download');
    await phone.getByRole('button', { name: t('toolbar.download') }).click();
    expect((await download).suggestedFilename()).toBe('Spesa.md');
    await expect(phone.getByText(t('mobile.downloadStarted'))).toBeAttached();
  });
});

test.describe('with File System Access (stubbed picker): the note saves in place', () => {
  test.beforeEach(async ({ phone }) => {
    await phone.addInitScript(() => {
      const w = window as unknown as { __saved: { suggestedName?: string; written: string[] }; showSaveFilePicker: (o: { suggestedName?: string }) => Promise<unknown> };
      w.__saved = { written: [] };
      let content = '';
      w.showSaveFilePicker = async (options) => {
        w.__saved.suggestedName = options.suggestedName;
        return {
          kind: 'file',
          name: options.suggestedName,
          getFile: async () => new File([content], options.suggestedName ?? 'x.md', { type: 'text/markdown' }),
          createWritable: async () => ({
            write: async (data: Blob | string) => { content = typeof data === 'string' ? data : await data.text(); w.__saved.written.push(content); },
            close: async () => {},
            abort: async () => {},
          }),
        };
      };
    });
  });

  test('LAB-428 T4: Save calls the picker with the name from the first line and writes there', async ({ phone }) => {
    await phone.goto('/');
    await phone.getByRole('button', { name: t('mobile.newNote') }).click();
    await expect(phone.locator('.cm-content')).toBeFocused();
    await phone.keyboard.type('# Spesa');
    await phone.getByRole('button', { name: t('mobile.save') }).click();
    await expect.poll(() => phone.evaluate(() => (window as unknown as { __saved: { suggestedName?: string } }).__saved.suggestedName)).toBe('Spesa.md');
    await expect.poll(() => phone.evaluate(() => (window as unknown as { __saved: { written: string[] } }).__saved.written.at(-1))).toBe('# Spesa');
    // La sessione è ora sul file vero: il pulsante Scarica/Salva non serve più.
    await expect(phone.getByRole('button', { name: t('mobile.save') })).toBeHidden();
    await expect(phone.locator('.cm-content')).toContainText('# Spesa');
    await expect(phone.locator('.cm-content')).toBeFocused();
    await expect(phone.getByText(t('mobile.savedAs', { file: 'Spesa.md' }))).toBeAttached();
  });
});
