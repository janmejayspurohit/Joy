export type UpdateStatus = 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'installing' | 'failed';
export type UpdateState = { version: string; status: UpdateStatus; next?: string; percent?: number; problem?: string };
