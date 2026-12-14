import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaperDeck, TrendingPaper } from '../../types/paper';
import type { RawTechFeedItem } from '../../../shared/techFeedParser';
import {
  buildCatalogIndex,
  findCuratedTechItemById,
  hasPaginationOrFilterParams,
  paginateDailyDecksPayload,
  paginateTechDecksPayload,
  type CuratedTechPayload,
} from '../../../shared/feedPagination';
import { loadGithubJson, serveGithubJson } from '../../../shared/edgeJson';
import { catalogEntryToPreviewItem } from '../catalogApi';
import { computeCatalogCounts } from '../catalogCounts';
import { stabilizeAppendOrder } from '../feedOrderStability';
import {
  buildFrontierHubs,
  classifyCodeLink,
  hasMeasuredBenchmark,
  isSurveyOrDeepGuide,
} from '../topicCatalog';
import {
  fetchCuratedDecksPage,
  readCachedTrendingPapers,
  writeCachedTrendingPapers,
} from '../trendingApi';
import {
  readCachedTechFeedItems,
  writeCachedTechFeedItems,
} from '../techFeedApi';
import { resolveSharedPostById } from '../sharePost';
import { _resetVoterTokenFallbackForTest } from '../votesApi';
import { useTrackerStore, type TrackerStore } from '../../state/useTrackerStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeDeck(index: number, overrides: Partial<PaperDeck> = {}): PaperDeck {
  const day = String(1 + (index % 28)).padStart(2, '0');
  const hour = String(index % 24).padStart(2, '0');
  const minute = String(index % 60).padStart(2, '0');
  const arxivId = overrides.arxivId ?? `2612.${String(10000 + index).padStart(5, '0')}`;
  return {
    arxivId,
    generatedAt: `2026-12-${day}T${hour}:${minute}:00.000Z`,
    topic: index % 5 === 0 ? 'Robotics' : 'Agents',
    paperTitle: `Paper ${index}: Sparse Attention Scaling`,
    authors: ['Ada Lovelace'],
    orgName: 'Quanta Lab',
    gist: `Summary gist for paper ${index}.`,
    slides: [
      {
        type: 'cover',
        tag: index % 5 === 0 ? 'Robotics' : 'Agents',
        heading: `Hook headline for paper ${index}`,
      },
      {
        type: 'bullets',
        tag: 'Key Idea',
        heading: `Core finding ${index}`,
        bullets: [
          { lead: 'Method', text: `Uses sparse routing for paper ${index}.` },
          { lead: 'Result', text: `Improves benchmark throughput by ${10 + (index % 20)}%.` },
        ],
      },
    ],
    ...overrides,
  };
}

function makeTechItem(index: number, overrides: Partial<RawTechFeedItem> = {}): RawTechFeedItem {
  const day = String(1 + (index % 28)).padStart(2, '0');
  const id = overrides.id ?? `hn:${50000000 + index}`;
  return {
    id,
    sourceKind: index % 2 === 0 ? 'hackernews' : 'lab_blog',
    sourceName: index % 2 === 0 ? 'Hacker News' : 'Anthropic',
    title: `Tech story ${index}`,
    summary: `Summary for tech story ${index} covering inference kernels.`,
    url: `https://example.com/story/${index}`,
    articleDomain: 'example.com',
    authors: ['Jane Engineer'],
    publishedDate: `2026-12-${day}`,
    points: 100 + index,
    numComments: 25,
    tags: index % 2 === 0 ? ['Hacker News', 'Systems'] : ['Anthropic', 'Agents'],
    ...overrides,
  };
}

function makeTrendingCard(index: number): TrendingPaper {
  const arxivId = `2612.${String(10000 + index).padStart(5, '0')}`;
  return {
    arxivId,
    title: `Trending Paper ${index}`,
    abstract: `Abstract ${index}`,
    aiKeywords: ['agents'],
    authors: ['Ada'],
    publishedDate: '2026-12-12',
    upvotes: index,
    numComments: 1,
    thumbnailUrl: '',
    mediaUrls: [],
    url: `https://arxiv.org/abs/${arxivId}`,
    pdfUrl: `https://arxiv.org/pdf/${arxivId}`,
    topic: 'Agents',
    bullets: [{ kind: 'what', label: 'Core', text: `Bullet ${index}` }],
  };
}

describe('shared/feedPagination backend slicing (1,000+ post archive)', () => {
  it('detects bare vs paginated/filtered URLs', () => {
    expect(hasPaginationOrFilterParams(new URL('https://quantafeed.com/api/decks'))).toBe(false);
    expect(hasPaginationOrFilterParams(new URL('https://quantafeed.com/api/decks?limit=30'))).toBe(
      true,
    );
    expect(hasPaginationOrFilterParams(new URL('https://quantafeed.com/api/decks?offset=40'))).toBe(
      true,
    );
    expect(
      hasPaginationOrFilterParams(new URL('https://quantafeed.com/api/decks?id=2612.04464')),
    ).toBe(true);
    expect(
      hasPaginationOrFilterParams(new URL('https://quantafeed.com/api/decks?ids=2612.04464')),
    ).toBe(true);
    expect(
      hasPaginationOrFilterParams(new URL('https://quantafeed.com/api/decks?topic=Robotics')),
    ).toBe(true);
    expect(hasPaginationOrFilterParams(new URL('https://quantafeed.com/api/decks?q=mamba'))).toBe(
      true,
    );
  });

  it('paginates 1,200 paper decks deterministically and supports id, ids, topic, and q queries', () => {
    const decks: Record<string, PaperDeck> = {};
    for (let i = 0; i < 1200; i++) {
      const d = makeDeck(i, {
        generatedAt: new Date(Date.UTC(2026, 0, 1) + i * 3600_000).toISOString(),
        paperTitle: i === 42 ? 'Mamba-3 State Space Kernels' : `Paper ${i}`,
      });
      decks[d.arxivId] = d;
    }
    const payload = { version: 2, updatedAt: '2026-12-13T00:00:00Z', decks };

    // Page 1 (newest 36)
    const page1 = paginateDailyDecksPayload(
      payload,
      new URL('https://quantafeed.com/api/decks?limit=36&offset=0'),
    );
    expect(Object.keys(page1.decks)).toHaveLength(36);
    expect(page1.total).toBe(1200);
    expect(page1.totalAll).toBe(1200);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(36);
    // Newest deck (index 1199) comes first
    expect(Object.keys(page1.decks)[0]).toBe('2612.11199');

    // Final page
    const lastPage = paginateDailyDecksPayload(
      payload,
      new URL('https://quantafeed.com/api/decks?limit=50&offset=1180'),
    );
    expect(Object.keys(lastPage.decks)).toHaveLength(20);
    expect(lastPage.hasMore).toBe(false);
    expect(lastPage.nextOffset).toBeNull();

    // Limit clamping (> 100 clamps to 100)
    const clamped = paginateDailyDecksPayload(
      payload,
      new URL('https://quantafeed.com/api/decks?limit=9999&offset=-5'),
    );
    expect(Object.keys(clamped.decks)).toHaveLength(100);
    expect(clamped.offset).toBe(0);

    // Single ID lookup with arXiv: prefix + v2 version suffix
    const byId = paginateDailyDecksPayload(
      payload,
      new URL('https://quantafeed.com/api/decks?id=arXiv:2612.10042v2'),
    );
    expect(Object.keys(byId.decks)).toEqual(['2612.10042']);
    expect(byId.totalAll).toBe(1200);
    expect(byId.hasMore).toBe(false);

    // Topic filter
    const robotics = paginateDailyDecksPayload(
      payload,
      new URL('https://quantafeed.com/api/decks?topic=Robotics&limit=50&offset=0'),
    );
    expect(robotics.total).toBe(240);
    expect(robotics.totalAll).toBe(1200);
    expect(Object.keys(robotics.decks)).toHaveLength(50);
    expect(robotics.hasMore).toBe(true);
    expect(Object.values(robotics.decks).every((d) => d.topic === 'Robotics')).toBe(true);

    // Full-archive keyword search finds item #42 even though it sits deep in the archive
    const search = paginateDailyDecksPayload(
      payload,
      new URL('https://quantafeed.com/api/decks?q=mamba-3+kernels'),
    );
    expect(Object.keys(search.decks)).toEqual(['2612.10042']);
    expect(search.total).toBe(1);
    expect(search.totalAll).toBe(1200);
  });

  it('paginates 500 tech decks deterministically and supports topic and search queries', () => {
    const items = Array.from({ length: 500 }, (_, i) =>
      makeTechItem(i, {
        title: i === 7 ? 'DeepMind AlphaEvolve Kernel Discovery' : `Tech story ${i}`,
      }),
    );
    const payload = { version: 1, updatedAt: '2026-12-13T00:00:00Z', items };

    const p1 = paginateTechDecksPayload(
      payload,
      new URL('https://quantafeed.com/api/tech-feed?limit=24&offset=0'),
    );
    expect(p1.items).toHaveLength(24);
    expect(p1.total).toBe(500);
    expect(p1.totalAll).toBe(500);
    expect(p1.hasMore).toBe(true);
    expect(p1.nextOffset).toBe(24);

    const search = paginateTechDecksPayload(
      payload,
      new URL('https://quantafeed.com/api/tech-feed?q=alphaevolve'),
    );
    expect(search.items.map((it) => it.id)).toEqual(['hn:50000007']);
    expect(search.hasMore).toBe(false);
  });

  it('applies edgeJson transform to both fresh fetches and preserves full payload', async () => {
    const decks: Record<string, PaperDeck> = {};
    for (let i = 0; i < 10; i++) {
      const d = makeDeck(i, {
        generatedAt: new Date(Date.UTC(2026, 11, 1) + i * 3600_000).toISOString(),
      });
      decks[d.arxivId] = d;
    }
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ version: 2, updatedAt: '2026-12-13T00:00:00Z', decks }), {
        status: 200,
      }),
    );

    const url = new URL('https://quantafeed.com/api/decks?limit=3&offset=2');
    const res = await serveGithubJson({
      rawUrl: 'https://raw.githubusercontent.com/test/repo/main/data/daily-decks.json',
      snapshotName: 'test-daily-decks',
      emptyPayload: '{"version":2,"decks":{}}',
      isUsable: (d) => Boolean((d as { decks?: object })?.decks),
      transform: (data) => paginateDailyDecksPayload(data, url),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      decks: Record<string, PaperDeck>;
      total: number;
      hasMore: boolean;
      nextOffset: number;
    };
    expect(Object.keys(body.decks)).toHaveLength(3);
    expect(body.total).toBe(10);
    expect(body.hasMore).toBe(true);
    expect(body.nextOffset).toBe(5);
  });
});

describe('client pagination, localStorage safety, and shared deep-link lookup', () => {
  beforeEach(() => {
    localStorage.clear();
    _resetVoterTokenFallbackForTest();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('caps localStorage trending and tech caches so large archives never exceed quota', () => {
    const papers = Array.from({ length: 180 }, (_, i) => makeTrendingCard(i));
    writeCachedTrendingPapers(papers);
    expect(readCachedTrendingPapers()).toHaveLength(48);

    const tech = Array.from({ length: 90 }, (_, i) => makeTrendingCard(i));
    writeCachedTechFeedItems(tech);
    expect(readCachedTechFeedItems()).toHaveLength(24);
  });

  it('fetchCuratedDecksPage handles legacy unpaginated payloads gracefully', async () => {
    const d = makeDeck(1);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ version: 2, updatedAt: '2026-12-13', decks: { [d.arxivId]: d } }), {
        status: 200,
      }),
    );
    const page = await fetchCuratedDecksPage({ limit: 36, offset: 0 });
    expect(Object.keys(page.decks)).toEqual([d.arxivId]);
    expect(page.total).toBe(1);
    expect(page.hasMore).toBe(false);
    expect(page.nextOffset).toBeNull();
  });

  it('resolveSharedPostById fetches older archive decks via /api/decks?id= before falling back to arXiv', async () => {
    const oldDeck = makeDeck(999, { arxivId: '2611.99999', paperTitle: 'Deep Archive Paper' });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/decks' && url.searchParams.get('id') === '2611.99999') {
        return new Response(
          JSON.stringify({
            version: 2,
            updatedAt: '2026-12-13',
            decks: { '2611.99999': oldDeck },
            total: 1,
            totalAll: 1200,
            offset: 0,
            limit: 1,
            hasMore: false,
            nextOffset: null,
          }),
          { status: 200 },
        );
      }
      return new Response('unexpected', { status: 404 });
    });

    const resolved = await resolveSharedPostById('2611.99999', {});
    expect(resolved?.arxivId).toBe('2611.99999');
    expect(resolved?.deck?.paperTitle).toBe('Deep Archive Paper');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('useTrackerStore paginates incrementally, hydrates topic archive slices, and only fetches votes for new IDs', async () => {
    const allDecks: Record<string, PaperDeck> = {};
    for (let i = 0; i < 120; i++) {
      const d = makeDeck(i, {
        generatedAt: new Date(Date.UTC(2026, 10, 1) + i * 3600_000).toISOString(),
        topic: i === 3 ? 'Robotics' : 'Agents',
      });
      allDecks[d.arxivId] = d;
    }
    const allTech = Array.from({ length: 50 }, (_, i) => makeTechItem(i));
    const voteRequests: string[][] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/trending') {
        // 4 live papers overlapping newest decks
        const live = [119, 118, 117, 116].map((idx) => ({
          title: `Paper ${idx}`,
          paper: {
            id: `2612.${String(10000 + idx)}`,
            title: `Paper ${idx}`,
            summary: `Abstract ${idx}`,
            upvotes: 10 + idx,
            publishedAt: '2026-12-13T00:00:00Z',
            authors: [{ name: 'Ada' }],
          },
        }));
        return new Response(JSON.stringify(live), { status: 200 });
      }
      if (url.pathname === '/api/decks') {
        const page = paginateDailyDecksPayload(
          { version: 2, updatedAt: '2026-12-13', decks: allDecks },
          url,
        );
        return new Response(JSON.stringify(page), { status: 200 });
      }
      if (url.pathname === '/api/tech-feed') {
        const page = paginateTechDecksPayload(
          { version: 1, updatedAt: '2026-12-13', items: allTech },
          url,
        );
        return new Response(JSON.stringify(page), { status: 200 });
      }
      if (url.pathname === '/api/catalog') {
        const catalog = buildCatalogIndex(
          { version: 2, updatedAt: '2026-12-13', decks: allDecks },
          { version: 1, updatedAt: '2026-12-13', items: allTech },
        );
        return new Response(JSON.stringify(catalog), { status: 200 });
      }
      if (url.pathname === '/api/votes') {
        const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean);
        voteRequests.push(ids);
        const counts = Object.fromEntries(ids.map((id) => [id, { upvotes: 2, saves: 1 }]));
        return new Response(JSON.stringify({ enabled: true, counts }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });

    let latest!: TrackerStore;
    function Harness() {
      latest = useTrackerStore();
      return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);

    try {
      await act(async () => {
        root.render(createElement(Harness));
        for (let i = 0; i < 8; i++) await Promise.resolve();
      });

      // Page 1: 36 paper decks (4 overlapping live HF + 32 archive) + 24 tech decks = 60 items loaded
      expect(latest.trendingPapers).toHaveLength(60);
      expect(latest.catalogEntries).toHaveLength(170);
      expect(latest.feedPagination.hasMore).toBe(true);
      expect(latest.feedPagination.totalPaperDecks).toBe(120);
      expect(latest.feedPagination.totalTechDecks).toBe(50);
      expect(latest.feedPagination.paperNextOffset).toBe(36);
      expect(latest.feedPagination.techNextOffset).toBe(24);
      const initialVoteIds = new Set(voteRequests.flat());
      expect(initialVoteIds.size).toBe(36); // only arXiv paper IDs (tech IDs are filtered out)

      // Page 2 via loadMoreFeed(): +30 paper decks + 20 tech decks = 110 total items loaded
      await act(async () => {
        await latest.loadMoreFeed();
        for (let i = 0; i < 6; i++) await Promise.resolve();
      });

      expect(latest.trendingPapers).toHaveLength(110);
      expect(latest.feedPagination.paperNextOffset).toBe(66);
      expect(latest.feedPagination.techNextOffset).toBe(44);
      expect(latest.feedPagination.hasMore).toBe(true);

      // Votes API only requested the 30 newly appended paper IDs (never re-fetched page 1 IDs!)
      const secondBatchIds = voteRequests.at(-1) ?? [];
      expect(secondBatchIds).toHaveLength(30);
      expect(secondBatchIds.some((id) => initialVoteIds.has(id))).toBe(false);

      // Deep archive topic query pulls item #3 (Robotics, way down at offset 116) immediately!
      expect(latest.trendingPapers.some((p) => p.arxivId === '2612.10003')).toBe(false);
      await act(async () => {
        await latest.ensureArchiveMatches({ topic: 'Robotics' });
        for (let i = 0; i < 6; i++) await Promise.resolve();
      });
      expect(latest.trendingPapers.some((p) => p.arxivId === '2612.10003')).toBe(true);

      // On-demand ensurePostsLoaded hydrates both an archived paper deck and an archived tech post
      const deepPaperId = '2612.10005';
      const deepTechId = 'hn:50000000';
      expect(latest.trendingPapers.some((p) => p.arxivId === deepPaperId)).toBe(false);
      expect(latest.trendingPapers.some((p) => p.arxivId === deepTechId)).toBe(false);
      await act(async () => {
        const hydrated = await latest.ensurePostsLoaded([deepPaperId, deepTechId]);
        expect(hydrated.map((it) => it.arxivId)).toEqual(
          expect.arrayContaining([deepPaperId, deepTechId]),
        );
        for (let i = 0; i < 6; i++) await Promise.resolve();
      });
      expect(latest.trendingPapers.find((p) => p.arxivId === deepPaperId)?.deck).toBeDefined();
      expect(latest.trendingPapers.some((p) => p.arxivId === deepTechId)).toBe(true);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});

describe('catalog index, >512KB post.ts lookup, and scroll-order stability', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('buildCatalogIndex strips slides[] while preserving counts, metrics, results, video, and code links', () => {
    const paperDeck = makeDeck(1, {
      arxivId: '2612.10001',
      topic: 'Systems',
      kind: 'survey',
      builder: {
        code: 'Open-source (acme/fast-kernels)',
        scope: 'Inference kernels on A100',
      },
      slides: [
        {
          type: 'cover',
          tag: 'Systems',
          heading: 'Fast Kernels Survey',
          metric: { value: '3.2x', label: 'Throughput' },
        },
        {
          type: 'results',
          tag: 'Benchmarks',
          heading: 'Throughput wins',
          columns: [{ label: 'Speedup', better: 'higher' }],
          rows: [{ method: 'Kernel', values: ['3.2x'], highlight: true }],
        },
        {
          type: 'visual',
          tag: 'Demo',
          heading: 'Live profile',
          mediaUrl: 'https://example.com/demo.mp4',
          mediaKind: 'video',
          caption: 'Video walkthrough',
        },
      ],
    });
    const techDeck = makeDeck(2, { arxivId: 'hn:50999001', topic: 'Agents' });
    const techItem = makeTechItem(2, {
      id: 'hn:50999001',
      title: 'Agent Runtime Internals',
      deck: techDeck,
    });

    const catalog = buildCatalogIndex(
      { version: 2, updatedAt: '2026-12-13T10:00:00Z', decks: { '2612.10001': paperDeck } },
      { version: 1, updatedAt: '2026-12-13T12:00:00Z', items: [techItem] },
    );

    expect(catalog.total).toBe(2);
    expect(catalog.paperCount).toBe(1);
    expect(catalog.techCount).toBe(1);
    expect(catalog.updatedAt).toBe('2026-12-13T12:00:00Z');

    const paperEntry = catalog.items.find((e) => e.id === '2612.10001')!;
    expect('slides' in paperEntry).toBe(false);
    expect(paperEntry.slideCount).toBe(3);
    expect(paperEntry.hasResults).toBe(true);
    expect(paperEntry.hasVideo).toBe(true);
    expect(paperEntry.githubRepo).toBe('https://github.com/acme/fast-kernels');
    expect(paperEntry.deckKind).toBe('survey');
    expect(paperEntry.metric).toEqual({ value: '3.2x', label: 'Throughput' });

    // Preview conversion preserves full Explore/Topics/Catalog signals even before deck hydration
    const previewPaper = catalogEntryToPreviewItem(paperEntry);
    const previewTech = catalogEntryToPreviewItem(catalog.items.find((e) => e.id === 'hn:50999001')!);
    expect(previewPaper.deck).toBeUndefined();
    expect(hasMeasuredBenchmark(previewPaper)).toBe(true);
    expect(classifyCodeLink(previewPaper)).toMatchObject({
      kind: 'implementation',
      url: 'https://github.com/acme/fast-kernels',
    });
    expect(isSurveyOrDeepGuide(previewPaper)).toBe(true);

    const counts = computeCatalogCounts({
      items: [previewPaper, previewTech],
      savedArxivSet: new Set(),
      radarEntries: [],
      dismissedArxivIds: [],
      radarProgress: { running: false, currentWatchName: '', completed: 0, total: 0, errors: [] },
    });
    expect(counts.fullDeckCount).toBe(2);
    expect(counts.otherStoriesCount).toBe(0);

    const hubs = buildFrontierHubs([previewPaper, previewTech], new Map());
    const systemsHub = hubs.find((h) => h.meta.id === 'Systems');
    expect(systemsHub?.items).toHaveLength(1);
    expect(systemsHub?.leadMetric?.value).toBe('3.2x');
  });

  it('loadGithubJson + findCuratedTechItemById resolves tech decks past the old 512 KB truncation threshold', async () => {
    // Build a >650 KB tech-decks.json payload with our target item at the very end
    const padding = 'x'.repeat(8_000);
    const items = Array.from({ length: 85 }, (_, i) =>
      makeTechItem(i, {
        id: i === 84 ? 'blog-openai:deep-archive-tail-story' : `hn:${51000000 + i}`,
        title: i === 84 ? 'Tail Story Beyond 650 KB' : `Padded Story ${i}`,
        summary: padding,
      }),
    );
    const rawJson = JSON.stringify({ version: 1, updatedAt: '2026-12-14T00:00:00Z', items });
    expect(rawJson.length).toBeGreaterThan(650_000);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(rawJson, { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );

    const loaded = await loadGithubJson<CuratedTechPayload>({
      rawUrl: 'https://raw.githubusercontent.com/test/repo/main/data/tech-decks.json',
      snapshotName: 'test-tech-decks-large',
      emptyPayload: '{"version":1,"updatedAt":"","items":[]}',
      isUsable: (d) => Array.isArray((d as CuratedTechPayload | null)?.items),
    });
    const found = findCuratedTechItemById(loaded?.data, 'blog-openai:deep-archive-tail-story');
    expect(found).not.toBeNull();
    expect(found?.title).toBe('Tail Story Beyond 650 KB');
  });

  it('stabilizeAppendOrder preserves committed order, updates objects in place, pins custom cards, and appends new pages below', () => {
    const committed = ['a', 'b', 'c'];
    const nextItems = [
      { id: 'custom-1', version: 1, custom: true },
      { id: 'c', version: 2, custom: false }, // rank rose above 'a'
      { id: 'page2-x', version: 1, custom: false },
      { id: 'a', version: 2, custom: false },
      { id: 'b', version: 2, custom: false },
      { id: 'page2-y', version: 1, custom: false },
    ];

    const stabilized = stabilizeAppendOrder(
      committed,
      nextItems,
      (it) => it.id,
      (it) => it.custom,
    );

    expect(stabilized.ids).toEqual(['custom-1', 'a', 'b', 'c', 'page2-x', 'page2-y']);
    expect(stabilized.items.find((it) => it.id === 'a')?.version).toBe(2);
    expect(stabilized.items.find((it) => it.id === 'c')?.version).toBe(2);
  });
});
