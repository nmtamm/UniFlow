import type { SummaryCheckpointItem } from '@/types';

export function formatCheckpointDate(isoString: string): { dateStr: string; timeStr: string } {
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return { dateStr: isoString, timeStr: '' };
    const dateStr = d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const timeStr = d.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return { dateStr, timeStr };
  } catch {
    return { dateStr: isoString, timeStr: '' };
  }
}

export function filterCheckpoints(
  checkpoints: SummaryCheckpointItem[],
  searchQuery: string,
): SummaryCheckpointItem[] {
  if (!searchQuery.trim()) return checkpoints;
  const q = searchQuery.toLowerCase().trim();
  return checkpoints.filter((cp) => {
    const { dateStr, timeStr } = formatCheckpointDate(cp.checkpoint);
    return (
      cp.summary.toLowerCase().includes(q) ||
      dateStr.toLowerCase().includes(q) ||
      timeStr.toLowerCase().includes(q)
    );
  });
}
