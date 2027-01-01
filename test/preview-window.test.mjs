import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { chatFolder, runInElectron } from './electron.mjs';

// Two chats side by side each open a preview. One is answered twice, and the other chat ends.
const PREVIEWS = `
scenario(async () => {
  const { services, webContents } = await openWindow();
  const { page, texts, click, heard } = driver(webContents);
  await until(async () => (await terminals()).length === 1 && (await texts('.term-pane')).length === 1);
  const [left] = await terminals();
  await page("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true }))");
  await until(async () => (await texts('.term-pane')).length === 2);
  // Each scrollbar stands in the middle of the strip beside its text, and the divider leaves it free.
  result.scrollbars = await page("[...document.querySelectorAll('.term-pane')].map((pane) => { const box = (selector) => pane.querySelector(selector).getBoundingClientRect(); const slider = box('.scrollbar.vertical > .slider'); const before = slider.left - box('.xterm-screen').right; const after = pane.getBoundingClientRect().right - slider.right; const divider = document.querySelector('.term-split-divider').getBoundingClientRect(); return slider.width === 4 && before >= 0 && Math.abs(before - after) < 0.1 && (divider.left > slider.right - 1 || divider.right < slider.left); })");
  // A pane's handle shows only while the mouse is near it, or on the line between the panes.
  result.handles = [];
  for (const spot of ["pane.left + 40, pane.top + 200", "pane.left + pane.width / 2 + 60, pane.top + 30", "line.left + 3, line.top + 200"]) {
    await page("(() => { const pane = document.querySelector('.term-pane').getBoundingClientRect(); const line = document.querySelector('.term-split-divider').getBoundingClientRect(); const [clientX, clientY] = [" + spot + "]; document.elementFromPoint(clientX, clientY).dispatchEvent(new PointerEvent('pointermove', { clientX, clientY, bubbles: true })); })()");
    const wanted = [[0, 0], [1, 0], [1, 1]][result.handles.length].join();
    const shown = () => page("[...document.querySelectorAll('.term-pane-handle')].map((handle) => Number(getComputedStyle(handle).opacity)).join()");
    await until(async () => await shown() === wanted);
    result.handles.push(await shown());
  }
  // Dragged by its handle, a small pane changes places with a big one once it is deep enough in it. It grows halfway, the other one shrinks fully, and their text fits.
  const nudge = (key) => page("document.querySelector('.term-split-divider').dispatchEvent(new KeyboardEvent('keydown', { key: '" + key + "', bubbles: true }))");
  for (let i = 0; i < 3; i += 1) { await nudge('ArrowLeft'); await wait(50); }
  const widths = () => page("(() => { const wide = (element) => element.getBoundingClientRect().width; const area = wide(document.querySelector('.term-panes')); return [...document.querySelectorAll('.term-pane')].map((pane) => [Math.round(wide(pane) / area * 100), Math.round(wide(pane.querySelector('.term-host')) - wide(pane))].join()); })()");
  const places = () => page("[...document.querySelectorAll('.term-pane')].map((pane) => Math.round(pane.getBoundingClientRect().left))");
  const point = (type, share) => page("(() => { const area = document.querySelector('.term-panes').getBoundingClientRect(); const handle = document.querySelector('.term-pane-handle'); handle.setPointerCapture = () => {}; handle.dispatchEvent(new PointerEvent('" + type + "', { pointerId: 1, button: 0, bubbles: true, clientX: area.left + area.width * " + share + ", clientY: area.top + 14 })); })()");
  const apart = await places();
  await page("window.fits = -1; new ResizeObserver(() => { window.fits += 1; }).observe(document.querySelector('.term-host')); 0");
  await point('pointerdown', 0.175);
  await point('pointermove', 0.5);
  await wait(100);
  result.fitting = [await widths()];
  await point('pointermove', 0.6);
  await until(async () => JSON.stringify(await places()) === JSON.stringify([...apart].reverse()));
  result.glide = [await page("window.fits"), await page("getComputedStyle(document.querySelector('.term-landing')).visibility")];
  result.fitting.push(await widths());
  await point('pointerup', 0.6);
  await until(async () => !(await texts('[data-pane-moving]')).length);
  result.glide.push(JSON.stringify(await places()) === JSON.stringify([...apart].reverse()), await page("getComputedStyle(document.querySelector('.term-landing')).opacity !== '1'"));
  result.fitting.push(await widths());
  // Let go over its own place, it goes back.
  await point('pointerdown', 0.675);
  await point('pointermove', 0.6);
  await point('pointerup', 0.6);
  await until(async () => !(await texts('[data-pane-moving]')).length);
  result.glide.push(JSON.stringify(await places()) === JSON.stringify([...apart].reverse()));
  await point('pointerdown', 0.675);
  await point('pointermove', 0.1);
  await wait(100);
  await until(async () => (await widths())[0] === '35,10');
  await point('pointerup', 0.1);
  await until(async () => !(await texts('[data-pane-moving]')).length && JSON.stringify(await places()) === JSON.stringify(apart));
  for (let i = 0; i < 3; i += 1) { await nudge('ArrowRight'); await wait(50); }
  await page("document.querySelectorAll('.term-pane')[1].querySelector('textarea').focus()");
  const right = (await terminals()).find((id) => id !== left);
  const start = (id, name) => terminals({ op: 'write', id, data: process.env.CHAT + ' ' + name + '\\r' });

  await start(left, 'left');
  await until(async () => (await texts('.visual-preview h2')).length);
  result.asked = await texts('.visual-preview h2');
  await start(right, 'right');
  await until(async () => (await texts('.preview-control-count'))[0] === '1');
  await click('.visual-preview .preview-close');
  // Closing one goes back to the list it was opened from. Answering it goes back to the terminals.
  const listShows = () => page("(() => { const list = document.querySelector('.preview-history'); return Boolean(list) && getComputedStyle(list).visibility; })()");
  await until(async () => !(await texts('.visual-preview')).length);
  result.list = [await listShows()];
  webContents.debugger.attach();
  // A real press, which could take the focus from the terminal.
  const openList = async () => {
    const [x, y] = await page("(() => { const { left, top, width, height } = document.querySelector('.preview-control').getBoundingClientRect(); return [left + width / 2, top + height / 2]; })()");
    for (const type of ['mousePressed', 'mouseReleased']) await webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await until(async () => (await texts('.preview-card')).length === 2);
  };
  await openList();
  result.panes = await page("[...document.querySelectorAll('.preview-groups > section')].map((e) => [e.querySelector('h3 > b').textContent, e.querySelector('.preview-card-name').textContent, e.querySelector('.preview-card-status').textContent])");

  const answer = async (choice, words) => {
    await click('.preview-groups > section:last-child .preview-card');
    await click('.visual-preview-option:nth-child(' + choice + ') input');
    result.list.push(await listShows());
    await page("document.querySelector('.visual-preview [contenteditable]').focus()");
    if (words) await webContents.insertText(words);
    await click('.visual-preview .send:not(:disabled)');
    await until(async () => !(await texts('.visual-preview')).length);
    result.list.push(await listShows());
    result.typesOn.push(await page("Boolean(document.activeElement.closest('.term-pane'))"));
    await openList();
  };
  result.typesOn = [];
  await answer(1);
  await until(async () => heard('left').length === 1);
  result.ticked = await page("document.querySelectorAll('.visual-preview input:checked').length");
  await answer(2, 'Make it bigger.');
  await until(async () => heard('left').length === 2);
  result.heard = [heard('left').map((line) => line.replace(/preview [0-9a-f]{8}/, 'preview ID')), heard('right').filter(Boolean)];

  await click('.preview-groups > section:last-child .preview-card');
  result.answered = [await until(async () => { const past = await texts('.past-answers p'); return past.length && past; }), await texts('.visual-preview-option:has(.visual-preview-picked) .visual-preview-choice-name')];
  result.blank = await page("!document.querySelector('.visual-preview input:checked') && !document.querySelector('.visual-preview [contenteditable]').textContent");
  // A picture dragged over the window lights up the answer box, and nothing else.
  const drag = (type) => page("(() => { const dataTransfer = new DataTransfer(); dataTransfer.items.add(new File(['x'], 'one.png', { type: 'image/png' })); document.querySelector('.visual-preview-stage').dispatchEvent(new DragEvent('" + type + "', { dataTransfer, bubbles: true, cancelable: true })); })()");
  await drag('dragenter');
  await until(async () => (await texts('.composer-landing')).length === 1);
  result.dropping = [await texts('.composer-placeholder'), await page("(async () => { await new Promise((done) => setTimeout(done, 300)); return ['header', '.visual-preview-choices', 'footer'].map((part) => getComputedStyle(document.querySelector('.preview-panel > ' + part)).opacity); })()")];
  await drag('drop');
  await until(async () => (await texts('.composer-images li')).length === 1);
  result.dropping.push((await texts('.composer-landing')).length);
  await click('.composer-images button');
  await until(async () => !(await texts('.composer-images li')).length);
  // Taking a picture away gives the cursor back to the answer.
  await page("(() => { const clipboardData = new DataTransfer(); clipboardData.items.add(new File(['x'], 'one.png', { type: 'image/png' })); document.querySelector('.composer-field').dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })); })()");
  await until(async () => (await texts('.composer-images li')).length === 1);
  await page("document.querySelector('.composer-images button').focus()");
  await click('.composer-images button');
  await until(async () => !(await texts('.composer-images li')).length);
  await webContents.insertText('Still here');
  result.typesAfterPicture = await page("document.querySelector('.composer-field').textContent");
  await click('.visual-preview .preview-close');
  await until(async () => !(await texts('.visual-preview')).length);
  result.list.push(await listShows());

  const size = () => page("(() => { const { width, height } = document.querySelector('.preview-history').getBoundingClientRect(); return [width / innerWidth, height / innerHeight].map((share) => Math.round(share * 100)); })()");
  await terminals({ op: 'close', id: right });
  await until(async () => (await texts('.preview-groups > section')).length === 1);
  result.left = await texts('.preview-card-name');
  await terminals({ op: 'close', id: left });
  await until(async () => (await texts('.preview-history p'))[0]?.startsWith('No previews yet'));
  result.emptyIsSmall = (await size()).every((share) => share < 25);
  services.stop({ keepTerminals: false });
  await wait(300);
});
`;

// Comments are pinned on a page and on a picture, sent, found again and changed.
const PINS = `
scenario(async () => {
  const { services, webContents } = await openWindow();
  const { page, texts, click, heard } = driver(webContents);
  const box = (selector) => page("(() => { const { left, top, width, height } = document.querySelector('" + selector + "').getBoundingClientRect(); return { left, top, width, height }; })()");
  // Unlike sendInputEvent, this also reaches a sandboxed page.
  const mouse = (event) => webContents.debugger.sendCommand('Input.dispatchMouseEvent', event);
  const press = async (selector, x, y, modifiers = 0) => {
    const { left, top, width, height } = await box(selector);
    const at = { x: Math.round(left + (x < 1 ? x * width : x)), y: Math.round(top + (y < 1 ? y * height : y)), button: 'left', clickCount: 1, modifiers };
    await mouse({ type: 'mousePressed', ...at });
    await mouse({ type: 'mouseReleased', ...at });
  };
  const say = async (words) => {
    await until(() => page("Boolean(document.querySelector('.comment-pin-card:not([data-waiting])')) && document.activeElement.matches('.comment-pin-card [contenteditable]')"));
    await webContents.insertText(words);
    webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    await until(async () => !(await texts('.comment-pin-card')).length);
  };
  const pins = () => texts('.comment-pin');
  const ALT = 1;
  webContents.debugger.attach();
  const message = async (count) => { await until(async () => heard('pins').length === count); return heard('pins')[count - 1].replace(/preview [0-9a-f]{8}/, 'preview ID'); };
  const submit = async () => { await click('.visual-preview .send:not(:disabled)'); await until(async () => !(await texts('.visual-preview')).length); };
  await until(async () => (await terminals()).length === 1 && (await texts('.term-pane')).length === 1);
  const [id] = await terminals();
  await terminals({ op: 'write', id, data: process.env.CHAT + ' pins\\r' });
  await until(() => page("Boolean(document.querySelector('.visual-preview-frame'))"));
  await wait(500);
  result.title = await texts('.visual-preview h2');

  // The pin itself is the cursor wherever a click drops one, also on a page with a cursor of its own.
  let cursor;
  webContents.on('cursor-changed', (_event, type, _image, _scale, _size, spot) => { cursor = type === 'custom' ? 'pin ' + spot.x + ',' + spot.y : type; });
  const over = async (selector, x, y) => { const { left, top, width, height } = await box(selector); await mouse({ type: 'mouseMoved', x: Math.round(left + (x < 1 ? x * width : x)), y: Math.round(top + (y < 1 ? y * height : y)) }); await wait(150); return cursor; };
  // Option drops a pin on a button too. The key goes to the answer, and the mouse need not move.
  const option = async (type, modifiers) => { await webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type, modifiers, key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18 }); await wait(150); return cursor; };
  result.option = [await over('.visual-preview-frame', 60, 220), await option('rawKeyDown', ALT), await option('keyUp', 0)];
  result.cursors = [await over('.visual-preview-frame', 60, 110), await over('.visual-preview-frame', 60, 220), await over('.visual-preview-frame', 300, 300), await over('.preview-panel > header', 300, 10)];
  await press('.visual-preview-frame', 60, 110);
  await say('Is there a smaller one?');
  await press('.visual-preview-frame', 200, 160);
  await until(() => page("Boolean(document.querySelector('.comment-pin-card:not([data-waiting])'))"));
  await press('.comment-pin-card > .preview-close', 0.5, 0.5);
  result.closesEmpty = await until(async () => !(await texts('.comment-pin-card')).length) && (await pins()).length === 1;
  await press('.visual-preview-frame', 60, 220);
  await wait(200);
  result.buttonStillWorks = (await pins()).length === 1;
  await press('.visual-preview-frame', 60, 220, ALT);
  await say('Make this bigger');
  const pin = await box('.comment-pin');
  const frame = await box('.visual-preview-frame');
  result.pinIsWhereTheClickWas = Math.hypot(pin.left - frame.left - 60, pin.top + pin.height - frame.top - 110) <= 2;
  await mouse({ type: 'mouseWheel', x: Math.round(frame.left + 300), y: Math.round(frame.top + 300), deltaX: 0, deltaY: 50 });
  result.pinsScroll = await until(async () => Math.round(pin.top - (await box('.comment-pin')).top) === 50);
  await mouse({ type: 'mouseWheel', x: Math.round(frame.left + 300), y: Math.round(frame.top + 300), deltaX: 0, deltaY: 100 });
  result.hiddenOutOfView = await until(async () => (await pins()).join() === 'Comment 2');
  await click('.visual-preview-option:nth-child(2) .visual-preview-choice');
  await until(() => page("Boolean(document.querySelector('.visual-preview-image')?.complete)"));
  result.cursors.push(await over('.visual-preview-image', 0.25, 0.5));
  await press('.visual-preview-image', 0.25, 0.5);
  await say('Too dark');
  result.waiting = [await texts('.visual-preview-selection'), await texts('.visual-preview-badges')];
  // The cursor is back in the answer, so Enter sends everything.
  result.backToAnswer = await page("document.activeElement.matches('.visual-preview footer .composer-field')");
  webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
  await until(async () => !(await texts('.visual-preview')).length);
  const [words, ...pictures] = (await message(1)).split(' Attached image: ');
  result.first = words;
  result.pictures = pictures.map((path) => readFileSync(path).subarray(0, 3).toString('hex'));

  await click('.preview-control');
  await click('.preview-card');
  await until(async () => (await pins()).length === 1);
  result.found = [await texts('.visual-preview-selection'), await texts('.past-answers p')];
  await click('.comment-pin');
  result.sent = await texts('.comment-pin-card small');
  await click('.comment-pin-card .comment-text');
  await say(' here');
  await click('.preview-nav.previous');
  await until(async () => (await pins()).length === 2);
  // A file dragged straight onto the page lights up the answer box, until the mouse moves without it.
  const drag = (type) => webContents.debugger.sendCommand('Input.dispatchDragEvent', { type, x: 600, y: 200, data: { items: [], files: ['/tmp/one.png'], dragOperationsMask: 1 } });
  await drag('dragEnter');
  await drag('dragOver');
  await until(async () => (await texts('.composer-landing')).length === 1);
  await drag('dragCancel');
  await mouse({ type: 'mouseMoved', x: 600, y: 75 });
  await until(async () => !(await texts('.composer-landing')).length);
  await submit();
  result.second = (await message(2)).split(' Attached image: ')[0];
  services.stop({ keepTerminals: false });
  await wait(300);
});
`;

test('previews from two panes stay with their chats, and every answer reaches the chat that asked', { timeout: 40000 }, async (t) => {
  const { folder, env } = chatFolder(t);
  for (const name of ['left-1', 'left-2', 'right-1', 'right-2']) writeFileSync(join(folder, `${name}.svg`), '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9" />');
  const { result, errors } = await runInElectron(t, PREVIEWS, env);
  assert.deepEqual(result, {
    asked: ['Preview from Pane 1 · ~'],
    panes: [['This pane', 'right-1.svg and 1 more', 'New'], ['Pane 1', 'left-1.svg and 1 more', 'Seen']], ticked: 0,
    heard: [['My answer to your Joy preview ID: I picked 1. left-1.svg.', 'My new answer to your Joy preview ID, instead of my last one: I picked 2. left-2.svg. Make it bigger.'], []],
    answered: [['Picked 2. left-2.svg · “Make it bigger.”', 'Picked 1. left-1.svg'], ['left-2.svg']], blank: true, typesAfterPicture: 'Still here', scrollbars: [true, true], glide: [1, 'visible', true, true, true], fitting: [['35,10', '65,10'], ['50,10', '35,10'], ['65,10', '35,10']], handles: ['0,0', '1,0', '1,1'], dropping: [['Drop your picture here'], ['0.35', '0.35', '1'], 0],
    list: [false, 'hidden', false, 'hidden', false, 'visible'], typesOn: [true, true],
    left: ['left-1.svg and 1 more'],
    emptyIsSmall: true,
  }, errors);
});

test('comments pinned on a preview reach the chat with their place and a picture, and can be changed later', { timeout: 40000 }, async (t) => {
  const { folder, env } = chatFolder(t);
  writeFileSync(join(folder, 'page.html'), '<!doctype html><style>body { cursor: default } p { cursor: text } button { cursor: pointer } body > * { position: absolute; left: 20px; margin: 0; width: 200px; height: 40px }</style>'
    + '<p style="top: 100px">Qwen is the listener</p><button style="top: 200px" onclick="this.textContent = \'Pressed\'">Press</button><p style="top: 3000px">The end</p>');
  writeFileSync(join(folder, 'picture.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="teal"/></svg>');
  const { result, errors } = await runInElectron(t, PINS, env);
  assert.deepEqual(result, {
    title: ['Preview from this chat · ~'], option: ['hand', 'pin 4,28', 'hand'], cursors: ['pin 4,28', 'hand', 'pin 4,28', 'pointer', 'pin 4,28'], closesEmpty: true, backToAnswer: true, buttonStillWorks: true, pinIsWhereTheClickWas: true, pinsScroll: true, hiddenOutOfView: true,
    waiting: [['3 comments to send'], ['2 comments', '1 comment']],
    first: 'My answer to your Joy preview ID: On page.html, 1 at “Qwen is the listener”: Is there a smaller one? 2 at “Pressed”: Make this bigger. '
      + 'On picture.svg, 1 at 25% across and 50% down: Too dark.',
    pictures: ['ffd8ff', 'ffd8ff'],
    found: [['✓ Sent to Claude'], ['3 comments · 2 pictures']], sent: ['Sent'],
    second: 'More on your Joy preview ID. My earlier comments still stand: On picture.svg, 1 at 25% across and 50% down, instead of “Too dark”: Too dark here.',
  }, errors);
});
