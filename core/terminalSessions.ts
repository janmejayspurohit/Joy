import { connect } from 'node:net';
import { messageKeys } from './claudeMessages.ts';
import { hold, whenFree } from './keyHold.ts';
import { readAssistantSession, type AssistantSession, type TerminalResumeEntry } from '../ptyd/sessionIdentity.ts';
import { PTYD_SOCK } from './paths.ts';

const MAX_SNAPSHOT_BYTES = 64 * 1024;
const SNAPSHOT_TIMEOUT_MS = 1500;

function readSnapshot(value: unknown): TerminalResumeEntry[] {
  if (!Array.isArray(value)) return [];
  const terminals = new Map<string, TerminalResumeEntry>();
  for (const entry of value as unknown[]) {
    if (!entry || typeof entry !== 'object') continue;
    const { id, resume: candidate } = entry as Partial<TerminalResumeEntry>;
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || terminals.has(id)) continue;
    const resume = readAssistantSession(candidate);
    if (resume || candidate === undefined) terminals.set(id, { id, resume });
  }
  return [...terminals.values()];
}

export function requestSnapshot(): Promise<TerminalResumeEntry[]> {
  return new Promise(function request(resolve) {
    const socket = connect(PTYD_SOCK);
    let buffer = '';
    let bytes = 0;
    let finished = false;
    const deadline = setTimeout(unavailable, SNAPSHOT_TIMEOUT_MS).unref();

    function finish(terminals: TerminalResumeEntry[]): void {
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      socket.destroy();
      resolve(terminals);
    }

    function unavailable(): void { finish([]); }

    function receive(chunk: string): void {
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_SNAPSHOT_BYTES) { unavailable(); return; }
      buffer += chunk;
      for (let end = buffer.indexOf('\n'); end !== -1; end = buffer.indexOf('\n')) {
        try {
          const response = JSON.parse(buffer.slice(0, end)) as { ev?: unknown; terminals?: unknown } | null;
          if (response?.ev === 'resume-snapshot') { finish(readSnapshot(response.terminals)); return; }
          if (response?.ev === 'error') { unavailable(); return; }
        } catch { unavailable(); return; }
        buffer = buffer.slice(end + 1);
      }
    }

    socket.setEncoding('utf8');
    socket.on('data', receive);
    socket.once('error', unavailable);
    socket.once('close', unavailable);
    socket.once('connect', function ask(): void {
      socket.write('{"op":"resume-snapshot"}\n');
    });
  });
}

export async function findTerminal({ provider, id }: AssistantSession): Promise<string | undefined> {
  const terminals = await requestSnapshot();
  return terminals.find(({ resume }) => resume?.provider === provider && resume.id === id)?.id;
}

export function typeIntoTerminal(id: string, text: string): void {
  whenFree(id, function typeMessage(): void {
    hold(id);
    const socket = connect(PTYD_SOCK);
    socket.on('error', () => socket.destroy());
    socket.end(messageKeys(text).map(data => `${JSON.stringify({ op: 'write', id, data })}\n`).join(''));
  });
}
