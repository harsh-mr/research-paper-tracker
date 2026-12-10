export function formatCompactStars(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

export function formatShortDate(dateStr: string): string {
  if (!dateStr) return 'Recent';
  const dt = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateStr.slice(0, 10);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function formatRelativeAge(dateStr: string): string {
  if (!dateStr) return 'Recent';
  const dt = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateStr.slice(0, 10);
  const diffDays = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 86_400_000));
  if (diffDays === 0) return 'Today';
  if (diffDays <= 30) return `${diffDays}d`;
  return formatShortDate(dateStr);
}

/** Byline when a paper has no authors or org: kept identical everywhere. */
export const UNKNOWN_CREATOR = 'arXiv preprint';

export function getMonogram(name: string): string {
  if (name === UNKNOWN_CREATOR) return 'aX';
  const words = name.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'OP';
  if (words.length === 1) {
    const w = words[0];
    const caps = w.replace(/[^A-Z]/g, '');
    return (caps.length >= 2 ? caps.slice(0, 2) : w.slice(0, 2)).toUpperCase();
  }
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}
