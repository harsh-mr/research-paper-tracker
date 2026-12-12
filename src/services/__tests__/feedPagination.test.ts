import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCatalogIndex,
  parseFeedQuery,
  queryDecksPayload,
  queryTechFeedPayload,
  type CuratedTechPayload,
} from '../../../shared/feedPagination';
import type { RawTechFeedItem } from '../../../shared/techFeedParser';
import type { DailyDecksFile, PaperDeck, TrendingPaper } from '../../types/paper';
import { catalogEntryToPreviewItem } from '../catalogApi';
import { computeCatalogCounts } from '../catalogCounts';
import { stabilizeAppendOrder } from '../feedOrderStability';
import { resolveSharedPostById } from '../sharePost';
import {
  readCachedTechFeedItems,
  TECH_FEED_CACHE_LIMIT,
  writeCachedTechFeedItems,
} from '../techFeedApi';
import { buildFrontierHubs, matchesSmartLens } from '../topicCatalog';
import {
  readCachedTrendingPapers,
  TRENDING_CACHE_LIMIT,
  writeCachedTrendingPapers,
} from '../trendingApi';
import { _resetVoterTokenFallbackForTest } from '../votesApi';
import { useTrackerStore, type TrackerStore } from '../../state/useTrackerStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeDeck(
  id: string,
  overrides: Partial<PaperDeck> = {},
): PaperDeck {
  return {
    arxivId: id,
    generatedAt: '2026-12-10T00:00:00Z',
    topic: 'LLMs',
    gist: `Concise gist for ${id}.`,
    paperTitle: `Paper Title ${id}`,
    authors: ['Ada Lovelace', 'Alan Turing'],
    orgName: 'Quanta Lab',
    kind: 'empirical',
    builder: {
      code: 'Open on GitHub (acme/quanta-model)',
      scope: 'Evaluated on 4 benchmarks',
      baseline: 'Compared against Llama 3',
      catch: 'Requires 8x H100 GPUs',
    },
    slides: [
      {
        type: 'cover',
        tag: 'LLMs',
        heading: `Headline ${id}`,
        metric: { value: '+14.2%', label: 'GSM8K', baseline: 'vs Llama 3' },
      },
      {
        type: 'results',
        tag: 'Results',
        heading: 'Benchmark table',
        columns: [{ label: 'GSM8K', better: 'higher' }],
        rows: [
          { method: 'Baseline', values: ['72.0%'] },
          { method: 'Ours', values: ['86.2%'], highlight: true },
        ],
      },
    ],
    ...overrides,
  };
}

function makeTechItem(
  id: string,
  overrides: Partial<RawTechFeedItem> = {},
): RawTechFeedItem {
  const deck = makeDeck(id, {
    topic: 'Systems',
    kind: 'system',
    paperTitle: `Tech Story ${id}`,
    generatedAt: '2026-12-09T00:00:00Z',
    builder: {
      code: 'Open on GitHub (acme/fast-kernel)',
    },
  });
  return {
    id,
    sourceKind: 'hackernews',
    sourceName: 'Hacker News',
    title: `Tech Story ${id}`,
    summary: `Deep dive summary for ${id}.`,
    url: `https://example.com/${id.replace(/:/g, '-')}`,
    discussionUrl: `https://news.ycombinator.com/item?id=${id.replace(/^hn:/, '')}`,
    articleDomain: 'example.com',
    authors: ['systems_eng'],
    publishedDate: '2026-12-09',
    points: 240,
    numComments: 88,
    tags: ['Systems', 'Rust'],
    githubRepo: 'https://github.com/acme/fast-kernel',
    deck,
    ...overrides,
  };
}

function makePaperStub(id: string): TrendingPaper {
  return {
    arxivId: id,
    title: `Paper ${id}`,
    abstract: `Abstract for ${id}`,
    aiKeywords: ['LLMs'],
    authors: ['Ada Lovelace'],
    publishedDate: '2026-12-10',
    upvotes: 10,
    numComments: 2,
    thumbnailUrl: '',
    mediaUrls: [],
    url: `https://arxiv.org/abs/${id}`,
    pdfUrl: `https://arxiv.org/pdf/${id}`,
    topic: 'LLMs',
    bullets: [{ kind: 'what', label: 'Core', text: `Summary ${id}` }],
  };
}

async function flushPromises(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

describe('shared/feedPagination', () => {
  it('parses query params, clamps limits/offsets, and marks unparameterized calls', () => {
    expect(parseFeedQuery(new URLSearchParams()).hasQuery).toBe(false);

    const parsed = parseFeedQuery(
      new URLSearchParams({ limit: '500', offset: '-10', topic: 'Systems' }),
    );
    expect(parsed.hasQuery).toBe(true);
    expect(parsed.limit).toBe(100);
    expect(parsed.offset).toBe(0);
    expect(parsed.topic).toBe('Systems');

    const idsQuery = parseFeedQuery(
      new URLSearchParams({ ids: '2612.00001, 2612.00002, 2612.00001' }),
    );
    expect(idsQuery.ids).toEqual(['2612.00001', '2612.00002']);
  });

  it('paginates, filters by topic, and resolves single/batch IDs for paper decks', () => {
    const file: DailyDecksFile = {
      version: 2,
      updatedAt: '2026-12-12T00:00:00Z',
      decks: {
        '2612.00001': makeDeck('2612.00001', { generatedAt: '2026-12-08T00:00:00Z', topic: 'LLMs' }),
        '2612.00002': makeDeck('2612.00002', { generatedAt: '2026-12-11T00:00:00Z', topic: 'Systems' }),
        '2612.00003': makeDeck('2612.00003', { generatedAt: '2026-12-10T00:00:00Z', topic: 'Systems' }),
        '2612.00004': makeDeck('2612.00004', { generatedAt: '2026-12-09T00:00:00Z', topic: 'Agents' }),
      },
    };

    const page0 = queryDecksPayload(file, new URLSearchParams({ limit: '2', offset: '0' }));
    expect(page0.status).toBe(200);
    expect(page0.body.order).toEqual(['2612.00002', '2612.00003']);
    expect(page0.body.total).toBe(4);
    expect(page0.body.hasMore).toBe(true);

    const page1 = queryDecksPayload(file, new URLSearchParams({ limit: '2', offset: '2' }));
    expect(page1.body.order).toEqual(['2612.00004', '2612.00001']);
    expect(page1.body.hasMore).toBe(false);

    const single = queryDecksPayload(file, new URLSearchParams({ id: 'arXiv:2612.00003v2' }));
    expect(single.status).toBe(200);
    expect(single.body.order).toEqual(['2612.00003']);
    expect(single.body.decks['2612.00003']?.paperTitle).toBe('Paper Title 2612.00003');

    const missing = queryDecksPayload(file, new URLSearchParams({ id: '9999.99999' }));
    expect(missing.status).toBe(404);
    expect(missing.body.order).toEqual([]);

    const batch = queryDecksPayload(
      file,
      new URLSearchParams({ ids: '2612.00001,2612.00004,9999.00000' }),
    );
    expect(batch.status).toBe(200);
    expect(batch.body.order).toEqual(['2612.00001', '2612.00004']);

    const byTopic = queryDecksPayload(file, new URLSearchParams({ topic: 'systems', limit: '10' }));
    expect(byTopic.body.order).toEqual(['2612.00002', '2612.00003']);
    expect(byTopic.body.total).toBe(2);
  });

  it('paginates and looks up tech decks cleanly', () => {
    const file: CuratedTechPayload = {
      version: 1,
      updatedAt: '2026-12-12T00:00:00Z',
      items: [
        makeTechItem('hn:1001', { publishedDate: '2026-12-08', points: 100 }),
        makeTechItem('hn:1002', { publishedDate: '2026-12-11', points: 320 }),
        makeTechItem('blog-anthropic:claude-5', {
          sourceKind: 'lab_blog',
          sourceName: 'Anthropic',
          publishedDate: '2026-12-10',
          points: 0,
        }),
      ],
    };

    const page0 = queryTechFeedPayload(file, new URLSearchParams({ limit: '2', offset: '0' }));
    expect(page0.status).toBe(200);
    expect(page0.body.items.map((i) => i.id)).toEqual(['hn:1002', 'blog-anthropic:claude-5']);
    expect(page0.body.total).toBe(3);
    expect(page0.body.hasMore).toBe(true);

    const byId = queryTechFeedPayload(file, new URLSearchParams({ id: 'HN:1001' }));
    expect(byId.status).toBe(200);
    expect(byId.body.items[0]?.id).toBe('hn:1001');

    const missing = queryTechFeedPayload(file, new URLSearchParams({ id: 'hn:999999' }));
    expect(missing.status).toBe(404);
  });

  it('builds a slide-free catalog index preserving metadata for Explore lenses and counts', () => {
    const decksFile: DailyDecksFile = {
      version: 2,
      updatedAt: '2026-12-12T01:00:00Z',
      decks: {
        '2612.10001': makeDeck('2612.10001', {
          kind: 'survey',
          topic: 'AI Research',
          paperTitle: 'A Survey of Multimodal Agents',
          builder: { code: 'Resource list (acme/awesome-agents)' },
          slides: [
            { type: 'cover', tag: 'Survey', heading: 'Field Map of Multimodal Agents' },
            { type: 'bullets', tag: 'Scope', heading: 'Overview', bullets: [{ lead: 'A', text: 'B' }] },
          ],
        }),
        '2612.10002': makeDeck('2612.10002', {
          topic: 'LLMs',
          generatedAt: '2026-12-11T00:00:00Z',
        }),
      },
    };
    const techFile: CuratedTechPayload = {
      version: 1,
      updatedAt: '2026-12-12T02:00:00Z',
      items: [makeTechItem('hn:55501')],
    };

    const catalog = buildCatalogIndex(decksFile, techFile);
    expect(catalog.total).toBe(3);
    expect(catalog.paperCount).toBe(2);
    expect(catalog.techCount).toBe(1);
    for (const entry of catalog.items) {
      expect('slides' in entry).toBe(false);
    }

    const previewItems = catalog.items.map(catalogEntryToPreviewItem);
    const surveyPreview = previewItems.find((i) => i.arxivId === '2612.10001')!;
    const benchPreview = previewItems.find((i) => i.arxivId === '2612.10002')!;
    const techPreview = previewItems.find((i) => i.arxivId === 'hn:55501')!;

    expect(matchesSmartLens(surveyPreview, 'surveys')).toBe(true);
    expect(matchesSmartLens(surveyPreview, 'open-code')).toBe(false);
    expect(matchesSmartLens(benchPreview, 'benchmarks')).toBe(true);
    expect(matchesSmartLens(benchPreview, 'open-code')).toBe(true);
    expect(matchesSmartLens(techPreview, 'systems-infra')).toBe(true);

    const counts = computeCatalogCounts({
      items: previewItems,
      radarEntries: [],
      dismissedArxivIds: [],
      savedArxivSet: new Set(),
      radarProgress: { running: false, currentWatchName: '', completed: 0, total: 0, errors: [] },
    });
    expect(counts.fullDeckCount).toBe(3);
    expect(counts.otherStoriesCount).toBe(0);

    const hubs = buildFrontierHubs(previewItems, new Map());
    expect(hubs.find((h) => h.meta.id === 'LLMs')?.benchmarkCount).toBe(1);
    expect(hubs.find((h) => h.meta.id === 'Tech & Labs')?.items.length).toBe(1);
  });
});

describe('localStorage feed cache caps and archived single-deck lookup', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('caps cached trending papers and tech feed items in localStorage', () => {
    const manyPapers = Array.from({ length: 80 }, (_, idx) =>
      makePaperStub(`2612.${String(idx + 1).padStart(5, '0')}`),
    );
    writeCachedTrendingPapers(manyPapers);
    expect(readCachedTrendingPapers()).toHaveLength(TRENDING_CACHE_LIMIT);

    const manyTech = Array.from({ length: 50 }, (_, idx) => ({
      ...makePaperStub(`hn:${10000 + idx}`),
      sourceKind: 'hackernews' as const,
      sourceName: 'Hacker News',
    }));
    writeCachedTechFeedItems(manyTech);
    expect(readCachedTechFeedItems()).toHaveLength(TECH_FEED_CACHE_LIMIT);
  });

  it('resolves archived arXiv deep links via /api/decks?id= before hitting arXiv API', async () => {
    const archivedDeck = makeDeck('2509.12345', {
      paperTitle: 'Archived Deep-Link Deck',
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/decks' && url.searchParams.get('id') === '2509.12345') {
        return new Response(
          JSON.stringify({
            version: 2,
            updatedAt: '2026-12-12T00:00:00Z',
            decks: { '2509.12345': archivedDeck },
            order: ['2509.12345'],
            total: 1,
            offset: 0,
            limit: 1,
            hasMore: false,
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch: ${url.toString()}`);
    });

    const resolved = await resolveSharedPostById('2509.12345', {});
    expect(resolved?.arxivId).toBe('2509.12345');
    expect(resolved?.deck?.paperTitle).toBe('Archived Deep-Link Deck');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe('useTrackerStore incremental pagination, hydration, and vote batching', () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  beforeEach(() => {
    localStorage.clear();
    _resetVoterTokenFallbackForTest();
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container?.remove();
    container = null;
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('bootstraps with page 0 + catalog, hydrates missing trending decks, paginates archive, and batches /api/votes incrementally', async () => {
    const allDecks: Record<string, PaperDeck> = {};
    for (let i = 1; i <= 35; i++) {
      const id = `2612.${String(10000 + i)}`;
      const day = String(35 - i + 1).padStart(2, '0');
      allDecks[id] = makeDeck(id, {
        generatedAt: `2026-11-${day}T00:00:00Z`,
      });
    }
    const decksFile: DailyDecksFile = {
      version: 2,
      updatedAt: '2026-12-12T00:00:00Z',
      decks: allDecks,
    };

    const techItems: RawTechFeedItem[] = [];
    for (let i = 1; i <= 25; i++) {
      const id = `hn:${80000 + i}`;
      techItems.push(
        makeTechItem(id, {
          publishedDate: `2026-12-${String(Math.max(1, 26 - i)).padStart(2, '0')}`,
          points: 500 - i,
        }),
      );
    }
    const techFile: CuratedTechPayload = {
      version: 1,
      updatedAt: '2026-12-12T00:00:00Z',
      items: techItems,
    };

    const catalogPayload = buildCatalogIndex(decksFile, techFile);
    const voteBatches: string[][] = [];
    const deckRequests: string[] = [];

    // Today's HF trending includes 5 papers in page 0 + 1 older curated paper (#35 beyond page 0 -> batch-hydrated via ?ids=)
    const trendingRaw = [
      { paper: { id: '2612.10001', title: 'Trending 1', summary: 'Summary 1', upvotes: 60 } },
      { paper: { id: '2612.10002', title: 'Trending 2', summary: 'Summary 2', upvotes: 55 } },
      { paper: { id: '2612.10003', title: 'Trending 3', summary: 'Summary 3', upvotes: 50 } },
      { paper: { id: '2612.10004', title: 'Trending 4', summary: 'Summary 4', upvotes: 45 } },
      { paper: { id: '2612.10005', title: 'Trending 5', summary: 'Summary 5', upvotes: 42 } },
      { paper: { id: '2612.10035', title: 'Trending Older Curated', summary: 'Summary 35', upvotes: 40 } },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/trending') {
        return new Response(JSON.stringify(trendingRaw), { status: 200 });
      }
      if (url.pathname === '/api/decks') {
        deckRequests.push(url.search);
        const { status, body } = queryDecksPayload(decksFile, url.searchParams);
        return new Response(JSON.stringify(body), { status });
      }
      if (url.pathname === '/api/tech-feed') {
        const { status, body } = queryTechFeedPayload(techFile, url.searchParams);
        return new Response(JSON.stringify(body), { status });
      }
      if (url.pathname === '/api/catalog') {
        return new Response(JSON.stringify(catalogPayload), { status: 200 });
      }
      if (url.pathname === '/api/votes') {
        const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean);
        voteBatches.push(ids);
        const counts: Record<string, { upvotes: number; saves: number }> = {};
        for (const id of ids) {
          counts[id] = { upvotes: 3, saves: 1 };
        }
        return new Response(
          JSON.stringify({ enabled: true, counts, voterToken: 'v2.voter.1700000000.abcdef' }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    let latest!: TrackerStore;
    function Harness() {
      latest = useTrackerStore();
      return null;
    }

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(createElement(Harness));
      await flushPromises(10);
    });

    // Boot fetched page 0 (limit=24) + batch-hydrated 2612.10035 via ?ids=
    expect(deckRequests.some((q) => q.includes('limit=24&offset=0'))).toBe(true);
    expect(deckRequests.some((q) => q.includes('ids=2612.10035'))).toBe(true);
    expect(latest.catalogEntries).toHaveLength(60);
    expect(latest.hasMoreArchive).toBe(true);
    const bootGeneration = latest.feedGeneration;
    expect(bootGeneration).toBeGreaterThan(0);
    expect(latest.trendingPapers.find((p) => p.arxivId === '2612.10035')?.deck?.paperTitle).toBe(
      'Paper Title 2612.10035',
    );
    // Initial votes batch only fetched the 6 visible trending arXiv IDs (not all 35)
    expect(voteBatches.length).toBe(1);
    expect(new Set(voteBatches[0])).toEqual(
      new Set(['2612.10001', '2612.10002', '2612.10003', '2612.10004', '2612.10005', '2612.10035']),
    );

    // Concurrent on-demand hydration (simulating hover prefetch + immediate click) coalesces into 1 fetch
    const deckRequestsBeforeHydrate = deckRequests.length;
    await act(async () => {
      const [firstCall, secondCall] = await Promise.all([
        latest.ensurePostsLoaded(['2612.10030', 'hn:80025']),
        latest.ensurePostsLoaded(['2612.10030']),
      ]);
      expect(firstCall.map((h) => h.arxivId).sort()).toEqual(['2612.10030', 'hn:80025']);
      expect(secondCall.map((h) => h.arxivId)).toEqual(['2612.10030']);
      await flushPromises(8);
    });
    expect(deckRequests.length).toBe(deckRequestsBeforeHydrate + 1);
    expect(latest.feedGeneration).toBe(bootGeneration);
    expect(latest.curatedDecks['2612.10030']?.paperTitle).toBe('Paper Title 2612.10030');
    expect(latest.trendingPapers.some((p) => p.arxivId === 'hn:80025')).toBe(true);
    // Incremental votes batch requested ONLY the newly added paper ID, never re-fetching 2612.10001 / 2612.10035
    expect(voteBatches.length).toBe(2);
    expect(voteBatches[1]).toEqual(['2612.10030']);

    // Archive pagination loads older slices without bumping feedGeneration
    const beforeCount = latest.trendingPapers.length;
    await act(async () => {
      const added = await latest.loadMoreArchive();
      expect(added).toBeGreaterThan(0);
      await flushPromises(8);
    });
    expect(latest.trendingPapers.length).toBeGreaterThan(beforeCount);
    expect(latest.feedGeneration).toBe(bootGeneration);

    // Exhaust remaining pages
    for (let i = 0; i < 4 && latest.hasMoreArchive; i++) {
      await act(async () => {
        await latest.loadMoreArchive();
        await flushPromises(8);
      });
    }
    expect(latest.hasMoreArchive).toBe(false);
    // Every single paper and tech deck from the server is now loaded without duplicates
    expect(latest.trendingPapers).toHaveLength(60);
    expect(new Set(latest.trendingPapers.map((p) => p.arxivId)).size).toBe(60);
    // No vote batch ever re-fetched previously fetched canonical IDs
    const allFetchedVoteIds = voteBatches.flat();
    expect(new Set(allFetchedVoteIds).size).toBe(allFetchedVoteIds.length);
  });
});

describe('stabilizeAppendOrder (scroll & Briefs jump prevention)', () => {
  it('freezes existing card positions when higher-ranked archive items arrive, updates in place, and prepends pinned imports', () => {
    const initial = [
      { id: 'A', hydrated: false },
      { id: 'B', hydrated: false },
      { id: 'C', hydrated: false },
    ];
    const first = stabilizeAppendOrder([], initial, (x) => x.id);
    expect(first.ids).toEqual(['A', 'B', 'C']);

    // Archive page arrives: 'ARCH_HIGH' ranks above A/B/C, 'B' was muted, 'A' got hydrated, 'CUSTOM' was user-imported
    const nextRanked = [
      { id: 'ARCH_HIGH', hydrated: true, custom: false },
      { id: 'CUSTOM', hydrated: false, custom: true },
      { id: 'C', hydrated: false, custom: false },
      { id: 'A', hydrated: true, custom: false },
      { id: 'ARCH_LOW', hydrated: true, custom: false },
    ];
    const second = stabilizeAppendOrder(
      first.ids,
      nextRanked,
      (x) => x.id,
      (x) => Boolean(x.custom),
    );

    // Custom import prepends; A & C stay in original relative order with A updated in place;
    // B dropped cleanly; ARCH_HIGH & ARCH_LOW strictly append below A & C without causing a scroll jump.
    expect(second.ids).toEqual(['CUSTOM', 'A', 'C', 'ARCH_HIGH', 'ARCH_LOW']);
    expect(second.items.find((x) => x.id === 'A')?.hydrated).toBe(true);

    // Re-running with the same output IDs is 100% idempotent (StrictMode safe)
    const third = stabilizeAppendOrder(
      second.ids,
      nextRanked,
      (x) => x.id,
      (x) => Boolean(x.custom),
    );
    expect(third.ids).toEqual(second.ids);
  });
});
