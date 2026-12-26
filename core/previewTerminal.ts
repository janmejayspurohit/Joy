import { execFile } from 'node:child_process';
import { PREVIEW_ID, type PreviewAnswer } from './preview.ts';

type QueueCodexPreview = (thread: string, text: string) => Promise<void>;
type CodexPreviewOrigin = { provider: 'codex'; id: string };

export function readCodexPreviewOrigin(value: unknown): CodexPreviewOrigin | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { provider, id } = value as Partial<CodexPreviewOrigin>;
  if (provider !== 'codex' || typeof id !== 'string' || !PREVIEW_ID.test(id)) return undefined;
  return { provider, id };
}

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

export function claimTerminalPreview(origin: unknown, queue: QueueCodexPreview = queueCodexPreview): PreviewAnswer | undefined {
  const session = readCodexPreviewOrigin(origin);
  if (!session) return undefined;
  return async function answer(result): Promise<void> {
    if (result.status !== 'selected' && result.status !== 'feedback') return;
    const picked = result.status === 'selected'
      ? `I picked ${result.files.map(file => `${file.position}. ${file.name}`).join(', ')}.`
      : '';
    const text = ['My answer to your Joy preview:', picked, result.feedback, ...(result.images ?? []).map(path => `Attached image: ${path}`)].filter(Boolean).join('\n');
    await queue(session.id, text);
  };
}
