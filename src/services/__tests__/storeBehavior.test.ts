import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  RadarWatch,
  ReadingProgress,
  TrendingPaper,
  WorkspaceBackup,
} from '../../types/paper';
import { createDefaultTasteProfile } from '../../data/seedData';
import { createBackupPayload } from '../storage';
import { _resetVoterTokenFallbackForTest } from '../votesApi';
import {
  useTrackerStore,
  type TrackerStore,
  type TrackerStoreOptions,
} from '../../state/useTrackerStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE_STORAGE_KEY = 'offprint-tracker-workspace-v1';

function makeTrendingPaper(overrides: Partial<TrendingPaper> = {}): TrendingPaper {
  const arxivId = overrides.arxivId ?? '2612.00001';
  return {
    arxivId,
    title: 'Sample Agents Paper',
    abstract: 'A concise evaluation of multi-agent planning.',
    aiKeywords: ['agents', 'planning'],
    authors: ['Ada Lovelace'],
    publishedDate: '2026-12-10',
    upvotes: 42,
    numComments: 3,
    thumbnailUrl: '',
    mediaUrls: [],
    url: `https://arxiv.org/abs/${arxivId}`,
    pdfUrl: `https://arxiv.org/pdf/${arxivId}`,
    topic: 'Agents',
    bullets: [{ kind: 'what', label: 'What', text: 'Agent planner.' }],
    ...overrides,
  };
}

function makeAtomXml(
  entries: Array<{ id: string; title: string; published?: string; category?: string }>,
): string {
  const items = entries
    .map(
      (e) => `<entry>
  <id>http://arxiv.org/abs/${e.id}</id>
  <updated>${e.published ?? '2026-12-11T10:00:00Z'}</updated>
  <published>${e.published ?? '2026-12-11T10:00:00Z'}</published>
  <title>${e.title}</title>
  <summary>Abstract for ${e.title}.</summary>
  <author><name>Jane Researcher</name></author>
  <arxiv:primary_category xmlns:arxiv="http://arxiv.org/schemas/atom" term="${e.category ?? 'cs.AI'}" />
  <category term="${e.category ?? 'cs.AI'}" />
</entry>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">${items}</feed>`;
}

function makeWatchInput(overrides: Partial<RadarWatch> = {}): Omit<RadarWatch, 'id'> & { id?: string } {
  return {
    name: 'Agents Watch',
    categories: ['cs.AI'],
    keywords: 'agent',
    authors: [],
    maxResults: 10,
    enabled: true,
    color: '#0E7985',
    ...overrides,
  };
}

async function flushPromises(turns = 5): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

interface MountedStore {
  get store(): TrackerStore;
  unmount(): Promise<void>;
}

async function mountTrackerStore(options?: TrackerStoreOptions): Promise<MountedStore> {
  let latest!: TrackerStore;
  function Harness() {
    latest = useTrackerStore(options);
    return null;
  }

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);

  await act(async () => {
    root.render(createElement(Harness));
    await flushPromises(6);
  });

  return {
    get store() {
      return latest;
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

let activeMounts: MountedStore[] = [];

beforeEach(() => {
  localStorage.clear();
  _resetVoterTokenFallbackForTest();
  activeMounts = [];
});

afterEach(async () => {
  for (const m of activeMounts) {
    await m.unmount();
  }
  activeMounts = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

function mockBaseApis(options?: {
  trendingRaw?: unknown[];
  votesGet?: (ids: string[]) => { enabled: boolean; counts: Record<string, { upvotes: number; saves: number }> };
  votesPost?: (body: { arxivId: string; action: 'upvote' | 'save'; active: boolean }) => Response | Promise<Response>;
  arxivHandler?: (searchQuery: string) => Response | Promise<Response>;
}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname === '/api/trending') {
      return new Response(JSON.stringify(options?.trendingRaw ?? []), { status: 200 });
    }
    if (url.pathname === '/api/decks') {
      return new Response(JSON.stringify({ version: 2, updatedAt: '', decks: {} }), { status: 200 });
    }
    if (url.pathname === '/api/tech-feed') {
      return new Response(JSON.stringify({ version: 1, updatedAt: '', items: [] }), { status: 200 });
    }
    if (url.pathname === '/api/votes') {
      if (init?.method === 'POST') {
        if (options?.votesPost) {
          const body = JSON.parse(String(init.body)) as {
            arxivId: string;
            action: 'upvote' | 'save';
            active: boolean;
          };
          return options.votesPost(body);
        }
        return new Response(JSON.stringify({ error: 'Not configured' }), { status: 500 });
      }
      const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean);
      const res = options?.votesGet
        ? options.votesGet(ids)
        : { enabled: false, counts: {} };
      return new Response(
        JSON.stringify({ ...res, voterToken: 'v2.test-voter.1700000000.deadbeef' }),
        { status: 200 },
      );
    }
    if (url.pathname === '/api/arxiv') {
      const q = url.searchParams.get('search_query') ?? '';
      if (options?.arxivHandler) {
        return options.arxivHandler(q);
      }
      return new Response(makeAtomXml([]), { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  });
}

describe('useTrackerStore behavior (#14, #19, #20, #23, #24, #27)', () => {
  it('#14: deep reads and legacy topicWeights do not follow; explicit follow/unfollow and backup round-trip preserve followedTopics and topicWeights', async () => {
    mockBaseApis();
    localStorage.setItem(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        papers: [],
        watches: [],
        collections: [],
        tasteProfile: {
          ...createDefaultTasteProfile(),
          topicWeights: { Agents: 18, Systems: 12 },
          interactionCount: 6,
        },
      }),
    );

    const mounted = await mountTrackerStore();
    activeMounts.push(mounted);

    expect(mounted.store.hydrated).toBe(true);
    expect(mounted.store.followedTopics).toEqual([]);
    expect(mounted.store.followedTopicsSet.size).toBe(0);
    expect(mounted.store.tasteProfile.topicWeights).toEqual({ Agents: 18, Systems: 12 });

    const agentsPaper = makeTrendingPaper({ arxivId: '2612.14001', topic: 'Agents' });

    // 2 deep reads boost inferred taste weights, NEVER explicit followedTopics
    await act(async () => {
      mounted.store.recordTasteSignal(agentsPaper, 'deep_swipe');
      mounted.store.recordTasteSignal(agentsPaper, 'deep_swipe');
    });
    expect(mounted.store.tasteProfile.topicWeights.Agents).toBe(24);
    expect(mounted.store.followedTopics).toEqual([]);
    expect(mounted.store.workspace.watches).toEqual([]);

    // Explicit follow adds ONLY to followedTopics without altering topicWeights or watches
    const weightsBeforeFollow = { ...mounted.store.tasteProfile.topicWeights };
    await act(async () => {
      mounted.store.toggleFollowTopic('Vision');
    });
    expect(mounted.store.followedTopics).toEqual(['Vision']);
    expect(mounted.store.followedTopicsSet.has('Vision')).toBe(true);
    expect(mounted.store.tasteProfile.topicWeights).toEqual(weightsBeforeFollow);
    expect(mounted.store.workspace.watches).toEqual([]);
    expect(mounted.store.toasts.at(-1)?.message).toBe('Following Vision — boosted in For You.');

    const progress: ReadingProgress = {
      postId: '2612.14001',
      title: 'Sample Agents Paper',
      topic: 'Agents',
      slideIndex: 3,
      slideCount: 9,
      source: 'feed',
      updatedAt: '2026-12-11T12:00:00.000Z',
    };
    await act(async () => {
      mounted.store.updateReadingProgress(progress);
    });
    expect(mounted.store.readingProgress).toEqual(progress);
    expect(mounted.store.workspace.papers).toEqual([]);

    const backup: WorkspaceBackup = createBackupPayload(mounted.store.workspace);

    // Unfollow removes from followedTopics while keeping topicWeights intact
    await act(async () => {
      mounted.store.toggleFollowTopic('Vision');
    });
    expect(mounted.store.followedTopics).toEqual([]);
    expect(mounted.store.followedTopicsSet.has('Vision')).toBe(false);
    expect(mounted.store.tasteProfile.topicWeights).toEqual(weightsBeforeFollow);
    expect(mounted.store.toasts.at(-1)?.message).toBe('Unfollowed Vision.');

    await act(async () => {
      mounted.store.clearReadingProgress();
    });
    expect(mounted.store.readingProgress).toBeNull();

    // restoreBackup in replace mode preserves followedTopics, tasteProfile, and readingProgress
    await act(async () => {
      mounted.store.restoreBackup(backup, 'replace');
    });
    expect(mounted.store.followedTopics).toEqual(['Vision']);
    expect(mounted.store.tasteProfile.topicWeights).toEqual(weightsBeforeFollow);
    expect(mounted.store.readingProgress).toEqual(progress);

    // restoreBackup in merge mode also preserves followedTopics, tasteProfile, and readingProgress
    await act(async () => {
      mounted.store.toggleFollowTopic('Vision');
      mounted.store.toggleFollowTopic('Systems');
      mounted.store.clearReadingProgress();
    });
    expect(mounted.store.followedTopics).toEqual(['Systems']);

    await act(async () => {
      mounted.store.restoreBackup(backup, 'merge');
    });
    expect(mounted.store.followedTopics).toEqual(['Systems', 'Vision']);
    expect(mounted.store.tasteProfile.topicWeights).toEqual(weightsBeforeFollow);
    expect(mounted.store.readingProgress).toEqual(progress);
  });

  it('#20: local toggle works without inventing counts; failed postCommunityAction rolls back communityCounts and likedArxivIds without mutating external counts', async () => {
    const trendingRaw = [
      {
        title: 'External HF Paper',
        summary: 'Summary',
        publishedAt: '2026-12-11T00:00:00Z',
        paper: {
          id: '2612.20001',
          title: 'External HF Paper',
          summary: 'Summary',
          upvotes: 77,
          authors: [{ name: 'Researcher' }],
        },
      },
    ];

    // Phase 1: community votes disabled -> toggling twice works locally with no communityCounts mutation
    mockBaseApis({
      trendingRaw,
      votesGet: () => ({ enabled: false, counts: {} }),
    });

    const localMount = await mountTrackerStore();
    activeMounts.push(localMount);

    expect(localMount.store.communityVotesEnabled).toBe(false);
    expect(localMount.store.trendingPapers[0].upvotes).toBe(77);

    await act(async () => {
      localMount.store.toggleLikeArxiv('2612.20001');
      await flushPromises(4);
    });
    expect(localMount.store.workspace.likedArxivIds).toEqual(['2612.20001']);
    expect(localMount.store.communityCounts).toEqual({});

    await act(async () => {
      localMount.store.toggleLikeArxiv('2612.20001');
      await flushPromises(4);
    });
    expect(localMount.store.workspace.likedArxivIds).toEqual([]);
    expect(localMount.store.communityCounts).toEqual({});
    expect(localMount.store.trendingPapers[0].upvotes).toBe(77);

    await localMount.unmount();
    vi.restoreAllMocks();

    // Phase 2: community votes enabled -> first toggle succeeds, second toggle fails & rolls back
    let postCall = 0;
    mockBaseApis({
      trendingRaw,
      votesGet: () => ({
        enabled: true,
        counts: { '2612.20001': { upvotes: 10, saves: 3 } },
      }),
      votesPost: async (body) => {
        postCall += 1;
        if (postCall === 1) {
          return new Response(
            JSON.stringify({
              enabled: true,
              arxivId: body.arxivId,
              upvotes: 11,
              saves: 3,
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ error: 'Upstream failure' }), { status: 500 });
      },
    });

    const enabledMount = await mountTrackerStore();
    activeMounts.push(enabledMount);

    expect(enabledMount.store.communityVotesEnabled).toBe(true);
    expect(enabledMount.store.communityCounts['2612.20001']).toEqual({ upvotes: 10, saves: 3 });

    // Toggle 1 (upvote) succeeds -> 11, liked = true
    await act(async () => {
      enabledMount.store.toggleLikeArxiv('2612.20001');
      await flushPromises(6);
    });
    expect(enabledMount.store.workspace.likedArxivIds).toEqual(['2612.20001']);
    expect(enabledMount.store.communityCounts['2612.20001']).toEqual({ upvotes: 11, saves: 3 });

    // Toggle 2 (un-upvote) fails -> optimistic 10 rolls back to 11, liked rolls back to ['2612.20001']
    await act(async () => {
      enabledMount.store.toggleLikeArxiv('2612.20001');
      await flushPromises(6);
    });
    expect(enabledMount.store.workspace.likedArxivIds).toEqual(['2612.20001']);
    expect(enabledMount.store.likedSet.has('2612.20001')).toBe(true);
    expect(enabledMount.store.communityCounts['2612.20001']).toEqual({ upvotes: 11, saves: 3 });
    expect(enabledMount.store.toasts.at(-1)).toMatchObject({
      tone: 'error',
      message: "Couldn't sync vote — please try again.",
    });
    // External Hugging Face upvote count is never mutated
    expect(enabledMount.store.trendingPapers[0].upvotes).toBe(77);

    // Toggle 3 & 4: rapid double-toggle in one tick when both fail rolls back cleanly to 11 + liked
    await act(async () => {
      enabledMount.store.toggleLikeArxiv('2612.20001');
      enabledMount.store.toggleLikeArxiv('2612.20001');
      await flushPromises(6);
    });
    expect(enabledMount.store.workspace.likedArxivIds).toEqual(['2612.20001']);
    expect(enabledMount.store.communityCounts['2612.20001']).toEqual({ upvotes: 11, saves: 3 });

    // Save action rollback when postCommunityAction fails
    await act(async () => {
      enabledMount.store.saveTrendingPaperToLibrary(enabledMount.store.trendingPapers[0]);
      await flushPromises(6);
    });
    expect(enabledMount.store.communityCounts['2612.20001']).toEqual({ upvotes: 11, saves: 3 });
  });

  it('#23 & #24: skips setup cleanly, suppresses auto-scan before setup, deduplicates baseline/new radar scans, preserves partial retry errors, and never marks failed watches baselineEstablished', async () => {
    let scanPass = 1;
    let failSystemsWatch = false;
    let failThirdWatch = false;
    const arxivQueries: string[] = [];

    mockBaseApis({
      arxivHandler: async (searchQuery) => {
        arxivQueries.push(searchQuery);
        if (searchQuery.includes('vision')) {
          if (failThirdWatch) {
            return new Response(JSON.stringify({ error: 'arXiv vision 500' }), { status: 500 });
          }
          return new Response(
            makeAtomXml([
              { id: '2612.30004', title: 'Vision Mixed Paper', category: 'cs.CV' },
            ]),
            { status: 200 },
          );
        }
        if (searchQuery.includes('systems')) {
          if (failSystemsWatch) {
            return new Response(JSON.stringify({ error: 'arXiv 500' }), { status: 500 });
          }
          if (scanPass === 1) {
            return new Response(
              makeAtomXml([
                { id: '2612.30001v2', title: 'Shared Baseline Paper', category: 'cs.DC' },
                { id: '2612.30002', title: 'Systems Baseline Paper', category: 'cs.DC' },
              ]),
              { status: 200 },
            );
          }
          return new Response(
            makeAtomXml([
              { id: '2612.30001v2', title: 'Shared Baseline Paper', category: 'cs.DC' },
              { id: '2612.30002', title: 'Systems Baseline Paper', category: 'cs.DC' },
              { id: '2612.30003v2', title: 'Brand New Multi-Watch Release', category: 'cs.DC' },
            ]),
            { status: 200 },
          );
        }

        if (scanPass === 1) {
          return new Response(
            makeAtomXml([{ id: '2612.30001v1', title: 'Shared Baseline Paper', category: 'cs.AI' }]),
            { status: 200 },
          );
        }
        return new Response(
          makeAtomXml([
            { id: '2612.30001v1', title: 'Shared Baseline Paper', category: 'cs.AI' },
            { id: '2612.30003v1', title: 'Brand New Multi-Watch Release', category: 'cs.AI' },
            { id: '2612.30004v2', title: 'Vision Mixed Paper', category: 'cs.AI' },
          ]),
          { status: 200 },
        );
      },
    });

    // Fresh workspace: ensureRadarLoaded must NOT auto-scan before setup
    const skipMount = await mountTrackerStore();
    activeMounts.push(skipMount);

    await act(async () => {
      skipMount.store.ensureRadarLoaded();
      await flushPromises(4);
    });
    expect(arxivQueries).toHaveLength(0);

    await act(async () => {
      skipMount.store.skipRadarSetup();
    });
    expect(skipMount.store.workspace.watches).toEqual([]);
    expect(skipMount.store.workspace.settings.radarSetupCompleted).toBe(true);

    await act(async () => {
      skipMount.store.ensureRadarLoaded();
      await flushPromises(4);
    });
    expect(arxivQueries).toHaveLength(0);
    await skipMount.unmount();
    localStorage.clear();

    // All-failed scan must NOT set lastRadarRefreshAt or baselineEstablished
    failSystemsWatch = true;
    const allFailMount = await mountTrackerStore();
    activeMounts.push(allFailMount);

    await act(async () => {
      allFailMount.store.completeRadarSetup(
        [makeWatchInput({ id: 'w-only-fail', name: 'Systems', categories: ['cs.DC'], keywords: 'systems' })],
        { scanNow: true },
      );
      await flushPromises(6);
    });
    expect(allFailMount.store.workspace.settings.lastRadarRefreshAt).toBeUndefined();
    expect(allFailMount.store.workspace.watches[0].baselineEstablished).toBe(false);
    expect(allFailMount.store.radarProgress.errors).toHaveLength(1);
    await allFailMount.unmount();
    localStorage.clear();
    failSystemsWatch = false;

    // Setup with 2 watches + scanNow: baseline entries have isBaseline: true and unreadRadarCount === 0
    const radarMount = await mountTrackerStore();
    activeMounts.push(radarMount);

    await act(async () => {
      radarMount.store.completeRadarSetup(
        [
          makeWatchInput({ id: 'w-agents', name: 'Agents', categories: ['cs.AI'], keywords: 'agents' }),
          makeWatchInput({ id: 'w-systems', name: 'Systems', categories: ['cs.DC'], keywords: 'systems' }),
        ],
        { scanNow: true },
      );
      await new Promise((resolve) => setTimeout(resolve, 220));
      await flushPromises(6);
    });

    expect(radarMount.store.workspace.settings.radarSetupCompleted).toBe(true);
    expect(radarMount.store.workspace.watches.every((w) => w.baselineEstablished === true)).toBe(true);
    // v1 & v2 of 2612.30001 deduplicated to 1 entry + 2612.30002 = 2 total baseline entries
    expect(radarMount.store.workspace.radarEntries).toHaveLength(2);
    expect(radarMount.store.workspace.radarEntries.every((e) => e.isBaseline === true)).toBe(true);
    expect(radarMount.store.unreadRadarCount).toBe(0);
    expect(radarMount.store.workspace.settings.lastRadarRefreshAt).toBeTruthy();

    // Second scan introduces 1 new paper (2612.30003v1 & 2612.30003v2) matching BOTH watches + 2612.30004v2 -> unreadRadarCount === 2
    scanPass = 2;
    await act(async () => {
      await radarMount.store.refreshRadar();
      await flushPromises(6);
    });

    expect(radarMount.store.workspace.radarEntries).toHaveLength(4);
    const newEntry = radarMount.store.workspace.radarEntries.find((e) =>
      e.arxivId.startsWith('2612.30003'),
    );
    expect(newEntry?.isBaseline).toBe(false);
    expect(newEntry?.matchedWatchIds).toEqual(['w-agents', 'w-systems']);
    expect(radarMount.store.unreadRadarCount).toBe(2);

    // Add 2 failing watches; retrying only 1 keeps the other watch's error intact
    failSystemsWatch = true;
    failThirdWatch = true;
    await act(async () => {
      radarMount.store.saveWatch(
        makeWatchInput({ id: 'w-fail', name: 'Failing Systems Watch', categories: ['cs.DC'], keywords: 'systems' }),
      );
      radarMount.store.saveWatch(
        makeWatchInput({ id: 'w-vision', name: 'Vision Watch', categories: ['cs.CV'], keywords: 'vision' }),
      );
      await radarMount.store.refreshRadar(['w-fail', 'w-vision']);
      await flushPromises(6);
    });

    expect(radarMount.store.workspace.watches.find((w) => w.id === 'w-fail')?.baselineEstablished).toBe(false);
    expect(radarMount.store.workspace.watches.find((w) => w.id === 'w-vision')?.baselineEstablished).toBe(false);
    expect(radarMount.store.radarProgress.errors.map((e) => e.watchId)).toEqual(['w-fail', 'w-vision']);

    // Retry ONLY w-fail -> succeeds -> removes w-fail error while preserving w-vision error
    failSystemsWatch = false;
    await act(async () => {
      await radarMount.store.refreshRadar('w-fail');
      await flushPromises(6);
    });
    expect(radarMount.store.workspace.watches.find((w) => w.id === 'w-fail')?.baselineEstablished).toBe(true);
    expect(radarMount.store.radarProgress.errors.map((e) => e.watchId)).toEqual(['w-vision']);

    // Retry remaining failed watch via retryFailedWatches() -> clears all errors
    failThirdWatch = false;
    await act(async () => {
      radarMount.store.retryFailedWatches();
      await flushPromises(6);
    });

    const recoveredVision = radarMount.store.workspace.watches.find((w) => w.id === 'w-vision');
    expect(recoveredVision?.baselineEstablished).toBe(true);
    expect(radarMount.store.radarProgress.errors).toEqual([]);
    // 2612.30004 already existed with isBaseline: false from w-agents, so its isBaseline stays false
    expect(
      radarMount.store.workspace.radarEntries.find((e) => e.arxivId.startsWith('2612.30004'))?.isBaseline,
    ).toBe(false);
    expect(radarMount.store.unreadRadarCount).toBe(2);
  });

  it('#27: shows a rate-limited error toast when saveWorkspace fails to persist', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));
    mockBaseApis();

    const mounted = await mountTrackerStore();
    activeMounts.push(mounted);

    // Simulate both localStorage and IndexedDB (undefined in jsdom) failing
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError');
    });

    await act(async () => {
      mounted.store.toggleFollowTopic('Agents');
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
      await flushPromises(6);
    });

    const storageToasts = mounted.store.toasts.filter(
      (t) =>
        t.tone === 'error' &&
        t.message === 'Could not save changes to browser storage. Export a JSON backup from Settings.',
    );
    expect(storageToasts).toHaveLength(1);

    // Second failure within 60s cooldown is rate-limited
    await act(async () => {
      mounted.store.toggleFollowTopic('Systems');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
      await flushPromises(6);
    });

    const storageToastsAfterRateLimit = mounted.store.toasts.filter(
      (t) =>
        t.tone === 'error' &&
        t.message === 'Could not save changes to browser storage. Export a JSON backup from Settings.',
    );
    expect(storageToastsAfterRateLimit).toHaveLength(1);
  });
});
