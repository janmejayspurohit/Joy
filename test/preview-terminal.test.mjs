import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ClaudeMessages, messageKeys } from '../core/claudeMessages.ts';
import { PreviewRegistry, startPreviewControl } from '../core/preview.ts';

const run = promisify(execFile);
const cliPath = fileURLToPath(new URL('../bin/preview.ts', import.meta.url));
const session = '00000000-0000-4000-8000-000000000012';

async function folder(t) {
  const home = await mkdtemp('/tmp/joy-preview-terminal-');
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

// What Claude keeps for each chat, and what Joy typed into the terminals.
async function claudeChat(t) {
  const sessions = await folder(t);
  const typed = [];
  const claude = new ClaudeMessages((terminal, text) => typed.push([terminal, ...messageKeys(text)]), sessions);
  t.after(() => claude.forget(42));
  const state = status => writeFile(join(sessions, '42.json'), JSON.stringify({ status }));
  return { claude, typed, state };
}

async function until(check) {
  for (let i = 0; i < 100 && !check(); i += 1) await new Promise(resolve => { setTimeout(resolve, 20); });
}

test('an answer is typed into an idle Claude chat, then entered', async t => {
  const { claude, typed, state } = await claudeChat(t);
  assert.equal(await claude.canReach(42), false);
  await state('idle');
  assert.equal(await claude.canReach(42), true);

  claude.send({ pid: 42, terminal: 'left' }, 'I picked 2.\nMake it\x1b[201~ bigger.');
  await until(() => typed.length);
  assert.deepEqual(typed, [['left', '\x1b[115;5u', '\x1b[200~I picked 2. Make it [201~ bigger.\x1b[201~', '\r']]);
});

test('answers wait while Claude asks something, or in a state Joy does not know, then all arrive in order', async t => {
  const { claude, typed, state } = await claudeChat(t);
  await state('waiting');
  const chat = { pid: 42, terminal: 'left' };
  claude.send(chat, 'First answer.');
  claude.send(chat, 'Another preview.');
  claude.send(chat, 'Second answer.');
  await state('something new');
  await new Promise(resolve => { setTimeout(resolve, 300); });
  assert.deepEqual(typed, []);

  await state('busy');
  await until(() => typed.length);
  assert.deepEqual(typed, [['left', '\x1b[115;5u', '\x1b[200~First answer. Another preview. Second answer.\x1b[201~', '\r']]);
});

test('an answer arrives at once while Claude works, and while its background command runs', async t => {
  const { claude, typed, state } = await claudeChat(t);
  for (const working of ['busy', 'shell']) {
    await state(working);
    await claude.send({ pid: 42, terminal: 'left' }, 'I picked 1.');
    assert.deepEqual(typed.splice(0), [['left', '\x1b[115;5u', '\x1b[200~I picked 1.\x1b[201~', '\r']]);
  }
});

test('the chat that ran joy-preview is found, with its terminal, and gets each answer', async t => {
  const home = await folder(t);
  process.env.JOY_HOME = home;
  const { findChat, previewOwner } = await import('../core/previewTerminal.ts');
  const { claude, typed, state } = await claudeChat(t);
  const terminals = createServer(socket => socket.once('data', () => socket.write(`${JSON.stringify({
    ev: 'resume-snapshot', terminals: [{ id: 'right', resume: { provider: 'claude', id: session } }],
  })}\n`)));
  terminals.listen(join(home, 'ptyd.sock'));
  await once(terminals, 'listening');
  t.after(() => terminals.close());

  // A shell started by a program named claude, as joy-preview is.
  await symlink('/bin/bash', join(home, 'claude'));
  const program = spawn(join(home, 'claude'), ['-c', '/bin/sh -c "echo \\$\\$; exec sleep 30"; true']);
  const [shell] = await once(program.stdout, 'data', { signal: AbortSignal.timeout(3000) });
  t.after(() => { process.kill(Number(shell)); program.kill(); });
  const chat = await findChat({ parent: Number(shell), claude: session });
  assert.deepEqual(chat, { pid: program.pid, session: { provider: 'claude', id: session }, terminal: 'right' });
  assert.equal((await previewOwner(chat, claude)).answer, undefined);

  await state('idle');
  const { answer, terminal } = await previewOwner({ ...chat, pid: 42 }, claude);
  assert.equal(terminal, 'right');
  const gallery = { id: session, files: [], opened: 0 };
  const picked = { status: 'selected', files: [{ position: 1, name: 'choice.svg' }], feedback: 'Keep this one.' };
  answer(picked, gallery);
  await until(() => typed.length === 1);
  answer({ status: 'feedback', feedback: 'No, bigger.' }, { ...gallery, answers: [{ time: 0, result: picked }] });
  await until(() => typed.length === 2);
  assert.deepEqual(typed.map(([, , text]) => text), [
    '\x1b[200~My answer to your Joy preview 00000000: I picked 1. choice.svg. Keep this one.\x1b[201~',
    '\x1b[200~My new answer to your Joy preview 00000000, instead of my last one: No, bigger.\x1b[201~',
  ]);
});

test('comments sent on a plan while Claude works all arrive, and approving says so', async t => {
  process.env.JOY_HOME = await folder(t);
  const { previewOwner } = await import('../core/previewTerminal.ts');
  const { claude, typed, state } = await claudeChat(t);
  await state('waiting');
  const { answer } = await previewOwner({ pid: 42, session: { provider: 'claude', id: session }, terminal: 'left' }, claude);
  const plan = { id: session, files: [{ id: 'file', name: 'plan.md', kind: 'markdown' }], opened: 0 };
  const comments = { status: 'feedback', feedback: 'On “Step 1”: Shorter.' };
  answer(comments, plan);
  answer({ status: 'selected', files: [{ position: 1, name: 'plan.md' }], feedback: 'On “Step 2”: Skip it.' }, { ...plan, answers: [{ time: 0, result: comments }] });
  await state('idle');
  await until(() => typed.length);
  assert.deepEqual(typed.map(([, , text]) => text), ['\x1b[200~My comments on your plan (Joy preview 00000000): On “Step 1”: Shorter. '
    + 'I approve your plan (Joy preview 00000000). Go ahead. On “Step 2”: Skip it.\x1b[201~']);
});

test('a Codex answer goes to its exact thread after joy-preview has exited, and a failure is reported', async t => {
  const home = await folder(t);
  process.env.JOY_HOME = home;
  const { previewOwner } = await import('../core/previewTerminal.ts');
  await mkdir(join(home, 'control'), { mode: 0o700 });
  await writeFile(join(home, 'choice.svg'), '<svg xmlns="http://www.w3.org/2000/svg" />');
  const registry = new PreviewRegistry([home]);
  const queue = t.mock.fn(async () => {});
  const control = await startPreviewControl(join(home, 'control', 'preview.sock'), registry, () => {},
    caller => previewOwner({ session: { provider: 'codex', id: caller.codex } }, undefined, queue));
  t.after(() => control.close());

  const { stdout } = await run(process.execPath, [cliPath, join(home, 'choice.svg')], {
    env: { PATH: process.env.PATH, JOY_HOME: home, CODEX_THREAD_ID: session }, timeout: 3000,
  });
  assert.match(stdout, /send you the answer as a new message/);
  const [gallery] = registry.all();
  assert.equal(await registry.select(gallery.id, [gallery.files[0].id], 'Keep this one.'), true);
  assert.deepEqual(queue.mock.calls[0].arguments, [session, `My answer to your Joy preview ${gallery.id.slice(0, 8)}:\nI picked 1. choice.svg.\nKeep this one.`]);

  queue.mock.mockImplementation(async () => { throw new Error('fixture queue unavailable'); });
  await assert.rejects(registry.select(gallery.id, [], 'Try again.'), /fixture queue unavailable/);
});
