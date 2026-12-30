import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PreviewRegistry } from '../core/preview.ts';
import { startRemotePreviews } from '../core/remotePreviews.ts';

const run = promisify(execFile);
const cli = fileURLToPath(new URL('../bin/preview.ts', import.meta.url));
const login = fileURLToPath(new URL('../ptyd/login/.zshenv', import.meta.url));
const key = randomBytes(16).toString('hex');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function until(check) {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise(resolve => { setTimeout(resolve, 20); });
  assert.ok(check());
}

// Joy on the user's Mac, with its socket where SSH would put it on the other one.
async function joy(t) {
  const home = await mkdtemp('/tmp/joy-remote-test-');
  const [control, files, sessions] = ['control', 'files', 'claude/sessions'].map(name => join(home, name));
  await Promise.all([control, sessions].map(folder => mkdir(folder, { recursive: true, mode: 0o700 })));
  await chmod(control, 0o700);
  await writeFile(join(control, `ssh-${key}`), 'left');
  const registry = new PreviewRegistry([files]);
  const [typed, published] = [[], []];
  const remote = await startRemotePreviews(control, files, registry, preview => published.push(preview), (...message) => typed.push(message));
  const link = `/tmp/joy-${key}.sock`;
  await symlink(join(control, 'remote.sock'), link);
  t.after(async () => {
    remote.close();
    registry.close();
    await rm(link);
    await rm(home, { recursive: true, force: true });
  });
  await writeFile(join(home, 'plan.md'), '# Plan');
  await writeFile(join(home, 'page.html'), '<p>Drawing</p>');
  const env = { ...process.env, LC_JOY: key, CLAUDE_CONFIG_DIR: join(home, 'claude'), CLAUDE_CODE_SESSION_ID: '00000000-0000-4000-8000-000000000012', JOY_HOME: join(home, 'none') };
  return { home, control, sessions, registry, typed, published, env };
}

test('a chat on another Mac shows its drawing here and gets the answer, pictures included', async t => {
  const { home, sessions, registry, typed, published, env } = await joy(t);
  await mkdir(join(home, 'bin'));
  await symlink('/bin/bash', join(home, 'bin', 'claude'));
  const claude = spawn(join(home, 'bin', 'claude'), ['-c', `while read file; do "${process.execPath}" "${cli}" "$file"; done; true`], { env });
  t.after(() => claude.kill());
  const state = status => writeFile(join(sessions, `${claude.pid}.json`), JSON.stringify({ status }));
  let said = '';
  claude.stdout.on('data', data => { said += data; });
  await state('waiting');
  claude.stdin.write(`${join(home, 'page.html')}\n`);
  await until(() => said.includes('End your turn'));
  assert.match(said, /on the Mac you are connected from/);
  const [preview] = registry.all();
  assert.deepEqual([published.length, preview.terminal, preview.files[0].name], [1, 'left', 'page.html']);

  assert.equal(await registry.select(preview.id, [], 'Bigger.\x1b[201~', [png.toString('base64')]), true);
  assert.equal(registry.all()[0].onItsWay, true);
  assert.deepEqual(typed, []);
  await state('busy');
  await until(() => !registry.all()[0].onItsWay);
  assert.equal(typed.length, 1);
  const [[terminal, text]] = typed;
  assert.equal(terminal, 'left');
  assert.match(text, /^My answer to your Joy preview [0-9a-f]{8}:\nBigger\./);
  assert.deepEqual(await readFile(text.match(/Attached image: (.+)$/)[1]), png);

  for (const version of [undefined, 2]) {
    said = '';
    claude.stdin.write(`${join(home, 'plan.md')}\n`);
    await until(() => said.includes('End your turn'));
    assert.equal(registry.all()[0].version, version);
  }
  assert.equal(registry.all().length, 2);

  // Another chat in the same terminal shows the same drawing, and ends first.
  const other = run(process.execPath, [cli, join(home, 'page.html')], { env: { ...env, CLAUDE_CODE_SESSION_ID: undefined } });
  await until(() => registry.all().length === 3);
  const kept = () => readdirSync(join(home, 'files')).length;
  assert.equal(kept(), 2);
  await registry.select(registry.all()[0].id, [], 'Fine.');
  await other;
  await until(() => registry.all().length === 2);
  assert.equal(kept(), 2);
  claude.stdin.end();
  await until(() => !registry.all().length && !kept());
});

test('without a chat, joy-preview waits and prints the answer', async t => {
  const { home, registry, env } = await joy(t);
  const command = run(process.execPath, [cli, join(home, 'page.html')], { env: { ...env, CLAUDE_CODE_SESSION_ID: undefined } });
  await until(() => registry.all().length);
  const [{ id, files }] = registry.all();
  await registry.select(id, [files[0].id], 'Yes.');
  assert.deepEqual(JSON.parse((await command).stdout), { status: 'selected', files: [{ position: 1, name: 'page.html' }], feedback: 'Yes.' });
});

test('a closed terminal and a missing file are refused, in words', async t => {
  const { home, control, registry, env } = await joy(t);
  await assert.rejects(run(process.execPath, [cli, join(home, 'none.html')], { env }), /none\.html/);
  await rm(join(control, `ssh-${key}`));
  await assert.rejects(run(process.execPath, [cli, join(home, 'page.html')], { env }), /That Joy terminal is closed/);
  assert.deepEqual(registry.all(), []);
});

test('only ssh to the Studio carries previews, and the key is gone afterwards', async t => {
  const { home, control, env } = await joy(t);
  await mkdir(join(home, 'path'));
  await writeFile(join(home, 'path', 'ssh'), '#!/bin/sh\nif [ "$1" = -G ]; then shift; echo "host $1"; exit; fi\necho "$LC_JOY $@"; cat "$CONTROL"/ssh-* 2>/dev/null; true\n', { mode: 0o755 });
  const connect = async host => (await run('/bin/zsh', ['-fc', `source "${login}"; _joy_terminal_ready; ssh ${host} date`], {
    env: { ...env, LC_JOY: '', HOME: home, JOY_HOME: home, CONTROL: control, JOY_TERMINAL: 'right', PATH: `${join(home, 'path')}:/usr/bin:/bin` },
  })).stdout;
  await rm(join(control, `ssh-${key}`));
  assert.equal(await connect('jserver'), ' jserver date\n');
  const carried = await connect('studio');
  const [, sent] = carried.match(/^([0-9a-f]{32}) /);
  assert.equal(carried, `${sent} -o SendEnv=LC_JOY -R /tmp/joy-${sent}.sock:${control}/remote.sock studio date\nright`);
  assert.equal(await connect('jserver'), ' jserver date\n');
});
