import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import electron from 'electron';
import { APP_DIR, buildServices } from '../scripts/build.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));

// Runs the real service manager, page server, Core and daemon inside Electron. No window opens.
const SCENARIO = `
import { app, net } from 'electron';
import { writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { Services } from '${REPO}shell/services.ts';
import { registerUiScheme, serveUi } from '${REPO}shell/uiProtocol.ts';
import { PTYD_SOCK, ensureDirs } from '${REPO}core/paths.ts';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const result = {};
async function until(check) { for (let i = 0; i < 100; i += 1) { const value = await check().catch(() => undefined); if (value) return value; await wait(50); } throw new Error('timed out'); }
function terminals(request) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(PTYD_SOCK);
    socket.on('error', reject);
    let received = '';
    socket.setEncoding('utf8').on('data', (chunk) => {
      received += chunk;
      const list = received.split('\\n').slice(0, -1).map((line) => JSON.parse(line)).find((m) => m.ev === 'list');
      if (list) { socket.destroy(); resolve(list.terms.map((t) => t.id)); }
    });
    if (request) socket.write(JSON.stringify(request) + '\\n');
    socket.write('{"op":"list"}\\n');
  });
}
function hello({ port, token }) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://127.0.0.1:' + port);
    socket.onerror = () => reject(new Error('refused'));
    socket.onopen = () => socket.send(JSON.stringify({ t: 'hello', token }));
    socket.onmessage = (m) => { socket.close(); resolve(JSON.parse(m.data).t); };
  });
}
// Electron would otherwise show an error dialog and wait for a click.
process.on('uncaughtException', (error) => { console.error(error); app.exit(1); });
app.dock?.hide();
ensureDirs();
app.setPath('userData', join(process.env.JOY_HOME, 'browser'));
registerUiScheme();
app.whenReady().then(async () => {
  serveUi(process.env.WEB);
  const status = async (url) => (await net.fetch(url)).status;
  result.page = await (await net.fetch('joy://app/')).text();
  result.outside = [await status('joy://app/..%2fsecret.txt'), await status('joy://other/index.html')];

  const services = new Services(process.env.APP_DIR);
  const link = await services.start();
  result.openFullScreen = link.openFullScreen;
  result.hello = await hello(link);
  await terminals({ op: 'open', id: 'kept', cmd: 'sleep 60' });

  services.restartCore();
  await wait(100);
  result.afterCoreRestart = await until(() => hello(link));
  result.keptAfterCoreRestart = await terminals();

  services.stop({ keepTerminals: true });
  await wait(300);
  result.keptAfterWindowRestart = await terminals();
  const next = new Services(process.env.APP_DIR);
  await next.start();
  result.adopted = await terminals();
  next.stop({ keepTerminals: false });
  await wait(300);
  result.daemonAfterQuit = await terminals().then(() => 'running', () => 'stopped');
}).catch((error) => { result.error = String(error?.stack ?? error); }).finally(() => {
  writeFileSync(join(process.env.JOY_HOME, 'result.json'), JSON.stringify(result));
  app.exit(0);
});
`;

test('Core and the terminals survive the restarts they should, and a quit ends everything', { timeout: 20000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'joy-services-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const web = mkdtempSync(join(tmpdir(), 'joy-web-'));
  t.after(() => rmSync(web, { recursive: true, force: true }));
  writeFileSync(join(web, 'index.html'), 'the page');
  writeFileSync(join(tmpdir(), 'secret.txt'), 'secret');
  t.after(() => rmSync(join(tmpdir(), 'secret.txt'), { force: true }));
  await buildServices();
  const main = join(home, 'main.cjs');
  await build({ stdin: { contents: SCENARIO, resolveDir: REPO, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: main });
  const run = spawn(electron, [main], { env: { ...process.env, JOY_HOME: home, APP_DIR, WEB: web }, stdio: ['ignore', 'ignore', 'pipe'] });
  let errors = '';
  run.stderr.on('data', (chunk) => { errors += chunk; });
  await new Promise((resolve) => { run.once('close', resolve); });
  const result = JSON.parse(readFileSync(join(home, 'result.json'), 'utf8'));
  assert.equal(result.error, undefined, `${result.error}\n${errors}`);
  assert.deepEqual(result, {
    page: 'the page', outside: [404, 404], openFullScreen: true, hello: 'hello', afterCoreRestart: 'hello',
    keptAfterCoreRestart: ['kept'], keptAfterWindowRestart: ['kept'], adopted: ['kept'], daemonAfterQuit: 'stopped',
  });
});
