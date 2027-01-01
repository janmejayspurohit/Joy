import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { APP_DIR } from '../scripts/build.mjs';
import { age, find } from '../web/src/stats/clips.ts';

const TEXT = 'public.utf8-plain-text';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DA8B8ABgAB/0qs4bcAAAAASUVORK5CYII=';

// A clipboard of its own, so the one of the Mac is never read or changed.
async function own(t) {
  const name = `joy-test-${process.pid}-${t.name.length}`;
  const board = async (script) => (await promisify(execFile)('/usr/bin/osascript', ['-l', 'JavaScript', '-e', `ObjC.import('AppKit'); const board = $.NSPasteboard.pasteboardWithName('${name}'); ${script}`])).stdout.trim();
  await board('board.clearContents;');
  const helper = spawn(join(APP_DIR, 'bin', 'joy-clipboard'), [name], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: helper.stdout })[Symbol.asyncIterator]();
  const list = async () => { helper.stdin.write('list\n'); return JSON.parse((await lines.next()).value); };
  assert.deepEqual(await list(), []);
  t.after(async () => { helper.kill(); await board('board.releaseGlobally;'); });
  return { name, helper, list, board, copy: (kinds) => board(`board.clearContents; ${Object.entries(kinds).map(([kind, text]) => `board.setStringForType(${JSON.stringify(text)}, '${kind}');`).join(' ')}`) };
}

test('the helper remembers what was copied, and puts it back with its formatting', async (t) => {
  const { helper, list, board, copy } = await own(t);
  await copy({ [TEXT]: 'first', 'public.html': '<b>first</b>' });
  assert.deepEqual((await list()).map(({ text }) => text), ['first']);
  await copy({ [TEXT]: 'second\nline' });
  await list();
  await copy({ [TEXT]: ' \n' });
  await copy({ [TEXT]: 'hunter2', 'org.nspasteboard.ConcealedType': '' });
  const clips = await list();
  assert.deepEqual(clips.map(({ text }) => text), ['second\nline', 'first']);
  assert.ok(Date.now() - clips[0].at < 5000);

  helper.stdin.write(`copy ${clips[1].id}\ncopy 99\ncopy x\n`);
  assert.deepEqual((await list()).map(({ text }) => text), ['first', 'second\nline']);
  assert.equal(await board(`['${TEXT}', 'public.html'].map((kind) => ObjC.unwrap(board.stringForType(kind))).join(' ')`), 'first <b>first</b>');

  await copy({ [TEXT]: 'second\nline' });
  assert.deepEqual((await list()).map(({ text }) => text), ['second\nline', 'first']);
  helper.stdin.write('clear\n');
  assert.deepEqual(await list(), []);
  helper.stdin.end();
  assert.deepEqual(await once(helper, 'close'), [0, null]);
});

test('the helper keeps pictures with a small one to show, files as files, and only as many as it should', async (t) => {
  const { name, helper, list, board, copy } = await own(t);
  await board(`board.clearContents; board.setDataForType($.NSData.alloc.initWithBase64EncodedStringOptions('${PNG}', 0), 'public.png');`);
  const [{ text, picture }] = await list();
  assert.deepEqual([text, picture.width, picture.height], ['', 2, 1]);
  assert.ok(Buffer.from(picture.png, 'base64').subarray(1, 4).equals(Buffer.from('PNG')));
  await copy({ 'public.file-url': 'file:///Applications/Some%20App.app', [TEXT]: 'Some App.app' });
  const [file, { id }] = await list();
  assert.equal(file.text, '/Applications/Some App.app');
  helper.stdin.write(`copy ${id}\n`);
  await list();
  assert.equal(await board("ObjC.unwrap(board.dataForType('public.png').base64EncodedStringWithOptions(0))"), PNG);

  // One program that copies 52 times, each time after the helper has seen the last one.
  const many = spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', `ObjC.import('AppKit'); const board = $.NSPasteboard.pasteboardWithName('${name}');
    const input = $.NSFileHandle.fileHandleWithStandardInput, output = $.NSFileHandle.fileHandleWithStandardOutput;
    for (let i = 1; i <= 52; i++) { board.clearContents; board.setStringForType('number ' + i, '${TEXT}'); output.writeData($('copied').dataUsingEncoding(4)); input.availableData; }`], { stdio: ['pipe', 'pipe', 'inherit'] });
  for await (const _ of many.stdout) { await list(); many.stdin.write('next'); }
  const clips = await list();
  assert.deepEqual([clips.length, clips[0].text, clips[49].text], [50, 'number 52', 'number 3']);
  helper.stdin.write('keep 20\n');
  const fewer = await list();
  assert.deepEqual([fewer.length, fewer[0].text, fewer[19].text], [20, 'number 52', 'number 33']);
});

test('a clip shows the line with the searched words, and how old it is', () => {
  assert.deepEqual(find('  one\n\ntwo\nthree', ''), { before: '', match: '', after: 'one', more: 2 });
  assert.deepEqual(find('one\nTwo words', 'two'), { before: '', match: 'Two', after: ' words', more: 1 });
  assert.equal(find('one', 'four'), undefined);
  assert.deepEqual(find(`${'x'.repeat(50)} git log`, 'git'), { before: '…xxxxxxxxx ', match: 'git', after: ' log', more: 0 });
  assert.deepEqual([0, 59_999, 60_000, 59 * 60_000, 3_600_000, 90_000_000].map(age), ['now', 'now', '1 min', '59 min', '1 h', '1 d']);
});
