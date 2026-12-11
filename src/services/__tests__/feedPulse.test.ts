import { describe, expect, it } from 'vitest';
import type { TrendingPaper } from '../../types/paper';
import { parseStrictPublishedMs, selectFeedPulse } from '../feedPulse';

function makeItem(overrides: Partial<TrendingPaper> = {}): TrendingPaper {
  return {
    arxivId: '2612.10001',
    title: 'Sample Item',
    abstract: 'Sample abstract.',
    aiKeywords: [],
    authors: ['A. Researcher'],
    publishedDate: '2026-12-11',
    upvotes: 10,
    numComments: 0,
    thumbnailUrl: '',
    mediaUrls: [],
    url: 'https://arxiv.org/abs/2612.10001',
    pdfUrl: 'https://arxiv.org/pdf/2612.10001',
    topic: 'Systems',
    bullets: [],
    ...overrides,
  };
}

describe('parseStrictPublishedMs', () => {
  it('parses full ISO timestamps and YYYY-MM-DD UTC dates while rejecting invalid dates', () => {
    expect(parseStrictPublishedMs('2026-12-11')).toBe(Date.parse('2026-12-11T00:00:00Z'));
    expect(parseStrictPublishedMs('2026-12-11T08:30:00Z')).toBe(
      Date.parse('2026-12-11T08:30:00Z'),
    );
    expect(parseStrictPublishedMs('2026-12-11T08:30:00+05:30')).toBe(
      Date.parse('2026-12-11T08:30:00+05:30'),
    );

    expect(parseStrictPublishedMs('')).toBeNull();
    expect(parseStrictPublishedMs('   ')).toBeNull();
    expect(parseStrictPublishedMs(undefined)).toBeNull();
    expect(parseStrictPublishedMs('not-a-date')).toBeNull();
    expect(parseStrictPublishedMs('2026-02-30')).toBeNull();
    expect(parseStrictPublishedMs('2026-13-01')).toBeNull();
    expect(parseStrictPublishedMs('2026-12-11T25:00:00Z')).toBeNull();
  });
});

describe('selectFeedPulse (Issue #18)', () => {
  const NOW = Date.parse('2026-12-11T12:00:00Z');

  it('separates a fresh 4h paper from a viral 10d item and never backfills freshItems', () => {
    const viral10d = makeItem({
      arxivId: 'hn:999',
      sourceKind: 'hackernews',
      sourceName: 'Hacker News',
      publishedDate: '2026-12-01T12:00:00Z',
      upvotes: 900,
    });
    const fresh4h = makeItem({
      arxivId: '2612.10002',
      publishedDate: '2026-12-11T08:00:00Z',
      upvotes: 4,
    });

    const pulse = selectFeedPulse([viral10d, fresh4h], { nowMs: NOW, limit: 5 });

    expect(pulse.windowHours).toBe(24);
    expect(pulse.freshItems).toHaveLength(1);
    expect(pulse.freshItems[0].item.arxivId).toBe('2612.10002');
    expect(pulse.freshItems[0].ageHours).toBeCloseTo(4, 5);

    expect(pulse.popularItems).toHaveLength(1);
    expect(pulse.popularItems[0].item.arxivId).toBe('hn:999');
    expect(pulse.popularItems[0].ageHours).toBeCloseTo(240, 5);
  });

  it('returns empty freshItems when nothing is within the window (no backfill)', () => {
    const oldItems = [
      makeItem({ arxivId: 'old-1', publishedDate: '2026-12-08', upvotes: 120 }),
      makeItem({ arxivId: 'old-2', publishedDate: '2026-12-09', upvotes: 80 }),
    ];

    const pulse = selectFeedPulse(oldItems, { nowMs: NOW });

    expect(pulse.freshItems).toEqual([]);
    expect(pulse.popularItems.map((e) => e.item.arxivId)).toEqual(['old-1', 'old-2']);
  });

  it('excludes future timestamps from both fresh and popular and excludes invalid dates', () => {
    const futureIso = makeItem({
      arxivId: 'future-iso',
      publishedDate: '2026-12-11T12:00:01Z',
      upvotes: 500,
    });
    const futureDate = makeItem({
      arxivId: 'future-date',
      publishedDate: '2026-12-12',
      upvotes: 400,
    });
    const missingDate = makeItem({
      arxivId: 'missing-date',
      publishedDate: '',
      upvotes: 300,
    });
    const invalidDate = makeItem({
      arxivId: 'invalid-date',
      publishedDate: '2026-02-29',
      upvotes: 250,
    });
    const validDateOnly = makeItem({
      arxivId: 'valid-today',
      publishedDate: '2026-12-11',
      upvotes: 12,
    });

    const pulse = selectFeedPulse(
      [futureIso, futureDate, missingDate, invalidDate, validDateOnly],
      { nowMs: NOW },
    );

    expect(pulse.freshItems.map((e) => e.item.arxivId)).toEqual(['valid-today']);
    expect(pulse.freshItems[0].publishedMs).toBe(Date.parse('2026-12-11T00:00:00Z'));
    expect(pulse.freshItems[0].ageHours).toBeCloseTo(12, 5);
    expect(pulse.popularItems).toEqual([]);
  });

  it('treats exact 24h boundary as fresh and 24h+1ms as popular', () => {
    const exact24h = makeItem({
      arxivId: 'exact-24h',
      publishedDate: '2026-12-10T12:00:00Z',
      upvotes: 15,
    });
    const justPast24h = makeItem({
      arxivId: 'past-24h',
      publishedDate: '2026-12-10T11:59:59Z',
      upvotes: 50,
    });

    const pulse = selectFeedPulse([exact24h, justPast24h], { nowMs: NOW, windowHours: 24 });

    expect(pulse.freshItems.map((e) => e.item.arxivId)).toEqual(['exact-24h']);
    expect(pulse.freshItems[0].ageHours).toBe(24);
    expect(pulse.popularItems.map((e) => e.item.arxivId)).toEqual(['past-24h']);
  });

  it('sorts fresh and popular by upvotes desc then publishedMs desc and respects limit', () => {
    const items = [
      makeItem({ arxivId: 'f1', publishedDate: '2026-12-11T02:00:00Z', upvotes: 10 }),
      makeItem({ arxivId: 'f2', publishedDate: '2026-12-11T10:00:00Z', upvotes: 10 }),
      makeItem({ arxivId: 'f3', publishedDate: '2026-12-11T01:00:00Z', upvotes: 25 }),
      makeItem({ arxivId: 'p1', publishedDate: '2026-12-05T00:00:00Z', upvotes: 40 }),
      makeItem({ arxivId: 'p2', publishedDate: '2026-12-08T00:00:00Z', upvotes: 40 }),
      makeItem({ arxivId: 'p3', publishedDate: '2026-12-03T00:00:00Z', upvotes: 90 }),
    ];

    const pulse = selectFeedPulse(items, { nowMs: NOW, limit: 2 });

    expect(pulse.freshItems.map((e) => e.item.arxivId)).toEqual(['f3', 'f2']);
    expect(pulse.popularItems.map((e) => e.item.arxivId)).toEqual(['p3', 'p2']);
  });
});
