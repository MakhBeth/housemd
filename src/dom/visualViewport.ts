/** La parte di `VisualViewport` che serve: altezza visibile e scarto dall'alto del layout viewport. */
export interface VisualViewportLike extends EventTarget {
  height: number;
  offsetTop: number;
}

/**
 * Scrive su `target` l'area davvero visibile (`--vv-height`) e il suo scarto (`--vv-offset`): con la tastiera
 * virtuale il layout viewport non si accorcia (iOS) e il fondo della pagina resta coperto. Senza `visualViewport`
 * non fa nulla. Restituisce la funzione che stacca gli ascoltatori e toglie le proprietà.
 */
export function trackVisualViewport(target: HTMLElement, vv: VisualViewportLike | null | undefined = window.visualViewport): () => void {
  if (!vv) return () => {};
  const write = (): void => {
    target.style.setProperty('--vv-height', `${vv.height}px`);
    target.style.setProperty('--vv-offset', `${vv.offsetTop}px`);
  };
  write();
  vv.addEventListener('resize', write);
  vv.addEventListener('scroll', write);
  return () => {
    vv.removeEventListener('resize', write);
    vv.removeEventListener('scroll', write);
    target.style.removeProperty('--vv-height');
    target.style.removeProperty('--vv-offset');
  };
}
