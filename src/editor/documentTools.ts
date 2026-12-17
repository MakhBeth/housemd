import type { MessageKey } from '../i18n/messages';
import type { DocumentToolbarPref } from '../state/prefs.schema';

/**
 * Registro dei tool della barra di documento. Un tool è una voce qui (id, etichetta, descrizione in Settings), un
 * booleano in `DocumentToolbarPref.tools` e un renderer in `hmd-document-toolbar`. Niente voci per tool futuri.
 */
export const DOCUMENT_TOOLS = [{ id: 'counter', label: 'textStats.name', hint: 'settings.textStatsHint' }] as const satisfies readonly {
  id: keyof DocumentToolbarPref['tools'];
  label: MessageKey;
  hint: MessageKey;
}[];

export type DocumentToolId = (typeof DOCUMENT_TOOLS)[number]['id'];

/** Tool accesi, nell'ordine del registro. */
export function enabledTools(pref: DocumentToolbarPref): DocumentToolId[] {
  return DOCUMENT_TOOLS.filter((tool) => pref.tools[tool.id]).map((tool) => tool.id);
}

/**
 * La barra c'è solo con un documento aperto e almeno un tool acceso, e mai nel layout di Focus (che toglie anche la
 * barra principale): altrimenti nessuno spazio riservato.
 */
export function toolbarVisible(hasDoc: boolean, focusLayout: boolean, pref: DocumentToolbarPref): boolean {
  return hasDoc && !focusLayout && enabledTools(pref).length > 0;
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Intero con i separatori della lingua UI, senza abbreviazioni. */
export function formatCount(value: number, locale: string): string {
  let format = formatters.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale, { notation: 'standard', maximumFractionDigits: 0 });
    formatters.set(locale, format);
  }
  return format.format(value);
}
