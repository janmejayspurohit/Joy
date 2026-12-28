// "key": GitHub keeps Joy's releases private, so Joy needs a key to read them.
export type UpdateStatus = 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'installing' | 'key' | 'failed';
export type UpdateState = { version: string; status: UpdateStatus; next?: string; percent?: number; problem?: string };
