import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { readCodexPreviewOrigin } from '../core/previewTerminal.ts';

const files = process.argv.slice(2);
const waiting = files[0] === '--wait';
const selection = waiting || files[0] === '--selection';
if (!files.length || (selection && files.length !== 2) || (files.length === 1 && files[0] === '--help')) {
  console.log('Usage: joy-preview <file> [file ...]\n       joy-preview --selection <preview-id>\n       joy-preview --wait <preview-id>');
  process.exitCode = files.length === 1 && files[0] === '--help' ? 0 : 2;
} else {
  try {
    if (selection) printSelection(await readSelection(files[1], waiting));
    else await openPreview(files.map((file) => resolve(file)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Joy could not open the preview.');
    process.exitCode = 1;
  }
}

async function openPreview(paths) {
  const origin = readCodexPreviewOrigin({ provider: 'codex', id: process.env.CODEX_THREAD_ID });
  const response = await requestPreview({ files: paths, ...(origin ? { origin } : {}) });
  const note = response.delivers ? console.log : console.error;
  note(`Preview opened in Joy. Preview ID: ${response.id}`);
  if (response.delivers) {
    console.log('Joy will send you the answer as a new message on Submit. End your turn; do not wait.');
    return;
  }
  note(`Waiting for the answer. If this command is cut off, run: joy-preview --wait ${response.id}`);
  printSelection(await readSelection(response.id, true));
}

function printSelection({ status, files: selected, feedback, images, delivers }) {
  if (delivers && status === 'pending') console.log('Joy will send you the answer as a new message on Submit. End your turn; do not wait.');
  else console.log(JSON.stringify({ status, files: selected, feedback, images }));
}

async function readSelection(id, wait) {
  const deadline = Date.now() + 12 * 60 * 60_000;
  let response = await requestPreview({ selection: id });
  while (wait && !response.delivers && response.status === 'pending' && Date.now() < deadline) {
    await delay(1500);
    response = await requestPreview({ selection: id });
  }
  return response;
}

function requestPreview(command) {
  const home = process.env.JOY_HOME ?? join(homedir(), '.joy');
  return new Promise(function request(done, reject) {
    const socket = createConnection(join(home, 'control', 'preview.sock'));
    let response = '';
    socket.setEncoding('utf8');
    socket.setTimeout(5000, function timedOut() {
      socket.destroy(new Error('Joy did not respond to the preview request.'));
    });
    socket.once('connect', function send() { socket.write(`${JSON.stringify(command)}\n`); });
    socket.on('data', function receive(chunk) {
      response += chunk;
      if (response.length > 16_384) return socket.destroy(new Error('Joy returned an invalid preview response.'));
      const end = response.indexOf('\n');
      if (end === -1) return;
      socket.end();
      try {
        const result = JSON.parse(response.slice(0, end));
        if (result?.ok === true) done(result);
        else reject(new Error(typeof result?.error === 'string' ? result.error : 'Joy could not open the preview.'));
      } catch {
        reject(new Error('Joy returned an invalid preview response.'));
      }
    });
    socket.once('end', function disconnected() { reject(new Error('Joy closed the preview connection before replying.')); });
    socket.once('error', function failed(error) {
      reject(error.code === 'ENOENT' || error.code === 'ECONNREFUSED' ? new Error('Joy’s preview service is unavailable. Open Joy and try again.') : error);
    });
  });
}
