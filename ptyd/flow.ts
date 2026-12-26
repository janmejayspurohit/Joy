export const FLOW_PAUSE_CHARS = 64 * 1024;
// Also where the daemon resumes: a window that has parsed everything can still owe up to this much.
export const FLOW_ACK_CHARS = 16 * 1024;
// Shared by every pane, so many floods at once still fit the socket limits.
export const FLOW_TOTAL_CHARS = 128 * 1024;
