export function shortTime(time: number, now = new Date()): string {
  const date = new Date(time);
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const lastWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  return date.toLocaleDateString([], date >= lastWeek ? { weekday: 'short' } : { month: 'short', day: 'numeric' });
}
