import { net, protocol } from 'electron';
import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP_ORIGIN } from './desktopPolicy.ts';

const { protocol: scheme, host } = new URL(APP_ORIGIN);

export function uiFile(root: string, address: string): string | undefined {
  const url = new URL(address);
  if (url.host !== host) return undefined;
  const file = normalize(join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
  return file.startsWith(root + sep) ? file : undefined;
}

// Must run before Electron is ready. A standard scheme gives the page a stable origin, which its saved layout depends on.
export function registerUiScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: scheme.slice(0, -1), privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
}

export function serveUi(root: string): void {
  protocol.handle(scheme.slice(0, -1), function serve(request) {
    const file = uiFile(root, request.url);
    return file ? net.fetch(pathToFileURL(file).href) : new Response(null, { status: 404 });
  });
}
