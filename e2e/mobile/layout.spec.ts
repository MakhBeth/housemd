import { test as base, expect, type Page } from '@playwright/test';

import { translate } from '../../src/i18n/i18n.ts';
import { stubNoFsa } from '../support/app.ts';
import { messagesFor } from '../support/i18n.ts';

const t = (key: string): string => translate(messagesFor('en'), key);

const test = base.extend<{ phone: Page }>({
  phone: async ({ page }, use) => {
    await stubNoFsa(page);
    await page.addInitScript(() => localStorage.setItem('housemd:locale', JSON.stringify('en')));
    await use(page);
  },
});

const WIDTHS = [320, 390];

async function openNote(page: Page): Promise<void> {
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: t('start.openFile') }).click();
  await (await chooser).setFiles({ name: 'note.md', mimeType: 'text/markdown', buffer: Buffer.from('# Note\n\nbody') });
  await expect(page.getByRole('button', { name: t('mobile.files') })).toBeVisible();
  // Il documento caricato: prima c'è lo stato vuoto, con altri pulsanti.
  await expect(page.locator('.cm-content')).toBeVisible();
}

const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Pulsanti visibili sotto 44×44 (nome accessibile e misura). */
const smallButtons = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll('button')].flatMap((button): string[] => {
      const box = button.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return [];
      return box.width < 44 || box.height < 44
        ? [`${button.getAttribute('aria-label') ?? button.textContent?.trim()} ${Math.round(box.width)}x${Math.round(box.height)}`]
        : [];
    }),
  );

const smallFonts = (page: Page, selector: string): Promise<string[]> =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)].flatMap((el) => {
        const size = parseFloat(getComputedStyle(el).fontSize);
        return size < 16 ? [`${sel} ${size}px`] : [];
      }),
    selector,
  );

for (const width of WIDTHS) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 700 } });

    // RED atteso, lo fa passare il Task 3 (LAB-428): oggi overflow 33 px a 390 e 20 px a 320.
    test.fixme('LAB-428 T3: start screen has no horizontal overflow', async ({ phone }) => {
      await phone.goto('/');
      expect(await overflow(phone)).toBe(0);
    });

    // RED atteso, lo fa passare il Task 3: «Apri un file» è alto 39 px.
    test.fixme('LAB-428 T3: start screen buttons are at least 44x44', async ({ phone }) => {
      await phone.goto('/');
      expect(await smallButtons(phone)).toEqual([]);
    });

    test('LAB-428 T2: workspace has no horizontal overflow', async ({ phone }) => {
      await openNote(phone);
      expect(await overflow(phone)).toBe(0);
    });

    test('LAB-428 T2: workspace buttons are at least 44x44', async ({ phone }) => {
      await openNote(phone);
      expect(await smallButtons(phone)).toEqual([]);
    });

    test('LAB-428 T2: editor and inputs use at least 16px text', async ({ phone }) => {
      await openNote(phone);
      expect([...(await smallFonts(phone, '.cm-content')), ...(await smallFonts(phone, 'input, textarea, select'))]).toEqual([]);
    });

    test('LAB-428 T2: the file view is full screen, with 44px targets, and closes on choosing a file', async ({ phone }) => {
      await openNote(phone);
      await phone.getByRole('button', { name: t('mobile.files') }).click();
      await expect(phone.getByRole('button', { name: t('mobile.closeFiles') })).toBeFocused();
      expect(await overflow(phone)).toBe(0);
      expect(await smallButtons(phone)).toEqual([]);
      await phone.getByRole('button', { name: 'note.md', exact: true }).click();
      await expect(phone.getByRole('navigation', { name: t('tree.label') })).toBeHidden();
      await expect(phone.getByRole('button', { name: t('mobile.files') })).toBeFocused();
    });

    test('LAB-428 T2: the header keeps Download; the rest is in More', async ({ phone }) => {
      await openNote(phone);
      await expect(phone.getByRole('button', { name: t('toolbar.download') })).toBeVisible();
      await expect(phone.getByRole('button', { name: t('toolbar.settings') })).toBeHidden();
      await phone.getByRole('button', { name: t('mobile.more') }).click();
      await expect(phone.getByRole('button', { name: t('toolbar.settings') })).toBeVisible();
      expect(await overflow(phone)).toBe(0);
    });

    test('LAB-428 T2: open menus keep 44px targets (More with the theme switcher, tree actions)', async ({ phone }) => {
      await openNote(phone);
      await phone.getByRole('button', { name: t('mobile.more') }).click();
      await expect(phone.getByRole('button', { name: t('toolbar.settings') })).toBeVisible();
      expect(await smallButtons(phone)).toEqual([]);
      await phone.keyboard.press('Escape');
      await phone.getByRole('button', { name: t('mobile.files') }).click();
      await phone.getByRole('button', { name: /^Actions for/ }).click();
      expect(await smallButtons(phone)).toEqual([]);
    });

    test('LAB-428 T2: Ctrl+B toggles the file view, Esc closes it, Ctrl+\\ alternates Editor and Preview', async ({ phone }) => {
      await openNote(phone);
      const files = phone.getByRole('button', { name: t('mobile.files') });
      await files.focus();
      await phone.keyboard.press('Control+b');
      await expect(phone.getByRole('navigation', { name: t('tree.label') })).toBeVisible();
      await phone.keyboard.press('Control+b');
      await expect(phone.getByRole('navigation', { name: t('tree.label') })).toBeHidden();
      await files.click();
      await phone.keyboard.press('Escape');
      await expect(phone.getByRole('navigation', { name: t('tree.label') })).toBeHidden();
      await expect(files).toBeFocused();
      const preview = phone.getByRole('button', { name: t('mode.preview') });
      await expect(preview).toHaveAttribute('aria-pressed', 'false');
      await phone.keyboard.press('Control+\\');
      await expect(preview).toHaveAttribute('aria-pressed', 'true');
      await phone.keyboard.press('Control+\\');
      await expect(preview).toHaveAttribute('aria-pressed', 'false');
    });
  });
}
