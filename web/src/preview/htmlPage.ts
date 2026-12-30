const HTML_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'";

export async function readSource(src: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(src, { signal, credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw new Error('Preview is unavailable.');
  return response.text();
}

// A page that can reach nothing outside itself. Joy's own script and styles come first, so the page's styles win.
export function sealPage(source: string, script: string, styles: string, runsScripts = true): string {
  const nonce = crypto.randomUUID();
  const allowed = runsScripts ? "'unsafe-inline'" : `'nonce-${nonce}'`;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HTML_POLICY}; script-src ${allowed}"><script nonce="${nonce}">${script}</script><style>${styles}</style>${source}`;
}
