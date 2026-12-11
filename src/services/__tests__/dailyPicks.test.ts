import { afterEach, describe, expect, it } from 'vitest';
import type { PaperDeck, TrendingPaper } from '../../types/paper';
import { extractPaperBriefing, type PaperBriefing } from '../deckBuilder';
import {
  DAILY_PICKS_ENABLED_KEY,
  DAILY_PICKS_STORAGE_KEY,
  dismissDailyPicksForDay,
  getLocalDateKey,
  isDailyPicksEnabled,
  loadDailyPicksState,
  markDailyPickCompleted,
  saveDailyPicksState,
  selectDailyPicks,
  setDailyPicksEnabled,
} from '../dailyPicks';

function makePaper(overrides: Partial<TrendingPaper> = {}): TrendingPaper {
  return {
    arxivId: '2612.10001',
    title: 'Sample Research Paper',
    abstract: 'A concise evaluation of neural architectures.',
    aiSummary: 'Improves inference throughput on long contexts.',
    aiKeywords: ['llm', 'inference'],
    authors: ['Jane Doe'],
    publishedDate: '2026-12-10',
    upvotes: 18,
    numComments: 2,
    thumbnailUrl: '',
    mediaUrls: [],
    url: 'https://arxiv.org/abs/2612.10001',
    pdfUrl: 'https://arxiv.org/pdf/2612.10001',
    topic: 'Systems',
    bullets: [
      { kind: 'what', label: 'What', text: 'Improves inference throughput.' },
      { kind: 'how', label: 'How', text: 'Uses fused kernel scheduling.' },
    ],
    ...overrides,
  };
}

function makeCuratedDeck(arxivId: string, topic: string, withResults = true): PaperDeck {
  const slides: PaperDeck['slides'] = [
    {
      type: 'cover',
      tag: topic,
      heading: `Curated ${arxivId}`,
      metric: { value: '2.4×', label: 'Speedup vs baseline', baseline: 'vs Dense' },
    },
    {
      type: 'bullets',
      tag: 'Core',
      heading: 'How it works',
      bullets: [
        { lead: 'Mechanism', text: 'Sparse routing reduces overhead.' },
        { lead: 'Scaling', text: 'Linear memory in context length.' },
      ],
    },
  ];
  if (withResults) {
    slides.push({
      type: 'results',
      tag: 'Benchmarks',
      heading: 'Main results',
      columns: [{ label: 'Score', better: 'higher' }],
      rows: [
        { method: 'Baseline', values: ['71.2'] },
        { method: 'Ours', values: ['84.6'], highlight: true },
      ],
    });
  }
  return {
    arxivId,
    generatedAt: '2026-12-10T18:00:00Z',
    topic,
    gist: `Gist for ${arxivId}.`,
    slides,
  };
}

function buildBriefingMap(items: TrendingPaper[]): Map<string, PaperBriefing> {
  const map = new Map<string, PaperBriefing>();
  for (const item of items) {
    map.set(item.arxivId, extractPaperBriefing(item));
  }
  return map;
}

describe('dailyPicks (Issue #30)', () => {
  const NOW = Date.parse('2026-12-11T12:00:00Z');

  afterEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('supports enable/disable persistence and ?dailyPicks=0 kill switch', () => {
    expect(isDailyPicksEnabled()).toBe(true);

    setDailyPicksEnabled(false);
    expect(localStorage.getItem(DAILY_PICKS_ENABLED_KEY)).toBe('0');
    expect(isDailyPicksEnabled()).toBe(false);

    setDailyPicksEnabled(true);
    expect(isDailyPicksEnabled()).toBe(true);

    window.history.replaceState(null, '', '/?dailyPicks=0');
    expect(isDailyPicksEnabled()).toBe(false);
  });

  it('selects up to 3 topic-diverse curated picks on cold start with clean general reasons', () => {
    const p1 = makePaper({
      arxivId: '2612.101',
      topic: 'Systems',
      publishedDate: '2026-12-11',
      githubRepo: 'https://github.com/org/sys',
      deck: makeCuratedDeck('2612.101', 'Systems', true),
    });
    const p2 = makePaper({
      arxivId: '2612.102',
      topic: 'Systems',
      publishedDate: '2026-12-11',
      githubRepo: 'https://github.com/org/sys2',
      deck: makeCuratedDeck('2612.102', 'Systems', false),
    });
    const p3 = makePaper({
      arxivId: '2612.103',
      topic: 'Agents',
      publishedDate: '2026-12-10',
      githubRepo: 'https://github.com/org/agents',
      deck: makeCuratedDeck('2612.103', 'Agents', true),
    });
    const p4 = makePaper({
      arxivId: '2612.104',
      topic: 'Vision',
      publishedDate: '2026-12-10',
      deck: makeCuratedDeck('2612.104', 'Vision', true),
    });
    const techItem = makePaper({
      arxivId: 'hn:999001',
      sourceKind: 'hackernews',
      sourceName: 'Hacker News',
      topic: 'Systems',
      publishedDate: '2026-12-11',
      upvotes: 900,
    });

    const items = [techItem, p1, p2, p3, p4];
    const res = selectDailyPicks({
      items,
      briefingsById: buildBriefingMap(items),
      followedTopics: [],
      mutedArxivIds: [],
      savedArxivSet: new Set(),
      previousState: null,
      nowMs: NOW,
    });

    expect(res.picks).toHaveLength(3);
    expect(res.picks.every((p) => p.item.sourceKind !== 'hackernews')).toBe(true);
    // Topic diversity prefers 3 distinct topics when available
    expect(new Set(res.picks.map((p) => p.item.topic)).size).toBe(3);
    expect(res.picks.every((p) => p.completed === false)).toBe(true);
    expect(res.picks.every((p) => p.isNewSinceLastVisit === true)).toBe(true);
    expect(res.picks[0].reason).toContain('Fresh curated brief');
    expect(res.picks[0].reason).toContain('open implementation');
    expect(res.state.pickIds).toEqual(res.picks.map((p) => p.item.arxivId));
  });

  it('prioritizes explicit followedTopics with Following reason including benchmarks and open code', () => {
    const sys = makePaper({
      arxivId: '2612.201',
      topic: 'Systems',
      publishedDate: '2026-12-11',
      upvotes: 80,
      deck: makeCuratedDeck('2612.201', 'Systems', true),
    });
    const agentFollowed = makePaper({
      arxivId: '2612.202',
      topic: 'Agents',
      publishedDate: '2026-12-10',
      upvotes: 12,
      githubRepo: 'https://github.com/org/agent',
      deck: makeCuratedDeck('2612.202', 'Agents', true),
    });

    const res = selectDailyPicks({
      items: [sys, agentFollowed],
      briefingsById: buildBriefingMap([sys, agentFollowed]),
      followedTopics: ['Agents'],
      mutedArxivIds: [],
      savedArxivSet: new Set(),
      nowMs: NOW,
    });

    expect(res.picks[0].item.arxivId).toBe('2612.202');
    expect(res.picks[0].reason).toBe('Following Agents · measured benchmarks + open code');
  });

  it('returns 1 pick when 1 paper qualifies and [] on 0-paper quiet days without filler', () => {
    const singleValid = makePaper({
      arxivId: '2612.301',
      publishedDate: '2026-12-09',
    });
    const stalePaper = makePaper({
      arxivId: '2612.302',
      publishedDate: '2026-12-01', // > 7 days old
    });
    const futurePaper = makePaper({
      arxivId: '2612.303',
      publishedDate: '2026-12-12', // future
    });
    const invalidDatePaper = makePaper({
      arxivId: '2612.304',
      publishedDate: 'invalid',
    });
    const mutedPaper = makePaper({
      arxivId: '2612.305',
      publishedDate: '2026-12-11',
    });
    const techOnly = makePaper({
      arxivId: 'hn:306',
      sourceKind: 'hackernews',
      publishedDate: '2026-12-11',
    });

    const onePool = [singleValid, stalePaper, futurePaper, invalidDatePaper, mutedPaper, techOnly];
    const oneRes = selectDailyPicks({
      items: onePool,
      briefingsById: buildBriefingMap(onePool),
      mutedArxivIds: ['2612.305'],
      nowMs: NOW,
    });
    expect(oneRes.picks.map((p) => p.item.arxivId)).toEqual(['2612.301']);

    const zeroPool = [stalePaper, futurePaper, invalidDatePaper, mutedPaper, techOnly];
    const zeroRes = selectDailyPicks({
      items: zeroPool,
      briefingsById: buildBriefingMap(zeroPool),
      mutedArxivIds: ['2612.305'],
      nowMs: NOW,
    });
    expect(zeroRes.picks).toEqual([]);
    expect(zeroRes.state.pickIds).toEqual([]);
  });

  it('keeps pickIds stable and preserves completedIds across same-day reranks & offline reload', () => {
    const p1 = makePaper({ arxivId: '2612.401', topic: 'Systems', publishedDate: '2026-12-11' });
    const p2 = makePaper({ arxivId: '2612.402', topic: 'Vision', publishedDate: '2026-12-11' });
    const p3 = makePaper({ arxivId: '2612.403', topic: 'Robotics', publishedDate: '2026-12-11' });
    const p4 = makePaper({
      arxivId: '2612.404',
      topic: 'Agents',
      publishedDate: '2026-12-11',
      upvotes: 120,
      githubRepo: 'https://github.com/org/agent',
      deck: makeCuratedDeck('2612.404', 'Agents', true),
    });

    // Initial selection before p4 arrives or before following Agents
    const initialItems = [p1, p2, p3];
    const initial = selectDailyPicks({
      items: initialItems,
      briefingsById: buildBriefingMap(initialItems),
      nowMs: NOW,
    });
    expect(initial.picks).toHaveLength(3);

    const completedState = markDailyPickCompleted(initial.state, initial.picks[0].item.arxivId, NOW);
    saveDailyPicksState(completedState);

    // Simulate offline reload from localStorage + rerank with new high-score paper p4 and followedTopics
    const reloaded = loadDailyPicksState();
    expect(reloaded).not.toBeNull();
    expect(localStorage.getItem(DAILY_PICKS_STORAGE_KEY)).toBeTruthy();

    const rerankedItems = [p4, p3, p2, p1];
    const afterReload = selectDailyPicks({
      items: rerankedItems,
      briefingsById: buildBriefingMap(rerankedItems),
      followedTopics: ['Agents'],
      previousState: reloaded,
      nowMs: NOW,
    });

    expect(afterReload.picks.map((p) => p.item.arxivId)).toEqual(initial.state.pickIds);
    expect(afterReload.picks[0].completed).toBe(true);
    expect(afterReload.picks[1].completed).toBe(false);
    expect(afterReload.picks.every((p) => p.isNewSinceLastVisit === false)).toBe(true);
    expect(afterReload.state.completedIds).toEqual([initial.picks[0].item.arxivId]);
  });

  it('rolls over picks, completions, and dismissals at local midnight', () => {
    const beforeMidnight = new Date(2026, 11, 11, 23, 55, 0).getTime();
    const afterMidnight = new Date(2026, 11, 12, 0, 5, 0).getTime();

    const day1Key = getLocalDateKey(beforeMidnight);
    const day2Key = getLocalDateKey(afterMidnight);
    expect(day1Key).toBe('2026-12-11');
    expect(day2Key).toBe('2026-12-12');

    const p1 = makePaper({ arxivId: '2612.501', topic: 'Systems', publishedDate: '2026-12-10' });
    const p2 = makePaper({ arxivId: '2612.502', topic: 'Agents', publishedDate: '2026-12-10' });

    const day1 = selectDailyPicks({
      items: [p1, p2],
      briefingsById: buildBriefingMap([p1, p2]),
      nowMs: beforeMidnight,
    });
    const doneDay1 = markDailyPickCompleted(day1.state, '2612.501', beforeMidnight);
    const dismissedDay1 = dismissDailyPicksForDay(doneDay1, day1Key);

    const stillDay1 = selectDailyPicks({
      items: [p1, p2],
      briefingsById: buildBriefingMap([p1, p2]),
      previousState: dismissedDay1,
      nowMs: beforeMidnight + 60_000,
    });
    expect(stillDay1.isDismissed).toBe(true);
    expect(stillDay1.picks).toEqual([]);

    const p3 = makePaper({
      arxivId: '2612.503',
      topic: 'Vision',
      publishedDate: '2026-12-11',
      upvotes: 50,
      deck: makeCuratedDeck('2612.503', 'Vision', true),
    });
    const day2 = selectDailyPicks({
      items: [p1, p2, p3],
      briefingsById: buildBriefingMap([p1, p2, p3]),
      previousState: dismissedDay1,
      nowMs: afterMidnight,
    });

    expect(day2.dateKey).toBe(day2Key);
    expect(day2.isDismissed).toBe(false);
    expect(day2.picks.length).toBeGreaterThan(0);
    expect(day2.picks.every((p) => p.completed === false)).toBe(true);
    expect(day2.picks.find((p) => p.item.arxivId === '2612.503')?.isNewSinceLastVisit).toBe(true);
    expect(day2.state.completedIds).toEqual([]);
    expect(day2.state.dismissedDateKey).toBeUndefined();
  });
});
