// Builds everything Joy runs into dist/app, laid out exactly as it ships inside Joy.app.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, statSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as bundle } from 'esbuild';
import { build as buildWeb } from 'vite';
import { showSteps } from './steps.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
export const APP_DIR = join(REPO, 'dist', 'app');

const common = { bundle: true, platform: 'node', target: 'node24', logLevel: 'silent', absWorkingDir: REPO };
// ws and node-pty are CommonJS, so the module bundles need a require.
const banner = { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" };

/** Runs a command quietly and returns what it printed. When it fails, the error carries that as `output`. */
export async function run(command, args, onOutput = () => {}) {
  const child = spawn(command, args, { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (text) => {
      output += text;
      onOutput(output);
    });
  }
  const [code] = await once(child, 'close');
  if (code !== 0) throw Object.assign(new Error(`${command} exited with ${code}`), { output });
  return output.trim();
}

export async function joyVersion() {
  return JSON.parse(await readFile(join(REPO, 'package.json'), 'utf8')).version;
}

export async function buildShell() {
  await bundle({ ...common, entryPoints: { main: 'shell/main.ts', preload: 'shell/preload.ts' }, outdir: APP_DIR, format: 'cjs', outExtension: { '.js': '.cjs' }, external: ['electron'] });
}

export async function buildServices() {
  await bundle({ ...common, entryPoints: { core: 'core/main.ts', ptyd: 'ptyd/daemon.ts', preview: 'bin/preview.ts' }, outdir: APP_DIR, format: 'esm', outExtension: { '.js': '.mjs' }, external: ['node-pty', 'bufferutil', 'utf-8-validate'], banner });
}

/** Returns whether it had to compile. */
async function swift(source, name, inputs = [], args = []) {
  const out = join(APP_DIR, 'bin', name);
  if (existsSync(out) && [source, ...inputs].every((input) => statSync(join(REPO, input)).mtimeMs < statSync(out).mtimeMs)) return false;
  await run('/usr/bin/swiftc', ['-parse-as-library', '-O', source, ...args, '-o', out]);
  return true;
}

async function copyStatic() {
  await writeFile(join(APP_DIR, 'package.json'), JSON.stringify({ name: 'joy', productName: 'Joy', version: await joyVersion(), main: 'main.cjs' }));
  await cp(join(REPO, 'ptyd', 'login'), join(APP_DIR, 'login'), { recursive: true });
  await Promise.all(['joy', 'joy-preview', 'stayup'].map((name) => cp(join(REPO, 'bin', name), join(APP_DIR, 'bin', name))));
  await Promise.all(['sharingan.png', 'rasengan.png'].map((name) => cp(join(REPO, 'shell', 'assets', name), join(APP_DIR, 'icons', name))));
  const pty = join('node_modules', 'node-pty');
  await Promise.all(['package.json', 'lib', join('prebuilds', 'darwin-arm64')].map((part) => cp(join(REPO, pty, part), join(APP_DIR, pty, part), { recursive: true })));
}

async function buildHelpers() {
  const compiled = await Promise.all([
    swift('ear/JoyEar.swift', 'joy-ear'),
    swift('ear/JoyLocate.swift', 'joy-locate', ['ear/JoyLocate.plist'], ['-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', 'ear/JoyLocate.plist']),
  ]);
  return compiled.includes(true) ? 'compiled' : 'no change';
}

export async function buildApp({ web = true, step = (_name, task) => task() } = {}) {
  await mkdir(join(APP_DIR, 'bin'), { recursive: true });
  await Promise.all([
    web && step('Window', async () => { await buildWeb({ configFile: join(REPO, 'web', 'vite.config.ts'), logLevel: 'warn' }); }),
    step('Terminals', async () => { await Promise.all([buildShell(), buildServices(), copyStatic()]); }),
    step('Helpers', buildHelpers),
  ]);
}

if (import.meta.main) {
  const name = `Joy ${await joyVersion()}`;
  await showSteps(name, ['Window', 'Terminals', 'Helpers'], async (step) => {
    await buildApp({ step });
    return [`${name} is built`];
  });
}
