import { HmdElement } from '../../dom/element';
import { el, toggleAttr } from '../../dom/el';
import { uid } from '../../dom/uid';
import { enabledTools, formatCount } from '../../editor/documentTools';
import { createTextStats } from '../../editor/textStats';
import type { I18nStore } from '../../state/i18nStore';
import type { DocumentToolbarPref } from '../../state/prefs.schema';
import './document-toolbar.css';

/**
 * Barra di documento sotto l'area di scrittura, con il tool contatore. Un solo pulsante con i due conteggi di
 * caratteri; il dettaglio (parole totali) è un popover ancorato che si apre al passaggio del puntatore o al focus.
 * Nessuna live region: i valori si aggiornano sui nodi, il nome accessibile li porta quando si raggiunge il pulsante.
 */
export class HmdDocumentToolbar extends HmdElement {
  #i18n: I18nStore | null = null;
  #text = '';
  #head = 0;
  #tools: DocumentToolbarPref['tools'] = { counter: true };
  #stats = createTextStats('en');
  #statsLocale = 'en';
  /** Prefisso già contato: nessuna seconda scansione se testo, testa e lingua sono gli stessi. */
  #prefix: { text: string; head: number; locale: string; value: number } | null = null;
  #hover = false;
  #focus = false;
  #pinned = false;
  #dismissed = false;
  /** Il pulsante era già aperto al pointerdown: un tap che ha dato il focus apre, non richiude. */
  #openAtPress: boolean | null = null;
  #parts: { group: HTMLDivElement; counter: HTMLDivElement; trigger: HTMLButtonElement; total: Text; cursor: Text; detail: HTMLDivElement; words: Text } | null = null;

  get i18n(): I18nStore | null { return this.#i18n; }
  set i18n(value: I18nStore | null) {
    value ??= null;
    if (value === this.#i18n) return;
    this.#i18n = value;
    this.reconnect();
  }
  get text(): string { return this.#text; }
  set text(value: string) {
    value ??= '';
    if (value === this.#text) return;
    this.#text = value;
    this.#render();
  }
  /** Testa della selezione (offset UTF-16). */
  get head(): number { return this.#head; }
  set head(value: number) {
    value = value || 0;
    if (value === this.#head) return;
    this.#head = value;
    this.#render();
  }
  get tools(): DocumentToolbarPref['tools'] { return this.#tools; }
  set tools(value: DocumentToolbarPref['tools']) {
    value ??= { counter: true };
    if (value.counter === this.#tools.counter) return;
    this.#tools = value;
    this.#render();
  }

  protected connect(signal: AbortSignal): void {
    if (!this.#parts) this.#build();
    const { counter } = this.#parts!;
    counter.addEventListener('pointerenter', () => this.#set({ hover: true }), { signal });
    counter.addEventListener('pointerleave', () => this.#set({ hover: false, dismissed: false }), { signal });
    counter.addEventListener('focusin', () => this.#set({ focus: true }), { signal });
    counter.addEventListener('focusout', (event) => {
      if (event.relatedTarget instanceof Node && counter.contains(event.relatedTarget)) return;
      this.#set({ focus: false, pinned: false, dismissed: false });
    }, { signal });
    // Su document in cattura: l'Esc chiude il dettaglio anche con il focus nell'editor e il puntatore sul contatore (WCAG 1.4.13).
    this.ownerDocument.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.#isOpen()) return;
      // Chiude il dettaglio e basta: il focus resta e l'Esc non esce anche da Focus.
      event.preventDefault();
      event.stopPropagation();
      this.#set({ pinned: false, dismissed: true });
    }, { signal, capture: true });
    this.ownerDocument.addEventListener('pointerdown', (event) => {
      if (!counter.contains(event.target as Node)) this.#set({ pinned: false });
    }, { signal });
    // Lingua cambiata: etichette e separatori dei numeri si riscrivono (watch rende anche subito).
    if (this.#i18n) this.watch(this.#i18n, () => this.#render(), signal);
    else this.#render();
  }

  #build(): void {
    const id = uid('doc-counter');
    const detailId = `${id}-detail`;
    const total = document.createTextNode('');
    const cursor = document.createTextNode('');
    const words = document.createTextNode('');
    const trigger = el(
      'button',
      {
        class: 'trigger',
        'aria-describedby': detailId,
        type: 'button',
        'aria-expanded': 'false',
        on: {
          pointerdown: () => void (this.#openAtPress = this.#isOpen()),
          click: () => {
            const wasOpen = this.#openAtPress ?? this.#isOpen();
            this.#openAtPress = null;
            this.#set(wasOpen ? { pinned: false, dismissed: true } : { pinned: true, dismissed: false });
          },
        },
      },
      el('span', { class: 'metric' }, total),
      el('span', { class: 'metric' }, cursor),
    );
    // Il popover è manuale: apertura e chiusura le decide l'elemento (hover, focus, clic, Esc).
    const detail = el('div', { class: 'detail', id: detailId, popover: 'manual' }, words);
    const counter = el('div', { class: 'counter' }, trigger, detail);
    const group = el('div', { class: 'tools', role: 'group' }, counter);
    this.append(group);
    this.#parts = { group, counter, trigger, total, cursor, detail, words };
  }

  #isOpen(): boolean {
    return !this.#dismissed && (this.#hover || this.#focus || this.#pinned);
  }

  #set(next: { hover?: boolean; focus?: boolean; pinned?: boolean; dismissed?: boolean }): void {
    const before = this.#isOpen();
    this.#hover = next.hover ?? this.#hover;
    this.#focus = next.focus ?? this.#focus;
    this.#pinned = next.pinned ?? this.#pinned;
    this.#dismissed = next.dismissed ?? this.#dismissed;
    if (this.#isOpen() !== before) this.#render();
  }

  #render(): void {
    const parts = this.#parts;
    const i18n = this.#i18n;
    if (!parts || !i18n) return;
    const visible = enabledTools({ tools: this.#tools }).includes('counter');
    parts.group.hidden = !visible;
    if (!visible) return;
    const { locale } = i18n.getState();
    if (locale !== this.#statsLocale) {
      this.#stats = createTextStats(locale);
      this.#statsLocale = locale;
      this.#prefix = null;
    }
    const t = i18n.t;
    const { chars, words } = this.#stats.stats(this.#text);
    let prefix = this.#prefix;
    if (!prefix || prefix.text !== this.#text || prefix.head !== this.#head || prefix.locale !== locale) {
      prefix = { text: this.#text, head: this.#head, locale, value: this.#stats.charsUpTo(this.#text, this.#head) };
      this.#prefix = prefix;
    }
    const fmt = (n: number) => formatCount(n, locale);
    const value = (label: string, n: number) => t('textStats.value', { label, value: fmt(n) });
    // Etichette visibili brevi; il nome accessibile usa le forme complete con i valori.
    parts.total.data = value(t('textStats.totalCharacters'), chars);
    parts.cursor.data = value(t('textStats.cursorCharacters'), prefix.value);
    parts.words.data = value(t('textStats.totalWords'), words);
    toggleAttr(parts.group, 'aria-label', true, t('documentTools.label'));
    const name = `${t('textStats.name')}. ${value(t('textStats.totalCharactersLabel'), chars)}, ${value(t('textStats.cursorCharactersLabel'), prefix.value)}`;
    toggleAttr(parts.trigger, 'aria-label', true, name);
    const open = this.#isOpen();
    toggleAttr(parts.trigger, 'aria-expanded', true, String(open));
    toggleAttr(parts.trigger, 'aria-controls', true, parts.detail.id);
    const shown = parts.detail.matches(':popover-open');
    if (open && !shown) parts.detail.showPopover();
    else if (!open && shown) parts.detail.hidePopover();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#hover = this.#focus = this.#pinned = this.#dismissed = false;
    // Un popover staccato dal DOM si chiude da solo: qui resta solo lo stato.
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'hmd-document-toolbar': HmdDocumentToolbar;
  }
}
