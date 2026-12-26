export type AssistantSession = { provider: 'codex' | 'claude'; id: string };
// An entry without a session is a terminal known to be running no assistant.
export type TerminalResumeEntry = { id: string; resume?: AssistantSession };

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function readAssistantSession(value: unknown): AssistantSession | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { provider, id } = value as Partial<AssistantSession>;
  if ((provider !== 'codex' && provider !== 'claude') || typeof id !== 'string' || !UUID.test(id)) return undefined;
  return { provider, id };
}
