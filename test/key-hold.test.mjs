import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('keys typed while an answer goes in arrive after it, and another terminal does not wait', async t => {
  process.env.JOY_HOME = mkdtempSync(join(tmpdir(), 'joy-hold-'));
  const { PtyClient } = await import('../core/ptyclient.ts');
  const { typeIntoTerminal } = await import('../core/terminalSessions.ts');
  const typed = { left: [], right: [] };
  const daemon = createServer((socket) => {
    let rest = '';
    socket.setEncoding('utf8').on('data', (data) => {
      const lines = (rest + data).split('\n');
      rest = lines.pop();
      for (const { op, id, data: keys } of lines.map((line) => JSON.parse(line))) if (op === 'write') typed[id].push(keys);
      daemon.emit('lines');
    });
  }).listen(join(process.env.JOY_HOME, 'ptyd.sock'));
  await once(daemon, 'listening');
  const window = new PtyClient(() => {});
  t.after(() => { window.close(); daemon.close(); });
  await once(daemon, 'lines');

  const press = (id, data) => window.send({ op: 'write', id, data });
  const until = async (ready) => { while (!ready()) await once(daemon, 'lines', { signal: AbortSignal.timeout(3000) }); };
  press('left', 'v');
  await until(() => typed.left.length === 1);
  typeIntoTerminal('left', 'First.');
  press('left', 'a');
  typeIntoTerminal('left', 'Second.');
  press('left', 'r');
  press('right', 'x');
  await until(() => typed.right.length === 1);
  assert.ok(!typed.left.includes('a'));
  await until(() => typed.left.at(-1) === 'r');
  assert.deepEqual(typed.left, ['v', '\x1b[115;5u', '\x1b[200~First.\x1b[201~', '\r', 'a', '\x1b[115;5u', '\x1b[200~Second.\x1b[201~', '\r', 'r']);
});
