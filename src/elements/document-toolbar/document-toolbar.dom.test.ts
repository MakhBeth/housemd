import '../../testing/domEnv';

import test from 'node:test';
import assert from 'node:assert/strict';

import '../define';
import { EN_MESSAGES } from '../../i18n/messages';
import { createI18nStore } from '../../state/i18nStore';
import { installPopoverStub } from '../../testing/popoverStub';

installPopoverStub();
test.afterEach(() => document.body.replaceChildren());

function mount(text = 'Hello world', head = 5, tools = { counter: true }) {
  const i18n = createI18nStore({ locale: 'en', messages: EN_MESSAGES, load: async (locale) => ({ locale, messages: locale === 'de' ? { ...EN_MESSAGES, 'textStats.name': 'TESTO' } : EN_MESSAGES }), persist() {} });
  const el = document.createElement('hmd-document-toolbar');
  el.i18n = i18n;
  el.tools = tools;
  el.text = text;
  el.head = head;
  document.body.append(el);
  const trigger = () => el.querySelector<HTMLButtonElement>('button')!;
  const detail = () => el.querySelector<HTMLElement>('[popover]')!;
  const counter = () => el.querySelector<HTMLElement>('.counter')!;
  return { el, trigger, detail, counter, i18n };
}

test('a labelled group with one button: total characters, characters up to the cursor, the full values in its name', () => {
  const { el, trigger } = mount('Héllo 👨‍👩‍👧 world', 3);
  const group = el.querySelector('[role="group"]')!;
  assert.equal(group.getAttribute('aria-label'), EN_MESSAGES['documentTools.label']);
  assert.equal(trigger().textContent, 'Characters: 13Up to cursor: 3');
  assert.equal(trigger().getAttribute('aria-label'), 'Text counter. Total characters: 13, Characters up to cursor: 3');
  assert.equal(trigger().hasAttribute('title'), false);
  assert.equal(trigger().getAttribute('aria-describedby'), el.querySelector('[popover]')!.id, 'the words are always part of the description');
  assert.equal(el.querySelector('[aria-live], [role="status"]'), null, 'no live region');
});

test('hover opens the words detail, leaving closes it; the focus stays on the button', () => {
  const { trigger, detail, counter } = mount('one two three');
  assert.equal(trigger().getAttribute('aria-expanded'), 'false');
  assert.equal(detail().matches(':popover-open'), false);
  counter().dispatchEvent(new Event('pointerenter'));
  assert.equal(trigger().getAttribute('aria-expanded'), 'true');
  assert.equal(detail().textContent, 'Total words: 3');
  assert.equal(detail().matches(':popover-open'), true);
  counter().dispatchEvent(new Event('pointerleave'));
  assert.equal(detail().matches(':popover-open'), false);
});

test('focus opens the detail; Escape closes it without moving the focus and is not reopened until focus leaves', () => {
  const { trigger, detail, counter } = mount('one two');
  trigger().focus();
  assert.equal(detail().matches(':popover-open'), true);
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  trigger().dispatchEvent(escape);
  assert.equal(escape.defaultPrevented, true, 'the Esc is consumed (it does not leave Focus mode)');
  assert.equal(detail().matches(':popover-open'), false);
  assert.ok(document.activeElement === trigger(), 'focus stays');
  counter().dispatchEvent(new Event('pointerenter'));
  assert.equal(detail().matches(':popover-open'), false, 'no automatic reopening');
  trigger().blur();
  counter().dispatchEvent(new Event('pointerleave'));
  counter().dispatchEvent(new Event('pointerenter'));
  assert.equal(detail().matches(':popover-open'), true);
});

test('Escape with the detail closed is left to the app', () => {
  const { trigger } = mount();
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  trigger().dispatchEvent(escape);
  assert.equal(escape.defaultPrevented, false);
});

test('the first tap opens even when it already gave the focus; a second click closes; a click outside closes', () => {
  const { trigger, detail } = mount();
  trigger().dispatchEvent(new Event('pointerdown', { bubbles: true }));
  trigger().focus();
  trigger().click();
  assert.equal(detail().matches(':popover-open'), true, 'the tap that focused opens');
  trigger().dispatchEvent(new Event('pointerdown', { bubbles: true }));
  trigger().click();
  assert.equal(detail().matches(':popover-open'), false);
  trigger().click();
  assert.equal(detail().matches(':popover-open'), true);
  trigger().blur();
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  assert.equal(detail().matches(':popover-open'), false);
});

test('values follow text, cursor and language without recreating the focused button', async () => {
  const { el, trigger } = mount('abc', 1);
  const before = trigger();
  before.focus();
  el.text = 'abcdef ghi';
  el.head = 10;
  assert.ok(trigger() === before, 'same node');
  assert.ok(document.activeElement === before, 'focus kept');
  assert.equal(before.textContent, 'Characters: 10Up to cursor: 10');
  el.text = 'x'.repeat(1234567);
  assert.match(before.textContent!, /Characters: 1,234,567/);
});

test('an empty document counts zero; a head past the end is clamped', () => {
  const { trigger } = mount('', 0);
  assert.equal(trigger().textContent, 'Characters: 0Up to cursor: 0');
  const second = mount('ab', 99);
  assert.match(second.trigger().textContent!, /Up to cursor: 2/);
});

test('with the counter off nothing is shown', () => {
  const { el } = mount('abc', 0, { counter: false });
  assert.equal(el.querySelector<HTMLElement>('[role="group"]')!.hidden, true);
});

test('Escape closes a hover-opened detail even with the focus elsewhere', () => {
  const { detail, counter } = mount('one two');
  counter().dispatchEvent(new Event('pointerenter'));
  assert.equal(detail().matches(':popover-open'), true);
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(detail().matches(':popover-open'), false);
});

test('a language change rewrites labels and number format', async () => {
  const { el, trigger, i18n } = mount('x'.repeat(12345));
  assert.match(trigger().textContent!, /Characters: 12,345/);
  await i18n.setLocale('de');
  assert.match(trigger().textContent!, /12\.345/);
  assert.match(trigger().getAttribute('aria-label')!, /^TESTO\./);
  assert.ok(el.isConnected);
});
