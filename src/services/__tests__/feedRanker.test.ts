import { describe, expect, it } from 'vitest';
import type { Paper, RadarWatch, TrendingPaper } from '../../types/paper';
import { createDefaultTasteProfile } from '../../data/seedData';
import { extractPaperBriefing, type PaperBriefing } from '../deckBuilder';
import {
  applyTasteSignal,
  getTopLearnedInterests,
  rankForYouFeed,
  recordPapersSeen,
} from '../feedRanker';

function makePaperStub(overrides: Partial<TrendingPaper> = {}): TrendingPaper {
  return {
    arxivId: '2612.10001',
    title: 'Sparse GPU Kernels for Long-Context Serving',
    abstract: 'Fast sparse GPU inference kernels cut KV-cache memory overhead.',
    aiSummary: 'Speeds up long-context decoding with sparse kernels.',
    aiKeywords: ['sparse attention', 'gpu kernels', 'kv-cache'],
    authors: ['Jane Doe'],
    publishedDate: '2026-12-06',
    upvotes: 15,
    numComments: 2,
    thumbnailUrl: 'https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/2612.10001.png',
    mediaUrls: [],
    url: 'https://arxiv.org/abs/2612.10001',
    pdfUrl: 'https://arxiv.org/pdf/2612.10001',
    topic: 'Systems',
    bullets: [
      { kind: 'what', label: 'What', text: 'Sparse GPU inference kernels.' },
      { kind: 'how', label: 'How', text: 'Compresses KV-cache across heads.' },
      { kind: 'signal', label: 'Signal', text: 'Open benchmark.' },
    ],
    ...overrides,
  };
}

function buildBriefingMap(items: TrendingPaper[]): Map<string, PaperBriefing> {
  const map = new Map<string, PaperBriefing>();
  for (const item of items) {
    map.set(item.arxivId, extractPaperBriefing(item));
  }
  return map;
}

describe('feedRanker Research Taste Engine', () => {
  it('learns topic/keyword taste from micro-signals and boosts matching papers', () => {
    const sysPaper = makePaperStub({ arxivId: '2612.00001', topic: 'Systems', upvotes: 12 });
    const visPaper = makePaperStub({
      arxivId: '2612.00002',
      title: 'Video Avatar Diffusion Editor',
      aiKeywords: ['video', 'avatar'],
      topic: 'Video & 3D',
      upvotes: 16,
    });

    let profile = createDefaultTasteProfile();
    profile = applyTasteSignal(profile, sysPaper, 'save');
    profile = applyTasteSignal(profile, sysPaper, 'deep_swipe');
    profile = applyTasteSignal(profile, visPaper, 'fast_skip');

    expect(profile.topicWeights.Systems).toBeGreaterThan(5);
    expect(profile.topicWeights['Video & 3D']).toBeLessThan(0);
    expect(getTopLearnedInterests(profile)[0].label).toBe('Systems');

    const freshSys = makePaperStub({
      arxivId: '2612.00003',
      title: 'Paged KV-Cache Serving',
      aiKeywords: ['kv-cache', 'gpu kernels'],
      topic: 'Systems',
      upvotes: 10,
    });
    const ranked = rankForYouFeed({
      items: [visPaper, freshSys],
      briefingsById: buildBriefingMap([visPaper, freshSys]),
      tasteProfile: profile,
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      nowMs: Date.parse('2026-12-07T12:00:00Z'),
    });

    expect(ranked[0].item.arxivId).toBe('2612.00003');
    expect(ranked[0].reason).toBe('Because you read Systems');
  });

  it('cross-pollinates Saved Library + Radar watches and reacts to Builder/Radar presets', () => {
    const codeHeavy = makePaperStub({
      arxivId: '2612.11111',
      title: 'Open VFX Graph Compiler: 4x Faster Engine Shaders',
      abstract: 'Achieves 4x faster rendering in benchmarks.',
      aiKeywords: ['vfx', 'compiler'],
      topic: 'Video & 3D',
      upvotes: 8,
      githubRepo: 'https://github.com/org/vfx',
      githubStars: 900,
    });
    const radarMatch = makePaperStub({
      arxivId: '2612.22222',
      title: 'Distributed Consensus for Robot Swarms',
      abstract: 'Fault-tolerant scheduling algorithm.',
      aiKeywords: ['consensus', 'scheduling'],
      topic: 'Robotics',
      upvotes: 8,
    });

    const watches: RadarWatch[] = [
      {
        id: 'w1',
        name: 'Consensus Watch',
        categories: ['cs.DC'],
        keywords: 'consensus, scheduling',
        authors: [],
        maxResults: 10,
        enabled: true,
        color: '#284fd8',
      },
    ];
    const savedPapers: Paper[] = [
      {
        id: 'p1',
        title: 'Saved Compiler Paper',
        authors: ['Alice'],
        abstract: '',
        publishedDate: '2026-12-01',
        year: 2026,
        venue: 'arXiv',
        categories: ['cs.GR'],
        url: 'https://arxiv.org/abs/2612.99900',
        status: 'done',
        priority: 'high',
        rating: 5,
        tags: ['compiler', 'vfx'],
        collectionIds: [],
        summary: '',
        takeaways: [],
        notes: '',
        bibtexKey: 'alice2026',
        addedAt: '2026-12-01',
        updatedAt: '2026-12-01',
      },
    ];

    const profileRadar = { ...createDefaultTasteProfile(), preset: 'radar' as const };
    const rankedRadar = rankForYouFeed({
      items: [codeHeavy, radarMatch],
      briefingsById: buildBriefingMap([codeHeavy, radarMatch]),
      tasteProfile: profileRadar,
      savedPapers,
      watches,
      sessionSeenSnapshot: {},
      nowMs: Date.parse('2026-12-07T12:00:00Z'),
    });
    expect(rankedRadar.find((r) => r.item.arxivId === '2612.22222')?.reason).toBe(
      'Matches "Consensus Watch" watch',
    );
    expect(rankedRadar.find((r) => r.item.arxivId === '2612.11111')?.reason).toBe(
      'Similar to your library',
    );

    const profileBuilder = { ...createDefaultTasteProfile(), preset: 'builder' as const };
    const rankedBuilder = rankForYouFeed({
      items: [radarMatch, codeHeavy],
      briefingsById: buildBriefingMap([radarMatch, codeHeavy]),
      tasteProfile: profileBuilder,
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      nowMs: Date.parse('2026-12-07T12:00:00Z'),
    });
    expect(rankedBuilder[0].item.arxivId).toBe('2612.11111');
  });

  it('filters muted papers and applies anti-fatigue seen decay', () => {
    const p1 = makePaperStub({ arxivId: '2612.30001', upvotes: 30 });
    const p2 = makePaperStub({ arxivId: '2612.30002', upvotes: 25 });
    const pMuted = makePaperStub({ arxivId: '2612.30003', upvotes: 99 });

    let profile = createDefaultTasteProfile();
    profile = applyTasteSignal(profile, pMuted, 'mute');
    profile = recordPapersSeen(profile, [p1.arxivId, p1.arxivId]);

    const ranked = rankForYouFeed({
      items: [pMuted, p1, p2],
      briefingsById: buildBriefingMap([pMuted, p1, p2]),
      tasteProfile: profile,
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: profile.seenArxivIds,
      nowMs: Date.parse('2026-12-07T12:00:00Z'),
    });

    expect(ranked.map((r) => r.item.arxivId)).toEqual(['2612.30002', '2612.30001']);
  });

  it('avoids 3 consecutive identical topics and inserts a Frontier pick wildcard every 5th slot', () => {
    const items: TrendingPaper[] = [
      makePaperStub({ arxivId: 'a1', topic: 'Agents', upvotes: 80 }),
      makePaperStub({ arxivId: 'a2', topic: 'Agents', upvotes: 78 }),
      makePaperStub({ arxivId: 'a3', topic: 'Agents', upvotes: 76 }),
      makePaperStub({ arxivId: 'a4', topic: 'Agents', upvotes: 74 }),
      makePaperStub({ arxivId: 'r1', topic: 'Robotics', upvotes: 72 }),
      makePaperStub({ arxivId: 'v1', topic: 'Vision', upvotes: 70 }),
    ];

    let profile = createDefaultTasteProfile();
    profile = applyTasteSignal(profile, items[0], 'save');
    profile = applyTasteSignal(profile, items[1], 'deep_swipe');
    profile = applyTasteSignal(profile, items[2], 'upvote');

    const ranked = rankForYouFeed({
      items,
      briefingsById: buildBriefingMap(items),
      tasteProfile: profile,
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      nowMs: Date.parse('2026-12-07T12:00:00Z'),
    });

    // No 3 consecutive Agents at slots 0, 1, 2
    expect(
      ranked[0].item.topic === ranked[1].item.topic &&
        ranked[1].item.topic === ranked[2].item.topic,
    ).toBe(false);

    // 5th slot (index 4) picks a high-signal wildcard outside dominant topic 'Agents'
    expect(ranked[4].item.topic).not.toBe('Agents');
    expect(ranked[4].isWildcard).toBe(true);
    expect(ranked[4].reason).toBe('Frontier pick');
  });
});
