export type FileTarget = { path: string; line?: number; column?: number };
export type FoundLink = { start: number; end: number; url?: string; file?: FileTarget };

const URL_TEXT = /https?:\/\/[^\s"'<>`{}|\\^]+/g;
const SEGMENT = String.raw`(?:[\w.@+$-]|\[[\w.-]+\]|\([\w.-]+\)(?=\/))+`;
const POSITION = String.raw`(?::(\d+)(?::(\d+))?|\((\d+),(\d+)\))?`;
const FILE_TEXT = new RegExp(String.raw`(?<![\w.@+$~/-])((?:~\/|\/|(?:\.{1,2}\/)+)?${SEGMENT}(?:\/${SEGMENT})*)${POSITION}`, 'g');
const BARE_NAME = /^[^@/]*[^@/.]\.[a-z]\w{0,9}$|^\.\w[\w.-]+$/i;
const LINK_TARGET = /^([^?#]+?)(?:#L?(\d+).*|:(\d+)(?::(\d+))?)?$/i;

function trimAddress(address: string): string {
  let url = address;
  for (;;) {
    const last = url.at(-1) ?? '';
    const unopened = (last === ')' && url.split('(').length < url.split(')').length) || (last === ']' && url.split('[').length < url.split(']').length);
    if (!unopened && !'.,;:!?'.includes(last)) return url;
    url = url.slice(0, -1);
  }
}

function target(path: string, line?: string, column?: string): FileTarget {
  return { path, ...(line && { line: Number(line) }), ...(column && { column: Number(column) }) };
}

export function findLinks(text: string): FoundLink[] {
  const links: FoundLink[] = [];
  const rest = text.replace(URL_TEXT, function web(address: string, start: number): string {
    const url = trimAddress(address);
    links.push({ start, end: start + url.length, url });
    return ' '.repeat(address.length);
  });
  for (const match of rest.matchAll(FILE_TEXT)) {
    const [whole, raw, line, column, lineInParens, columnInParens] = match;
    const placed = whole.length > raw.length;
    const path = placed ? raw : raw.replace(/\.+$/, '');
    if (!path || (!path.includes('/') && !BARE_NAME.test(path))) continue;
    const end = match.index + (placed ? whole.length : path.length);
    links.push({ start: match.index, end, file: target(path, line ?? lineInParens, column ?? columnInParens) });
  }
  return links.sort((a, b) => a.start - b.start);
}

export function fileLink(href: string | undefined): FileTarget | undefined {
  if (!href || /^(?:#|\/\/)/.test(href)) return undefined;
  const local = href.replace(/^file:\/\/(?:localhost)?(?=\/)/i, '');
  if (/^[a-z][\w+.-]*:(?!\d)/i.test(local)) return undefined;
  const match = LINK_TARGET.exec(local);
  if (!match) return undefined;
  const [, path, anchor, line, column] = match;
  try {
    return target(decodeURIComponent(path), anchor ?? line, column);
  } catch {
    return target(path, anchor ?? line, column);
  }
}

export async function existingFiles(cwd: string, paths: string[]): Promise<(string | undefined)[]> {
  return await window.joy?.findFiles?.(cwd, paths) ?? [];
}

export function openFile(path: string, line?: number, column?: number): void {
  window.joy?.openFile?.(path, line, column);
}

export function openUrl(url: string): void {
  window.open(url, '_blank', 'noreferrer');
}
