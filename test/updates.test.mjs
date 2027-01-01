import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { promisify } from 'node:util';
import { Updates } from '../shell/updates.ts';

const API = 'https://api.github.com/repos/janmejayspurohit/Joy/releases';
const JOY = 'identifier "test.joy"';

async function makeApp(path, version, identifier = 'test.joy') {
  await mkdir(join(path, 'Contents', 'MacOS'), { recursive: true });
  await copyFile('/usr/bin/true', join(path, 'Contents', 'MacOS', 'Joy'));
  await writeFile(join(path, 'Contents', 'Info.plist'), `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Joy</string>
    <key>CFBundleIdentifier</key><string>${identifier}</string><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`);
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', path], { stdio: 'ignore' });
}

const versionOf = async app => (await readFile(join(app, 'Contents', 'Info.plist'), 'utf8')).match(/String<\/key><string>([^<]+)/)[1];

// Making a disk image takes seconds, so every test shares these three.
const images = {};
before(async () => {
  const contents = { good: ['1.1.0'], stranger: ['1.1.0', 'test.other'], mislabelled: ['9.0.0'] };
  await Promise.all(Object.entries(contents).map(async ([name, app]) => { images[name] = await makeImage(...app); }));
});

// An empty image that is filled here takes a second. `-srcfolder` takes five, and sometimes leaves the image attached.
async function makeImage(version, identifier) {
  const home = await mkdtemp('/tmp/joy-updates-image-');
  const [image, disk] = [join(home, 'made.dmg'), join(home, 'disk')];
  const hdiutil = (...args) => promisify(execFile)('/usr/bin/hdiutil', args);
  try {
    await hdiutil('create', '-quiet', '-size', '2m', '-fs', 'HFS+', '-layout', 'NONE', image);
    await hdiutil('attach', '-quiet', '-nobrowse', '-noautoopen', '-mountpoint', disk, image);
    try { await makeApp(join(disk, 'Joy.app'), version, identifier); }
    finally { await hdiutil('detach', '-quiet', '-force', disk); }
    return await readFile(image);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

// An installed 1.0.0, and a GitHub that offers what it is given.
async function installed(t, { tag = 'v1.1.0', image = 'good', requirement = JOY, status = 200 } = {}) {
  const home = await mkdtemp('/tmp/joy-updates-test-');
  t.after(() => rm(home, { recursive: true, force: true }));
  const bundle = join(home, 'Joy.app');
  await makeApp(bundle, '1.0.0');
  const dmg = images[image];
  const [asked, states, restarts] = [[], [], []];
  const updates = new Updates({
    version: '1.0.0', bundle, folder: join(home, 'update'), requirement,
    publish: state => states.push(state), restart: async () => { restarts.push(await versionOf(bundle)); },
    async fetch(url, { headers }) {
      asked.push([url.replace(API, ''), headers.Authorization]);
      if (status !== 200) return new Response('', { status });
      if (url.endsWith('/latest')) return Response.json({ tag_name: tag, assets: [{ name: 'Joy.dmg', url: `${API}/assets/7`, size: dmg.length }] });
      return new Response(dmg);
    },
  });
  return { updates, bundle, asked, states, restarts };
}

test('Check for Updates downloads the newer Joy, puts it in place and restarts', async t => {
  const { updates, bundle, asked, states, restarts } = await installed(t);
  await updates.prepare();
  assert.deepEqual([updates.state.status, updates.state.asked, restarts.length], ['ready', true, 0]);
  assert.ok(states.every((state) => state.asked), 'the window shows it from the start');
  await updates.install();
  assert.deepEqual(asked, [['/latest', undefined], ['/assets/7', undefined]]);
  assert.deepEqual([...new Set(states.map(({ status }) => status))], ['idle', 'checking', 'downloading', 'ready', 'installing']);
  assert.deepEqual([restarts, await versionOf(bundle)], [['1.1.0'], '1.1.0']);
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
});

test('by itself Joy only gets it ready, and asks GitHub once a day', async t => {
  const { updates, bundle, asked, states, restarts } = await installed(t);
  await updates.checkIfDue();
  await updates.checkIfDue();
  assert.deepEqual([updates.state.status, updates.state.next, asked.length, restarts.length, await versionOf(bundle)], ['ready', '1.1.0', 2, 0, '1.0.0']);
  assert.equal(states.some((state) => state.asked), false, 'the window shows nothing');
  await updates.install();
  assert.deepEqual(restarts, ['1.1.0']);
});

test('nothing changes when there is nothing newer, no answer, another signer or another version inside', async t => {
  const cases = [
    [{ tag: 'v1.0.0' }, 'latest', undefined], [{ status: 404 }, 'failed', /404/],
    [{ status: 500 }, 'failed', /500/], [{ image: 'stranger' }, 'failed', /not signed by the same person/],
    [{ requirement: null }, 'failed', /not signed by the same person/], [{ image: 'mislabelled' }, 'failed', /says it is 9\.0\.0/],
  ];
  await Promise.all(cases.map(async ([given, status, problem]) => {
    const { updates, bundle, restarts } = await installed(t, given);
    await updates.prepare();
    await updates.install();
    assert.equal(updates.state.status, status, JSON.stringify(given));
    if (problem) assert.match(updates.state.problem, problem);
    assert.deepEqual([restarts.length, await versionOf(bundle)], [0, '1.0.0']);
  }));
});
