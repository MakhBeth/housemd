import test from 'node:test';
import assert from 'node:assert/strict';

import { noteName } from './noteName';

const NOW = new Date(2026, 10, 14, 15, 30);

test('a heading becomes the file name', () => {
  assert.equal(noteName('# Titolo\n\ncorpo', NOW), 'Titolo.md');
  assert.equal(noteName('## Spesa  di   oggi', NOW), 'Spesa di oggi.md');
});

test('the first non-empty line is used, even without a heading', () => {
  assert.equal(noteName('\n\nCiao mondo\naltro', NOW), 'Ciao mondo.md');
});

test('characters not allowed in file names are removed', () => {
  assert.equal(noteName('# a/b\\c:d*e?f"g<h>i|j', NOW), 'abcdefghij.md');
});

test('the name is cut at 60 characters', () => {
  const name = noteName(`# ${'x'.repeat(100)}`, NOW);
  assert.equal(name, `${'x'.repeat(60)}.md`);
});

test('an empty note gets a timestamp name in local time', () => {
  assert.equal(noteName('', NOW), 'nota-2026-11-14-1530.md');
  assert.equal(noteName('  \n # /// \n', NOW), 'nota-2026-11-14-1530.md');
});
