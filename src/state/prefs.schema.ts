import * as z from 'zod/mini';

import { WIDTH_LIMITS, type Mode } from '../elements/workspace/layout';

/**
 * Preferenze in localStorage che prima si leggevano senza controllo (`JSON.parse(raw) as T`). Un
 * valore di un'altra versione o modificato a mano ricade sul default invece di rompere la griglia.
 * Tema, lingua, autosalvataggio e larghezza del testo hanno già i loro parse* e restano lì.
 */
export const PREFS = {
  mode: { schema: z.enum(['editor', 'split', 'preview', 'ai'] as const satisfies readonly Mode[]), fallback: 'split' as Mode },
  sidebarOpen: { schema: z.boolean(), fallback: true },
  sidebarWidth: { schema: z.number(), fallback: WIDTH_LIMITS.sidebar.initial },
  aiSidebarWidth: { schema: z.number(), fallback: WIDTH_LIMITS.ai.initial },
  focusMode: { schema: z.boolean(), fallback: false },
  focusUnit: { schema: z.enum(['paragraph', 'sentence'] as const), fallback: 'paragraph' as 'paragraph' | 'sentence' },
  typewriter: { schema: z.boolean(), fallback: false },
  aiProfile: { schema: z.string(), fallback: '' },
  documentToolbar: { schema: z.object({ tools: z.object({ counter: z.boolean() }) }), fallback: { tools: { counter: true } } as DocumentToolbarPref },
} as const;

/** Barra strumenti di documento: un booleano per tool (registro in `src/editor/documentTools.ts`). */
export type DocumentToolbarPref = { tools: { counter: boolean } };

export type PrefKey = keyof typeof PREFS;
export type PrefValue<K extends PrefKey> = z.output<(typeof PREFS)[K]['schema']>;

/** Ultimo file aperto per cartella (`lastFile:<workspaceId>`). */
export const LAST_FILE = z.nullable(z.string());
