import { HmdElement } from '../../dom/element';
import { announce } from '../../dom/announce';
import { el, setText, toggleAttr } from '../../dom/el';
import type { UnsupportedReason } from '../../fs/access';
import type { I18nStore } from '../../state/i18nStore';
import { LOGO, LOGO_INVERTED, WORDMARK } from '../../ui/logo';
import { emit } from '../events';
import { folderBlocker } from '../workspace/workspaceView';
import { PHONE_QUERY } from '../workspace/layout';
import { startView, type StartMode } from './startView';
import './start-screen.css';

/** Una copia da riprendere nella lista «Recenti» (telefono). */
export interface RecentCopy {
  key: string;
  name: string;
}

const MAX_RECENTS = 5;

/** Schermata iniziale (era StartScreen.tsx): browser senza cartelle (solo file singolo), prima apertura, ripresa dell'accesso. */
export class HmdStartScreen extends HmdElement {
  #mode: StartMode = 'start';
  #reason: UnsupportedReason | undefined;
  #error: string | undefined;
  #folderName = '';
  #recoverName = '';
  #busy = false;
  #phone = false;
  #recents: readonly RecentCopy[] = [];
  #recentItems = new Map<string, { li: HTMLLIElement; button: HTMLButtonElement }>();
  #i18n: I18nStore | null = null;
  /** Un pulsante è stato attivato durante un cambio: la nota resta finché il cambio dura. */
  #note = false;
  #announceAgain = false;
  #parts: { main: HTMLElement; panel: HTMLElement; note: HTMLParagraphElement; recents: HTMLElement; recentsTitle: HTMLHeadingElement; recentsList: HTMLUListElement; newNote: HTMLButtonElement; title: HTMLHeadingElement; tagline: HTMLParagraphElement; message: HTMLParagraphElement; pick: HTMLButtonElement; resume: HTMLButtonElement; other: HTMLButtonElement; file: HTMLButtonElement; recover: HTMLButtonElement } | null = null;

  get mode(): StartMode { return this.#mode; }
  set mode(value: StartMode) { this.#mode = value ?? 'start'; this.#render(); }
  get reason(): UnsupportedReason | undefined { return this.#reason; }
  set reason(value: UnsupportedReason | undefined) { this.#reason = value ?? undefined; this.#render(); }
  get error(): string | undefined { return this.#error; }
  set error(value: string | undefined) { this.#error = value ?? undefined; this.#render(); }
  get folderName(): string { return this.#folderName; }
  set folderName(value: string) { this.#folderName = value ?? ''; this.#render(); }
  /** Nome del file singolo con una copia non scaricata da riprendere ('' = nessuna). */
  get recoverName(): string { return this.#recoverName; }
  set recoverName(value: string) { this.#recoverName = value ?? ''; this.#render(); }
  /** Copie da riprendere, dalla più recente (la lista «Recenti» c'è solo a telefono). */
  get recents(): readonly RecentCopy[] { return this.#recents; }
  set recents(value: readonly RecentCopy[]) { this.#recents = value ?? []; this.#render(); }
  get busy(): boolean { return this.#busy; }
  set busy(value: boolean) { this.#busy = !!value; this.#render(); }
  get i18n(): I18nStore | null { return this.#i18n; }
  set i18n(value: I18nStore | null) {
    value ??= null;
    if (value === this.#i18n) return;
    this.#i18n = value;
    this.reconnect();
  }

  protected connect(signal: AbortSignal): void {
    if (!this.#parts) {
      const title = el('h1', { class: 'visually-hidden' });
      const tagline = el('p', { class: 'tagline' });
      const panel = el(
        'div',
        { class: 'panel' },
        title,
        el('pre', { class: 'logo logo-dark', 'aria-hidden': 'true' }, LOGO),
        el('pre', { class: 'logo logo-light', 'aria-hidden': 'true' }, LOGO_INVERTED),
        el('pre', { class: 'logo wordmark', 'aria-hidden': 'true' }, WORDMARK),
        tagline,
      );
      const recentsTitle = el('h2');
      const recentsList = el('ul');
      const main = el('main', { class: 'start' }, panel);
      this.append(main);
      this.#parts = {
        main,
        panel,
        note: el('p', { class: 'note', role: 'status' }),
        title,
        tagline,
        message: el('p', { class: 'message' }),
        newNote: el('button', { class: 'primary', on: { click: () => this.#activate('hmd-start-new-note') } }),
        recentsTitle,
        recentsList,
        recents: el('section', { class: 'recents' }, recentsTitle, recentsList),
        pick: el('button', { class: 'primary', on: { click: () => this.#activate('hmd-start-pick') } }),
        resume: el('button', { class: 'primary', on: { click: () => this.#activate('hmd-start-resume') } }),
        other: el('button', { class: 'secondary', on: { click: () => this.#activate('hmd-start-pick') } }),
        file: el('button', { class: 'secondary', on: { click: () => this.#activate('hmd-start-pick-file') } }),
        recover: el('button', { class: 'secondary', on: { click: () => this.#activate('hmd-start-recover') } }),
      };
    }
    const media = window.matchMedia(PHONE_QUERY);
    const syncPhone = (): void => {
      this.#phone = media.matches;
      this.#render();
    };
    this.#phone = media.matches;
    media.addEventListener('change', syncPhone, { signal });
    if (this.#i18n) this.watch(this.#i18n, () => this.#render(), signal);
  }

  /** Durante un cambio non se ne chiede un altro: solo la nota, e il focus resta sul pulsante (mai disabled). */
  #activate(name: 'hmd-start-pick' | 'hmd-start-resume' | 'hmd-start-pick-file' | 'hmd-start-recover' | 'hmd-start-new-note', detail: string | null = null): void {
    if (folderBlocker(this.#busy)) {
      this.#announceAgain = this.#note;
      this.#note = true;
      this.#render();
    } else emit(this, name as 'hmd-start-recover', detail);
  }

  #render(): void {
    const parts = this.#parts;
    const i18n = this.#i18n;
    if (!parts || !i18n) return;
    const recents = this.#phone ? this.#recents.slice(0, MAX_RECENTS) : [];
    const view = startView({ mode: this.#mode, reason: this.#reason, error: this.#error, recover: this.#recoverName !== '' && !(this.#phone && recents.length > 0), phone: this.#phone });
    setText(parts.title, i18n.t('app.name'));
    setText(parts.tagline, i18n.t('start.tagline'));
    setText(parts.newNote, i18n.t('mobile.newNote'));
    setText(parts.pick, i18n.t('start.openFolder'));
    setText(parts.resume, i18n.t('start.resume', { folder: this.#folderName }));
    setText(parts.other, i18n.t('start.openOther'));
    setText(parts.file, i18n.t('start.openFile'));
    setText(parts.recover, i18n.t('start.recover', { file: this.#recoverName }));
    // Dove le cartelle non si aprono, «Apri un file» è l'azione principale.
    parts.file.className = this.#mode === 'unsupported' && !this.#phone ? 'primary' : 'secondary';
    if (view.message) setText(parts.message, i18n.t(view.message.key, view.message.params));
    // Messaggio e pulsanti si montano e si smontano come in React: nodi assenti, non nascosti.
    const wanted: HTMLElement[] = [
      ...(view.message ? [parts.message] : []),
      ...view.buttons.map((b) => ({ 'new-note': parts.newNote, pick: parts.pick, resume: parts.resume, 'pick-other': parts.other, 'pick-file': parts.file, recover: parts.recover })[b]),
    ];
    for (const node of [parts.message, parts.newNote, parts.pick, parts.resume, parts.other, parts.file, parts.recover]) if (!wanted.includes(node)) node.remove();
    let anchor: Element = parts.tagline;
    for (const node of wanted) {
      if (anchor.nextElementSibling !== node) anchor.after(node);
      anchor = node;
    }
    // «Recenti» sotto le azioni: senza copie niente titolo.
    if (recents.length > 0) {
      setText(parts.recentsTitle, i18n.t('mobile.recent'));
      // I pulsanti si riusano per chiave e la lista si tocca solo se l'ordine cambia: il focus non si perde mai.
      const seen = new Map<string, number>();
      const items = recents.map((copy) => {
        const same = recents.filter((c) => c.name === copy.name).length;
        const n = (seen.get(copy.name) ?? 0) + 1;
        seen.set(copy.name, n);
        let item = this.#recentItems.get(copy.key);
        if (!item) {
          const button = el('button', { class: 'secondary', on: { click: () => this.#activate('hmd-start-recover', copy.key) } });
          item = { li: el('li', {}, button), button };
          this.#recentItems.set(copy.key, item);
        }
        // Omonimi (note nuove senza titolo): un numero le distingue anche a voce.
        setText(item.button, i18n.t('mobile.resumeNote', { file: same > 1 ? `${copy.name} (${n})` : copy.name }));
        return item.li;
      });
      for (const key of [...this.#recentItems.keys()]) if (!recents.some((c) => c.key === key)) this.#recentItems.delete(key);
      const current = [...parts.recentsList.children];
      if (current.length !== items.length || items.some((li, i) => li !== current[i])) parts.recentsList.replaceChildren(...items);
      if (anchor.nextElementSibling !== parts.recents) anchor.after(parts.recents);
    } else parts.recents.remove();
    toggleAttr(parts.main, 'data-busy', this.#busy, '');
    if (!this.#busy) this.#note = false;
    // La nota è l'ultimo figlio del pannello, fuori dal flusso: entra vuota e il testo arriva dopo `ANNOUNCE_DELAY_MS`.
    if (this.#note) {
      announce(parts.note, i18n.t('folder.opening'), this.#announceAgain || !parts.note.isConnected);
      if (parts.note.parentNode !== parts.panel || parts.panel.lastElementChild !== parts.note) parts.panel.append(parts.note);
    } else {
      announce(parts.note, '');
      parts.note.remove();
    }
    this.#announceAgain = false;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'hmd-start-screen': HmdStartScreen;
  }
}
