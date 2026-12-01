import { test as base, expect, type Page } from '@playwright/test';

import { translate } from '../../src/i18n/i18n.ts';
import { stubNoFsa } from '../support/app.ts';
import { messagesFor } from '../support/i18n.ts';

const t = (key: string): string => translate(messagesFor('en'), key);

// Prova il ramo senza File System Access (stubNoFsa): «Apri un file» passa dal selettore di file.
const test = base.extend<{ phone: Page }>({
  phone: async ({ page }, use) => {
    await stubNoFsa(page);
    await page.addInitScript(() => localStorage.setItem('housemd:locale', JSON.stringify('en')));
    await use(page);
  },
});

const SECTIONS = 40;

function sample(): string {
  const wide = `| ${Array.from({ length: 6 }, (_, i) => `Column number ${i + 1} with a long header`).join(' | ')} |`;
  const rule = `| ${Array.from({ length: 6 }, () => '---').join(' | ')} |`;
  const row = `| ${Array.from({ length: 6 }, (_, i) => `cell-${i + 1}-with-some-long-content`).join(' | ')} |`;
  const sections = Array.from(
    { length: SECTIONS },
    (_, i) => `## Section ${i + 1}\n\nParagraph of section ${i + 1}, long enough to take a couple of lines on a phone screen, and then some.\n`,
  );
  return [
    '# Reading sample',
    '',
    wide,
    rule,
    row,
    '',
    '```',
    'const veryLongLine = "x".repeat(200); // a code line that is much wider than a phone screen......',
    '```',
    '',
    ...sections,
  ].join('\n');
}

async function openFile(page: Page): Promise<void> {
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: t('start.openFile') }).click();
  await (await chooser).setFiles({ name: 'sample.md', mimeType: 'text/markdown', buffer: Buffer.from(sample()) });
}

const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [320, 390]) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 700 } });

    test('LAB-428 T5: Open file shows the preview with no horizontal overflow and local scroll for table and code', async ({ phone }) => {
      await openFile(phone);
      const prose = phone.locator('hmd-preview .prose');
      await expect(prose).toBeVisible();
      expect(await overflow(phone)).toBe(0);
      const box = await prose.boundingBox();
      expect(box!.x).toBeLessThanOrEqual(1);
      expect(box!.width).toBeGreaterThanOrEqual(width - 1);
      const table = phone.locator('hmd-preview .prose table');
      const pre = phone.locator('hmd-preview .prose pre');
      for (const block of [table, pre]) {
        const [scroll, client, overflowX] = await block.evaluate((el) => [el.scrollWidth, el.clientWidth, getComputedStyle(el).overflowX] as const);
        expect(overflowX).toBe('auto');
        expect(scroll).toBeGreaterThan(client);
      }
      const style = await prose.evaluate((el) => {
        const s = getComputedStyle(el);
        return { size: s.fontSize, line: parseFloat(s.lineHeight), pad: s.paddingLeft };
      });
      expect(style.size).toBe('17px');
      expect(style.pad).toBe('16px');
      expect(style.line).toBeCloseTo(17 * 1.6, 1);
    });

    test('LAB-428 T5: the reading point survives Preview → Editor → Preview (±1 line)', async ({ phone }) => {
      await openFile(phone);
      const heading = phone.getByRole('heading', { name: 'Section 25', exact: true });
      await heading.scrollIntoViewIfNeeded();
      await heading.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await phone.waitForTimeout(300);

      await phone.getByRole('button', { name: t('mode.editor') }).click();
      const top = async (): Promise<number> =>
        phone.evaluate(() => {
          const scroller = document.querySelector('.cm-scroller')!.getBoundingClientRect();
          // Prima riga visibile che nomina una sezione (le righe vuote in mezzo non contano: ±1 riga).
          const visible = [...document.querySelectorAll('.cm-line')].filter((l) => l.getBoundingClientRect().bottom > scroller.top + 1);
          for (const line of visible) {
            const match = /ection (\d+)/.exec(line.textContent ?? '');
            if (match) return Number(match[1]);
          }
          return 0;
        });
      // ±1 riga: in WebKit può restare in cima il paragrafo della sezione prima (la riga sopra il titolo).
      await expect.poll(top).toBeGreaterThanOrEqual(24);
      expect(await top()).toBeLessThanOrEqual(25);

      await phone.getByRole('button', { name: t('mode.preview') }).click();
      // Il ripristino è asincrono (la vista nuova si dispone prima): si rilegge finché il titolo è in cima.
      await expect
        .poll(async () => {
          const box = await heading.boundingBox();
          const scrollerBox = await phone.locator('hmd-preview .scroller').boundingBox();
          return box && scrollerBox ? Math.abs(box.y - scrollerBox.y) : Infinity;
        })
        .toBeLessThan(120);
    });

    test('LAB-428 T5: pressing the active mode again does not stop tracking the reading point', async ({ phone }) => {
      await openFile(phone);
      await phone.getByRole('button', { name: t('mode.editor') }).click();
      await phone.getByRole('button', { name: t('mode.preview') }).click();
      await expect(phone.locator('hmd-preview .prose')).toBeVisible();
      await phone.waitForTimeout(300);
      await phone.getByRole('button', { name: t('mode.preview') }).click();
      const heading = phone.getByRole('heading', { name: 'Section 25', exact: true });
      await heading.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await phone.waitForTimeout(300);
      await phone.getByRole('button', { name: t('mode.editor') }).click();
      await expect.poll(() => phone.evaluate(() => document.querySelector('.cm-scroller')!.scrollTop)).toBeGreaterThan(1000);
    });
  });
}
