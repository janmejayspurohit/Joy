export const TERMINAL_METRICS_INTERVAL = 5000;

export type TerminalMetrics = {
  cpu?: number;
  memory?: number;
  memoryTotal?: number;
  network?: { receive: number; send: number };
};
