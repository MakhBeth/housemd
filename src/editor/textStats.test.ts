import test from 'node:test';
import assert from 'node:assert/strict';

import { charsUpTo, countGraphemes, countWords, createTextStats } from './textStats';

const family = '👨‍👩‍👧';
const flag = '🇮🇹';
const thumb = '👍🏽';

test('graphemes: ascii, empty, composed and decomposed accents', () => {
  assert.equal(countGraphemes(''), 0);
  assert.equal(countGraphemes('ciao'), 4);
  assert.equal(countGraphemes('é'), 1);
  assert.equal(countGraphemes('é'), 1);
});

test('graphemes: ZWJ emoji, flags, skin tone', () => {
  assert.equal(countGraphemes(family), 1);
  assert.equal(countGraphemes(flag + flag), 2);
  assert.equal(countGraphemes(thumb), 1);
  assert.equal(countGraphemes(`a${family}b`), 3);
});

test('words: latin, cjk, thai, markdown source', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords("l'albero è alto", 'it'), 3);
  assert.equal(countWords('今日は天気です', 'ja') > 1, true);
  assert.equal(countWords('สวัสดีครับ', 'th') >= 1, true);
  assert.equal(countWords('# titolo\n\n[link](https://x.it) e `code`', 'it') >= 4, true);
  assert.equal(countWords('```ts\nconst a = 1;\n```', 'en') >= 3, true);
});

test('charsUpTo: start, end, inside a cluster, surrogate', () => {
  const text = `a${family}b`;
  assert.equal(charsUpTo(text, 0), 0);
  assert.equal(charsUpTo(text, text.length), countGraphemes(text));
  assert.equal(charsUpTo(text, 1 + 3), 2); // dentro la famiglia: il cluster conta 1
  assert.equal(charsUpTo(text, 2), 2); // in mezzo a un surrogato
  assert.equal(charsUpTo(text, 99), 3);
  assert.equal(charsUpTo(text, -5), 0);
});

test('charsUpTo: cut inside a surrogate pair never exceeds the total', () => {
  for (const cluster of [flag, thumb, family]) {
    for (let i = 0; i <= cluster.length; i++) assert.equal(charsUpTo(cluster, i) <= countGraphemes(cluster), true, `${cluster} @${i}`);
  }
  assert.equal(charsUpTo(flag, 3), 1);
  assert.equal(charsUpTo(thumb, 3), 1);
});

test('charsUpTo: head before or after anchor gives the same prefix rule', () => {
  const text = 'uno due tre';
  const [anchor, head] = [8, 3];
  assert.equal(charsUpTo(text, head), 3);
  assert.equal(charsUpTo(text, anchor), 8);
});

test('createTextStats memoizes per document version', () => {
  const s = createTextStats('it');
  const a = s.stats('uno due');
  assert.equal(s.stats('uno due'), a);
  assert.deepEqual(a, { chars: 7, words: 2 });
  assert.notEqual(s.stats('uno due tre'), a);
  assert.equal(s.charsUpTo('uno due', 3), 3);
});

test('fallback without Intl.Segmenter', async () => {
  const original = (Intl as any).Segmenter;
  // moduli freschi: i segmenter in cache non devono influire
  delete (Intl as any).Segmenter;
  try {
    const m = (await import('./textStats' + '?fallback')) as typeof import('./textStats');
    assert.equal(m.countGraphemes(''), 0);
    assert.equal(m.countGraphemes('éa'), 2);
    assert.equal(m.countGraphemes(family), 1);
    assert.equal(m.countGraphemes(flag + flag), 2);
    assert.equal(m.countGraphemes(thumb), 1);
    assert.equal(m.countWords("l'albero è alto 3.14"), 4);
    assert.equal(m.charsUpTo(`a${family}b`, 4), 2);
    assert.equal(m.charsUpTo(flag, 3), 1);
    assert.equal(m.charsUpTo(thumb, 3), 1);
  } finally {
    (Intl as any).Segmenter = original;
  }
});
