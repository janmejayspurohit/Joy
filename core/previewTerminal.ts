import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { processSnapshot } from '../ptyd/assistantSessions.ts';
import { readAssistantSession, type AssistantSession } from '../ptyd/sessionIdentity.ts';
import type { ClaudeMessages } from './claudeMessages.ts';
import type { PreviewAnswer, PreviewGallery, PreviewOwner, PreviewResult } from './preview.ts';
import { isPlan } from './previewLimits.ts';
import { findTerminal } from './terminalSessions.ts';

type SendToCodex = (thread: string, text: string) => Promise<void>;
type Chat = { pid?: number; session?: AssistantSession; terminal?: string };

function queueCodexPreview(thread: string, text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // An app opened from the Dock lacks the user's PATH, so their login shell finds codex.
    execFile(process.env.SHELL ?? '/bin/zsh', ['-lic', 'exec codex "$@"', 'codex', 'queue', '--thread', thread, '--message', text], {
      env: { ...process.env, JOY_TOKEN: undefined },
      timeout: 10_000, maxBuffer: 16 * 1024,
    }, error => {
      if (error) reject(new Error('Joy could not queue the answer in the originating Codex thread. Try again.'));
      else resolve();
    });
  });
}

function planText({ status, feedback }: PreviewResult, { id, answers: earlier }: PreviewGallery): string {
  const plan = `your plan (Joy preview ${id.slice(0, 8)})`;
  const comments = earlier ? 'My new comments on' : 'My comments on';
  return [status === 'selected' ? `I approve ${plan}. Go ahead.` : `${comments} ${plan}:`, feedback].filter(Boolean).join('\n');
}

// Comments add to the ones sent before. Any other answer replaces the last one.
function hasComments(result: PreviewResult, { answers = [] }: PreviewGallery): boolean {
  return [result, ...answers.map(answer => answer.result)].some(({ comments }) => comments);
}

function answerText(result: PreviewResult, gallery: PreviewGallery): string {
  if (isPlan(gallery.files)) return planText(result, gallery);
  const { id, answers: earlier } = gallery;
  const preview = `Joy preview ${id.slice(0, 8)}`;
  let opening = `My answer to your ${preview}:`;
  if (earlier) opening = hasComments(result, gallery) ? `More on your ${preview}. My earlier comments still stand:` : `My new answer to your ${preview}, instead of my last one:`;
  return [
    opening,
    result.status === 'selected' && `I picked ${result.files.map(file => `${file.position}. ${file.name}`).join(', ')}.`,
    result.feedback,
    ...(result.comments ?? []).map(comment => /[.!?…]$/.test(comment) ? comment : `${comment}.`),
    ...(result.images ?? []).map(path => `Attached image: ${path}`),
  ].filter(Boolean).join('\n');
}

// The caller is the joy-preview command. The nearest Claude or Codex above it is the chat that asked.
export async function findChat(caller: unknown): Promise<Chat> {
  const { parent, claude, codex } = (caller ?? {}) as Record<string, unknown>;
  const processes = await processSnapshot();
  let current = typeof parent === 'number' ? processes.get(parent) : undefined;
  while (current && current.pid > 1 && current.program !== 'claude' && current.program !== 'codex') current = processes.get(current.parent);
  const provider = current?.program === 'claude' ? 'claude' : 'codex';
  const session = readAssistantSession({ provider, id: provider === 'claude' ? claude : codex });
  return { pid: current && current.pid > 1 ? current.pid : undefined, session, terminal: session && await findTerminal(session) };
}

// Without a way to reach the chat, the command that opened the preview waits for the answer instead.
export async function previewOwner({ pid, session, terminal }: Chat, claude: ClaudeMessages, sendToCodex: SendToCodex = queueCodexPreview): Promise<PreviewOwner> {
  let answer: PreviewAnswer | undefined;
  if (session?.provider === 'codex') answer = (result, gallery) => sendToCodex(session.id, answerText(result, gallery));
  if (session?.provider === 'claude' && pid && terminal && await claude.canReach(pid)) {
    answer = (result, gallery) => {
      // A message that is still waiting is replaced by the next one with its name.
      const message = isPlan(gallery.files) || hasComments(result, gallery) ? randomUUID() : gallery.id;
      claude.send({ pid, terminal }, message, answerText(result, gallery));
    };
  }
  return { pid, terminal, answer };
}
