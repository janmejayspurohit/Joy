import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { isOnStudio, isOutgoingFile, sendToStudio } from '../shell/studioFiles.ts';
import { outgoingFiles } from '../web/src/terminals/fileDrop.ts';

async function home(t, ssh = 'for command; do :; done; exec /bin/sh -c "$command"') {
  const folder = await mkdtemp('/tmp/joy-files-test-');
  t.after(() => rm(folder, { recursive: true, force: true }));
  // Stands in for ssh: runs the command it was given on this Mac.
  await writeFile(join(folder, 'ssh'), `#!/bin/sh\n${ssh}\n`);
  await chmod(join(folder, 'ssh'), 0o700);
  return folder;
}

test('files and copied pictures arrive in private folders, whatever they are called', async (t) => {
  const folder = await home(t);
  await mkdir(join(folder, 'other'));
  await writeFile(join(folder, "It's a $(shot) 1.png"), 'first');
  await writeFile(join(folder, 'other', "It's a $(shot) 1.png"), 'second');
  await writeFile(join(folder, '-rf'), 'dash');
  await symlink(join(folder, '-rf'), join(folder, 'link'));
  const files = [{ path: join(folder, "It's a $(shot) 1.png") }, { path: join(folder, 'other', "It's a $(shot) 1.png") }, { path: join(folder, '-rf') },
    { path: join(folder, 'link') }, { path: join(folder, 'other') }, { name: 'image.png', bytes: new Uint8Array([1, 2, 3]) }];
  assert.ok(files.every(isOutgoingFile));
  const paths = await sendToStudio(files, join(folder, 'ssh'));
  t.after(() => Promise.all(paths.map((path) => rm(dirname(path), { recursive: true }))));

  assert.deepEqual(await Promise.all(paths.slice(0, 4).map((path) => readFile(path, 'utf8'))), ['first', 'second', 'dash', 'dash']);
  assert.equal(await readFile(join(paths[4], "It's a $(shot) 1.png"), 'utf8'), 'second');
  assert.deepEqual([...await readFile(paths[5])], [1, 2, 3]);
  assert.ok(paths.every((path) => path.startsWith('/tmp/joy-files-')));
  assert.equal((await stat(dirname(paths[0]))).mode & 0o777, 0o700);
});

test('a broken connection and a missing file are failures', async (t) => {
  const folder = await home(t, 'cat > /dev/null; exit 255');
  await writeFile(join(folder, 'a.txt'), 'a');
  await assert.rejects(sendToStudio([{ path: join(folder, 'a.txt') }], join(folder, 'ssh')));
  await assert.rejects(sendToStudio([{ path: join(folder, 'missing.txt') }], join(await home(t, 'cat > /dev/null'), 'ssh')));
});

test('only a terminal with an open connection to the Studio counts, and only plain files are accepted', async (t) => {
  const folder = await home(t);
  await writeFile(join(folder, `ssh-${'a'.repeat(32)}`), 'left');
  assert.equal(await isOnStudio(folder, 'left'), true);
  assert.equal(await isOnStudio(folder, 'right'), false);
  for (const wrong of [undefined, 'x', { path: 'relative' }, { name: '../up', bytes: new Uint8Array() }, { name: 'a', bytes: 'text' }]) assert.equal(isOutgoingFile(wrong), false);
});

test('a file goes by its path, and a copied picture without one by its bytes', async () => {
  const [saved, copied] = [new File(['saved'], 'saved.png'), new File(['ab'], 'image.png')];
  assert.deepEqual(await outgoingFiles([saved, copied], (file) => (file === saved ? '/tmp/saved.png' : '')),
    [{ path: '/tmp/saved.png' }, { name: 'image.png', bytes: new Uint8Array([97, 98]) }]);
});
