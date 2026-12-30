import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PreviewRegistry, startPreviewControl } from '../core/preview.ts';

const previewCli = fileURLToPath(new URL('../bin/preview.ts', import.meta.url));
const run = promisify(execFile);

async function fixture(t) {
  const home = await mkdtemp('/tmp/joy-preview-delivery-');
  const controlDir = join(home, 'control');
  const files = ['first.svg', 'second.svg'].map(name => join(home, name));
  let control;
  t.after(async () => {
    await control?.close();
    await rm(home, { recursive: true, force: true });
  });
  await mkdir(controlDir, { mode: 0o700 });
  await Promise.all(files.map(file => writeFile(file, '<svg xmlns="http://www.w3.org/2000/svg" />')));
  const path = join(controlDir, 'preview.sock');
  const registry = new PreviewRegistry([home]);
  t.after(() => registry.close());
  return {
    home, files, path, registry,
    async listen(publish, identify) {
      control = await startPreviewControl(path, registry, publish, identify);
    },
  };
}

async function submit(path, command) {
  const peer = createConnection(path);
  try {
    await once(peer, 'connect', { signal: AbortSignal.timeout(3000) });
    peer.write(`${JSON.stringify(command)}\n`);
    peer.setEncoding('utf8');
    let response = '';
    for await (const data of peer) response += data;
    return JSON.parse(response);
  } finally {
    peer.destroy();
  }
}

test('a page brings its title along, and other files only their names', async t => {
  const { home, files, registry } = await fixture(t);
  const [titled, untitled] = ['titled.html', 'untitled.html'].map(name => join(home, name));
  await writeFile(titled, '<!doctype html>\n<title>\n  Tea &amp; biscuits\n</title><p>Hello</p>');
  await writeFile(untitled, '<p>Hello</p>');
  const gallery = await registry.open([titled, untitled, files[0]]);
  assert.deepEqual(gallery.files.map(({ title }) => title), ['Tea &amp; biscuits', undefined, undefined]);
});

test('an answered preview stays, and every new answer to it is delivered', async t => {
  const { files, registry } = await fixture(t);
  const answer = t.mock.fn();
  const gallery = await registry.open(files, { answer });
  const [first, second] = gallery.files;
  assert.equal(await registry.select(gallery.id, [first.id, first.id], 'Try again.'), false);
  assert.equal(answer.mock.callCount(), 0);

  assert.equal(await registry.select(gallery.id, [second.id], '  Keep this one.  '), true);
  const picked = { status: 'selected', files: [{ position: 2, name: 'second.svg' }], feedback: 'Keep this one.' };
  assert.deepEqual(registry.selection(gallery.id), picked);
  const [{ answers, ...rest }] = registry.all();
  assert.deepEqual([rest, answers.map(({ result }) => result)], [{ ...gallery, seen: true }, [picked]]);

  assert.equal(await registry.select(gallery.id, [first.id]), true);
  assert.deepEqual(answer.mock.calls.map(({ arguments: [result, { answers: earlier }] }) => [result, earlier]), [
    [picked, undefined],
    [{ status: 'selected', files: [{ position: 1, name: 'first.svg' }] }, answers],
  ]);
  assert.deepEqual(registry.all()[0].answers.map(({ result }) => result.files[0].name), ['first.svg', 'second.svg']);
});

test('an answer to a busy chat is on its way until it arrives', async t => {
  const { files, registry } = await fixture(t);
  const { promise: arrived, resolve: arrive } = Promise.withResolvers();
  const gallery = await registry.open(files, { answer: () => ({ arrived }) });
  const changed = new Promise(resolve => { t.after(registry.onChange(resolve)); });
  assert.equal(await registry.select(gallery.id, [], 'Bigger.'), true);
  assert.equal(registry.all()[0].onItsWay, true);
  arrive();
  await changed;
  assert.equal(registry.all()[0].onItsWay, undefined);
});

test('previews keep their own answers when another opens, and one that was looked at stays unanswered', async t => {
  const { files, registry } = await fixture(t);
  const [firstAnswer, secondAnswer] = [t.mock.fn(), t.mock.fn()];
  const first = await registry.open(files, { answer: firstAnswer, terminal: 'left' });
  const second = await registry.open(files, { answer: secondAnswer, terminal: 'right' });
  assert.deepEqual(registry.all().map(({ terminal }) => terminal), ['right', 'left']);

  registry.markSeen(second.id);
  assert.deepEqual(registry.all(), [{ ...second, seen: true }, first]);
  assert.deepEqual(registry.selection(second.id), { status: 'pending' });

  assert.equal(await registry.select(first.id, [], 'First review.'), true);
  assert.equal(firstAnswer.mock.callCount(), 1);
  assert.equal(secondAnswer.mock.callCount(), 0);
});

test('a plan opened again by its chat becomes its next version, in the same place', async t => {
  const { home, registry } = await fixture(t);
  const [chat, other] = [1, 2].map(() => spawn('/bin/sleep', ['30']));
  t.after(() => { chat.kill(); other.kill(); });
  const [plan, notes] = ['plan.md', 'notes.md'].map(name => join(home, name));
  await Promise.all([plan, notes].map(file => writeFile(file, '# Plan')));
  const answer = t.mock.fn();
  const first = await registry.open([plan], { pid: chat.pid, answer });
  assert.equal(first.version, undefined);
  assert.equal(await registry.select(first.id, [], 'Make it shorter.'), true);

  await writeFile(plan, '# Shorter plan');
  const second = await registry.open([plan], { pid: chat.pid, answer });
  assert.deepEqual([second.id, second.version, second.answers, second.seen], [first.id, 2, undefined, undefined]);
  assert.deepEqual(registry.all(), [second]);
  assert.equal(await registry.select(first.id, [first.files[0].id]), false, 'the version it replaced cannot be approved');
  assert.equal(await registry.select(first.id, [second.files[0].id]), true);

  const others = [
    await registry.open([plan], { pid: other.pid, answer }), await registry.open([notes], { pid: chat.pid, answer }),
    await registry.open([plan, notes], { pid: chat.pid, answer }), await registry.open([plan], { answer }),
  ];
  assert.equal(new Set([first, ...others].map(({ id }) => id)).size, 5);
  assert.equal((await registry.open([plan], { pid: chat.pid, answer })).version, 3);
});

test('a chat that ends takes only its own previews with it', async t => {
  const { files, registry } = await fixture(t);
  const [ending, staying] = ['ending', 'staying'].map(() => spawn('/bin/sleep', ['30']));
  t.after(() => { ending.kill(); staying.kill(); });
  const gone = await registry.open(files, { pid: ending.pid });
  await registry.open(files, { pid: ending.pid });
  const kept = await registry.open(files, { pid: staying.pid });
  const heard = new Promise(resolve => { registry.whenAnswered(gone.id, resolve); });

  ending.kill();
  assert.deepEqual(await heard, { status: 'unavailable' });
  assert.deepEqual(registry.all(), [kept]);
});

test('parallel retries share delivery and keep the preview pending if the sender declines', async t => {
  const { registry, files } = await fixture(t);
  const firstDelivery = Promise.withResolvers();
  const secondDelivery = Promise.withResolvers();
  const answer = t.mock.fn(() => firstDelivery.promise);
  const gallery = await registry.open(files, { answer });
  const [first, second] = gallery.files;
  const submitted = registry.select(gallery.id, [first.id, second.id], 'My choices.');
  const retry = registry.select(gallery.id, [second.id, first.id], '  My choices.  ');
  assert.equal(await registry.select(gallery.id, [first.id], 'Conflicting answer.'), false);
  assert.equal(answer.mock.callCount(), 1);

  const outcomes = Promise.allSettled([submitted, retry]);
  firstDelivery.reject(new Error('Origin unavailable'));
  assert.deepEqual((await outcomes).map(({ status }) => status), ['rejected', 'rejected']);
  assert.deepEqual(registry.selection(gallery.id), { status: 'pending' });

  answer.mock.mockImplementation(() => secondDelivery.promise);
  const resubmitted = registry.select(gallery.id, [first.id, second.id], 'My choices.');
  secondDelivery.resolve();
  assert.equal(await resubmitted, true);
  assert.equal(answer.mock.callCount(), 2);
});

test('a full history lets go of its oldest answered preview first', async t => {
  const { registry, files } = await fixture(t);
  const [oldest, answered] = await Promise.all([registry.open(files), registry.open(files)]);
  assert.equal(await registry.select(answered.id, [], 'Reviewed.'), true);
  for (let count = 2; count < 100; count += 1) await registry.open([files[0]]);
  assert.equal(registry.all().length, 100);

  await registry.open([files[0]]);
  const ids = registry.all().map(({ id }) => id);
  assert.deepEqual([ids.length, ids.includes(answered.id), ids.includes(oldest.id)], [100, false, true]);
});

test('a preview without a known chat expires, and the rest are published at each deadline', async t => {
  const { registry, files } = await fixture(t);
  const hour = 60 * 60_000;
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const first = await registry.open([files[0]]);
  t.mock.timers.tick(hour);
  const second = await registry.open([files[1]]);
  const updates = [];
  t.after(registry.onChange(() => updates.push(registry.all())));

  t.mock.timers.tick(11 * hour - 1);
  assert.deepEqual(updates, []);
  t.mock.timers.tick(1);
  assert.deepEqual(updates, [[second]]);
  assert.deepEqual(registry.selection(first.id), { status: 'unavailable' });
  t.mock.timers.tick(hour);
  assert.deepEqual(updates, [[second], []]);
});

test('the preview control asks who is calling and says whether Joy delivers the answer', async t => {
  const preview = await fixture(t);
  const published = t.mock.fn();
  const answer = t.mock.fn();
  const caller = { parent: 7 };
  const identify = t.mock.fn(async ({ parent }) => parent === 7 ? { answer, terminal: 'left' } : {});
  await preview.listen(published, identify);

  const launch = await submit(preview.path, { files: preview.files, caller });
  const [gallery] = preview.registry.all();
  assert.deepEqual(launch, { ok: true, id: gallery.id, delivers: true });
  assert.deepEqual(published.mock.calls[0].arguments, [gallery]);
  assert.equal(gallery.terminal, 'left');
  assert.deepEqual(await submit(preview.path, { wait: gallery.id }), { ok: true, status: 'pending', delivers: true });

  const unknown = await submit(preview.path, { files: preview.files, caller: { parent: 8 } });
  assert.deepEqual(unknown, { ok: true, id: preview.registry.all()[0].id });
  const waiting = submit(preview.path, { wait: unknown.id });
  assert.equal(await preview.registry.select(unknown.id, [], 'For the caller.'), true);
  const reply = { ok: true, status: 'feedback', feedback: 'For the caller.' };
  assert.deepEqual(await waiting, reply);
  assert.deepEqual(await submit(preview.path, { selection: unknown.id }), reply);
  assert.equal(answer.mock.callCount(), 0);
});

test('the CLI waits and returns the answer to its terminal caller', async t => {
  const preview = await fixture(t);
  const events = new EventEmitter();
  await preview.listen(gallery => events.emit('gallery', gallery));
  const published = once(events, 'gallery', { signal: AbortSignal.timeout(4000) });
  const [{ stdout }] = await Promise.all([
    run(process.execPath, [previewCli, preview.files[1]], { env: { PATH: process.env.PATH, JOY_HOME: preview.home }, timeout: 5000 }),
    published.then(async ([gallery]) => {
      assert.equal(await preview.registry.select(gallery.id, [], 'Resume the terminal.'), true);
    }),
  ]);
  assert.deepEqual(JSON.parse(stdout), { status: 'feedback', feedback: 'Resume the terminal.' });
});

test('attached images are saved for the terminal caller, and anything else is refused', async t => {
  const { files, registry } = await fixture(t);
  const answer = t.mock.fn();
  const gallery = await registry.open(files, { answer });
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('a screenshot')]);
  const image = png.toString('base64');
  for (const refused of ['text', [7], [Buffer.from('<svg xmlns="x"></svg>').toString('base64')], Array(19).fill(image),
    [Buffer.concat([png, Buffer.alloc(10 * 1024 ** 2)]).toString('base64')]]) {
    assert.equal(await registry.select(gallery.id, [], 'See this.', refused), false);
  }
  assert.equal(answer.mock.callCount(), 0);

  assert.equal(await registry.select(gallery.id, [], undefined, [image, image]), true);
  const result = registry.selection(gallery.id);
  t.after(() => rm(dirname(result.images[0]), { recursive: true, force: true }));
  assert.deepEqual({ ...result, images: result.images.length }, { status: 'feedback', feedback: '', images: 2 });
  assert.deepEqual(await readFile(result.images[1]), png);
  assert.equal(answer.mock.callCount(), 1);
});
