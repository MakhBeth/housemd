import test from 'node:test';
import assert from 'node:assert/strict';

import { DOCUMENT_TOOLS, enabledTools, formatCount, toolbarVisible } from './documentTools';

test('enabledTools follows the saved flags', () => {
  assert.deepEqual(enabledTools({ tools: { counter: true } }), ['counter']);
  assert.deepEqual(enabledTools({ tools: { counter: false } }), []);
  assert.deepEqual(DOCUMENT_TOOLS.map((tool) => tool.id), ['counter']);
});

test('the toolbar needs a document and an enabled tool', () => {
  assert.equal(toolbarVisible(true, { tools: { counter: true } }), true);
  assert.equal(toolbarVisible(false, { tools: { counter: true } }), false);
  assert.equal(toolbarVisible(true, { tools: { counter: false } }), false);
});

test('formatCount uses the locale separators and never abbreviates', () => {
  assert.equal(formatCount(12345, 'en'), '12,345');
  assert.equal(formatCount(12345, 'de'), '12.345');
  assert.equal(formatCount(999999999999999, 'en'), '999,999,999,999,999');
  assert.equal(formatCount(0, 'it'), '0');
});
