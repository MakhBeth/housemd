import { expect, test } from './support/app.ts';

test.beforeEach(async ({ app }) => {
  await app.openFolder({ 'a.md': 'Primo paragrafo.\n\nSecondo paragrafo.\n\nTerzo paragrafo.', 'long.md': Array.from({ length: 120 }, (_, i) => `Riga numero ${i + 1}`).join('\n') });
  await app.openFile('a.md');
});

test('the focus button toggles aria-pressed, greys the other paragraphs and is remembered after a reload', async ({ app, page }) => {
  const focus = page.getByRole('button', { name: app.t('toolbar.focus') });
  await expect(focus).toHaveAttribute('aria-pressed', 'false');
  await focus.click();
  await expect(focus).toHaveAttribute('aria-pressed', 'true');
  await expect(focus).toBeEnabled();

  const content = page.getByRole('textbox', { name: app.t('editor.content') });
  await content.click();
  await page.keyboard.press('Control+Home');
  const color = (text: string) => content.getByText(text).evaluate((node) => getComputedStyle(node).color);
  const lit = await color('Primo paragrafo.');
  const muted = await color('Secondo paragrafo.');
  expect(muted).not.toBe(lit);
  // Il cursore si sposta: il grigio lo segue.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  expect(await color('Secondo paragrafo.')).toBe(lit);
  expect(await color('Primo paragrafo.')).toBe(muted);

  await page.reload();
  await expect(page.getByRole('button', { name: app.t('toolbar.focus') })).toHaveAttribute('aria-pressed', 'true');
});

test('Ctrl+Shift+F and the settings checkbox drive the same preference', async ({ app, page }) => {
  await page.getByRole('button', { name: app.t('toolbar.settings') }).click();
  const settings = page.getByRole('region', { name: app.t('settings.title') });
  const box = settings.getByRole('checkbox', { name: app.t('settings.focus') });
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(settings.getByRole('radio', { name: app.t('settings.focus.paragraph') })).toBeChecked();
  await settings.getByRole('radio', { name: app.t('settings.focus.sentence') }).check();
  await settings.getByRole('button', { name: app.t('settings.close') }).click();
  const focus = page.getByRole('button', { name: app.t('toolbar.focus') });
  await expect(focus).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('textbox', { name: app.t('editor.content') }).click();
  await page.keyboard.press('Control+Shift+F');
  await expect(focus).toHaveAttribute('aria-pressed', 'false');
});

test('focus fills the whole viewport: no pane separators, no reserved sidebar or preview space, exit by button and keyboard', async ({ app, page }) => {
  const exit = () => page.getByRole('button', { name: app.t('toolbar.focus') });
  const content = page.getByRole('textbox', { name: app.t('editor.content') });
  await page.getByRole('button', { name: app.t('mode.split') }).click();
  const before = await page.evaluate(() => ({ sidebar: document.querySelector('aside')!.getBoundingClientRect().width, preview: !!document.querySelector('hmd-preview') }));
  expect(before.sidebar).toBeGreaterThan(0);
  expect(before.preview).toBe(true);

  await exit().click();
  await expect(exit()).toHaveAttribute('aria-pressed', 'true');
  await expect(content).toBeFocused();
  const geometry = () =>
    page.evaluate(() => {
      const editor = document.querySelector('hmd-editor')!.querySelector('.cm-editor')!.getBoundingClientRect();
      const scroller = document.querySelector('.cm-scroller')!;
      return {
        left: editor.left,
        top: editor.top,
        width: editor.width,
        height: editor.height,
        vw: innerWidth,
        vh: innerHeight,
        bar: document.querySelector('hmd-document-toolbar')?.getBoundingClientRect().height ?? 0,
        overflowX: scroller.scrollWidth > scroller.clientWidth,
        separators: document.querySelectorAll('[role="separator"]').length,
        aside: document.querySelectorAll('aside, hmd-preview, hmd-file-tree, hmd-history-panel').length,
        toolbar: !!document.querySelector('.toolbar'),
        pageOverflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
  for (const size of [{ width: 1280, height: 800 }, { width: 1024, height: 640 }]) {
    await page.setViewportSize(size);
    const g = await geometry();
    expect(g.left).toBeLessThanOrEqual(1);
    expect(g.top).toBeLessThanOrEqual(1);
    expect(Math.abs(g.width - g.vw)).toBeLessThanOrEqual(1);
    // La barra di documento sta sotto l'editor: editor e barra insieme riempiono l'altezza.
    expect(Math.abs(g.height + g.bar - g.vh)).toBeLessThanOrEqual(1);
    expect(g.separators).toBe(0);
    expect(g.aside).toBe(0);
    expect(g.overflowX).toBe(false);
    expect(g.pageOverflow).toBeLessThanOrEqual(0);
  }

  // Riga lunga: va a capo, senza scorrimento orizzontale tagliato.
  await content.click();
  await page.keyboard.insertText('parola '.repeat(80));
  expect((await geometry()).overflowX).toBe(false);

  // Uscita da tastiera: il pulsante è raggiungibile e porta al layout di prima.
  await exit().focus();
  await page.keyboard.press('Enter');
  await expect(exit()).toHaveAttribute('aria-pressed', 'false');
  await expect(exit()).toBeFocused();
  const after = await page.evaluate(() => ({ sidebar: document.querySelector('aside')!.getBoundingClientRect().width, separators: document.querySelectorAll('[role="separator"]').length }));
  expect(after.sidebar).toBe(before.sidebar);
  expect(after.separators).toBe(1);

  await content.click();
  await page.keyboard.press('Control+Shift+F');
  expect((await geometry()).separators).toBe(0);
  await page.keyboard.press('Control+Shift+F');
  await expect(exit()).toHaveAttribute('aria-pressed', 'false');
});

test('turning it on in the preview view explains where it shows, and the button stays enabled', async ({ app, page }) => {
  await page.getByRole('button', { name: app.t('mode.preview') }).click();
  const focus = page.getByRole('button', { name: app.t('toolbar.focus') });
  await focus.click();
  await expect(focus).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status').filter({ hasText: app.t('toolbar.focus.elsewhere') })).toBeVisible();
  await page.getByRole('button', { name: app.t('mode.split') }).click();
  await expect(page.getByText(app.t('toolbar.focus.elsewhere'))).toHaveCount(0);
});

test('the hidden status region does not make the page scroll', async ({ page }) => {
  const extra = await page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight);
  expect(extra).toBe(0);
  await page.mouse.move(640, 20);
  await page.mouse.wheel(0, 200);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('focus mode always centers the cursor line, even with the typewriter setting off', async ({ app, page }) => {
  await app.openFile('long.md');
  const name = app.t('editor.content');
  const content = page.getByRole('textbox', { name });
  const offset = () =>
    content.evaluate((c) => {
      const scroller = c.closest('.cm-scroller')!.getBoundingClientRect();
      const caret = getSelection()!.getRangeAt(0).cloneRange().getBoundingClientRect();
      return { delta: caret.top + caret.height / 2 - (scroller.top + scroller.height / 2), line: caret.height };
    });
  await expect(page.getByRole('button', { name: app.t('toolbar.focus') })).toHaveAttribute('aria-pressed', 'false');
  await content.click();
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown');
  let { delta, line } = await offset();
  expect(Math.abs(delta)).toBeGreaterThan(line);

  await page.getByRole('button', { name: app.t('toolbar.focus') }).click();
  await content.click();
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown');
  ({ delta, line } = await offset());
  expect(Math.abs(delta)).toBeLessThanOrEqual(line / 2 + 1);
});

test('in focus mode the active line has no tint under the dimmed text', async ({ app, page }) => {
  await page.getByRole('button', { name: app.t('toolbar.focus') }).click();
  const content = page.getByRole('textbox', { name: app.t('editor.content') });
  await content.click();
  const bg = await content.evaluate((c) => {
    const line = c.querySelector('.cm-activeLine');
    return line ? getComputedStyle(line).backgroundColor : 'rgba(0, 0, 0, 0)';
  });
  expect(bg).toBe('rgba(0, 0, 0, 0)');
});

test('the shortcut from the sidebar or the exit button never leaves the focus on the body; Esc on the exit button leaves focus mode', async ({ app, page }) => {
  const toggle = page.getByRole('button', { name: app.t('toolbar.focus') });
  const content = page.getByRole('textbox', { name: app.t('editor.content') });
  await toggle.focus();
  await page.keyboard.press('Control+Shift+F');
  await expect(content).toBeFocused();
  await toggle.focus();
  await page.keyboard.press('Control+Shift+F');
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await app.tree().locator('[tabindex="0"]').first().focus();
  await page.keyboard.press('Control+Shift+F');
  await expect(content).toBeFocused();
  await toggle.focus();
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(toggle).toBeFocused();
});

test('the exit button never covers the text, also while scrolling a long wrapped line', async ({ app, page }) => {
  await app.openFile('long.md');
  const content = page.getByRole('textbox', { name: app.t('editor.content') });
  await content.click();
  await page.keyboard.insertText('parola '.repeat(1000));
  await page.getByRole('button', { name: app.t('toolbar.focus') }).click();
  const covered = () =>
    page.evaluate(() => {
      const button = document.querySelector('.focusExit')!.getBoundingClientRect();
      let hits = 0;
      for (const line of document.querySelectorAll('.cm-line')) {
        const range = document.createRange();
        range.selectNodeContents(line);
        for (const r of range.getClientRects()) {
          if (r.width > 0 && r.left < button.right && r.right > button.left && r.top < button.bottom && r.bottom > button.top) hits++;
        }
      }
      return hits;
    });
  for (const top of [0, 37, 120, 400, 900]) {
    await page.evaluate((y) => void (document.querySelector('.cm-scroller')!.scrollTop = y), top);
    expect(await covered()).toBe(0);
  }
});
