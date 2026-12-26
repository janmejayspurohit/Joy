import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PreviewRegistry, startPreviewControl } from '../core/preview.ts';
import { claimTerminalPreview } from '../core/previewTerminal.ts';

const run = promisify(execFile);
const cliPath = fileURLToPath(new URL('../bin/preview.ts', import.meta.url));
const thread = '00000000-0000-4000-8000-000000000012';
const origin = { provider: 'codex', id: thread };

test('Codex preview feedback goes to its exact thread after its CLI has exited', async t => {
  const home = await mkdtemp('/tmp/joy-preview-terminal-');
  const directory = join(home, 'control');
  const path = join(home, 'choice.svg');
  const registry = new PreviewRegistry([home]);
  const queue = t.mock.fn(async () => {});
  const published = t.mock.fn();
  let control;
  t.after(async () => {
    await control?.close();
    await rm(home, { recursive: true, force: true });
  });
  await mkdir(directory, { mode: 0o700 });
  await writeFile(path, '<svg xmlns="http://www.w3.org/2000/svg" />');
  control = await startPreviewControl(join(directory, 'preview.sock'), registry, published, candidate => claimTerminalPreview(candidate, queue));

  const response = await run(process.execPath, [cliPath, path], {
    env: { PATH: process.env.PATH, JOY_HOME: home, CODEX_THREAD_ID: thread },
    timeout: 3000,
  });
  assert.match(response.stdout, /send you the answer as a new message/);
  const [gallery] = published.mock.calls[0].arguments;
  const files = [gallery.files[0].id];

  assert.equal(await registry.select(gallery.id, files, 'Keep this one.'), true);
  assert.equal(await registry.select(gallery.id, files, 'Keep this one.'), true);
  assert.equal(queue.mock.callCount(), 1);
  assert.deepEqual(queue.mock.calls[0].arguments, [
    thread,
    'My answer to your Joy preview:\nI picked 1. choice.svg.\nKeep this one.',
  ]);
});

test('native terminal delivery rejects malformed and unsupported origins', () => {
  assert.equal(claimTerminalPreview({ provider: 'codex', id: '--resume' }), undefined);
  assert.equal(claimTerminalPreview({ provider: 'claude', id: thread }), undefined);
  assert.equal(claimTerminalPreview({ room: 'main', agent: 'chatgpt' }), undefined);
});

test('native terminal delivery reports provider failure to its caller', async () => {
  const answer = claimTerminalPreview(origin, async () => { throw new Error('fixture queue unavailable'); });
  await assert.rejects(answer({ status: 'feedback', feedback: 'Try again.' }, { id: 'fixture', files: [] }), /fixture queue unavailable/);
});
