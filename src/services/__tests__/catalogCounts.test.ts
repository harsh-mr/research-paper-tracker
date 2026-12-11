import { describe, expect, it } from 'vitest';
import type { PaperDeck, RadarEntry, RadarRefreshProgress, TrendingPaper } from '../../types/paper';
import { computeCatalogCounts } from '../catalogCounts';

function makeFeedItem(arxivId: string, withDeck = true): TrendingPaper {
  const deck: PaperDeck | undefined = withDeck
    ? {
        arxivId,
        generatedAt: '2026-12-11T00:00:00Z',
        topic: 'Agents',
        gist: 'Short summary',
        slides: [
          { type: 'cover', tag: 'Agents', heading: 'Headline' },
          { type: 'outro', tag: 'Takeaways', heading: 'Why', points: ['A', 'B'] },
        ],
      }
    : undefined;

  return {
    arxivId,
    title: `Paper ${arxivId}`,
    abstract: 'Abstract',
    aiKeywords: [],
    authors: ['Author'],
    publishedDate: '2026-12-11',
    upvotes: 10,
    numComments: 0,
    thumbnailUrl: '',
    mediaUrls: [],
    url: `https://arxiv.org/abs/${arxivId}`,
    pdfUrl: `https://arxiv.org/pdf/${arxivId}`,
    topic: 'Agents',
    bullets: [],
    deck,
  };
}

function makeRadarEntry(arxivId: string, overrides: Partial<RadarEntry> = {}): RadarEntry {
  return {
    arxivId,
    title: `Radar ${arxivId}`,
    authors: ['Author'],
    abstract: 'Abstract',
    publishedDate: '2026-12-11',
    updatedDate: '2026-12-11',
    primaryCategory: 'cs.AI',
    categories: ['cs.AI'],
    url: `https://arxiv.org/abs/${arxivId}`,
    pdfUrl: `https://arxiv.org/pdf/${arxivId}`,
    matchedWatchIds: ['w1'],
    firstSeenAt: '2026-12-11T10:00:00Z',
    ...overrides,
  };
}

const IDLE_PROGRESS: RadarRefreshProgress = {
  running: false,
  currentWatchName: '',
  completed: 0,
  total: 0,
  errors: [],
};

describe('computeCatalogCounts (Issue #22)', () => {
  it('computes feed deck vs other counts and deduplicates overlapping/versioned/dismissed/baseline radar entries', () => {
    const items = [
      makeFeedItem('2612.00001v1', true),
      makeFeedItem('2612.00002', true),
      makeFeedItem('hn:50843159', false),
    ];

    const radarEntries = [
      // Overlaps with feed item 2612.00001v1 via arXiv prefix & v2
      makeRadarEntry('arXiv:2612.00001v2'),
      // Duplicate canonical ID in radar (baseline + non-baseline) -> deduplicates to 1, unread
      makeRadarEntry('2612.10001v1', { isBaseline: true }),
      makeRadarEntry('2612.10001v2', { isBaseline: false }),
      // Pure baseline entry -> counts in matches & uniqueOnly, NOT unread
      makeRadarEntry('2612.10002', { isBaseline: true }),
      // Saved entry -> counts in matches & uniqueOnly, NOT unread
      makeRadarEntry('2612.10003'),
      // Dismissed entry -> excluded everywhere
      makeRadarEntry('2612.10004v1'),
    ];

    const counts = computeCatalogCounts({
      items,
      visibleFeedCount: 2,
      radarEntries,
      dismissedArxivIds: ['2612.10004'],
      savedArxivSet: new Set(['2612.10003v2']),
      radarProgress: IDLE_PROGRESS,
      lastRadarRefreshAt: '2026-12-11T12:00:00Z',
      isOnline: true,
    });

    expect(counts.totalFeedItems).toBe(3);
    expect(counts.visibleFeedCount).toBe(2);
    expect(counts.fullDeckCount).toBe(2);
    expect(counts.otherStoriesCount).toBe(1);
    expect(counts.radarMatchesCount).toBe(4); // 2612.00001, 2612.10001, 2612.10002, 2612.10003
    expect(counts.radarUnreadCount).toBe(2); // 2612.00001, 2612.10001
    expect(counts.radarUniqueOnlyCount).toBe(3); // 2612.10001, 2612.10002, 2612.10003
    expect(counts.combinedUniqueCount).toBe(6); // 3 feed + 3 unique radar (NO double counting 2612.00001)
    expect(counts.radarState).toBe('ready');
  });

  it('derives all radarState values accurately', () => {
    const base = {
      items: [makeFeedItem('2612.00001')],
      visibleFeedCount: 1,
      radarEntries: [] as RadarEntry[],
      dismissedArxivIds: [] as string[],
      savedArxivSet: new Set<string>(),
      isOnline: true,
    };

    expect(
      computeCatalogCounts({
        ...base,
        radarProgress: { ...IDLE_PROGRESS, running: true, currentWatchName: 'Agents', total: 2 },
        lastRadarRefreshAt: undefined,
      }).radarState,
    ).toBe('scanning');

    expect(
      computeCatalogCounts({
        ...base,
        radarProgress: {
          ...IDLE_PROGRESS,
          errors: [{ watchId: 'w1', watchName: 'Agents', message: 'Timeout' }],
        },
        lastRadarRefreshAt: undefined,
      }).radarState,
    ).toBe('error');

    expect(
      computeCatalogCounts({
        ...base,
        radarProgress: IDLE_PROGRESS,
        lastRadarRefreshAt: undefined,
      }).radarState,
    ).toBe('never_scanned');

    expect(
      computeCatalogCounts({
        ...base,
        radarEntries: [makeRadarEntry('2612.99999')],
        dismissedArxivIds: ['2612.99999'],
        radarProgress: IDLE_PROGRESS,
        lastRadarRefreshAt: '2026-12-11T12:00:00Z',
      }).radarState,
    ).toBe('empty');
  });
});
