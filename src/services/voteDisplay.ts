import type { FeedItemSource, TrendingPaper } from '../types/paper';
import { isTechFeedItem } from './techFeedApi';
import type { PaperCommunityCounts } from './votesApi';

export interface FormatVoteDisplayInput {
  item: Pick<TrendingPaper, 'upvotes' | 'sourceKind' | 'sourceName'> & { arxivId?: string };
  isLiked: boolean;
  communityCount?: PaperCommunityCounts | null;
  communityVotesEnabled: boolean;
}

export interface VoteDisplayInfo {
  sourceKind: FeedItemSource;
  sourceName: string;
  sourceCount: number;
  sourceBadgeText: string | null;
  sourceAriaLabel: string;
  quantaCount: number | null;
  quantaSaveCount: number | null;
  isLocalOnly: boolean;
  quantaButtonText: string;
  quantaAriaLabel: string;
  quantaTitle: string;
}

function sanitizeCount(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

export function formatVoteDisplay({
  item,
  isLiked,
  communityCount,
  communityVotesEnabled,
}: FormatVoteDisplayInput): VoteDisplayInfo {
  const sourceCount = sanitizeCount(item.upvotes);
  const sourceKind: FeedItemSource =
    item.sourceKind === 'hackernews' || item.sourceKind === 'lab_blog'
      ? item.sourceKind
      : 'paper';

  let sourceName: string;
  let sourceBadgeText: string | null;
  let sourceAriaLabel: string;

  if (sourceKind === 'hackernews') {
    sourceName = 'Hacker News';
    sourceBadgeText = sourceCount > 0 ? `${sourceCount} HN pts` : null;
    sourceAriaLabel = `${sourceCount} points on Hacker News`;
  } else if (sourceKind === 'lab_blog') {
    sourceName = item.sourceName?.trim() || 'Lab Blog';
    sourceBadgeText = sourceCount > 0 ? `${sourceCount} pts` : null;
    sourceAriaLabel = `${sourceCount} points on ${sourceName}`;
  } else {
    sourceName = 'Hugging Face';
    sourceBadgeText = sourceCount > 0 ? `${sourceCount} HF` : null;
    sourceAriaLabel = `${sourceCount} upvotes on Hugging Face`;
  }

  const remoteEnabled = Boolean(communityVotesEnabled) && !isTechFeedItem(item);

  if (remoteEnabled) {
    const quantaCount = sanitizeCount(communityCount?.upvotes);
    const quantaSaveCount = sanitizeCount(communityCount?.saves);
    const quantaButtonText =
      quantaCount > 0 ? String(quantaCount) : isLiked ? 'Upvoted' : 'Upvote';
    const actionPhrase = isLiked ? 'Remove Quanta upvote' : 'Upvote on Quanta Feed';
    const quantaAriaLabel = `${actionPhrase} (${quantaCount} Quanta votes)`;

    return {
      sourceKind,
      sourceName,
      sourceCount,
      sourceBadgeText,
      sourceAriaLabel,
      quantaCount,
      quantaSaveCount,
      isLocalOnly: false,
      quantaButtonText,
      quantaAriaLabel,
      quantaTitle: quantaAriaLabel,
    };
  }

  const quantaButtonText = isLiked ? 'Upvoted' : 'Upvote';
  const quantaAriaLabel = isLiked
    ? 'Remove local upvote (saved on this device)'
    : 'Upvote locally (saved on this device)';

  return {
    sourceKind,
    sourceName,
    sourceCount,
    sourceBadgeText,
    sourceAriaLabel,
    quantaCount: null,
    quantaSaveCount: null,
    isLocalOnly: true,
    quantaButtonText,
    quantaAriaLabel,
    quantaTitle: 'Saved reaction on this device (community totals unavailable)',
  };
}
