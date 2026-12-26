import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, lstat, symlink, unlink, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { PreviewRegistry, startPreviewControl } from '../core/preview.ts';
import { startCoreServer } from '../core/server.ts';

const fixtures = {
  'shot.png': Buffer.from('89504e470d0a1a0a0000000d', 'hex'),
  'motion.gif': Buffer.from('GIF89a'),
  'guide.pdf': Buffer.from('%PDF-1.7'),
  'demo.mp4': Buffer.from('000000146674797069736F6D0000020069736F6D', 'hex'),
  'diagram.svg': Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" />'),
  'drawing.html': Buffer.from('<!doctype html><title>Sample</title>'),
};

async function storage(t) {
  const dir = await mkdtemp('/tmp/joy-preview-');
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'files');
  await mkdir(root);
  await Promise.all(Object.entries(fixtures).map(([name, bytes]) => writeFile(join(root, name), bytes)));
  return { dir, root, registry: new PreviewRegistry([root]) };
}

test('preview accepts known formats and rejects invalid paths without replacing the current gallery', async t => {
  const { dir, root, registry } = await storage(t);
  const gallery = await registry.open(Object.keys(fixtures).map(name => join(root, name)));
  assert.deepEqual(gallery.files.map(({ name, kind }) => [name, kind]), [
    ['shot.png', 'image'], ['motion.gif', 'animation'], ['guide.pdf', 'pdf'],
    ['demo.mp4', 'video'], ['diagram.svg', 'image'], ['drawing.html', 'html'],
  ]);
  assert.deepEqual(registry.current(), gallery);
  await writeFile(join(dir, 'outside.png'), fixtures['shot.png']);
  await symlink(join(dir, 'outside.png'), join(root, 'linked.png'));
  await writeFile(join(root, 'notes.png'), 'not an image');
  await assert.rejects(registry.open([join(root, 'linked.png')]), /code or temporary folder/);
  await assert.rejects(registry.open([join(root, 'notes.png')]), /cannot be previewed/);
  await assert.rejects(registry.open(['shot.png']), /absolute paths/);
  registry.dismiss('another-gallery');
  assert.deepEqual(registry.current(), gallery);
});

test('capability serves only its registered file and supports bounded media ranges', async t => {
  const { root, registry } = await storage(t);
  const server = await startCoreServer({
    port: 0, token: 'fixture', preview: registry,
    hello: () => ({}), onClient: () => {},
  });
  t.after(() => server.close());
  const gallery = await registry.open(['demo.mp4', 'drawing.html', 'shot.png'].map(name => join(root, name)));
  const [video, html, png] = gallery.files;
  const url = id => `http://127.0.0.1:${server.port}/preview-media/${id}`;

  const body = await fetch(url(video.id), { headers: { Range: 'bytes=4-7', Origin: 'http://127.0.0.1:4778' } });
  assert.equal(body.status, 206);
  assert.equal(body.headers.get('content-range'), `bytes 4-7/${fixtures['demo.mp4'].length}`);
  assert.match(body.headers.get('access-control-expose-headers'), /Accept-Ranges/);
  assert.equal(await body.text(), 'ftyp');
  assert.equal((await fetch(url(video.id), { headers: { Range: 'bytes=1000-' } })).status, 416);
  assert.equal((await fetch(url(video.id), { headers: { Origin: 'https://example.org' } })).status, 403);
  assert.equal((await fetch(url('unregistered'))).status, 404);

  const document = await fetch(url(html.id));
  assert.equal(document.headers.get('content-disposition'), 'attachment');
  assert.match(document.headers.get('content-security-policy'), /sandbox; default-src 'none'/);
  assert.equal(await document.text(), fixtures['drawing.html'].toString());

  const filename = join(root, 'shot.png');
  await unlink(filename);
  await symlink(join(root, 'drawing.html'), filename);
  assert.equal((await fetch(url(png.id))).status, 404);
  registry.dismiss(gallery.id);
  assert.equal(registry.current(), undefined);
  assert.equal((await fetch(url(video.id))).status, 404);
});

function submit(path, command) {
  return new Promise((resolve, reject) => {
    const peer = createConnection(path);
    let response = '';
    peer.once('connect', () => peer.write(`${JSON.stringify(command)}\n`));
    peer.setEncoding('utf8');
    peer.on('data', data => { response += data; });
    peer.once('end', () => {
      try { resolve(JSON.parse(response)); } catch (error) { reject(error); }
    });
    peer.once('error', reject);
  });
}

test('private preview control preserves a running socket and publishes only valid gallery requests', async t => {
  const { dir, root, registry } = await storage(t);
  const path = join(dir, 'preview.sock');
  const published = [];
  const control = await startPreviewControl(path, registry, gallery => published.push(gallery));
  t.after(() => control.close());
  assert.equal((await lstat(path)).mode & 0o777, 0o600);
  await assert.rejects(startPreviewControl(path, registry, () => {}), /already in use/);
  assert.equal((await submit(path, {})).ok, false);
  const result = await submit(path, { files: [join(root, 'shot.png')] });
  assert.deepEqual(result, { ok: true, id: published[0].id });
  assert.deepEqual(registry.current(), published[0]);
  assert.equal(published.length, 1);
});
