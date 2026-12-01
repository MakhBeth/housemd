import { test as base, expect, type Page } from '@playwright/test';

import { translate } from '../../src/i18n/i18n.ts';
import { stubNoFsa } from '../support/app.ts';
import { messagesFor } from '../support/i18n.ts';

const t = (key: string): string => translate(messagesFor('en'), key);

// Prova il ramo senza File System Access (stubNoFsa). La tastiera virtuale si simula riducendo il viewport:
// il WebKit di Playwright non ne ha una; la prova su dispositivo vero è la sub-issue [Davide] del Task 8.
const test = base.extend<{ phone: Page }>({
  phone: async ({ page }, use) => {
    await stubNoFsa(page);
    await page.addInitScript(() => localStorage.setItem('housemd:locale', JSON.stringify('en')));
    await use(page);
  },
});

const LINES = Array.from({ length: 120 }, (_, i) => `Line number ${i + 1}`).join('\n');

async function openEditor(page: Page): Promise<void> {
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: t('start.openFile') }).click();
  await (await chooser).setFiles({ name: 'long.md', mimeType: 'text/markdown', buffer: Buffer.from(LINES) });
  await page.getByRole('button', { name: t('mode.editor') }).click();
  await expect(page.locator('.cm-content')).toBeVisible();
}

/** Il cursore sta dentro l'area visibile e sotto la testata: non coperto dalla tastiera simulata. */
async function caretVisible(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const caret = getSelection()!.getRangeAt(0).getBoundingClientRect();
    const vv = window.visualViewport!;
    return caret.top >= 0 && caret.bottom <= vv.height && caret.height > 0;
  });
}

async function typeAtBottom(page: Page): Promise<void> {
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.setViewportSize({ width: 390, height: 400 });
  await page.keyboard.type(' typed');
}

test('with the keyboard simulated the caret stays in the visible rectangle', async ({ phone }) => {
  await openEditor(phone);
  await typeAtBottom(phone);
  await expect.poll(() => caretVisible(phone)).toBe(true);
  await expect(phone.getByRole('button', { name: t('mobile.files') })).toBeInViewport();
});

test('in focus mode the caret is visible and the exit button stays on screen', async ({ phone }) => {
  await openEditor(phone);
  const focus = phone.getByRole('button', { name: t('toolbar.focus') });
  // A telefono il pulsante sta nel menu «More» finché la modalità è spenta, poi esce nella testata.
  await phone.getByRole('button', { name: t('mobile.more') }).click();
  await focus.click();
  await expect(focus).toHaveAttribute('aria-pressed', 'true');
  await expect(focus).toBeVisible();
  await typeAtBottom(phone);
  await expect.poll(() => caretVisible(phone)).toBe(true);
  await expect(focus).toBeInViewport();
  await focus.click();
  await expect(focus).toBeHidden();
  await expect(phone.getByRole('button', { name: t('mobile.more') })).toBeFocused();
});
