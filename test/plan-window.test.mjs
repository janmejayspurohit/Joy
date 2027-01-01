import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { chatFolder, runInElectron } from './electron.mjs';

// A chat shows its plan beside its terminal. It is commented on, revised, commented on again and approved.
const PLAN = `
scenario(async () => {
  const { services, webContents } = await openWindow();
  const { page, texts, click, heard } = driver(webContents);
  const message = async (count) => { await until(async () => heard('plan').length === count); return heard('plan')[count - 1].replace(/preview [0-9a-f]{8}/, 'preview ID'); };
  const write = async (field, words) => {
    await until(() => page("document.querySelector('" + field + " [contenteditable]')?.isContentEditable"));
    await page("document.querySelector('" + field + " [contenteditable]').focus()");
    await webContents.insertText(words);
  };
  const submit = () => click('.plan .plan-actions > .primary:not(:disabled)');
  await until(async () => (await terminals()).length === 1 && (await texts('.term-pane')).length === 1);
  const [id] = await terminals();
  await terminals({ op: 'write', id, data: process.env.CHAT + ' plan\\r' });
  await until(async () => (await texts('.plan [data-line]')).length === 4);
  const side = () => page("(() => { const [plan, panes, rail] = ['.plan', '.term-panes', '.sidebar'].map((s) => document.querySelector(s).getBoundingClientRect()); return [Math.abs(plan.left - panes.right) < 1, Math.abs(plan.right - rail.left) < 1]; })()");
  await until(async () => (await side()).every(Boolean));
  result.beside = await texts('.plan > header > :is(h2, small)');
  // The header and the buttons are what the pointer finds there, not the terminals behind them.
  result.onTop = await page("['.plan h2', '.plan .preview-close', '.plan-actions > .primary'].every((s) => { const { left, top, width, height } = document.querySelector(s).getBoundingClientRect(); return document.elementFromPoint(left + width / 2, top + height / 2)?.closest('.plan'); })");
  result.keepsFocus = await page("Boolean(document.activeElement.closest('.term-pane'))");
  result.lines = await texts('.plan [data-line]');

  await page("(() => { const words = document.querySelector('[data-line=\\"1\\"]').firstChild; document.getSelection().setBaseAndExtent(words, 7, words, 19); })()");
  await click('.plan-select');
  await write('.comment-card', 'Make it 30.');
  webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
  await until(async () => !(await texts('.comment-card')).length);
  result.backToNote = await page("document.activeElement.matches('.plan footer .composer-field')");
  const place = (selector) => page("(() => { const { left, right, top, bottom } = document.querySelector('" + selector + "').getBoundingClientRect(); return { left, right, top, bottom }; })()");
  // A click beside the last line drops a pin there. Without words, it goes away at the next click.
  webContents.debugger.attach();
  const press = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) await webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  };
  const line = await place('[data-line="3"]');
  await press(line.left + 200, line.top + 9);
  await until(async () => (await texts('.comment-pin')).length === 2);
  await wait(400);
  const dropped = await place('.comment-pin:nth-child(2)');
  result.dropsAtClick = Math.hypot(dropped.left - line.left - 200, dropped.bottom - line.top - 9) <= 2;
  result.linesStay = (await place('[data-line="3"]')).top === line.top;
  await press(line.left + 30, line.top + 9);
  await until(async () => { const { left } = await place('.comment-pin:nth-child(2)'); return Math.abs(left - line.left - 30) <= 2; });
  result.oneOpen = [(await texts('.comment-pin')).length, (await texts('.comment-card')).length];
  await write('.comment-card', 'By when?');
  // The close button keeps the words. It is what the pointer finds at the corner of the box.
  const close = await place('.comment-pin-card > .preview-close');
  await press((close.left + close.right) / 2, (close.top + close.bottom) / 2);
  await until(async () => !(await texts('.comment-card')).length);
  await wait(400);
  // Saved, it waits after the words of its line.
  const end = await page("(() => { const words = document.createRange(); words.selectNodeContents(document.querySelector('[data-line=\\"3\\"]')); return words.getBoundingClientRect().right; })()");
  result.waitsAfterWords = Math.abs((await place('.comment-pin:nth-child(2)')).left - end - 8) <= 1;
  result.marked = await page("[...CSS.highlights.get('plan-comment')].map(String)");
  await write('.plan > footer', 'Keep it short.');
  result.waiting = await texts('.plan output');
  await submit();
  result.first = await message(1);

  await until(async () => (await texts('.plan header small'))[0] === 'Version 2');
  result.changed = await until(async () => { const changed = await texts('.plan-line[data-changed] [data-line]'); return changed.length && changed; });
  await wait(400);
  const [moved, changedLine] = [await place('.comment-pin'), await place('[data-line="1"]')];
  result.stays = moved.bottom > changedLine.top && moved.bottom <= changedLine.bottom;
  await click('.comment-pin');
  await click('.comment-text');
  await write('.comment-card', ' Or 40.');
  await submit();
  result.second = await message(2);
  // Submitting closes it. It opens again from the previews, with what was written.
  await until(async () => !(await texts('.plan')).length);
  await click('.preview-control');
  await until(async () => (await texts('.preview-card')).length === 1);
  await click('.preview-card');
  result.listMakesRoom = await until(async () => !(await texts('.preview-history')).length);
  result.kept = await until(async () => { const kept = await page("[...document.querySelectorAll('.plan .comment-pin')].map((pin) => pin.title)"); return kept.length && kept; });
  await click('.plan .preview-close');
  result.closesToList = await until(async () => (await texts('.preview-card')).length === 1);
  await click('.preview-card');
  await click('.plan-actions > button:not(.primary):not(:disabled)');
  result.approved = await message(3);
  await until(async () => !(await texts('.plan')).length);
  result.answersToTerminals = !(await texts('.preview-history')).length;
  services.stop({ keepTerminals: false });
  await wait(300);
});
`;

// The picture of an update is drawn in Settings, and again where it grows over the window.
const UPDATE = `
scenario(async () => {
  let state = { version: '0.0.1', asked: true, status: 'downloading', next: '0.0.2', percent: 60, size: 1e8 };
  let installed = false;
  ipcMain.handle('update-state', () => state);
  ipcMain.on('update-install', () => { installed = true; });
  const { services, webContents } = await openWindow();
  const { page } = driver(webContents);
  await until(async () => (await terminals()).length === 1);
  await wait(500);
  const eye = () => page("(() => { const c = document.querySelector('.update-emblem'); return c?.clientWidth && { drawn: c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean), sharp: c.width / c.clientWidth / devicePixelRatio >= 1 }; })()");
  webContents.send('update-open');
  result.settings = await until(eye);
  state = { ...state, status: 'ready', percent: 100 };
  webContents.send('update-state', state);
  result.gone = await until(async () => !(await eye()).drawn);
  result.restarts = await until(async () => installed);
  webContents.send('update-state', { ...state, status: 'failed' });
  result.backAfterFailure = await until(async () => (await eye()).drawn);
  services.stop({ keepTerminals: false });
  await wait(300);
});
`;

test('a plan opens beside its chat, takes comments, shows the next version in place and is approved', { timeout: 40000 }, async (t) => {
  const { folder, env } = chatFolder(t);
  writeFileSync(join(folder, 'plan.md'), '# Second listener\n\n1. Record 20 sentences\n2. Try **three** listeners\n\nThen pick the best one.\n');
  const { result, errors } = await runInElectron(t, PLAN, env);
  assert.deepEqual(result, {
    beside: ['Plan from this chat · ~'], onTop: true, keepsFocus: true,
    lines: ['Second listener', 'Record 20 sentences', 'Try three listeners', 'Then pick the best one.'],
    dropsAtClick: true, linesStay: true, oneOpen: [2, 1], backToNote: true, waitsAfterWords: true,
    marked: ['20 sentences'], waiting: ['3 comments to submit'],
    first: 'My comments on your plan (Joy preview ID): On “20 sentences”: Make it 30. On “Then pick the best one.”: By when? Keep it short.',
    changed: ['Record 30 sentences'], stays: true,
    second: 'My comments on your plan (Joy preview ID): On “Record 30 sentences”, instead of “Make it 30.”: Make it 30. Or 40.',
    kept: ['Make it 30. Or 40.', 'By when?'], listMakesRoom: true, closesToList: true, answersToTerminals: true,
    approved: 'I approve your plan (Joy preview ID). Go ahead.',
  }, errors);
});

test('the picture of an update is drawn in Settings, and is gone before the restart', { timeout: 40000 }, async (t) => {
  const { result, errors } = await runInElectron(t, UPDATE);
  assert.deepEqual(result, { settings: { drawn: true, sharp: true }, gone: true, restarts: true, backAfterFailure: true }, errors);
});
