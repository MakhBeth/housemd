import test from 'node:test';
import assert from 'node:assert/strict';

import { installMemoryStorage } from '../testing/memoryStorage';
import { migratePrefs, readLastFile, readPref, writeLastFile, writePref } from '../lib/prefs';

const items = installMemoryStorage();

test('missing preferences give the defaults', () => {
  items.clear();
  assert.equal(readPref('mode'), 'split');
  assert.equal(readPref('sidebarOpen'), true);
  assert.equal(readPref('sidebarWidth'), 280);
  assert.equal(readPref('aiSidebarWidth'), 380);
  assert.equal(readPref('aiProfile'), '');
  assert.equal(readLastFile('ws'), null);
});

test('valid saved values are read back', () => {
  items.clear();
  writePref('mode', 'ai');
  writePref('sidebarOpen', false);
  writePref('sidebarWidth', 333);
  writePref('aiProfile', 'p1');
  writeLastFile('ws', 'docs/a.md');
  assert.equal(readPref('mode'), 'ai');
  assert.equal(readPref('sidebarOpen'), false);
  assert.equal(readPref('sidebarWidth'), 333);
  assert.equal(readPref('aiProfile'), 'p1');
  assert.equal(readLastFile('ws'), 'docs/a.md');
});

test('corrupt or hand-edited values fall back to the defaults', () => {
  items.clear();
  items.set('housemd:mode', '42');
  items.set('housemd:sidebarOpen', '"yes"');
  items.set('housemd:sidebarWidth', '"abc"');
  items.set('housemd:aiSidebarWidth', '{broken');
  items.set('housemd:aiProfile', 'null');
  items.set('housemd:lastFile:ws', '[1]');
  assert.equal(readPref('mode'), 'split');
  assert.equal(readPref('sidebarOpen'), true);
  assert.equal(readPref('sidebarWidth'), 280);
  assert.equal(readPref('aiSidebarWidth'), 380);
  assert.equal(readPref('aiProfile'), '');
  assert.equal(readLastFile('ws'), null);
});

test('the last file is per workspace', () => {
  items.clear();
  writeLastFile('a', 'x.md');
  assert.equal(readLastFile('a'), 'x.md');
  assert.equal(readLastFile('b'), null);
});

test('focus preferences default to off and paragraph, survive a reload and reject junk', () => {
  items.clear();
  assert.equal(readPref('focusMode'), false);
  assert.equal(readPref('focusUnit'), 'paragraph');
  writePref('focusMode', true);
  writePref('focusUnit', 'sentence');
  assert.equal(readPref('focusMode'), true);
  assert.equal(readPref('focusUnit'), 'sentence');
  items.set('housemd:focusUnit', '"line"');
  items.set('housemd:focusMode', '"on"');
  assert.equal(readPref('focusUnit'), 'paragraph');
  assert.equal(readPref('focusMode'), false);
  assert.equal(readPref('typewriter'), false);
  writePref('typewriter', true);
  assert.equal(readPref('typewriter'), true);
  items.set('housemd:typewriter', '"on"');
  assert.equal(readPref('typewriter'), false);
});

test('document toolbar: default on, saved value read back, invalid falls back', () => {
  items.clear();
  assert.deepEqual(readPref('documentToolbar'), { tools: { counter: true } });
  writePref('documentToolbar', { tools: { counter: false } });
  assert.deepEqual(readPref('documentToolbar'), { tools: { counter: false } });
  writePref('documentToolbar', { tools: { counter: 'x' } });
  assert.deepEqual(readPref('documentToolbar'), { tools: { counter: true } });
});

test('migratePrefs: existing users get the counter off, new users keep the default', () => {
  items.clear();
  writePref('mode', 'editor');
  migratePrefs();
  assert.deepEqual(readPref('documentToolbar'), { tools: { counter: false } });
  // seconda esecuzione: non cambia nulla, anche se l'utente la riaccende
  writePref('documentToolbar', { tools: { counter: true } });
  migratePrefs();
  assert.deepEqual(readPref('documentToolbar'), { tools: { counter: true } });

  items.clear();
  migratePrefs();
  assert.deepEqual(readPref('documentToolbar'), { tools: { counter: true } });
  // dopo la prima preferenza salvata non diventa «esistente»
  writePref('mode', 'editor');
  migratePrefs();
  assert.deepEqual(readPref('documentToolbar'), { tools: { counter: true } });
});

test('migratePrefs: an explicit saved value is kept', () => {
  items.clear();
  writePref('documentToolbar', { tools: { counter: true } });
  migratePrefs();
  assert.deepEqual(readPref('documentToolbar'), { tools: { counter: true } });
});
