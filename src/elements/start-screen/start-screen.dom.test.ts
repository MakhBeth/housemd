import '../../testing/domEnv';

import test from 'node:test';
import assert from 'node:assert/strict';

import '../define';
import { translate } from '../../i18n/i18n';
import { EN_MESSAGES } from '../../i18n/messages';
import { createI18nStore } from '../../state/i18nStore';
import { LOGO, LOGO_INVERTED, WORDMARK } from '../../ui/logo';

const t = (key: string, params?: Record<string, string | number>) => translate(EN_MESSAGES, key, params);

function mount(props: Partial<HTMLElementTagNameMap['hmd-start-screen']> = {}) {
  const i18n = createI18nStore({ locale: 'en', messages: EN_MESSAGES, load: async (locale) => ({ locale, messages: { ...EN_MESSAGES, 'start.openFolder': 'APRI' } }), persist() {} });
  const el = document.createElement('hmd-start-screen');
  Object.assign(el, { mode: 'start', ...props });
  el.i18n = i18n;
  document.body.append(el);
  return { el, i18n, buttons: () => [...el.querySelectorAll('button')] };
}

test('the same tree as StartScreen.tsx: main, panel, hidden title, three logos, tagline', () => {
  const { el } = mount();
  const main = el.querySelector('main')!;
  assert.equal(main.className, 'start');
  const panel = main.firstElementChild!;
  assert.equal(panel.className, 'panel');
  const [h1, dark, light, word, tagline] = panel.children;
  assert.equal(h1.localName, 'h1');
  assert.equal(h1.className, 'visually-hidden');
  assert.equal(h1.textContent, EN_MESSAGES['app.name']);
  assert.deepEqual([dark, light, word].map((p) => [p.localName, p.className, p.getAttribute('aria-hidden'), p.textContent]), [
    ['pre', 'logo logo-dark', 'true', LOGO],
    ['pre', 'logo logo-light', 'true', LOGO_INVERTED],
    ['pre', 'logo wordmark', 'true', WORDMARK],
  ]);
  assert.equal(tagline.textContent, EN_MESSAGES['start.tagline']);
  el.remove();
});

test('start: open folder (primary, hmd-start-pick) then open a file (secondary, hmd-start-pick-file); no message without an error', () => {
  const { el, buttons } = mount();
  const events: string[] = [];
  el.addEventListener('hmd-start-pick', () => events.push('pick'));
  el.addEventListener('hmd-start-pick-file', () => events.push('file'));
  assert.deepEqual(buttons().map((b) => [b.className, b.textContent]), [
    ['primary', EN_MESSAGES['start.openFolder']],
    ['secondary', EN_MESSAGES['start.openFile']],
  ]);
  assert.equal(el.querySelector('.message'), null);
  buttons()[0].click();
  buttons()[1].click();
  assert.deepEqual(events, ['pick', 'file']);
  el.remove();
});

test('start with an error: the message sits between the tagline and the button', () => {
  const { el } = mount({ error: 'boom' });
  const message = el.querySelector('.message')!;
  assert.equal(message.textContent, t('start.openError', { detail: 'boom' }));
  assert.equal(message.previousElementSibling!.className, 'tagline');
  assert.equal(message.nextElementSibling!.localName, 'button');
  el.error = undefined;
  assert.equal(el.querySelector('.message'), null);
  el.remove();
});

test('resume: resume (primary) then open another folder and open a file (secondary), each with its event', () => {
  const { el, buttons } = mount({ mode: 'resume', folderName: 'notes' });
  const events: string[] = [];
  el.addEventListener('hmd-start-resume', () => events.push('resume'));
  el.addEventListener('hmd-start-pick', () => events.push('pick'));
  assert.deepEqual(buttons().map((b) => [b.className, b.textContent]), [
    ['primary', t('start.resume', { folder: 'notes' })],
    ['secondary', EN_MESSAGES['start.openOther']],
    ['secondary', EN_MESSAGES['start.openFile']],
  ]);
  buttons()[0].click();
  buttons()[1].click();
  assert.deepEqual(events, ['resume', 'pick']);
  el.remove();
});

test('unsupported: the reason and only open a file, as the primary button', () => {
  const { el, buttons } = mount({ mode: 'unsupported', reason: 'firefox' });
  let files = 0;
  el.addEventListener('hmd-start-pick-file', () => files++);
  assert.equal(el.querySelector('.message')!.textContent, EN_MESSAGES['unsupported.firefox']);
  assert.deepEqual(buttons().map((b) => [b.className, b.textContent]), [['primary', EN_MESSAGES['start.openFile']]]);
  buttons()[0].click();
  assert.equal(files, 1);
  el.remove();
});

test('busy never disables the buttons, which are not recreated: data-busy on the screen, no note until a button is activated', () => {
  const { el, buttons } = mount({ mode: 'resume', folderName: 'notes' });
  const before = buttons();
  el.busy = true;
  assert.deepEqual(buttons(), before);
  assert.ok(before.every((b) => !b.disabled && !b.hasAttribute('aria-disabled')));
  assert.equal(el.querySelector('main')!.hasAttribute('data-busy'), true);
  assert.equal(el.querySelector('.note'), null);
  el.busy = false;
  assert.equal(el.querySelector('main')!.hasAttribute('data-busy'), false);
  el.remove();
});

test('a button activated while busy emits nothing, keeps the focus and says why in a status, the last child of the panel; the note goes away at the end', async () => {
  const { el, buttons } = mount({ mode: 'resume', folderName: 'notes' });
  const events: string[] = [];
  for (const name of ['hmd-start-pick', 'hmd-start-resume']) el.addEventListener(name, () => events.push(name));
  const [resume, other] = buttons();
  resume.focus();
  resume.click();
  assert.deepEqual(events, ['hmd-start-resume']);
  el.busy = true;
  resume.click();
  other.click();
  assert.deepEqual(events, ['hmd-start-resume']);
  const note = () => el.querySelector<HTMLElement>('.panel > p.note[role="status"]');
  assert.equal(note(), el.querySelector('.panel')!.lastElementChild);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(note()!.textContent, EN_MESSAGES['folder.opening']);
  assert.equal(document.activeElement, resume);
  el.busy = false;
  assert.equal(note(), null);
  assert.equal(document.activeElement, resume);
  el.remove();
});

test('a language change relabels in place; detached, it no longer does', async () => {
  const { el, i18n, buttons } = mount();
  const button = buttons()[0];
  await i18n.setLocale('it');
  assert.equal(buttons()[0], button);
  assert.equal(button.textContent, 'APRI');
  const other = mount();
  other.el.remove();
  await other.i18n.setLocale('it');
  assert.equal(other.buttons()[0].textContent, EN_MESSAGES['start.openFolder']);
  el.remove();
});

function fakePhone(matches: boolean): void {
  (window as unknown as { matchMedia: (query: string) => MediaQueryList }).matchMedia = (media) =>
    ({ matches, media, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
}

test('phone: «New note» (primary) then «Open a file», no folder button, each with its event', () => {
  fakePhone(true);
  try {
    const { el, buttons } = mount();
    const events: string[] = [];
    el.addEventListener('hmd-start-new-note', () => events.push('new'));
    el.addEventListener('hmd-start-pick-file', () => events.push('file'));
    assert.deepEqual(buttons().map((b) => [b.className, b.textContent]), [
      ['primary', EN_MESSAGES['mobile.newNote']],
      ['secondary', EN_MESSAGES['start.openFile']],
    ]);
    buttons().forEach((b) => b.click());
    assert.deepEqual(events, ['new', 'file']);
    el.remove();
  } finally {
    fakePhone(false);
  }
});

test('phone: «Recent» lists at most 5 copies below the actions, each with «Resume <name>»; none, no heading', () => {
  fakePhone(true);
  try {
    const { el } = mount();
    assert.equal(el.querySelector('.recents'), null);
    const picked: string[] = [];
    el.addEventListener('hmd-start-recover', (event) => picked.push((event as CustomEvent<string>).detail));
    el.recents = Array.from({ length: 7 }, (_, i) => ({ key: `s${i}/n${i}.md`, name: `n${i}.md` }));
    const section = el.querySelector('.recents')!;
    assert.equal(section.querySelector('h2')!.textContent, EN_MESSAGES['mobile.recent']);
    const items = [...section.querySelectorAll('button')];
    assert.equal(items.length, 5);
    assert.equal(items[0].textContent, t('mobile.resumeNote', { file: 'n0.md' }));
    assert.ok(el.querySelector('button.secondary')!.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING);
    items[1].click();
    assert.deepEqual(picked, ['s1/n1.md']);
    el.recents = [];
    assert.equal(el.querySelector('.recents'), null);
    el.remove();
  } finally {
    fakePhone(false);
  }
});

test('desktop: no «Recent» list and no «New note»', () => {
  const { el, buttons } = mount();
  el.recents = [{ key: 's/n.md', name: 'n.md' }];
  assert.equal(el.querySelector('.recents'), null);
  assert.ok(!buttons().some((b) => b.textContent === EN_MESSAGES['mobile.newNote']));
  el.remove();
});

test('phone: «Recent» buttons keep the focus across renders (busy, note, same copies), and same-name copies are numbered', () => {
  fakePhone(true);
  try {
    const { el } = mount();
    el.recents = [{ key: 'a/Untitled.md', name: 'Untitled.md' }, { key: 'b/Untitled.md', name: 'Untitled.md' }, { key: 'c/x.md', name: 'x.md' }];
    const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('.recents button')];
    assert.deepEqual(buttons().map((b) => b.textContent), [t('mobile.resumeNote', { file: 'Untitled.md (1)' }), t('mobile.resumeNote', { file: 'Untitled.md (2)' }), t('mobile.resumeNote', { file: 'x.md' })]);
    const second = buttons()[1];
    second.focus();
    el.busy = true;
    second.click();
    el.recents = [...el.recents];
    assert.equal(document.activeElement, second);
    assert.equal(buttons()[1], second);
    el.remove();
  } finally {
    fakePhone(false);
  }
});
