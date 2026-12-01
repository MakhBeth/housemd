import type { ChangeDesc } from '@codemirror/state';
import { match } from 'ts-pattern';

import type { AiController } from '../../ai/aiController';
import { sameRange, type TextRange } from '../../ai/selectionChip';
import { browserSyncBinding, type SyncBinding } from '../../ai/syncBinding';
import { HmdElement } from '../../dom/element';
import { el, setText, toggleAttr } from '../../dom/el';
import { icon } from '../../dom/icon';
import { RenderLoop } from '../../dom/renderLoop';
import type { FocusUnit } from '../../editor/focusRange';
import { createDocSession, type DocSession } from '../../editor/docSession';
import { requestAccess } from '../../fs/access';
import { downloadFile } from '../../fs/fileInput';
import { noteName } from '../../fs/noteName';
import { isMemoryFile, pendingDownload, type SingleFile } from '../../fs/singleFile';
import { APP_TITLE, pageTitle } from '../../lib/pageTitle';
import { readLastFile, readPref, readValidPref, writeLastFile, writePref } from '../../lib/prefs';
import type { SettingsSection } from '../../lib/route';
import { parseTextWidth, textWidthVars, type TextWidth } from '../../lib/textWidth';
import type { Locale } from '../../i18n/i18n';
import type { MessageKey } from '../../i18n/messages';
import type { I18nStore } from '../../state/i18nStore';
import type { RouteStore } from '../../state/routeStore';
import type { ThemeStore } from '../../state/themeStore';
import type { IconName } from '../../ui/icons';
import { shortcutFor } from '../../ui/shortcuts';
import { buildTree, type TreeNode } from '../../ui/tree';
import type { Workspace, WorkspaceState } from '../../workspace/workspace';
import type { HmdAiReview } from '../ai/review.element';
import type { HmdAiSidebar } from '../ai/sidebar.element';
import type { HmdConflictBar } from '../conflict-bar/conflict-bar.element';
import { showAccessLostDialog } from '../dialogs/accessLostDialog';
import { activeModal } from '../dialogs/modal';
import type { HmdEditor } from '../editor/editor.element';
import { emit } from '../events';
import type { HmdFileTree } from '../file-tree/file-tree.element';
import type { HmdHistoryPanel } from '../history-panel/history-panel.element';
import type { HmdPreview } from '../preview/preview.element';
import type { HmdSearchPanel } from '../search-panel/search-panel.element';
import type { HmdSettings } from '../settings/settings.element';
import type { BannerItem, HmdBanner } from '../banner/banner.element';
import { openAiSession, browserAiSessionDeps, type AiSessionWorkspace } from './aiSession';
import { dialogFor, type TreeAction } from './dialogFor';
import { allowedInSettings } from './keymap';
import { clampWidth, gridColumns, MODES, nextPaneMode, nextPhoneMode, PANE_MODES, panesMode, phoneMode, PHONE_MODES, PHONE_QUERY, resizeByKey, sidePanel, WIDTH_LIMITS, type Mode, type PaneMode } from './layout';
import { saveIndicator } from './saveIndicator';
import { runTreeDialog } from './treeDialogs';
import { AI_ERROR_PREFIX, aiErrorItems, docKey, folderBlocker, historyBlocker, noticeRoutes, reopenPlan, shownMode, noticeTarget, unloadNeedsConfirm } from './workspaceView';
import { noticeKey } from '../../workspace/notices';
import { trackVisualViewport } from '../../dom/visualViewport';
import { announce, ANNOUNCE_DELAY_MS } from '../../dom/announce';
import './workspace.css';

/** Apre la sessione AI di una cartella (iniettabile nei test: IndexedDB in jsdom non c'è). */
export type OpenAiSession = (workspace: AiSessionWorkspace, signal: AbortSignal) => Promise<{ controller: AiController; close(): void } | null>;

const NO_TERMS: string[] = [];

interface Parts {
  layout: HTMLDivElement;
  main: HTMLElement;
  toggle: HTMLButtonElement;
  /** Telefono: «File» al posto del pulsante della sidebar (apre la vista File a tutto schermo). */
  filesButton: HTMLButtonElement;
  lead: HTMLDivElement;
  actions: HTMLDivElement;
  /** Telefono: «Altro» e il suo menu con le azioni che non stanno nella testata. */
  moreButton: HTMLButtonElement;
  moreMenu: HTMLDivElement;
  path: HTMLSpanElement;
  modes: HTMLDivElement;
  modeButtons: Map<Mode, HTMLButtonElement>;
  saveState: HTMLSpanElement;
  saveText: Text;
  history: HTMLButtonElement;
  exportPdf: HTMLButtonElement;
  /** Nota di Esporta PDF senza documento: stessa regola «mai disabled» di Cronologia. */
  exportNote: HTMLParagraphElement;
  downloadNote: HTMLParagraphElement;
  /** Nota di Cronologia senza documento: nel DOM solo con una ragione (vuota, il testo arriva dopo `ANNOUNCE_DELAY_MS`). */
  historyNote: HTMLParagraphElement;
  focus: HTMLButtonElement;
  /** Nota «mai disabled»: la modalità focus si accende dove non si vede (Anteprima, AI). */
  focusNote: HTMLParagraphElement;
  /** Annuncio della scorciatoia (il pulsante non ha il focus): visivamente nascosto. */
  focusAnnounce: HTMLParagraphElement;
  saveAll: HTMLButtonElement;
  /** «Scarica il file»: solo con un file singolo in memoria (browser senza File System Access API). */
  download: HTMLButtonElement;
  settings: HTMLButtonElement;
  toolbar: HTMLElement;
  /** Banner di workspace (sotto la toolbar) e di documento (sopra l'editor): sempre montati, vuoti finché non c'è un messaggio. */
  wsBanner: HmdBanner;
  docBanner: HmdBanner;
  /** Note locali (stesso componente dei banner) accanto a Salva tutto e a Cronologia: montate vuote, subito dopo la toolbar. */
  saveAllBanner: HmdBanner;
  historyBanner: HmdBanner;
  /** Riepilogo polite degli eventi differiti da un dialog, pubblicato dopo il ritorno del focus. */
  deferredAnnounce: HTMLParagraphElement;
}

/** Nodi che compaiono e spariscono con lo stato (come i rami condizionali di WorkspaceView.tsx): ricreati a ogni ricomparsa. */
interface Slots {
  aside: HTMLElement;
  resizer: HTMLDivElement;
  aiSidebar: HmdAiSidebar;
  treeHeader: HTMLDivElement;
  /** Nota locale di Apri cartella e delle operazioni dell'albero, subito dopo la testata. */
  sidebarBanner: HmdBanner;
  /** Nota del cambio di cartella, subito dopo la testata. */
  folderNote: HTMLParagraphElement;
  /** Con un file singolo: cosa manca rispetto a una cartella (e, in memoria, che si salva scaricando). */
  singleFileNote: HTMLParagraphElement;
  /** «Nuovo file» della testata: dove entra il focus con l'albero vuoto. */
  newFile: HTMLButtonElement;
  search: HmdSearchPanel;
  orphans: HTMLElement;
  tree: HmdFileTree;
  conflict: HmdConflictBar;
  review: HmdAiReview;
  panes: HTMLDivElement;
  editorPane: HTMLElement;
  historyPane: HTMLElement;
  previewPane: HTMLElement;
  empty: HTMLDivElement;
  settings: HmdSettings;
  draftIcon: HTMLSpanElement;
}

/** Togli i figli non voluti e inserisci i mancanti nell'ordine dato, senza spostare quelli già al loro posto. */
function place(parent: Element, wanted: readonly Element[]): void {
  for (const child of [...parent.children]) if (!wanted.includes(child)) child.remove();
  let cursor: Element | null = parent.firstElementChild;
  for (const node of wanted) {
    if (node === cursor) cursor = cursor.nextElementSibling;
    else parent.insertBefore(node, cursor);
  }
}

/** Assegna una proprietà solo se cambia (i setter dei figli possono riconciliare tutto). */
function assign<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): void {
  if (target[key] !== value) target[key] = value;
}

/**
 * Area di lavoro di una cartella (era WorkspaceView.tsx): griglia con il pannello a sinistra (albero, ricerca,
 * bozze orfane o, in modalità AI, la chat) e il separatore ridimensionabile, la barra degli strumenti, il
 * documento (editor, anteprima, cronologia o revisione AI), le impostazioni sopra (dalla rotta) e gli avvisi.
 * Crea la sessione AI della cartella e la sync, riapre l'ultimo file, elenca le bozze orfane, gestisce le
 * scorciatoie globali e i listener della finestra (tutti legati al `signal`), il dialog dell'accesso perso e
 * il titolo della scheda. Verso fuori manda `hmd-workspace-change-folder` e `hmd-workspace-saved-in-place`.
 */
export class HmdWorkspace extends HmdElement {
  #workspace: Workspace | null = null;
  #workspaceId = '';
  #handle: FileSystemDirectoryHandle | null = null;
  /** File singolo aperto senza la sua cartella (null con una cartella). */
  #singleFile: SingleFile | null = null;
  #welcome = '';
  #saveFileAs: ((suggestedName: string) => Promise<SingleFile | null>) | null = null;
  #switchingFolder = false;
  #i18n: I18nStore | null = null;
  #theme: ThemeStore | null = null;
  #route: RouteStore | null = null;
  #openAi: OpenAiSession = (workspace, signal) => openAiSession(workspace, browserAiSessionDeps, signal);
  #syncFor: (controller: AiController) => SyncBinding = browserSyncBinding;

  #parts: Parts | null = null;
  #slots: Partial<Slots> = {};
  #signal: AbortSignal | null = null;
  // Stato della vista (era lo stato di React), letto dalle preferenze alla prima connessione.
  #mode: Mode = 'split';
  #lastPane: PaneMode = 'split';
  #sidebarOpen = true;
  /** Telefono (`PHONE_QUERY`): niente sidebar nella griglia, una regione per volta. */
  #phone = false;
  /** Riga in cima alla vista (0-based): a telefono passa da un riquadro all'altro, che nasce da zero. */
  #readLine = 0;
  #carryLine = false;
  #restoring = new WeakSet<Element>();
  /** Come si entra (telefono): `write` = editor col cursore, `read` = Anteprima; null = come prima. */
  #entry: 'write' | 'read' | null = null;
  #entryFocus = false;
  /** A telefono la sidebar è la vista File a tutto schermo. */
  #filesOpen = false;
  #sidebarWidth = WIDTH_LIMITS.sidebar.initial;
  #aiWidth = WIDTH_LIMITS.ai.initial;
  #textWidth: TextWidth = { editor: null, preview: null };
  #highlight: string[] = NO_TERMS;
  #historyOpen = false;
  #historyPanelBanner: HmdBanner | null = null;
  /** Cronologia attivata senza documento / cartella attivata durante un cambio: la nota resta finché la causa c'è. */
  #historyNote = false;
  #exportNote = false;
  /** Download o salvataggio falliti: nota visibile accanto alla barra finché non si riprova. */
  #downloadError = false;
  /** Foglio di stampa dell'esportazione in corso: resta tra i figli finché non finisce la stampa. */
  #printSheet: HTMLElement | null = null;
  #focusMode = false;
  #focusUnit: FocusUnit = 'paragraph';
  #typewriter = false;
  #focusNote = false;
  /** Testo dell'ultimo annuncio della scorciatoia (vuoto dopo un clic sul pulsante). */
  #focusSaid = '';
  #folderNote = false;
  #announceAgain = { history: false, export: false, folder: false, focusNote: false, focusSaid: false };
  #historyPath = '';
  #queuedRestore: { id: number; path: string } | null = null;
  #aiSelection: TextRange | null = null;
  /** Bozza del composer AI: la sidebar si ricrea a ogni ritorno alla modalità AI, il testo scritto resta (LAB-10). */
  #aiDraft = '';
  #orphans: string[] = [];
  #orphanNodes = new Map<string, HTMLButtonElement>();
  #orphanKey: unknown[] = [];
  #orphanRequest = 0;
  #reopened = false;
  #docKey = '';
  #session: DocSession = createDocSession('undefined#undefined', '');
  #lastFile: string | null = null;
  #settingsWasOpen = false;
  #focusBeforeSettings: HTMLElement | null = null;
  #memo: { treeEntries?: WorkspaceState['entries']; filesEntries?: WorkspaceState['entries']; locale?: string; tree?: TreeNode[]; files?: string[]; drafts?: readonly string[]; draftSet?: ReadonlySet<string> } = {};
  #noticeKeyState: unknown[] = [];

  /** «Chiudi» di un messaggio: se il focus era sul suo pulsante, che sparisce, passa alla toolbar (mai al body). */
  #closeBanner(key: string): void {
    const active = document.activeElement;
    const parts = this.#parts;
    if (active && parts && [parts.docBanner, parts.wsBanner, parts.saveAllBanner, parts.historyBanner, this.#historyPanelBanner, this.#slots.sidebarBanner].some((banner) => banner?.contains(active))) {
      parts.toolbar.querySelector('button')?.focus();
    }
    const target = noticeTarget(key);
    if (target.kind === 'ai') this.#ai?.clearError();
    else this.#workspace?.dismissNotice(target.id);
  }
  /** Eventi già annunciati nel dialog o riepilogati alla chiusura: le loro righe restano visibili ma mute. */
  #folderButton: HTMLButtonElement | null = null;
  #lastModal: HTMLDialogElement | null = null;
  #known: ReadonlySet<number> = new Set();
  #aiKnown: string | null = null;
  #aiSilenced: string | null = null;
  #aiDeferred = '';
  #silenced = new Set<number>();
  #deferred = new Set<number>();
  #dialogBanner: HmdBanner | null = null;
  #dialogWatch: MutationObserver | null = null;
  // Sessione AI e sync: vivono con l'elemento collegato.
  #ai: AiController | null = null;
  #aiSession: { close(): void } | null = null;
  #aiAbort: AbortController | null = null;
  #sync: SyncBinding | null = null;
  #accessLost: AbortController | null = null;
  #dialogs: AbortController | null = null;
  #loop = new RenderLoop(this, {
    ready: () => !!this.#parts && !!this.#workspace && !!this.#i18n && !!this.#theme && !!this.#route && this.isConnected,
    render: () => this.#render(this.#parts!, this.#workspace!, this.#i18n!),
    // La sidebar (o il suo contenuto) è sparita con il focus dentro: «Nascondi», Ctrl+B nell'albero o nella
    // ricerca, la chat che sostituisce l'albero entrando in AI, l'albero che sostituisce la chat uscendo. Entrando
    // in AI il focus va sul pulsante della modalità; altrimenti dove entra `focusStart()` (l'albero, o «Mostra
    // sidebar» se la sidebar non c'è più).
    focusScope: () => this.#slots.aside ?? null,
    refocus: () => {
      if (this.#sidebarOpen && this.#shown === 'ai') this.#parts!.modeButtons.get('ai')!.focus();
      else this.focusStart();
    },
  });

  /**
   * Il focus d'ingresso nello workspace (dopo l'apertura della cartella, o quando la sidebar cambia sotto il
   * focus): la riga col tab stop dell'albero; con l'albero vuoto «Nuovo file» nella testata della sidebar (l'azione
   * utile in una cartella vuota); con la sidebar nascosta «Mostra sidebar» nella barra.
   */
  focusStart(): void {
    if (this.#slots.tree?.focusTabStop()) return;
    (this.#slots.newFile ?? this.#parts?.toggle)?.focus();
  }

  get entry(): 'write' | 'read' | null { return this.#entry; }
  set entry(value: 'write' | 'read' | null) { this.#entry = value ?? null; }
  get workspace(): Workspace | null { return this.#workspace; }
  set workspace(value: Workspace | null) {
    value ??= null;
    if (value === this.#workspace) return;
    this.#workspace = value;
    this.reconnect();
  }
  get workspaceId(): string { return this.#workspaceId; }
  set workspaceId(value: string) { this.#workspaceId = value ?? ''; }
  get handle(): FileSystemDirectoryHandle | null { return this.#handle; }
  set handle(value: FileSystemDirectoryHandle | null) { this.#handle = value ?? null; }
  get singleFile(): SingleFile | null { return this.#singleFile; }
  set singleFile(value: SingleFile | null) { this.#singleFile = value ?? null; }
  /** Messaggio da annunciare una volta, appena la sessione è aperta (es. «Salvata come…» dopo il salvataggio sul posto). */
  get welcome(): string { return this.#welcome; }
  set welcome(value: string) { this.#welcome = value ?? ''; }
  /** «Salva» di una nota nuova: apre il selettore di salvataggio (null se annullato o se manca l'API). Senza, la nota si scarica. */
  get saveFileAs(): ((suggestedName: string) => Promise<SingleFile | null>) | null { return this.#saveFileAs; }
  set saveFileAs(value: ((suggestedName: string) => Promise<SingleFile | null>) | null) { this.#saveFileAs = value ?? null; }
  get switchingFolder(): boolean { return this.#switchingFolder; }
  set switchingFolder(value: boolean) {
    value = !!value;
    if (value === this.#switchingFolder) return;
    this.#switchingFolder = value;
    this.#loop.update();
  }
  get i18n(): I18nStore | null { return this.#i18n; }
  set i18n(value: I18nStore | null) {
    value ??= null;
    if (value === this.#i18n) return;
    this.#i18n = value;
    this.reconnect();
  }
  get theme(): ThemeStore | null { return this.#theme; }
  set theme(value: ThemeStore | null) {
    value ??= null;
    if (value === this.#theme) return;
    this.#theme = value;
    this.#loop.update();
  }
  get route(): RouteStore | null { return this.#route; }
  set route(value: RouteStore | null) {
    value ??= null;
    if (value === this.#route) return;
    this.#route = value;
    this.reconnect();
  }
  /** Solo per i test: come si apre la sessione AI e come si crea la sync. */
  set openAi(value: OpenAiSession) { this.#openAi = value; }
  set syncFor(value: (controller: AiController) => SyncBinding) { this.#syncFor = value; }

  protected connect(signal: AbortSignal): void {
    if (!this.#parts) {
      this.#mode = readPref('mode');
      this.#lastPane = this.#mode === 'ai' ? 'split' : this.#mode;
      this.#sidebarOpen = readPref('sidebarOpen');
      this.#focusMode = readPref('focusMode');
      this.#focusUnit = readPref('focusUnit');
      this.#typewriter = readPref('typewriter');
      this.#sidebarWidth = clampWidth('sidebar', readPref('sidebarWidth'));
      this.#aiWidth = clampWidth('ai', readPref('aiSidebarWidth'));
      this.#textWidth = readValidPref('textWidth', parseTextWidth);
      this.#applyTextWidth();
      this.#parts = this.#build();
      this.append(this.#parts.layout, this.#parts.deferredAnnounce);
    }
    this.#signal = signal;
    const media = window.matchMedia(PHONE_QUERY);
    const syncPhone = (): void => {
      this.#phone = media.matches;
      this.toggleAttribute('phone', media.matches);
      this.#loop.update();
    };
    this.#phone = media.matches;
    this.toggleAttribute('phone', media.matches);
    media.addEventListener('change', syncPhone, { signal });
    // Tastiera virtuale: l'area visibile (--vv-height) e il suo scarto guidano l'altezza del layout a telefono.
    const stopViewport = trackVisualViewport(this);
    signal.addEventListener('abort', stopViewport, { once: true });
    // «Nuova nota» scrive, «Apri un file» legge: solo a telefono, e solo all'apertura (la scelta non si salva).
    if (this.#phone && this.#entry) {
      this.#mode = this.#entry === 'write' ? 'editor' : 'preview';
      this.#entryFocus = this.#entry === 'write';
    }
    this.#entry = null;
    const welcome = this.#welcome;
    this.#welcome = '';
    if (welcome) setTimeout(() => { if (this.#parts) announce(this.#parts.deferredAnnounce, welcome, true); }, ANNOUNCE_DELAY_MS);
    this.#dialogs ??= new AbortController();
    const { workspace, i18n, route } = { workspace: this.#workspace, i18n: this.#i18n, route: this.#route };
    if (!workspace || !i18n || !route) return;
    this.#startAi(workspace);
    route.setGuard({ canLeave: () => !this.#slots.settings?.dirty, onBlocked: () => this.#slots.settings?.requestClose() });
    this.#listen(workspace, signal);
    this.watch(workspace, () => this.#loop.update(), signal);
    this.watch(i18n, () => this.#loop.update(), signal);
    this.watch(route, () => this.#loop.update(), signal);
    // Un dialog modale che si apre o si chiude cambia dove va la riga degli eventi a rischio dati.
    this.#dialogWatch ??= new MutationObserver(() => this.#loop.update());
    this.#dialogWatch.observe(document.body, { childList: true });
    signal.addEventListener('abort', () => this.#dialogWatch?.disconnect(), { once: true });
    if (this.#ai) this.watch(this.#ai, () => this.#loop.update(), signal);
    if (this.#sync) this.watch(this.#sync, () => this.#loop.update(), signal);
    if (isMemoryFile(this.#singleFile)) this.watch(this.#singleFile, () => this.#loop.update(), signal);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#signal = null;
    this.#route?.setGuard({ canLeave: () => true, onBlocked: () => {} });
    this.#accessLost?.abort();
    this.#accessLost = null;
    this.#dialogs?.abort();
    this.#dialogs = null;
    this.#aiAbort?.abort();
    this.#aiAbort = null;
    this.#sync?.dispose();
    this.#sync = null;
    this.#aiSession?.close();
    this.#aiSession = null;
    this.#ai = null;
    this.#aiDraft = '';
    // Tornando alla schermata iniziale il titolo è quello dell'app.
    document.title = APP_TITLE;
  }

  /** Una sessione AI per cartella: pronta, si ascolta con il signal del momento e porta con sé la sync. */
  #startAi(workspace: Workspace): void {
    if (this.#aiAbort) return;
    const abort = (this.#aiAbort = new AbortController());
    void this.#openAi(workspace, abort.signal).then((session) => {
      if (!session) return;
      if (abort.signal.aborted) return session.close();
      this.#aiSession = session;
      this.#ai = session.controller;
      this.#sync = this.#syncFor(session.controller);
      const signal = this.#signal;
      if (signal) {
        this.watch(session.controller, () => this.#loop.update(), signal);
        this.watch(this.#sync, () => this.#loop.update(), signal);
      }
    });
  }

  /** Listener della finestra e del documento, legati al `signal`. */
  #listen(workspace: Workspace, signal: AbortSignal): void {
    const onFocus = () => void workspace.checkExternal();
    const onBlur = () => void workspace.blur();
    window.addEventListener('focus', onFocus, { signal });
    window.addEventListener('blur', onBlur, { signal });
    document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? onFocus() : onBlur()), { signal });
    window.addEventListener(
      'beforeunload',
      (event) => {
        if (!unloadNeedsConfirm(workspace.getState(), !!this.#ai?.hasPendingWork(), pendingDownload(this.#singleFile))) return;
        void workspace.blur();
        event.preventDefault();
      },
      { signal },
    );
    window.addEventListener('keydown', (event) => this.#onKey(event, workspace), { signal });
  }

  get #settingsOpen(): boolean {
    return this.#route?.getState().view === 'settings';
  }

  get #shown(): Mode {
    const shown = shownMode(this.#mode, !!this.#ai);
    return this.#phone ? phoneMode(shown) : shown;
  }

  /** Scorciatoie globali: vedi src/ui/shortcuts.ts. */
  #onKey(event: KeyboardEvent, workspace: Workspace): void {
    const shown = this.#shown;
    const settingsOpen = this.#settingsOpen;
    if (event.key === 'Escape' && shown === 'ai' && !settingsOpen) this.#ai?.stop();
    if (event.key === 'Escape' && this.#phone && this.#filesOpen && !settingsOpen && !event.defaultPrevented) this.#setFiles(false);
    // Già gestito dall'editor (Ctrl+B è il grassetto lì, la barra laterale altrove).
    if (event.defaultPrevented) return;
    const shortcut = shortcutFor(event);
    if (!shortcut) return;
    // Con le impostazioni aperte restano solo i salvataggi (altrimenti Ctrl+S apre "Salva pagina").
    if (settingsOpen && !allowedInSettings(shortcut)) return;
    event.preventDefault();
    match(shortcut)
      .with('save', () => void workspace.saveNow())
      .with('saveAll', () => void workspace.saveAll())
      .with('search', () => {
        if (shown === 'ai') this.#changeMode(this.#lastPane);
        this.#setSidebar(true);
        requestAnimationFrame(() => this.#slots.search?.focusInput());
      })
      .with('toggleAi', () => {
        if (this.#ai) this.#changeMode(shown === 'ai' ? this.#lastPane : 'ai');
      })
      .with('toggleSidebar', () => this.#setSidebar(!(this.#phone ? this.#filesOpen : this.#sidebarOpen)))
      .with('cycleMode', () => this.#changeMode((this.#phone ? nextPhoneMode : nextPaneMode)(shown)))
      .with('toggleFocus', () => this.#setFocus(!this.#focusMode, true))
      .exhaustive();
  }

  #setSidebar(open: boolean): void {
    if (this.#phone) {
      this.#setFiles(open);
      return;
    }
    this.#sidebarOpen = open;
    writePref('sidebarOpen', open);
    this.#loop.update();
  }

  /** Telefono: apre o chiude la vista File; il focus va al primo controllo e al ritorno al pulsante «File». */
  #setFiles(open: boolean): void {
    this.#filesOpen = open;
    this.#loop.update();
    (open ? this.#slots.aside?.querySelector('button') : this.#parts?.filesButton)?.focus();
  }

  /** Accende o spegne la modalità focus; dalla scorciatoia (`said`) il pulsante non ha il focus e si annuncia il nuovo stato. */
  #setFocus(on: boolean, said = false): void {
    this.#focusMode = on;
    writePref('focusMode', on);
    // Spegnendo non serve nessuna nota; accendendo dove non si vede, la nota ricorda dove si vede.
    const hidden = this.#shown === 'preview' || this.#shown === 'ai';
    this.#announceAgain.focusNote = on && hidden && this.#focusNote;
    this.#focusNote = on && hidden;
    const t = this.#i18n?.t;
    // Dove compare la nota, contiene già lo stato: un secondo annuncio sarebbe un doppione.
    this.#focusSaid = said && t && !this.#focusNote ? t(on ? 'focus.announce.on' : 'focus.announce.off') : '';
    this.#announceAgain.focusSaid = said;
    // A telefono il pulsante premuto torna nel menu «Altro»: il focus segue al suo pulsante, non si perde.
    const leaving = !on && this.#phone && this.#parts?.focus === document.activeElement;
    this.#loop.update();
    if (leaving) this.#parts?.moreButton.focus();
  }

  #changeMode(next: Mode): void {
    if (next !== 'ai') this.#lastPane = next;
    // La chat sta nella sidebar: entrando in AI la si apre.
    else this.#setSidebar(true);
    const before = this.#shown;
    this.#mode = next;
    // Premere la vista già attiva non ricrea nessun riquadro: niente da riportare.
    this.#carryLine = this.#phone && this.#shown !== before;
    writePref('mode', next);
    this.#loop.update();
  }

  #openFile(path: string, terms: string[] = NO_TERMS): Promise<void> {
    this.#highlight = terms;
    if (this.#phone && this.#filesOpen) this.#setFiles(false);
    else this.#loop.update();
    return this.#workspace!.openFile(path);
  }

  #openSettings(section: SettingsSection = 'general'): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) this.#focusBeforeSettings = active;
    this.#route?.navigate({ view: 'settings', section });
  }

  // Il ripristino deve passare dall'editor come transazione (annullabile con Ctrl+Z): in sola anteprima
  // l'editor non c'è, quindi si passa alla vista affiancata e si ripristina solo dopo.
  #restoreVersion(id: number): void {
    const workspace = this.#workspace!;
    const path = workspace.getState().doc?.path;
    if (!path) return;
    if (this.#shown !== 'preview') return void workspace.restoreVersion(id);
    this.#queuedRestore = { id, path };
    this.#changeMode('split');
  }

  #onTreeAction(action: TreeAction, node: TreeNode | null): void {
    const workspace = this.#workspace!;
    const t = this.#i18n!.t;
    match(dialogFor(action, node))
      .with({ kind: 'history' }, ({ path }) => {
        // La cronologia si apre solo se il file richiesto è davvero quello aperto.
        void this.#openFile(path).then(() => {
          if (!this.isConnected || workspace.getState().doc?.path !== path) return;
          this.#historyOpen = true;
          this.#loop.update();
        });
      })
      .with({ kind: 'dialog' }, ({ dialog }) => {
        const signal = this.#dialogs?.signal;
        if (signal) void runTreeDialog(dialog, { t, signal, paths: () => workspace.getState().entries.map((e) => e.path), workspace });
      })
      .with({ kind: 'none' }, () => {})
      .exhaustive();
  }

  #onResizeStart(event: PointerEvent): void {
    const target = event.currentTarget as HTMLDivElement;
    target.setPointerCapture(event.pointerId);
    const panel = sidePanel(this.#shown);
    let width = panel === 'ai' ? this.#aiWidth : this.#sidebarWidth;
    const done = new AbortController();
    const move = (e: PointerEvent) => {
      width = clampWidth(panel, e.clientX);
      if (panel === 'ai') this.#aiWidth = width;
      else this.#sidebarWidth = width;
      this.#loop.update();
    };
    const up = () => {
      done.abort();
      writePref(panel === 'ai' ? 'aiSidebarWidth' : 'sidebarWidth', width);
    };
    target.addEventListener('pointermove', move, { signal: done.signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) target.addEventListener(type, up, { signal: done.signal });
  }

  #onResizeKey(event: KeyboardEvent): void {
    const panel = sidePanel(this.#shown);
    const next = resizeByKey(panel, panel === 'ai' ? this.#aiWidth : this.#sidebarWidth, event.key);
    if (next === null) return;
    event.preventDefault();
    if (panel === 'ai') this.#aiWidth = next;
    else this.#sidebarWidth = next;
    writePref(panel === 'ai' ? 'aiSidebarWidth' : 'sidebarWidth', next);
    this.#loop.update();
  }

  #applyTextWidth(): void {
    const root = document.documentElement.style;
    for (const [name, value] of Object.entries(textWidthVars(this.#textWidth))) root.setProperty(name, value);
  }

  #build(): Parts {
    const modeButtons = new Map(
      MODES.map((m) => [m.id, el('button', { class: 'mode tooltip', on: { click: () => this.#changeMode(m.id) } }, icon(m.icon))] as const),
    );
    const saveText = document.createTextNode('');
    const parts: Parts = {
      layout: el('div', { class: 'layout' }),
      main: el('main', { class: 'main' }),
      toggle: el('button', { class: 'iconButton tooltip', on: { click: () => this.#setSidebar(!this.#sidebarOpen) } }, icon('sidebarOpen')),
      filesButton: el('button', { class: 'filesButton', on: { click: () => this.#setFiles(true) } }),
      lead: el('div', { class: 'lead' }),
      actions: el('div', { class: 'actions' }),
      moreButton: el('button', { class: 'iconButton moreButton', 'aria-controls': 'hmd-more-menu', 'aria-expanded': 'false' }, icon('more')),
      moreMenu: el('div', { class: 'moreMenu', id: 'hmd-more-menu', popover: 'auto' }),
      path: el('span', { class: 'path' }),
      modes: el('div', { class: 'modes', role: 'group' }),
      modeButtons,
      saveState: el('span', { class: 'saveState' }, saveText),
      saveText,
      history: el(
        'button',
        {
          class: 'iconButton tooltip',
          on: {
            click: () => {
              if (historyBlocker(this.#workspace?.getState().doc ?? null)) {
                this.#announceAgain.history = this.#historyNote;
                this.#historyNote = true;
                this.#loop.update();
                return;
              }
              const ai = this.#shown === 'ai';
              if (ai) this.#changeMode(this.#lastPane);
              this.#historyOpen = ai ? true : !this.#historyOpen;
              this.#loop.update();
            },
          },
        },
        icon('history'),
      ),
      historyNote: el('p', { class: 'note toolbarNote', role: 'status' }),
      exportPdf: el('button', { class: 'iconButton tooltip', on: { click: () => void this.#exportPdf() } }, icon('print')),
      exportNote: el('p', { class: 'note toolbarNote', role: 'status' }),
      downloadNote: el('p', { class: 'note toolbarNote', role: 'alert' }),
      focus: el('button', { class: 'iconButton focusToggle tooltip', on: { click: () => this.#setFocus(!this.#focusMode) } }, icon('focus')),
      focusNote: el('p', { class: 'note toolbarNote', role: 'status' }),
      focusAnnounce: el('p', { class: 'visually-hidden', role: 'status' }),
      saveAll: el('button', { class: 'iconButton tooltip', on: { click: () => void this.#workspace?.saveAll() } }, icon('save')),
      download: el('button', { class: 'iconButton tooltip', on: { click: () => void this.#download() } }, icon('download')),
      settings: el('button', { class: 'iconButton tooltip', on: { click: () => this.#openSettings() } }, icon('settings')),
      toolbar: el('header', { class: 'toolbar' }),
      wsBanner: el('hmd-banner', { class: 'wsBanner', on: { 'hmd-banner-close': (event) => this.#closeBanner(event.detail.key) } }),
      docBanner: el('hmd-banner', { class: 'docBanner', on: { 'hmd-banner-close': (event) => this.#closeBanner(event.detail.key) } }),
      saveAllBanner: el('hmd-banner', { class: 'noteBanner', on: { 'hmd-banner-close': (event) => this.#closeBanner(event.detail.key) } }),
      historyBanner: el('hmd-banner', { class: 'noteBanner', on: { 'hmd-banner-close': (event) => this.#closeBanner(event.detail.key) } }),
      deferredAnnounce: el('p', { class: 'visually-hidden', role: 'status' }),
    };
    const themeSwitcher = el('hmd-theme-switcher');
    themeSwitcher.store = this.#theme;
    themeSwitcher.i18n = this.#i18n;
    parts.lead.append(parts.toggle, parts.path);
    parts.actions.append(parts.saveState, parts.history, parts.exportPdf, parts.download, parts.saveAll, parts.focus, themeSwitcher, parts.settings);
    parts.moreButton.style.setProperty('anchor-name', '--housemd-more');
    parts.moreButton.addEventListener('click', () => (parts.moreMenu.matches(':popover-open') ? parts.moreMenu.hidePopover() : parts.moreMenu.showPopover()));
    parts.moreMenu.addEventListener('click', (event) => {
      if ((event.target as Element).closest('button')?.parentElement === parts.moreMenu) parts.moreMenu.hidePopover();
    });
    parts.moreMenu.addEventListener('focusout', (event) => {
      const next = event.relatedTarget as Node | null;
      if (next && !parts.moreMenu.contains(next) && next !== parts.moreButton && parts.moreMenu.matches(':popover-open')) parts.moreMenu.hidePopover();
    });
    parts.moreMenu.addEventListener('toggle', (event) => {
      const open = (event as ToggleEvent).newState === 'open';
      parts.moreButton.setAttribute('aria-expanded', String(open));
      if (open) requestAnimationFrame(() => parts.moreMenu.querySelector('button')?.focus());
      else if (document.activeElement === document.body || parts.moreMenu.contains(document.activeElement)) parts.moreButton.focus();
    });
    parts.toolbar.append(parts.lead, parts.modes, parts.actions);
    parts.main.append(parts.toolbar);
    return parts;
  }

  /** Un nodo condizionale: creato quando serve, dimenticato quando non serve più (alla ricomparsa è nuovo, come con React). */
  #slot<K extends keyof Slots>(name: K, show: boolean, create: () => Slots[K]): Slots[K] | null {
    if (!show) {
      delete this.#slots[name];
      return null;
    }
    return (this.#slots[name] ??= create());
  }

  /**
   * Scarica la copia in memoria del file singolo (una nota nuova col nome dalla prima riga), oppure, con la
   * File System Access API, la salva sul posto: la sessione passa al file vero. Prima si mette al sicuro quello
   * che è ancora nell'editor. Annullare il selettore non cambia né annuncia nulla; un errore lascia la nota com'è.
   */
  async #download(): Promise<void> {
    const file = this.#singleFile;
    if (!isMemoryFile(file)) return;
    const say = (key: string) => { if (this.#parts && this.#i18n) announce(this.#parts.deferredAnnounce, this.#i18n.t(key), true); };
    this.#downloadError = false;
    try {
      await this.#workspace?.saveAll();
      const blob = (await file.read()).blob;
      const name = file.newNote ? noteName(await blob.text(), new Date()) : file.name;
      const target = file.newNote && this.#saveFileAs ? await this.#saveFileAs(name) : null;
      if (target) {
        await target.write(blob);
        file.takeDownload();
        emit(this, 'hmd-workspace-saved-in-place', { file: { ...target, sessionId: this.#workspaceId } });
        return;
      }
      // Selettore annullato: nessun download di ripiego, nessun annuncio.
      if (file.newNote && this.#saveFileAs) return;
      downloadFile(name, blob);
      file.takeDownload();
      // Conferma anche quando l'indicatore era già «Salvato» (secondo download): nessun cambio da sentire lì.
      say('mobile.downloadStarted');
    } catch {
      this.#downloadError = true;
      this.#loop.update();
    }
  }

  /**
   * Esporta in PDF: un foglio di stampa con un'anteprima propria (visibile solo in `@media print`) e la finestra di
   * stampa di Chrome. Il foglio si toglie a stampa finita (`afterprint`), non subito: `print()` può tornare prima.
   */
  async #exportPdf(): Promise<void> {
    const workspace = this.#workspace;
    const i18n = this.#i18n;
    const state = workspace?.getState();
    if (!workspace || !i18n || !state) return;
    const doc = state.doc;
    if (!doc) {
      this.#announceAgain.export = this.#exportNote;
      this.#exportNote = true;
      this.#loop.update();
      return;
    }
    const preview = el('hmd-preview');
    preview.i18n = i18n;
    preview.text = doc.text;
    preview.path = doc.path;
    preview.files = this.#files(state);
    preview.config = state.config;
    preview.readBlob = this.#readBlob;
    const sheet = el('div', { class: 'printSheet' }, preview);
    this.#printSheet?.remove();
    this.#printSheet = sheet;
    this.append(sheet);
    await preview.ready();
    if (this.#printSheet !== sheet) return;
    window.addEventListener('afterprint', () => {
      sheet.remove();
      if (this.#printSheet === sheet) this.#printSheet = null;
    }, { once: true });
    window.print();
  }

  #createReview(): HmdAiReview {
    return el('hmd-ai-review');
  }

  #createEditor(): HmdEditor {
    return el('hmd-editor', {
      on: {
        'hmd-doc-change': (event) => this.#docChanged(event.detail.changes, event.detail),
        'hmd-selection': (event) => this.#onSelection(event.detail.range),
        'hmd-top-line': (event) => {
          this.#trackLine(event.detail.line);
          if (this.#shown === 'split') this.#slots.previewPane?.querySelector('hmd-preview')?.scrollToLine(event.detail.line);
        },
      },
    });
  }

  #onSelection(range: TextRange | null): void {
    // Scatta a ogni movimento del cursore: si aggiorna solo se il tratto cambia.
    if (sameRange(this.#aiSelection, range)) return;
    this.#aiSelection = range;
    this.#loop.update();
  }

  #render(parts: Parts, workspace: Workspace, i18n: I18nStore): void {
    const t = i18n.t;
    const state = workspace.getState();
    const doc = state.doc;
    const ai = this.#ai;
    const aiState = ai?.getState() ?? null;
    const shown = this.#shown;
    const settingsOpen = this.#settingsOpen;
    const theme = this.#theme!;

    // Effetti di React, nell'ordine: sessione e selezione per documento, chat AI avvisata, bozze, ultimo file.
    const key = docKey(doc);
    if (key !== this.#docKey) {
      this.#docKey = key;
      this.#session = createDocSession(key, doc?.text || '');
      this.#aiSelection = null;
      if (doc) ai?.documentChanged(doc.path, { iterChangedRanges: () => {}, mapPos: (n: number) => n } as never, true);
    }
    if (!doc) this.#historyOpen = false;
    // Il file singolo non ha un «ultimo file» da ricordare: si riapre da solo (`#reopen`).
    if (doc && doc.path !== this.#lastFile && !this.#singleFile) writeLastFile(this.#workspaceId, doc.path);
    this.#lastFile = doc?.path ?? this.#lastFile;
    this.#watchOrphans(workspace, state);
    this.#reopen(workspace, state);
    this.#watchAccess(workspace, state, i18n);
    document.title = pageTitle({ settings: settingsOpen, filePath: doc?.path }, t('settings.title'));

    // Griglia, pannello e separatore.
    const panel = sidePanel(shown);
    const width = shown === 'ai' ? this.#aiWidth : this.#sidebarWidth;
    parts.layout.inert = settingsOpen;
    const phone = this.#phone;
    const columns = gridColumns(this.#sidebarOpen, width, phone);
    if (parts.layout.style.gridTemplateColumns !== columns) parts.layout.style.gridTemplateColumns = columns;
    toggleAttr(parts.layout, 'data-files', phone && this.#filesOpen, '');
    const aside = this.#slot('aside', phone ? this.#filesOpen : this.#sidebarOpen, () => el('aside', { class: 'sidebar' }));
    const resizer = this.#slot('resizer', this.#sidebarOpen && !phone, () =>
      el('div', {
        class: 'resizer',
        role: 'separator',
        'aria-orientation': 'vertical',
        tabIndex: 0,
        on: { pointerdown: (event) => this.#onResizeStart(event), keydown: (event) => this.#onResizeKey(event) },
      }),
    );
    if (aside) this.#renderSidebar(aside, workspace, state, i18n);
    else for (const name of ['aiSidebar', 'treeHeader', 'folderNote', 'sidebarBanner', 'newFile', 'search', 'orphans', 'tree'] as const) delete this.#slots[name];
    if (resizer) {
      toggleAttr(resizer, 'aria-label', true, t('sidebar.resize'));
      toggleAttr(resizer, 'aria-valuenow', true, String(width));
      toggleAttr(resizer, 'aria-valuemin', true, String(WIDTH_LIMITS[panel].min));
      toggleAttr(resizer, 'aria-valuemax', true, String(WIDTH_LIMITS[panel].max));
    }
    place(parts.layout, [...(aside && (resizer || phone) ? [aside] : []), ...(aside && resizer ? [resizer] : []), parts.main]);

    // Barra degli strumenti.
    const sidebarLabel = this.#sidebarOpen ? t('sidebar.hide') : t('sidebar.show');
    toggleAttr(parts.toggle, 'aria-pressed', true, String(this.#sidebarOpen));
    toggleAttr(parts.toggle, 'aria-label', true, sidebarLabel);
    toggleAttr(parts.toggle, 'data-tooltip', true, sidebarLabel);
    const toggleIcon: IconName = this.#sidebarOpen ? 'sidebarClose' : 'sidebarOpen';
    if (parts.toggle.dataset.icon !== toggleIcon) {
      parts.toggle.replaceChildren(icon(toggleIcon));
      parts.toggle.dataset.icon = toggleIcon;
    }
    setText(parts.path, doc?.path ?? t('toolbar.noFile'));
    setText(parts.filesButton, t('mobile.files'));
    toggleAttr(parts.moreButton, 'aria-label', true, t('mobile.more'));
    place(parts.lead, [phone ? parts.filesButton : parts.toggle, parts.path]);
    const barActions = [parts.history, parts.exportPdf, parts.saveAll, parts.focus, parts.toolbar.querySelector('hmd-theme-switcher')!, parts.settings];
    // A telefono la modalità focus accesa tiene fuori dal menu il pulsante per uscirne: sempre sotto il pollice.
    const exitFocus = phone && this.#focusMode;
    place(parts.actions, phone ? [parts.saveState, ...(exitFocus ? [parts.focus] : []), parts.download, parts.moreButton] : [parts.saveState, barActions[0], barActions[1], parts.download, ...barActions.slice(2)]);
    place(parts.toolbar, phone ? [parts.lead, parts.modes, parts.actions, parts.moreMenu] : [parts.lead, parts.modes, parts.actions]);
    place(parts.moreMenu, phone ? barActions.filter((action) => !(exitFocus && action === parts.focus)) : []);
    toggleAttr(parts.modes, 'aria-label', true, t('toolbar.modes'));
    const modes = phone ? PHONE_MODES : ai ? MODES : PANE_MODES;
    for (const m of modes) {
      const button = parts.modeButtons.get(m.id)!;
      toggleAttr(button, 'aria-pressed', true, String(shown === m.id));
      toggleAttr(button, 'aria-label', true, t(m.label));
      toggleAttr(button, 'data-tooltip', true, t(m.label));
    }
    place(parts.modes, modes.map((m) => parts.modeButtons.get(m.id)!));
    const indicator = saveIndicator(doc, pendingDownload(this.#singleFile));
    toggleAttr(parts.saveState, 'data-state', true, indicator.state);
    toggleAttr(parts.saveState, 'aria-live', true, indicator.live);
    toggleAttr(parts.saveState, 'role', !!indicator.role, indicator.role ?? '');
    const draftIcon = this.#slot('draftIcon', indicator.draftIcon, () => icon('draft', { size: 10 }));
    if (draftIcon && draftIcon.parentNode !== parts.saveState) parts.saveState.prepend(draftIcon);
    for (const child of [...parts.saveState.children]) if (child !== draftIcon) child.remove();
    setText(parts.saveText, indicator.label ? t(indicator.label) : '');
    toggleAttr(parts.history, 'aria-pressed', true, String(shown !== 'ai' && this.#historyOpen));
    if (!historyBlocker(doc)) this.#historyNote = false;
    announce(parts.historyNote, this.#historyNote ? t('toolbar.history.noDocument') : '', this.#historyNote && (this.#announceAgain.history || !parts.historyNote.isConnected));
    this.#announceAgain.history = false;
    toggleAttr(parts.history, 'aria-label', true, t('toolbar.history'));
    toggleAttr(parts.history, 'data-tooltip', true, t('toolbar.history'));
    if (doc) this.#exportNote = false;
    setText(parts.downloadNote, this.#downloadError ? t('mobile.exportError') : '');
    announce(parts.exportNote, this.#exportNote ? t('toolbar.export.noDocument') : '', this.#exportNote && (this.#announceAgain.export || !parts.exportNote.isConnected));
    this.#announceAgain.export = false;
    toggleAttr(parts.exportPdf, 'aria-label', true, t('toolbar.export'));
    toggleAttr(parts.exportPdf, 'data-tooltip', true, t('toolbar.export'));
    toggleAttr(parts.focus, 'aria-pressed', true, String(this.#focusMode));
    toggleAttr(parts.focus, 'aria-label', true, t('toolbar.focus'));
    toggleAttr(parts.focus, 'data-tooltip', true, t('toolbar.focus'));
    // Tornando a Editor o Affiancati (o spegnendo) la nota non serve più.
    if (shown === 'editor' || shown === 'split' || !this.#focusMode) this.#focusNote = false;
    announce(parts.focusNote, this.#focusNote ? t('toolbar.focus.elsewhere') : '', this.#focusNote && (this.#announceAgain.focusNote || !parts.focusNote.isConnected));
    this.#announceAgain.focusNote = false;
    announce(parts.focusAnnounce, this.#focusSaid, this.#focusSaid !== '' && this.#announceAgain.focusSaid);
    this.#announceAgain.focusSaid = false;
    // Il download sta nella barra solo con la copia in memoria: con il file vero il salvataggio è quello automatico.
    parts.download.hidden = !isMemoryFile(this.#singleFile);
    const saveInPlace = isMemoryFile(this.#singleFile) && this.#singleFile.newNote && !!this.#saveFileAs;
    toggleAttr(parts.download, 'aria-label', true, t(saveInPlace ? 'mobile.save' : 'toolbar.download'));
    toggleAttr(parts.download, 'data-tooltip', true, t(saveInPlace ? 'mobile.save' : 'toolbar.download'));
    toggleAttr(parts.saveAll, 'aria-label', true, t('toolbar.saveAll'));
    toggleAttr(parts.saveAll, 'data-tooltip', true, t('toolbar.saveAll'));
    toggleAttr(parts.settings, 'aria-label', true, t('toolbar.settings'));
    toggleAttr(parts.settings, 'data-tooltip', true, t('toolbar.settings'));
    const themeSwitcher = parts.toolbar.querySelector('hmd-theme-switcher')!;
    assign(themeSwitcher, 'store', theme);
    assign(themeSwitcher, 'i18n', i18n);

    // Conflitto e documento.
    const conflict = this.#slot('conflict', !!doc?.conflict, () =>
      el('hmd-conflict-bar', { on: { 'hmd-conflict': (event) => void this.#workspace?.resolveConflict(event.detail.choice) } }),
    );
    if (conflict) assign(conflict, 'i18n', i18n);
    const review = this.#slot('review', !!doc && shown === 'ai' && !!ai, () => this.#createReview());
    const panes = this.#slot('panes', !!doc && !review, () => el('div', { class: 'panes' }));
    const empty = this.#slot('empty', !doc, () =>
      el('div', { class: 'empty' }, el('p'), el('button', { class: 'primary', on: { click: () => this.#onTreeAction('new-file', null) } })),
    );
    if (review && doc && ai) this.#renderReview(review, state, ai, i18n);
    if (panes && doc) this.#renderPanes(panes, workspace, state, i18n);
    else for (const name of ['editorPane', 'historyPane', 'previewPane'] as const) delete this.#slots[name];
    if (empty) {
      setText(empty.firstElementChild!, t('empty.hint'));
      setText(empty.lastElementChild!, t('file.new'));
    }
    place(parts.main, [parts.toolbar, ...(this.#historyNote ? [parts.historyNote] : []), ...(this.#exportNote ? [parts.exportNote] : []), ...(this.#downloadError ? [parts.downloadNote] : []), ...(this.#focusNote ? [parts.focusNote] : []), parts.saveAllBanner, parts.historyBanner, parts.wsBanner, parts.docBanner, ...(conflict ? [conflict] : []), (review ?? panes ?? empty)!]);

    // Impostazioni sopra l'area di lavoro, e gli avvisi.
    const settings = this.#slot('settings', settingsOpen, () => this.#createSettings());
    if (settings) this.#renderSettings(settings, state, i18n);
    place(this, [parts.layout, ...(settings ? [settings] : []), parts.focusAnnounce, parts.deferredAnnounce, ...(this.#printSheet ? [this.#printSheet] : [])]);
    // Righe nuove solo quando cambiano messaggi, errore AI, lingua, sidebar o dialog (lo useMemo di React).
    const modal = activeModal();
    const sidebarBanner = this.#slots.sidebarBanner ?? null;
    // Il pannello cronologia aperto (non in modalità AI, dove la cronologia non si vede) e il suo documento.
    const historyPath = this.#historyOpen && shown !== 'ai' && this.#slots.historyPane ? this.#historyPath : null;
    const noticeKeyNow = [state.notices, state.doc?.path, aiState?.error, aiState?.errorOrigin, i18n.getState(), this.#sidebarOpen && !!sidebarBanner, modal, historyPath, !!settings];
    if (!noticeKeyNow.every((v, i) => v === this.#noticeKeyState[i])) {
      this.#noticeKeyState = noticeKeyNow;
      const locale = i18n.getState().locale;
      // All'apertura di un dialog si fotografa ciò che c'è già: è stato annunciato prima, non si ripete né si riepiloga.
      // Vale anche quando un dialog si chiude e un altro si apre nello stesso aggiornamento; gli eventi già differiti
      // restano da riepilogare alla chiusura (non diventano «già annunciati»).
      if (modal && modal !== this.#lastModal) {
        this.#known = new Set(state.notices.map((notice) => notice.id).filter((id) => !this.#deferred.has(id)));
        this.#aiKnown = aiState?.error && !this.#aiDeferred ? `${AI_ERROR_PREFIX}${aiState.error}` : null;
      }
      this.#lastModal = modal;
      const routes = noticeRoutes(state.notices, state.doc?.path ?? null, t, locale, true, { sidebarOpen: !!sidebarBanner, dialogOpen: !!modal, silenced: this.#silenced, known: this.#known, historyPath, settingsOpen: !!settings });
      for (const id of routes.announcedInDialog) this.#silenced.add(id);
      for (const id of routes.deferred) {
        this.#silenced.add(id);
        this.#deferred.add(id);
      }
      // Lo stesso insieme degli ID vivi: gli ID spariti dal registro non restano nei set.
      const live = new Set(state.notices.map((notice) => notice.id));
      for (const id of [...this.#silenced]) if (!live.has(id)) this.#silenced.delete(id);
      for (const id of [...this.#deferred]) if (!live.has(id)) this.#deferred.delete(id);
      const describe = (items: BannerItem[], control: HTMLElement | null | undefined) => items.map((item) => ({ ...item, describes: control ?? undefined }));
      parts.docBanner.items = routes.document;
      // Un errore AI arrivato col dialog aperto è differito come gli altri eventi non a rischio dati: muto, riepilogato alla chiusura.
      const aiItems = aiErrorItems(aiState?.error, aiState?.errorOrigin, t);
      if (modal && aiItems[0] && this.#aiSilenced !== aiItems[0].key && this.#aiKnown !== aiItems[0].key) {
        this.#aiSilenced = aiItems[0].key;
        this.#aiDeferred = aiItems[0].text;
      } else if (!aiItems[0]) this.#aiSilenced = null;
      parts.wsBanner.items = [...routes.workspace, ...aiItems.map((item) => ({ ...item, quiet: item.key === this.#aiSilenced }))];
      parts.saveAllBanner.items = describe(routes.saveAll, parts.saveAll);
      parts.historyBanner.items = describe(routes.history, parts.history);
      this.#renderHistoryPanelBanner(routes.historyPanel);
      if (settings) settings.saveAllNote = routes.settings;
      if (sidebarBanner) sidebarBanner.items = describe(routes.sidebar, this.#folderButton);
      this.#renderDialogBanner(modal, routes.dialog);
      if (!modal && (this.#deferred.size > 0 || this.#aiDeferred)) this.#publishDeferred(state, t, locale);
    }

    // Chiuse le impostazioni, il focus torna dove era prima di aprirle.
    if (this.#settingsWasOpen && !settingsOpen) {
      const previous = this.#focusBeforeSettings;
      this.#focusBeforeSettings = null;
      if (previous?.isConnected) previous.focus();
    }
    this.#settingsWasOpen = settingsOpen;

    // Ripristino chiesto in sola anteprima: parte appena l'editor c'è.
    const queued = this.#queuedRestore;
    if (queued && shown !== 'preview' && this.#slots.editorPane) {
      this.#queuedRestore = null;
      // Nel frattempo si è passati a un altro file: quella versione non riguarda più il documento.
      if (doc?.path === queued.path) queueMicrotask(() => void workspace.restoreVersion(queued.id));
    }
  }

  /** Esiti della cronologia dentro il pannello aperto: sopra il pannello, «Ripristina» (se c'è) li descrive. */
  #renderHistoryPanelBanner(items: BannerItem[]): void {
    const pane = this.#slots.historyPane;
    if (!pane || items.length === 0) {
      this.#historyPanelBanner?.remove();
      return;
    }
    if (!this.#historyPanelBanner) this.#historyPanelBanner = el('hmd-banner', { class: 'noteBanner', on: { 'hmd-banner-close': (event) => this.#closeBanner(event.detail.key) } });
    if (this.#historyPanelBanner.parentElement !== pane) pane.prepend(this.#historyPanelBanner);
    const restore = pane.querySelector<HTMLElement>('button.restore') ?? this.#parts?.history;
    this.#historyPanelBanner.items = items.map((item) => ({ ...item, describes: restore ?? undefined }));
  }

  /** Riga `alert` dentro il dialog modale attivo: nessun focus spostato, è l'unico canale live dell'evento. */
  #renderDialogBanner(modal: HTMLDialogElement | null, items: BannerItem[]): void {
    if (!modal || items.length === 0) {
      this.#dialogBanner?.remove();
      this.#dialogBanner = null;
      return;
    }
    if (!this.#dialogBanner) this.#dialogBanner = el('hmd-banner', { class: 'dialogBanner' });
    if (this.#dialogBanner.parentElement !== modal) {
      // Subito dopo il titolo, prima dei pulsanti: chi naviga col cursore virtuale la trova subito.
      const title = modal.querySelector(`[id="${modal.getAttribute('aria-labelledby') ?? ''}"]`);
      if (title) title.after(this.#dialogBanner);
      else modal.prepend(this.#dialogBanner);
    }
    this.#dialogBanner.items = items;
  }

  /** Riepilogo polite degli eventi differiti: un tick dopo la chiusura, quando il focus è già tornato. */
  #publishDeferred(state: WorkspaceState, t: I18nStore['t'], locale: Locale): void {
    const text = state.notices
      .filter((notice) => this.#deferred.has(notice.id))
      .map((notice) => t(noticeKey(notice.code, notice.params, locale) as MessageKey, notice.params))
      .concat(this.#aiDeferred ? [this.#aiDeferred] : [])
      .join(' ');
    this.#deferred.clear();
    this.#aiDeferred = '';
    const node = this.#parts?.deferredAnnounce;
    if (text && node) setTimeout(() => announce(node, text, true), ANNOUNCE_DELAY_MS);
  }

  #renderSidebar(aside: HTMLElement, workspace: Workspace, state: WorkspaceState, i18n: I18nStore): void {
    const t = i18n.t;
    const ai = this.#ai;
    const doc = state.doc;
    const aiMode = this.#shown === 'ai' && !!ai;
    const aiSidebar = this.#slot('aiSidebar', aiMode, () => {
      const sidebar = el('hmd-ai-sidebar', {
        on: {
          'hmd-ai-manage': () => this.#openSettings('ai-profiles'),
          'hmd-ai-sync-reactivate': () => this.#openSettings('ai-sync'),
          'hmd-ai-draft': (event) => void (this.#aiDraft = event.detail.text),
        },
      });
      // Prima dell'inserimento: il composer legge la bozza solo nascendo.
      sidebar.draft = this.#aiDraft;
      sidebar.getSelection = () => {
        const selected = this.#session.selection?.main;
        return selected && !selected.empty ? { from: selected.from, to: selected.to, originalText: this.#session.textLf.slice(selected.from, selected.to), status: 'valid' } : undefined;
      };
      return sidebar;
    });
    if (aiSidebar && ai) {
      assign(aiSidebar, 'controller', ai);
      assign(aiSidebar, 'text', doc?.text ?? '');
      assign(aiSidebar, 'selection', this.#aiSelection);
      assign(aiSidebar, 'syncNeedsPermission', !!this.#sync?.needsPermission);
      assign(aiSidebar, 'i18n', i18n);
      place(aside, [aiSidebar]);
      for (const name of ['treeHeader', 'folderNote', 'singleFileNote', 'sidebarBanner', 'newFile', 'search', 'orphans', 'tree'] as const) delete this.#slots[name];
      return;
    }
    const header = this.#slot('treeHeader', true, () =>
      el(
        'div',
        { class: 'sidebarHeader' },
        el('button', { class: 'iconButton tooltip', on: { click: () => this.#setSidebar(false) } }, icon('sidebarClose')),
        el('button', {
          class: 'folder tooltip',
          on: {
            click: () => {
              // Durante un cambio non se ne chiede un altro: solo la nota, e il focus resta sul pulsante.
              if (folderBlocker(this.#switchingFolder)) {
                this.#announceAgain.folder = this.#folderNote;
                this.#folderNote = true;
                this.#loop.update();
              } else emit(this, 'hmd-workspace-change-folder', null);
            },
          },
        }),
        el('button', { class: 'iconButton tooltip', on: { click: () => this.#onTreeAction('new-file', null) } }, icon('newFile')),
        el('button', { class: 'iconButton tooltip', on: { click: () => this.#onTreeAction('new-folder', null) } }, icon('newFolder')),
      ),
    )!;
    const [hide, folder, newFile, newFolder] = [...header.children] as HTMLButtonElement[];
    // Con un file singolo non c'è una cartella in cui creare: i pulsanti non ci sono (la nota dice perché).
    const single = !!this.#singleFile;
    newFile.hidden = single;
    newFolder.hidden = single;
    this.#slots.newFile = single ? undefined : newFile;
    for (const [button, label] of [[hide, t(this.#phone ? 'mobile.closeFiles' : 'sidebar.hide')], [newFile, t('file.new')], [newFolder, t('folder.new')]] as const) {
      toggleAttr(button, 'aria-label', true, label);
      toggleAttr(button, 'data-tooltip', true, label);
    }
    this.#folderButton = folder;
    setText(folder, state.name);
    // Con un file singolo il nome da solo sembra il file, non l'azione: il nome accessibile dice cosa fa.
    toggleAttr(folder, 'aria-label', !!this.#singleFile, t('sidebar.openOtherFileNamed', { file: this.#singleFile?.name ?? '' }));
    toggleAttr(folder, 'data-busy', !!folderBlocker(this.#switchingFolder), '');
    if (!folderBlocker(this.#switchingFolder)) this.#folderNote = false;
    const folderNote = this.#slot('folderNote', this.#folderNote, () => el('p', { class: 'note sidebarNote', role: 'status' }));
    if (folderNote) announce(folderNote, t('folder.opening'), this.#announceAgain.folder || !folderNote.isConnected);
    this.#announceAgain.folder = false;
    toggleAttr(folder, 'data-tooltip', true, t(single ? 'sidebar.openOtherFile' : 'sidebar.changeFolder'));
    const singleNote = this.#slot('singleFileNote', single, () => el('p', { class: 'singleFileNote' }));
    if (singleNote) setText(singleNote, t(isMemoryFile(this.#singleFile) ? 'singleFile.noteDownload' : 'singleFile.note'));
    const search = this.#slot('search', true, () => el('hmd-search-panel', { on: { 'hmd-search-open': (event) => void this.#openFile(event.detail.path, event.detail.terms) } }))!;
    assign(search, 'index', workspace.search);
    assign(search, 'indexRevision', state.indexRevision);
    assign(search, 'i18n', i18n);
    const orphans = this.#slot('orphans', this.#orphans.length > 0, () => el('section', { class: 'orphans' }, el('h2', { class: 'orphansTitle' })));
    if (orphans) this.#renderOrphans(orphans, doc?.path ?? null, t);
    else this.#orphanNodes.clear();
    const tree = this.#slot('tree', true, () =>
      el('hmd-file-tree', {
        on: { 'hmd-open': (event) => void this.#openFile(event.detail.path), 'hmd-tree-action': (event) => this.#onTreeAction(event.detail.action, event.detail.node) },
      }),
    )!;
    // Albero, file e bozze ricalcolati solo quando cambiano le voci (o la lingua), come gli useMemo di React.
    const memo = this.#memo;
    if (memo.treeEntries !== state.entries || memo.locale !== i18n.getState().locale) {
      memo.treeEntries = state.entries;
      memo.tree = buildTree(state.entries, i18n.getState().locale);
      memo.locale = i18n.getState().locale;
    }
    if (memo.drafts !== state.drafts) {
      memo.drafts = state.drafts;
      memo.draftSet = new Set(state.drafts);
    }
    assign(tree, 'nodes', memo.tree!);
    assign(tree, 'openPath', doc?.path ?? null);
    assign(tree, 'drafts', memo.draftSet!);
    assign(tree, 'singleFile', single);
    assign(tree, 'i18n', i18n);
    const sidebarBanner = this.#slot('sidebarBanner', true, () => el('hmd-banner', { class: 'noteBanner', on: { 'hmd-banner-close': (event) => this.#closeBanner(event.detail.key) } }))!;
    place(aside, [header, ...(folderNote ? [folderNote] : []), ...(singleNote ? [singleNote] : []), sidebarBanner, search, ...(orphans ? [orphans] : []), tree]);
    delete this.#slots.aiSidebar;
  }

  #renderOrphans(section: HTMLElement, openPath: string | null, t: I18nStore['t']): void {
    toggleAttr(section, 'aria-label', true, t('orphans.title'));
    setText(section.firstElementChild!, t('orphans.title'));
    const nodes = new Map<string, HTMLButtonElement>();
    for (const path of this.#orphans) {
      const button = this.#orphanNodes.get(path) ?? el('button', { class: 'orphan tooltip', on: { click: () => void this.#openFile(path) } }, path);
      toggleAttr(button, 'aria-current', openPath === path, 'true');
      toggleAttr(button, 'data-tooltip', true, t('orphans.recover', { path }));
      nodes.set(path, button);
    }
    this.#orphanNodes = nodes;
    place(section, [section.firstElementChild!, ...nodes.values()]);
  }

  #files(state: WorkspaceState): string[] {
    const memo = this.#memo;
    if (memo.filesEntries !== state.entries || !memo.files) {
      memo.filesEntries = state.entries;
      memo.files = state.entries.filter((e) => e.kind === 'file').map((e) => e.path);
    }
    return memo.files;
  }

  #getDocs = () => this.#workspace!.search.titles();
  #readBlob = (path: string) => this.#workspace!.readBlob(path);
  #saveImage = (file: File) => this.#workspace!.saveImage(file, file.name);

  #renderReview(review: HmdAiReview, state: WorkspaceState, ai: AiController, i18n: I18nStore): void {
    const doc = state.doc!;
    assign(review, 'controller', ai);
    assign(review, 'i18n', i18n);
    // Un oggetto nuovo a ogni render, come con React: la revisione rilegge allora `canAccept`, che dipende anche dallo
    // stato dello workspace (un conflitto spegne gli «accetta» dei blocchi). Confrontare i campi la lascerebbe ferma.
    review.doc = {
      path: doc.path,
      text: doc.text,
      resetKey: docKey(doc),
      session: this.#session,
      restore: doc.restore,
      readOnly: state.updating,
      getDocs: this.#getDocs,
      saveImage: this.#saveImage,
      docChanged: this.#docChanged,
      selectionChanged: this.#selectionChanged,
    };
  }

  #docChanged = (changes: ChangeDesc, texts: { before: string; after: string }) => {
    const workspace = this.#workspace!;
    const path = workspace.getState().doc?.path;
    if (path) this.#ai?.documentChanged(path, changes, false, texts);
    workspace.edit(texts.after);
  };
  #selectionChanged = (range: TextRange | null) => this.#onSelection(range);

  #renderPanes(panes: HTMLDivElement, workspace: Workspace, state: WorkspaceState, i18n: I18nStore): void {
    const t = i18n.t;
    const doc = state.doc!;
    const shown = this.#shown;
    toggleAttr(panes, 'data-mode', true, panesMode(shown, this.#historyOpen));
    const editorPane = this.#slot('editorPane', shown !== 'preview', () => el('section', { class: 'pane' }, this.#createEditor()));
    if (editorPane) {
      toggleAttr(editorPane, 'aria-label', true, t('pane.editor'));
      const editor = editorPane.firstElementChild as HmdEditor;
      assign(editor, 'text', doc.text);
      assign(editor, 'resetKey', docKey(doc));
      assign(editor, 'session', this.#session);
      assign(editor, 'restore', doc.restore);
      assign(editor, 'readOnly', state.updating);
      assign(editor, 'focusMode', this.#focusMode);
      assign(editor, 'focusUnit', this.#focusUnit);
      assign(editor, 'typewriter', this.#typewriter);
      assign(editor, 'getDocs', this.#getDocs);
      assign(editor, 'saveImage', this.#saveImage);
      assign(editor, 'i18n', i18n);
    }
    // La cronologia è per file (la `key` di React): un file nuovo, un pannello nuovo.
    if (this.#historyOpen && this.#historyPath !== doc.path) delete this.#slots.historyPane;
    const historyPane = this.#slot('historyPane', this.#historyOpen, () =>
      el(
        'section',
        { class: 'pane' },
        el('hmd-history-panel', {
          on: {
            'hmd-history-restore': (event) => this.#restoreVersion(event.detail.id),
            'hmd-history-close': () => {
              this.#historyOpen = false;
              this.#loop.update();
            },
          },
        }),
      ),
    );
    if (historyPane) {
      this.#historyPath = doc.path;
      toggleAttr(historyPane, 'aria-label', true, t('toolbar.history'));
      const history = historyPane.querySelector('hmd-history-panel') as HmdHistoryPanel;
      assign(history, 'workspace', workspace);
      assign(history, 'path', doc.path);
      assign(history, 'currentText', doc.text);
      assign(history, 'i18n', i18n);
    }
    const previewPane = this.#slot('previewPane', !this.#historyOpen && shown !== 'editor', () =>
      el(
        'section',
        { class: 'pane' },
        el('hmd-preview', {
          on: {
            'hmd-top-line': (event) => {
              this.#trackLine(event.detail.line);
              if (this.#shown === 'split') (this.#slots.editorPane?.firstElementChild as HmdEditor | undefined)?.scrollToLine(event.detail.line);
            },
            'hmd-open-wiki': (event) => {
              this.#highlight = NO_TERMS;
              this.#loop.update();
              void workspace.followWikiLink(event.detail.target);
            },
            'hmd-open': (event) => void this.#openFile(event.detail.path),
          },
        }),
      ),
    );
    if (previewPane) {
      toggleAttr(previewPane, 'aria-label', true, t('pane.preview'));
      const preview = previewPane.firstElementChild as HmdPreview;
      assign(preview, 'text', doc.text);
      assign(preview, 'path', doc.path);
      assign(preview, 'files', this.#files(state));
      assign(preview, 'config', state.config);
      assign(preview, 'readBlob', this.#readBlob);
      assign(preview, 'highlight', this.#highlight);
      assign(preview, 'i18n', i18n);
    }
    if (this.#carryLine && this.#phone) {
      const pane = (editorPane ?? previewPane)?.firstElementChild;
      if (pane && !this.#restoring.has(pane)) {
        this.#restoring.add(pane);
        this.#restoreLine(pane as HmdEditor | HmdPreview);
      }
    }
    place(panes, [...(editorPane ? [editorPane] : []), ...(historyPane ? [historyPane] : previewPane ? [previewPane] : [])]);
    if (this.#entryFocus && editorPane) {
      this.#entryFocus = false;
      const editor = editorPane.firstElementChild as HmdEditor;
      requestAnimationFrame(() => editor.focus());
    }
  }

  /** Finché il riquadro nuovo non è stato portato alla riga di prima, il suo scroll iniziale non la sovrascrive. */
  #trackLine(line: number): void {
    if (!this.#carryLine) this.#readLine = line;
  }

  /** A telefono Editor e Anteprima si alternano: il riquadro appena creato riparte dalla riga che si leggeva. */
  #restoreLine(pane: HmdEditor | HmdPreview): void {
    const line = this.#readLine;
    const settle = (): void => {
      pane.scrollToLine(line);
      requestAnimationFrame(() => (this.#carryLine = false));
    };
    if ('ready' in pane) void pane.ready().then(settle);
    else requestAnimationFrame(() => requestAnimationFrame(settle));
  }

  #createSettings(): HmdSettings {
    return el('hmd-settings', {
      on: {
        'hmd-settings-section': (event) => this.#route?.navigate({ view: 'settings', section: event.detail.section }),
        'hmd-settings-close': () => this.#route?.navigate({ view: 'workspace' }),
        'hmd-settings-autosave': (event) => {
          writePref('autosave', event.detail.autosave);
          this.#workspace?.setAutosave(event.detail.autosave);
        },
        'hmd-settings-text-width': (event) => {
          writePref('textWidth', event.detail.textWidth);
          this.#textWidth = event.detail.textWidth;
          this.#applyTextWidth();
          this.#loop.update();
        },
        'hmd-settings-focus': (event) => {
          // Solo se cambia davvero: con le impostazioni aperte sopra la vista senza editor, cambiare l'unità non rimostra la nota.
          if (event.detail.focus !== this.#focusMode) this.#setFocus(event.detail.focus);
          if (event.detail.typewriter !== this.#typewriter) {
            this.#typewriter = event.detail.typewriter;
            writePref('typewriter', event.detail.typewriter);
            this.#loop.update();
          }
          if (event.detail.unit !== this.#focusUnit) {
            this.#focusUnit = event.detail.unit;
            writePref('focusUnit', event.detail.unit);
            this.#loop.update();
          }
        },
        'hmd-settings-save-all': () => void this.#workspace?.saveAll('settings'),
        'hmd-banner-close': (event) => this.#closeBanner(event.detail.key),
      },
    });
  }

  #renderSettings(settings: HmdSettings, state: WorkspaceState, i18n: I18nStore): void {
    const route = this.#route!.getState();
    if (route.view === 'settings') assign(settings, 'section', route.section);
    assign(settings, 'ai', this.#ai);
    assign(settings, 'syncBinding', this.#sync);
    assign(settings, 'theme', this.#theme);
    assign(settings, 'autosave', state.autosave);
    assign(settings, 'textWidth', this.#textWidth);
    assign(settings, 'writing', { focus: this.#focusMode, unit: this.#focusUnit, typewriter: this.#typewriter });
    assign(settings, 'i18n', i18n);
  }

  // Bozze nel buffer di emergenza di file spariti dal disco: senza questa lista non si ritroverebbero.
  #watchOrphans(workspace: Workspace, state: WorkspaceState): void {
    const key = [state.status, state.indexRevision, state.entries, state.drafts];
    if (key.every((v, i) => v === this.#orphanKey[i])) return;
    this.#orphanKey = key;
    const request = ++this.#orphanRequest;
    if (state.status !== 'ready') return;
    void workspace.orphanDrafts().then((paths) => {
      if (request !== this.#orphanRequest || !this.isConnected) return;
      this.#orphans = paths;
      this.#loop.update();
    });
  }

  /** Riapre l'ultimo file della cartella, una volta. */
  #reopen(workspace: Workspace, state: WorkspaceState): void {
    if (this.#reopened || state.status !== 'ready') return;
    this.#reopened = true;
    const plan = reopenPlan(this.#singleFile?.name ?? readLastFile(this.#workspaceId), this.#files(state));
    // Dopo il render: aprire un file notifica, e una notifica dentro il render chiede solo un'altra passata.
    if (plan.kind === 'open') queueMicrotask(() => void this.#openFile(plan.path));
    else if (plan.kind === 'draft') {
      // Non scavalca un file che l'utente ha già aperto nel frattempo.
      void workspace.hasDraft(plan.path).then((has) => {
        if (has && !workspace.getState().doc && this.isConnected) void this.#openFile(plan.path);
      });
    }
  }

  /** Accesso perso: dialog bloccante finché il permesso non torna; se lo stato cambia per altre vie (o al distacco) si chiude. */
  #watchAccess(workspace: Workspace, state: WorkspaceState, i18n: I18nStore): void {
    const lost = state.status === 'access-lost';
    if (lost === !!this.#accessLost) return;
    if (!lost) {
      this.#accessLost?.abort();
      this.#accessLost = null;
      return;
    }
    const controller = (this.#accessLost = new AbortController());
    const handle = this.#handle;
    const file = this.#singleFile;
    // Dopo il render (come l'effetto di React): il dialog modale sposta il focus.
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      void showAccessLostDialog({
        folderName: state.name,
        t: i18n.t,
        signal: controller.signal,
        onResume: async () => {
          const granted = file ? !!(await file.requestAccess?.()) : !!handle && (await requestAccess(handle));
          if (granted) await workspace.resume();
          return granted;
        },
      });
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'hmd-workspace': HmdWorkspace;
  }
}
