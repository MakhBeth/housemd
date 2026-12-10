import { HmdElement } from '../../dom/element';
import { announce } from '../../dom/announce';
import { el, setText, toggleAttr } from '../../dom/el';
import { icon } from '../../dom/icon';
import { reconcileList } from '../../dom/list';
import { emit } from '../events';
import './banner.css';

/** Una riga già tradotta: chi la produce (workspace, app) ha i codici e i testi, qui arriva solo testo. */
export interface BannerItem {
  key: string;
  /** `status` (polite, nel contenitore sempre montato) o `alert` (riga assertiva accanto ad esso). */
  kind: 'status' | 'alert';
  text: string;
  /** Riga visibile ma non parlante: un altro canale (l'indicatore di salvataggio) annuncia già lo stesso evento. */
  quiet?: boolean;
  /** Pulsante di azione accanto al messaggio (es. «Aggiorna»). */
  actionLabel?: string;
  /** Azione in corso: un secondo clic rilegge il messaggio (WCAG 4.1.3), non avvia altro. */
  busy?: boolean;
  /** Controllo che ha avviato l'operazione (nota locale): rimanda al messaggio con `aria-describedby` finché la riga esiste. */
  describes?: HTMLElement;
  /** Etichetta di «Chiudi»; senza, il messaggio non si chiude a mano. */
  closeLabel?: string;
  /** Nome accessibile completo di «Chiudi» (es. «Chiudi avviso: …»); la prima parola è il testo visibile. */
  closeName?: string;
  /**
   * Conferma di un esito positivo non essenziale: riga compatta e neutra (testo e × nello stesso contenitore),
   * annunciata una volta in modo polite, senza focus; si chiude da sola dopo 5 s, sospesa con mouse o focus sopra.
   */
  transient?: boolean;
}

/** Dopo quanto una conferma transitoria si chiude da sola. */
export const CONFIRM_DISMISS_MS = 5000;

let seq = 0;

/**
 * Banner nel flusso (documento, workspace, app): righe nel layout, mai popover né overlay. Il contenitore
 * `role="status"` è montato vuoto alla prima connessione e non esce più dal DOM; le righe informative ne
 * diventano figlie, le righe `alert` stanno in uno spazio fratello (mai dentro la regione polite) e i pulsanti
 * in un terzo, fuori dal testo live. Ogni pulsante rimanda al proprio testo con `aria-describedby`.
 * Nessun focus automatico; un messaggio chiuso restituisce il focus al banner solo se lo aveva il suo pulsante.
 */
export class HmdBanner extends HmdElement {
  #items: readonly BannerItem[] = [];
  #live: HTMLDivElement | null = null;
  #alerts: HTMLDivElement | null = null;
  #quiet: HTMLDivElement | null = null;
  #actions: HTMLDivElement | null = null;
  #confirms: HTMLDivElement | null = null;
  #timers = new Map<string, ReturnType<typeof setTimeout> | undefined>();
  #ids = new Map<string, string>();
  /** Chiave → controllo descritto dal messaggio, con l'ID aggiunto ai riferimenti già presenti. */
  #described = new Map<string, { control: HTMLElement; id: string }>();
  /** Dove va il focus se il pulsante che lo ha sparisce chiudendo il messaggio (mai sul body). */
  focusFallback: (() => HTMLElement | null) | null = null;

  get items(): readonly BannerItem[] { return this.#items; }
  set items(value: readonly BannerItem[]) {
    this.#items = value ?? [];
    this.#render();
  }

  protected connect(): void {
    if (!this.#live) {
      this.#live = el('div', { class: 'live', role: 'status' });
      this.#alerts = el('div', { class: 'alerts' });
      this.#quiet = el('div', { class: 'quiet' });
      this.#actions = el('div', { class: 'actions' });
      this.#confirms = el('div', { class: 'confirms' });
      this.append(this.#live, this.#alerts, this.#quiet, this.#actions, this.#confirms);
      // Esc con il focus in una riga chiude quel messaggio, se si può chiudere.
      this.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        const row = (event.target as Element).closest<HTMLElement>('.row, .confirm');
        const key = row?.dataset.key;
        if (!key || !(this.#items.find((item) => item.key === key)?.closeLabel ?? this.#items.find((item) => item.key === key)?.closeName)) return;
        event.preventDefault();
        event.stopPropagation();
        this.#close(key);
      });
    }
    this.#render();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    // Un banner staccato (sidebar nascosta) non deve chiudere nulla: la conferma passa a un altro banner con il suo conto.
    for (const timer of this.#timers.values()) clearTimeout(timer);
    this.#timers.clear();
  }

  #idOf(key: string): string {
    let id = this.#ids.get(key);
    if (!id) this.#ids.set(key, (id = `hmd-banner-${++seq}`));
    return id;
  }

  #render(): void {
    if (!this.#live) return;
    const confirms = this.#items.filter((item) => item.transient);
    const items = this.#items.filter((item) => !item.transient);
    const status = items.filter((item) => item.kind === 'status' && !item.quiet);
    const alerts = items.filter((item) => item.kind === 'alert' && !item.quiet);
    const quiet = items.filter((item) => item.quiet);
    const message = (item: BannerItem) => (node: HTMLParagraphElement) => {
      node.id = this.#idOf(item.key);
      setText(node, item.text);
    };
    reconcileList(this.#live, status, (item) => item.key, () => el('p', { class: 'message' }), (node, item) => message(item)(node));
    reconcileList(this.#quiet!, quiet, (item) => item.key, () => el('p', { class: 'message' }), (node, item) => message(item)(node));
    reconcileList(this.#alerts!, alerts, (item) => item.key, () => el('p', { class: 'message', role: 'alert' }), (node, item) => message(item)(node));
    const actionable = items.filter((item) => item.actionLabel !== undefined || item.closeLabel !== undefined);
    reconcileList(
      this.#actions!,
      actionable,
      (item) => item.key,
      (item) =>
        el(
          'div',
          { class: 'row' },
          el('button', { class: 'action', on: { click: () => this.#act(item.key) } }),
          el('button', { class: 'close', on: { click: () => this.#close(item.key) } }),
          el('span', { class: 'context', 'aria-hidden': 'true' }),
        ),
      (node, item) => {
        const [action, close] = node.querySelectorAll('button');
        for (const button of [action, close]) toggleAttr(button, 'aria-describedby', true, this.#idOf(item.key));
        action.hidden = item.actionLabel === undefined;
        close.hidden = item.closeLabel === undefined;
        setText(action, item.actionLabel ?? '');
        setText(close, item.closeLabel ?? '');
        toggleAttr(close, 'aria-label', item.closeName !== undefined, item.closeName ?? '');
        node.dataset.key = item.key;
        toggleAttr(action, 'data-busy', !!item.busy);
        // Con più messaggi il pulsante dice a vista a quale appartiene (il nome accessibile non cambia: aria-describedby).
        const context = node.querySelector('.context')!;
        setText(context, actionable.length > 1 ? (item.text.length > 48 ? `${item.text.slice(0, 48)}…` : item.text) : '');
      },
    );
    this.#renderConfirms(confirms);
    for (const [key, entry] of [...this.#described]) {
      const item = items.find((candidate) => candidate.key === key);
      if (item?.describes === entry.control) continue;
      unreference(entry.control, entry.id);
      this.#described.delete(key);
    }
    for (const item of items) {
      if (!item.describes || this.#described.has(item.key)) continue;
      const id = this.#idOf(item.key);
      reference(item.describes, id);
      this.#described.set(item.key, { control: item.describes, id });
    }
    for (const key of [...this.#ids.keys()]) if (!items.some((item) => item.key === key) && !confirms.some((item) => item.key === key)) this.#ids.delete(key);
  }

  /** Righe di conferma: il testo è la regione `status` della riga, che entra nel DOM già piena, quindi si annuncia con `announce`. */
  #renderConfirms(confirms: readonly BannerItem[]): void {
    reconcileList(
      this.#confirms!,
      confirms,
      (item) => item.key,
      (item) => {
        const row = el(
          'div',
          { class: 'confirm', on: { pointerenter: () => this.#hold(item.key), pointerleave: () => this.#arm(item.key), focusin: () => this.#hold(item.key), focusout: () => this.#arm(item.key) } },
          el('p', { class: 'message', role: 'status' }),
          el('button', { class: 'dismiss', on: { click: () => this.#close(item.key) } }, icon('close', { size: 14 })),
        );
        return row;
      },
      (node, item) => {
        node.dataset.key = item.key;
        const text = node.querySelector('p')!;
        text.id = this.#idOf(item.key);
        announce(text, item.text, text.textContent === '');
        const close = node.querySelector('button')!;
        toggleAttr(close, 'aria-label', true, item.closeName ?? item.closeLabel ?? '');
        if (!this.#timers.has(item.key)) this.#arm(item.key);
      },
    );
    for (const key of [...this.#timers.keys()]) {
      if (confirms.some((item) => item.key === key)) continue;
      clearTimeout(this.#timers.get(key));
      this.#timers.delete(key);
    }
  }

  #hold(key: string): void {
    clearTimeout(this.#timers.get(key));
    this.#timers.set(key, undefined);
  }

  #arm(key: string): void {
    const row = [...(this.#confirms?.children ?? [])].find((node) => (node as HTMLElement).dataset.key === key);
    // Con il mouse o il focus ancora sulla riga il conto alla rovescia resta sospeso.
    if (row && (row.matches(':hover') || row.contains(document.activeElement))) return;
    clearTimeout(this.#timers.get(key));
    this.#timers.set(key, setTimeout(() => this.#close(key, false), CONFIRM_DISMISS_MS));
  }

  /** `restoreFocus` è falso per la scadenza automatica: toglie la riga senza toccare il focus di nessun altro avviso. */
  #close(key: string, restoreFocus = true): void {
    const active = document.activeElement;
    if (restoreFocus && active && this.contains(active)) {
      // Una nota locale restituisce il focus al controllo che descrive; altrimenti il ripiego del proprietario.
      const control = this.#items.find((item) => item.key === key)?.describes;
      (control?.isConnected ? control : this.focusFallback?.())?.focus();
    }
    emit(this, 'hmd-banner-close', restoreFocus ? { key } : { key, auto: true });
  }

  #act(key: string): void {
    const item = this.#items.find((candidate) => candidate.key === key);
    if (item?.busy) {
      const node = document.getElementById(this.#idOf(key));
      if (node) announce(node, item.text, true);
    }
    emit(this, 'hmd-banner-action', { key });
  }
}

function reference(control: HTMLElement, id: string): void {
  const ids = (control.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
  if (!ids.includes(id)) control.setAttribute('aria-describedby', [...ids, id].join(' '));
}

function unreference(control: HTMLElement, id: string): void {
  const ids = (control.getAttribute('aria-describedby') ?? '').split(' ').filter((value) => value && value !== id);
  if (ids.length > 0) control.setAttribute('aria-describedby', ids.join(' '));
  else control.removeAttribute('aria-describedby');
}

declare global {
  interface HTMLElementTagNameMap {
    'hmd-banner': HmdBanner;
  }
}
