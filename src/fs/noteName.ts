/** Nome del file di una nota nuova, ricavato dalla prima riga (mai per un file aperto: quello tiene il suo nome). */

const MAX_LENGTH = 60;
const FORBIDDEN = /[/\\:*?"<>|\u0000-\u001f]/g;

const two = (n: number) => String(n).padStart(2, '0');

export function noteName(text: string, now: Date): string {
  const line = text.split('\n').map((l) => l.replace(/^[\s#]+/, '').replace(FORBIDDEN, '').replace(/\s+/g, ' ').trim()).find((l) => l !== '');
  const title = line?.slice(0, MAX_LENGTH).trim();
  if (title) return `${title}.md`;
  return `nota-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}.md`;
}
