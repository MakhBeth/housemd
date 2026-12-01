import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

import base from './playwright.config.ts';
import type { AppOptions } from './support/app.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const PORT = 5174;

/**
 * Le stesse spec contro `vite` in sviluppo: con gli avvisi in console, che qui fanno fallire
 * il test (spec WC R18); fino alla fase 7 anche React con StrictMode, che montava due volte gli effetti. Restano fuori
 * gli snapshot (il riferimento è la build) e il test che trattiene `assets/index-*.js`, che in sviluppo
 * non esiste.
 */
export default defineConfig<AppOptions>({
  ...base,
  outputDir: '../test-results/dev',
  reporter: [['list'], ['html', { open: 'never', outputFolder: '../playwright-report/dev' }]],
  // Il `testIgnore` del progetto sostituisce quello globale: l'esclusione va ripetuta. Solo desktop: i
  // progetti mobile hanno la loro suite (`test:e2e:mobile`).
  testIgnore: ['**/visual.spec.ts'],
  projects: base.projects?.filter((project) => project.name === 'chromium').map((project) => ({
    ...project,
    testIgnore: [...[project.testIgnore ?? []].flat(), '**/visual.spec.ts'],
  })),
  grepInvert: /applies dark before the app starts/,
  use: { ...base.use, baseURL: `http://localhost:${PORT}`, failOnConsole: true },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    cwd: root,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
