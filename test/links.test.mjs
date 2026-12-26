import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import xterm from '@xterm/xterm';
import { editorTarget, findFiles } from '../shell/files.ts';
import { fileLink, findLinks } from '../web/src/links.ts';
import { terminalLinkHandler, terminalLinkProvider } from '../web/src/terminals/terminalLinks.ts';

const found = (text) => findLinks(text).map(({ start, end, url, file }) => [text.slice(start, end), url ?? file]);

test('web addresses are found without the punctuation around them', () => {
  assert.deepEqual(found('See https://example.com/a?b=1. Or (http://localhost:4502/x), "https://example.com/wiki/A_(b)"!'), [
    ['https://example.com/a?b=1', 'https://example.com/a?b=1'],
    ['http://localhost:4502/x', 'http://localhost:4502/x'],
    ['https://example.com/wiki/A_(b)', 'https://example.com/wiki/A_(b)'],
  ]);
});

test('file paths are found with their line and column', () => {
  assert.deepEqual(found('Update(web/src/client.ts) core/main.ts:12:5, src/a.ts(7,3): error ~/.zshrc:4 ./bin/joy README.md.'), [
    ['web/src/client.ts', { path: 'web/src/client.ts' }],
    ['core/main.ts:12:5', { path: 'core/main.ts', line: 12, column: 5 }],
    ['src/a.ts(7,3)', { path: 'src/a.ts', line: 7, column: 3 }],
    ['~/.zshrc:4', { path: '~/.zshrc', line: 4 }],
    ['./bin/joy', { path: './bin/joy' }],
    ['README.md', { path: 'README.md' }],
  ]);
});

test('route folders with brackets and parentheses stay whole', () => {
  assert.deepEqual(found('apps/metro/src/routes/(auth)/[slug]/+page.svelte:3'), [
    ['apps/metro/src/routes/(auth)/[slug]/+page.svelte:3', { path: 'apps/metro/src/routes/(auth)/[slug]/+page.svelte', line: 3 }],
  ]);
});

test('ordinary words, addresses and part of a web link are not file paths', () => {
  assert.deepEqual(found('npm test passed, ask me@example.com, ratio is fine'), []);
  assert.deepEqual(found('https://example.com/src/app.ts:3').length, 1);
});

test('link targets become files only when they point at a local path', () => {
  assert.deepEqual(fileLink('core/main.ts:12'), { path: 'core/main.ts', line: 12 });
  assert.deepEqual(fileLink('README.md:3:9'), { path: 'README.md', line: 3, column: 9 });
  assert.deepEqual(fileLink('/a%20b/c.ts#L40-L52'), { path: '/a b/c.ts', line: 40 });
  assert.deepEqual(fileLink('file:///tmp/my%20notes.md#L2'), { path: '/tmp/my notes.md', line: 2 });
  for (const href of ['https://example.com/a.ts', 'javascript:alert(1)', 'mailto:me@example.com', '#footnote', '//host/share', 'file://host/share/a.ts', '', undefined]) assert.equal(fileLink(href), undefined);
});

test('only paths that exist are resolved, from the given folder or the home folder', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'jl-'));
  mkdirSync(join(cwd, 'src'));
  writeFileSync(join(cwd, 'src', 'app.ts'), '');

  assert.deepEqual(await findFiles(cwd, ['src/app.ts', './src', 'src/gone.ts', join(cwd, 'src/app.ts'), '~']), [join(cwd, 'src/app.ts'), join(cwd, 'src'), undefined, join(cwd, 'src/app.ts'), homedir()]);
  assert.deepEqual(await findFiles('relative', ['src/app.ts', join(cwd, 'src')]), [undefined, join(cwd, 'src')]);
});

test('the editor opens a file at its line and column', () => {
  assert.equal(editorTarget('/a/b.ts'), '/a/b.ts');
  assert.equal(editorTarget('/a/b.ts', 12), '/a/b.ts:12');
  assert.equal(editorTarget('/a/b.ts', 12, 5), '/a/b.ts:12:5');
});

async function terminalWith(t, cols, output) {
  const terminal = new xterm.Terminal({ cols, rows: 6, allowProposedApi: true });
  t.after(() => terminal.dispose());
  await new Promise((resolve) => terminal.write(output, resolve));
  return terminal;
}

function links(terminal, row, actions) {
  const provider = terminalLinkProvider(terminal, { find: async (paths) => paths.map((path) => (path.includes('gone') ? undefined : `/work/${path}`)), openUrl() {}, openFile() {}, ...actions });
  return new Promise((resolve) => provider.provideLinks(row, (value) => resolve(value ?? [])));
}

test('a terminal link opens with Command-click only, and missing files are not links', async (t) => {
  const terminal = await terminalWith(t, 80, 'at https://example.com/x and src/app.ts:3 not src/gone.ts');
  const opened = [];
  const [web, file, ...rest] = await links(terminal, 1, { openUrl: (url) => opened.push(url), openFile: (...target) => opened.push(target) });

  assert.deepEqual(rest, []);
  assert.deepEqual(web.range, { start: { x: 4, y: 1 }, end: { x: 24, y: 1 } });
  file.activate({ metaKey: false }, file.text);
  assert.deepEqual(opened, []);
  web.activate({ metaKey: true }, web.text);
  file.activate({ metaKey: true }, file.text);
  assert.deepEqual(opened, ['https://example.com/x', ['/work/src/app.ts', 3, undefined]]);
});

test('a link wrapped over two rows is one link from either row, after wide characters', async (t) => {
  const terminal = await terminalWith(t, 20, '日本 https://example.com/long/path');
  const [first] = await links(terminal, 1);
  const [second] = await links(terminal, 2);

  assert.equal(first.text, 'https://example.com/long/path');
  assert.deepEqual(first.range, second.range);
  assert.deepEqual(first.range.start, { x: 6, y: 1 });
  assert.deepEqual(first.range.end, { x: 14, y: 2 });
});

test('a labeled terminal link opens web pages and existing local files, and nothing else', async () => {
  const opened = [];
  const handler = terminalLinkHandler({ find: async (paths) => paths.map((path) => (path.includes('gone') ? undefined : path)), openUrl: (url) => opened.push(url), openFile: (...target) => opened.push(target) });

  for (const address of ['https://example.com/x', 'file:///work/my%20notes.md#L4', 'file:///work/gone.md', 'custom-app://run', 'javascript:alert(1)']) handler.activate({ metaKey: true }, address);
  handler.activate({ metaKey: false }, 'https://example.com/plain-click');
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(opened, ['https://example.com/x', ['/work/my notes.md', 4, undefined]]);
});
