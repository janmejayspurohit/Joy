import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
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
const origin = { token: 'fixture-origin-token' };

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
  return {
    home, files, path, registry,
    async listen(publish, claim) {
      control = await startPreviewControl(path, registry, publish, claim);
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

test('a valid preview submission delivers the stored result once, even when retried', async t => {
  const { files, registry } = await fixture(t);
  const answer = t.mock.fn((_result, gallery) => {
    assert.deepEqual(registry.selection(gallery.id), { status: 'pending' });
  });
  const gallery = await registry.open(files, answer);
  const [first, second] = gallery.files;
  assert.equal(await registry.select(gallery.id, [first.id, first.id], 'Try again.'), false);
  assert.equal(registry.selection(gallery.id).status, 'pending');
  assert.equal(answer.mock.callCount(), 0);

  assert.equal(await registry.select(gallery.id, [second.id], '  Keep this one.  '), true);
  assert.equal(await registry.select(gallery.id, [second.id], 'Keep this one.'), true);
  assert.equal(await registry.select(gallery.id, [first.id], 'Use the other one.'), false);
  assert.deepEqual(registry.pending(), []);
  registry.dismiss(gallery.id);
  assert.equal(answer.mock.callCount(), 1);
  assert.deepEqual(answer.mock.calls[0].arguments, [
    { status: 'selected', files: [{ position: 2, name: 'second.svg' }], feedback: 'Keep this one.' },
    gallery,
  ]);
});

test('pending previews retain their own answers when another preview opens', async t => {
  const { files, registry } = await fixture(t);
  const answer = t.mock.fn();
  const dismissed = await registry.open(files, answer);
  registry.dismiss(dismissed.id);
  assert.deepEqual(registry.selection(dismissed.id), { status: 'dismissed' });

  assert.equal(answer.mock.callCount(), 0);
  const first = await registry.open(files, answer);
  const secondAnswer = t.mock.fn();
  const second = await registry.open(files, secondAnswer);
  assert.deepEqual(registry.pending(), [second, first]);
  assert.deepEqual(registry.selection(first.id), { status: 'pending' });

  assert.equal(await registry.select(first.id, [], 'First review.'), true);
  assert.deepEqual(registry.pending(), [second]);
  assert.deepEqual(answer.mock.calls[0].arguments, [{ status: 'feedback', feedback: 'First review.' }, first]);
  assert.equal(secondAnswer.mock.callCount(), 0);

  assert.equal(await registry.select(second.id, [], 'Second review.'), true);
  assert.deepEqual(secondAnswer.mock.calls[0].arguments, [{ status: 'feedback', feedback: 'Second review.' }, second]);
  assert.deepEqual(registry.pending(), []);
});

test('parallel retries share delivery and keep the preview pending if the sender declines', async t => {
  const { registry, files } = await fixture(t);
  const firstDelivery = Promise.withResolvers();
  const secondDelivery = Promise.withResolvers();
  const answer = t.mock.fn(() => firstDelivery.promise);
  const gallery = await registry.open(files, answer);
  const [first, second] = gallery.files;
  const submitted = registry.select(gallery.id, [first.id, second.id], 'My choices.');
  const retry = registry.select(gallery.id, [second.id, first.id], '  My choices.  ');
  assert.equal(await registry.select(gallery.id, [first.id], 'Conflicting answer.'), false);
  assert.equal(answer.mock.callCount(), 1);
  assert.deepEqual(registry.pending(), [gallery]);

  const outcomes = Promise.allSettled([submitted, retry]);
  firstDelivery.reject(new Error('Origin unavailable'));
  assert.deepEqual((await outcomes).map(({ status }) => status), ['rejected', 'rejected']);
  assert.deepEqual(registry.pending(), [gallery]);
  assert.deepEqual(registry.selection(gallery.id), { status: 'pending' });

  answer.mock.mockImplementation(() => secondDelivery.promise);
  const resubmitted = registry.select(gallery.id, [first.id, second.id], 'My choices.');
  secondDelivery.resolve();
  assert.equal(await resubmitted, true);
  assert.equal(answer.mock.callCount(), 2);
  assert.deepEqual(registry.pending(), []);
});

test('a full preview queue rejects another gallery without evicting unanswered ones', async t => {
  const { registry, files } = await fixture(t);
  const fullGallery = Array.from({ length: 12 }, () => files[0]);
  const queued = await Promise.all(Array.from({ length: 4 }, () => registry.open(fullGallery)));

  await assert.rejects(registry.open([files[1]]), /Answer a pending preview/);
  assert.deepEqual(new Set(registry.pending()), new Set(queued));

  assert.equal(await registry.select(queued[0].id, [], 'Reviewed.'), true);
  const next = await registry.open([files[1]]);
  assert.deepEqual(new Set(registry.pending()), new Set([...queued.slice(1), next]));
});

test('preview expiry publishes the remaining queue at each deadline', async t => {
  const { registry, files } = await fixture(t);
  const hour = 60 * 60_000;
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const first = await registry.open([files[0]]);
  t.mock.timers.tick(hour);
  const second = await registry.open([files[1]]);
  const updates = [];
  t.after(registry.onExpiry(() => updates.push(registry.pending())));

  t.mock.timers.tick(11 * hour - 1);
  assert.deepEqual(updates, []);
  t.mock.timers.tick(1);
  assert.deepEqual(updates, [[second]]);
  assert.deepEqual(registry.selection(first.id), { status: 'unavailable' });
  t.mock.timers.tick(hour);
  assert.deepEqual(updates, [[second], []]);
});

test('the preview control assigns delivery only to the claimed origin', async t => {
  const preview = await fixture(t);
  const published = t.mock.fn();
  const answer = t.mock.fn();
  const claim = t.mock.fn(candidate => candidate.token === origin.token ? answer : undefined);
  await preview.listen(published, claim);

  const launch = await submit(preview.path, { files: preview.files, origin });
  const gallery = preview.registry.current();
  assert.deepEqual(launch, { ok: true, id: gallery.id, delivers: true });
  assert.deepEqual(claim.mock.calls[0].arguments, [origin]);
  assert.deepEqual(published.mock.calls[0].arguments, [gallery]);
  assert.deepEqual(Object.keys(gallery).sort(), ['files', 'id']);
  assert.equal(await preview.registry.select(gallery.id, [], 'Back to the caller.'), true);
  assert.deepEqual(answer.mock.calls[0].arguments, [{ status: 'feedback', feedback: 'Back to the caller.' }, gallery]);

  const declined = await submit(preview.path, {
    files: preview.files, origin: { ...origin, token: 'unclaimed-fixture-token' },
  });
  assert.deepEqual(declined, { ok: true, id: preview.registry.current().id, delivers: false });
  assert.equal(await preview.registry.select(declined.id, [], 'Leave the answer for the caller.'), true);
  assert.deepEqual(await submit(preview.path, { selection: declined.id }), {
    ok: true, status: 'feedback', feedback: 'Leave the answer for the caller.',
  });
  assert.equal(answer.mock.callCount(), 1);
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
  const gallery = await registry.open(files, answer);
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('a screenshot')]);
  const image = png.toString('base64');
  for (const refused of ['text', [7], [Buffer.from('<svg xmlns="x"></svg>').toString('base64')], Array(7).fill(image),
    [Buffer.concat([png, Buffer.alloc(10 * 1024 ** 2)]).toString('base64')]]) {
    assert.equal(await registry.select(gallery.id, [], 'See this.', refused), false);
  }
  assert.equal(answer.mock.callCount(), 0);

  assert.equal(await registry.select(gallery.id, [], undefined, [image, image]), true);
  const result = registry.selection(gallery.id);
  t.after(() => rm(dirname(result.images[0]), { recursive: true, force: true }));
  assert.deepEqual({ ...result, images: result.images.length }, { status: 'feedback', feedback: '', images: 2 });
  assert.deepEqual(await readFile(result.images[1]), png);
  assert.equal(await registry.select(gallery.id, [], undefined, [image, image]), true);
  assert.equal(await registry.select(gallery.id, [], undefined, [image]), false);
  assert.equal(answer.mock.callCount(), 1);
});
