import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { ClaudeMessages } from './claudeMessages.ts';
import { feedbackFolder, type PreviewGallery, type PreviewResult } from './preview.ts';
import { findChat, previewOwner } from './previewTerminal.ts';
import { SSH_KEY, sendFiles, withSizes } from './remotePreviews.ts';
import { Wire } from './wire.ts';

type Answer = { result: PreviewResult; gallery: PreviewGallery; images: { path: string; size: number }[] };

// Set by the ssh command in Joy's terminals, on the Mac the user sits at.
export function sshKey(): string | undefined {
  const key = process.env.LC_JOY;
  return key && SSH_KEY.test(key) && existsSync(socketPath(key)) ? key : undefined;
}

function socketPath(key: string): string {
  return `/tmp/joy-${key}.sock`;
}

// Runs for as long as the chat does: shows the files in the Joy at the other end of the SSH connection, and brings the answers back.
export async function runRemoteChat(key: string, caller: unknown, files: readonly string[], say: (line: unknown) => void): Promise<void> {
  const socket = connect(socketPath(key));
  await new Promise<void>((connected, reject) => { socket.once('connect', connected).once('error', () => reject(new Error('Joy on the other Mac cannot be reached. Connect again from a Joy terminal.'))); });
  socket.on('error', () => socket.destroy());
  const wire = new Wire(socket);
  const claude = new ClaudeMessages((_terminal, text) => wire.send({ text }));
  const chat = await findChat(caller);
  const { answer, pid } = await previewOwner({ ...chat, terminal: 'over SSH' }, claude);

  const sized = await withSizes(files.map(file => resolve(file)));
  wire.send({ key, chat: pid ?? process.pid, files: sized });
  // Joy says why when it refuses them.
  await sendFiles(socket, sized).catch(() => undefined);
  const opened = await wire.line();
  if (typeof opened?.id !== 'string') throw new Error(String(opened?.error ?? 'Joy on the other Mac did not answer.'));
  say({ ...opened, delivers: Boolean(answer) });
  if (answer && pid) spawn('/usr/bin/caffeinate', ['-m', '-w', String(pid)], { stdio: 'ignore' }).once('exit', () => socket.destroy());

  for (let line = await wire.line(); line; line = await wire.line()) {
    const { result, gallery, images } = line as Answer;
    const folder = images.length ? await feedbackFolder() : '';
    const saved = images.map(({ path }) => join(folder, basename(path)));
    for (const [index, { size }] of images.entries()) await wire.save(saved[index], size);
    const complete = { ...result, ...(saved.length ? { images: saved } : {}) };
    if (!answer) { say(complete); break; }
    void deliver(complete, gallery);
  }
  socket.destroy();
  if (pid) claude.forget(pid);

  async function deliver(result: PreviewResult, gallery: PreviewGallery): Promise<void> {
    const delivery = await answer?.(result, gallery);
    await delivery?.arrived;
    wire.send({ arrived: true });
  }
}
