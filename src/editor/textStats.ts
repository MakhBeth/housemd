/**
 * Conteggio di caratteri (grafemi) e parole, senza UI.
 *
 * Strategia contro le scansioni ripetute: `createTextStats` tiene in memoria l'ultimo
 * testo (confronto per identità/valore della stringa, quindi una versione del documento).
 * Totale e parole si calcolano una volta per versione; a ogni movimento del cursore si
 * segmenta solo il prefisso fino alla testa della selezione (`charsUpTo`).
 * Per documenti molto grandi (centinaia di migliaia di caratteri) l'elemento che userà il
 * modulo dovrebbe rimandare `stats(text)` a un momento di idle (`requestIdleCallback`) o con
 * debounce di ~250 ms dopo la modifica, e lasciare il cursore sul solo prefisso.
 *
 * Fallback senza `Intl.Segmenter` (deterministico, approssimato):
 * - grafema = code point base + marcatori combinanti (\p{M}), selettori di variazione,
 *   modificatori di tono (U+1F3FB–1F3FF), tag emoji; un ZWJ (U+200D) aggancia anche
 *   il code point successivo; due indicatori regionali consecutivi formano una bandiera.
 * - parola = sequenza di lettere/numeri (\p{L}\p{N}\p{M}) con apostrofi e punti interni
 *   (es. "l'albero", "3.14"); il CJK senza spazi conta come una parola per sequenza.
 */

type SegmenterCtor = new (locale?: string | string[], options?: { granularity: 'grapheme' | 'word' }) => {
  segment(input: string): Iterable<{ segment: string; index: number; isWordLike?: boolean }>;
};

const segmenterCtor = (): SegmenterCtor | undefined => (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;

const graphemeSegmenters = new Map<string, InstanceType<SegmenterCtor>>();
const wordSegmenters = new Map<string, InstanceType<SegmenterCtor>>();

function segmenter(cache: Map<string, InstanceType<SegmenterCtor>>, granularity: 'grapheme' | 'word', locale: string) {
  const Ctor = segmenterCtor();
  if (!Ctor) return null;
  let s = cache.get(locale);
  if (!s) {
    s = new Ctor(locale, { granularity });
    cache.set(locale, s);
  }
  return s;
}

const isRegional = (cp: number) => cp >= 0x1f1e6 && cp <= 0x1f1ff;
const isExtender = (ch: string, cp: number) =>
  /^\p{M}$/u.test(ch) || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0x1f3fb && cp <= 0x1f3ff) || (cp >= 0xe0020 && cp <= 0xe007f);

function fallbackGraphemes(text: string): number {
  const chars = Array.from(text);
  let count = 0;
  for (let i = 0; i < chars.length; i++) {
    count++;
    let cp = chars[i].codePointAt(0)!;
    if (isRegional(cp) && i + 1 < chars.length && isRegional(chars[i + 1].codePointAt(0)!)) i++;
    for (;;) {
      const next = chars[i + 1];
      if (next === undefined) break;
      cp = next.codePointAt(0)!;
      if (cp === 0x200d) {
        i++;
        if (i + 1 < chars.length) i++; // il ZWJ aggancia il code point seguente
      } else if (isExtender(next, cp)) i++;
      else break;
    }
  }
  return count;
}

function fallbackWords(text: string): number {
  return text.match(/[\p{L}\p{N}\p{M}]+(?:['’.][\p{L}\p{N}\p{M}]+)*/gu)?.length ?? 0;
}

/** Numero di grafemi (caratteri percepiti) di `text`. */
export function countGraphemes(text: string, locale = 'en'): number {
  if (!text) return 0;
  const seg = segmenter(graphemeSegmenters, 'grapheme', locale);
  if (!seg) return fallbackGraphemes(text);
  let n = 0;
  for (const _ of seg.segment(text)) n++;
  return n;
}

/** Numero di parole di `text` secondo `locale`. */
export function countWords(text: string, locale = 'en'): number {
  if (!text) return 0;
  const seg = segmenter(wordSegmenters, 'word', locale);
  if (!seg) return fallbackWords(text);
  let n = 0;
  for (const s of seg.segment(text)) if (s.isWordLike) n++;
  return n;
}

/**
 * Grafemi prima di `head` (offset UTF-16 della testa della selezione, come in CodeMirror).
 * Se `head` cade dentro un cluster, il cluster parziale conta come un grafema intero,
 * coerente col totale (a fine testo il risultato è `countGraphemes(text)`).
 */
export function charsUpTo(text: string, head: number, locale = 'en'): number {
  let end = Math.max(0, Math.min(head, text.length));
  // un taglio in mezzo a una coppia surrogata lascerebbe un surrogato isolato (contato a parte): si include il code point intero
  if (end > 0 && end < text.length && /[\ud800-\udbff]/.test(text[end - 1]) && /[\udc00-\udfff]/.test(text[end])) end++;
  return countGraphemes(text.slice(0, end), locale);
}

export interface TextStats {
  chars: number;
  words: number;
}

/** Statistiche con memo sull'ultima versione del testo, per locale fissato. */
export function createTextStats(locale = 'en') {
  let lastText: string | null = null;
  let last: TextStats = { chars: 0, words: 0 };
  return {
    /** Totale e parole; ricalcolati solo se `text` è cambiato. */
    stats(text: string): TextStats {
      if (text !== lastText) {
        last = { chars: countGraphemes(text, locale), words: countWords(text, locale) };
        lastText = text;
      }
      return last;
    },
    /** Grafemi fino alla testa: solo il prefisso viene segmentato. */
    charsUpTo: (text: string, head: number) => charsUpTo(text, head, locale),
  };
}
