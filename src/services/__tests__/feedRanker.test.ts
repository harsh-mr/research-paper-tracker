import { afterEach, describe, expect, it } from 'vitest';
import type { Paper, RadarWatch, TrendingPaper } from '../../types/paper';
import { createDefaultTasteProfile } from '../../data/seedData';
import { extractPaperBriefing, type PaperBriefing } from '../deckBuilder';
import {
  applyTasteSignal,
  FEED_RANKING_POLICY_KEY,
  getTopLearnedInterests,
  loadFeedRankingPolicy,
  rankForYouFeed,
  recordPapersSeen,
  saveFeedRankingPolicy,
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
    expect(ranked[0].reason).toBe('More in Systems');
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
      'Radar · Consensus Watch',
    );
    expect(rankedRadar.find((r) => r.item.arxivId === '2612.11111')?.reason).toBe(
      'Similar to Saved',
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

describe('feedRanker Issue #14 explicit topic follows & policy persistence', () => {
  afterEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('defaults ranking policy to balanced_v2 and honors localStorage and ?rank= overrides', () => {
    expect(loadFeedRankingPolicy()).toBe('balanced_v2');

    saveFeedRankingPolicy('legacy');
    expect(localStorage.getItem(FEED_RANKING_POLICY_KEY)).toBe('legacy');
    expect(loadFeedRankingPolicy()).toBe('legacy');

    window.history.replaceState(null, '', '/?rank=balanced_v2');
    expect(loadFeedRankingPolicy()).toBe('balanced_v2');

    window.history.replaceState(null, '', '/?rank=legacy');
    saveFeedRankingPolicy('balanced_v2');
    expect(loadFeedRankingPolicy()).toBe('legacy');
  });

  it('applies explicit follow boost once independently of topicWeights and preserves topicWeights on unfollow', () => {
    const agentPaper = makePaperStub({
      arxivId: '2612.40001',
      topic: 'Agents',
      upvotes: 10,
      publishedDate: '2026-12-10',
    });
    const sysPaper = makePaperStub({
      arxivId: '2612.40002',
      topic: 'Systems',
      upvotes: 12,
      publishedDate: '2026-12-10',
    });

    const profile = {
      ...createDefaultTasteProfile(),
      topicWeights: { Systems: 7 },
    };
    const snapshot = structuredClone(profile.topicWeights);

    // Cold/inferred Systems weight favors Systems initially, but explicit follow on Agents boosts it once
    const followedLegacy = rankForYouFeed({
      items: [sysPaper, agentPaper],
      briefingsById: buildBriefingMap([sysPaper, agentPaper]),
      tasteProfile: profile,
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      followedTopics: ['Agents', 'Agents'],
      policy: 'legacy',
      nowMs: Date.parse('2026-12-11T12:00:00Z'),
    });

    const followedBalanced = rankForYouFeed({
      items: [sysPaper, agentPaper],
      briefingsById: buildBriefingMap([sysPaper, agentPaper]),
      tasteProfile: profile,
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      followedTopics: ['Agents', 'Agents'],
      policy: 'balanced_v2',
      nowMs: Date.parse('2026-12-11T12:00:00Z'),
    });

    // Duplicate entries in followedTopics only boost once (+11 in legacy, +14 in balanced_v2)
    const singleFollowedBalanced = rankForYouFeed({
      items: [sysPaper, agentPaper],
      briefingsById: buildBriefingMap([sysPaper, agentPaper]),
      tasteProfile: profile,
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      followedTopics: ['Agents'],
      policy: 'balanced_v2',
      nowMs: Date.parse('2026-12-11T12:00:00Z'),
    });

    expect(followedLegacy.find((r) => r.item.arxivId === '2612.40001')?.reason).toBe(
      'Following Agents',
    );
    expect(followedBalanced[0].item.arxivId).toBe('2612.40001');
    expect(followedBalanced[0].reason).toBe('Following Agents');
    expect(followedBalanced[0].score).toBeCloseTo(singleFollowedBalanced[0].score, 6);

    // Prioritize Following <Topic> ahead of More in <Topic>, after Radar/Saved
    const inferredAndFollowed = {
      ...createDefaultTasteProfile(),
      topicWeights: { Agents: 10 },
    };
    const bothRanked = rankForYouFeed({
      items: [agentPaper],
      briefingsById: buildBriefingMap([agentPaper]),
      tasteProfile: inferredAndFollowed,
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      followedTopics: ['Agents'],
      policy: 'balanced_v2',
      nowMs: Date.parse('2026-12-11T12:00:00Z'),
    });
    expect(bothRanked[0].reason).toBe('Following Agents');

    // Unfollowing removes only the explicit boost while leaving topicWeights intact
    const unfollowed = rankForYouFeed({
      items: [agentPaper],
      briefingsById: buildBriefingMap([agentPaper]),
      tasteProfile: inferredAndFollowed,
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      followedTopics: [],
      policy: 'balanced_v2',
      nowMs: Date.parse('2026-12-11T12:00:00Z'),
    });
    expect(unfollowed[0].score).toBeCloseTo(bothRanked[0].score - 14, 6);
    expect(unfollowed[0].reason).toBe('More in Agents');
    expect(inferredAndFollowed.topicWeights.Agents).toBe(10);
    expect(profile.topicWeights).toEqual(snapshot);
  });
});

describe('feedRanker Issue #26 balanced_v2 policy', () => {
  const NOW = Date.parse('2026-12-11T12:00:00Z');

  it('ranks a fresh low-vote paper ahead of a stale viral HN story', () => {
    const staleViralHn = makePaperStub({
      arxivId: 'hn:50800001',
      title: 'Old Viral Systems Thread',
      topic: 'Systems',
      sourceKind: 'hackernews',
      sourceName: 'Hacker News',
      orgName: 'Hacker News',
      publishedDate: '2026-12-01',
      upvotes: 850,
    });
    const freshPaper = makePaperStub({
      arxivId: '2612.50001',
      title: 'Fresh Sparse Attention Paper',
      topic: 'Systems',
      publishedDate: '2026-12-11T06:00:00Z',
      upvotes: 3,
      githubRepo: 'https://github.com/org/sparse',
    });

    const legacyRanked = rankForYouFeed({
      items: [staleViralHn, freshPaper],
      briefingsById: buildBriefingMap([staleViralHn, freshPaper]),
      tasteProfile: createDefaultTasteProfile(),
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      policy: 'legacy',
      nowMs: NOW,
    });
    expect(legacyRanked[0].item.arxivId).toBe('hn:50800001');

    const balancedRanked = rankForYouFeed({
      items: [staleViralHn, freshPaper],
      briefingsById: buildBriefingMap([staleViralHn, freshPaper]),
      tasteProfile: createDefaultTasteProfile(),
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      policy: 'balanced_v2',
      nowMs: NOW,
    });
    expect(balancedRanked[0].item.arxivId).toBe('2612.50001');
  });

  it('uses percentile normalization for groups >= 4 and conservative fallback for sparse groups', () => {
    const densePapers = [5, 15, 30, 80].map((upvotes, idx) =>
      makePaperStub({
        arxivId: `2612.6000${idx + 1}`,
        topic: ['Systems', 'Agents', 'LLMs', 'Vision'][idx],
        publishedDate: '2026-12-10',
        upvotes,
      }),
    );
    const sparseHn = makePaperStub({
      arxivId: 'hn:50800002',
      topic: 'Systems',
      sourceKind: 'hackernews',
      sourceName: 'Hacker News',
      orgName: 'Hacker News',
      publishedDate: '2026-12-10',
      upvotes: 400,
    });
    const sparseBlog = makePaperStub({
      arxivId: 'blog-cf:infire',
      topic: 'Systems',
      sourceKind: 'lab_blog',
      sourceName: 'Cloudflare',
      orgName: 'Cloudflare',
      publishedDate: '2026-12-11T10:00:00Z',
      upvotes: 0,
      githubRepo: 'https://github.com/cloudflare/infire',
      deck: {
        arxivId: 'blog-cf:infire',
        generatedAt: '2026-12-11T10:00:00Z',
        topic: 'Systems',
        gist: 'Open-sourcing Infire inference engine.',
        slides: [
          { type: 'cover', tag: 'Cloudflare', heading: 'Open-sourcing Infire' },
          {
            type: 'bullets',
            tag: 'Overview',
            heading: 'Highlights',
            bullets: [
              { lead: 'Fast', text: 'Low-latency inference engine.' },
              { lead: 'Open', text: 'Available under Apache-2.0.' },
            ],
          },
        ],
      },
    });

    const items = [...densePapers, sparseHn, sparseBlog];
    const ranked = rankForYouFeed({
      items,
      briefingsById: buildBriefingMap(items),
      tasteProfile: createDefaultTasteProfile(),
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      policy: 'balanced_v2',
      nowMs: NOW,
    });

    // Top paper in dense 0-2d group gets full 14 popularity percentile vs 0 for lowest in same group
    const topDense = ranked.find((r) => r.item.arxivId === '2612.60004')!;
    const bottomDense = ranked.find((r) => r.item.arxivId === '2612.60001')!;
    expect(topDense.score - bottomDense.score).toBeCloseTo(14, 4);

    // Sparse HN uses conservative /8 fallback (not unscaled log1p(400) or 14-pt percentile)
    const hnEntry = ranked.find((r) => r.item.arxivId === 'hn:50800002')!;
    const expectedHnPop = Math.min(12, Math.log1p(400 / 8) * 2.2);
    const expectedHnFresh = 18 * Math.exp(-1.5 / 3.5);
    expect(hnEntry.score).toBeCloseTo(expectedHnPop + expectedHnFresh + 2, 4);

    // Sparse fresh curated lab blog (0 upvotes, open code) beats sparse 400-pt HN item
    const blogEntry = ranked.find((r) => r.item.arxivId === 'blog-cf:infire')!;
    expect(blogEntry.score).toBeGreaterThan(hnEntry.score);
  });

  it('deduplicates canonical arXiv IDs keeping first occurrence and excludes muted versions', () => {
    const items = [
      makePaperStub({ arxivId: 'arXiv:2612.70001', title: 'First Version', upvotes: 10 }),
      makePaperStub({ arxivId: '2612.70001v2', title: 'Duplicate Second Version', upvotes: 99 }),
      makePaperStub({ arxivId: '2612.70002v3', title: 'Muted Paper Version', upvotes: 80 }),
      makePaperStub({ arxivId: '2612.70003', title: 'Visible Paper', upvotes: 5 }),
    ];

    let profile = createDefaultTasteProfile();
    profile = applyTasteSignal(
      profile,
      makePaperStub({ arxivId: '2612.70002v1' }),
      'mute',
    );

    const ranked = rankForYouFeed({
      items,
      briefingsById: buildBriefingMap(items),
      tasteProfile: profile,
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      policy: 'balanced_v2',
      nowMs: NOW,
    });

    expect(ranked.map((r) => r.item.arxivId)).toEqual(['arXiv:2612.70001', '2612.70003']);
  });

  it('avoids >2 consecutive items from the same source key and degrades gracefully on single-source feeds', () => {
    const mixedItems = [
      makePaperStub({
        arxivId: 'hn:1',
        topic: 'Systems',
        sourceKind: 'hackernews',
        sourceName: 'Hacker News',
        orgName: 'Hacker News',
        publishedDate: '2026-12-11',
        upvotes: 500,
      }),
      makePaperStub({
        arxivId: 'hn:2',
        topic: 'Agents',
        sourceKind: 'hackernews',
        sourceName: 'Hacker News',
        orgName: 'Hacker News',
        publishedDate: '2026-12-11',
        upvotes: 480,
      }),
      makePaperStub({
        arxivId: 'hn:3',
        topic: 'LLMs',
        sourceKind: 'hackernews',
        sourceName: 'Hacker News',
        orgName: 'Hacker News',
        publishedDate: '2026-12-11',
        upvotes: 460,
      }),
      makePaperStub({
        arxivId: '2612.80001',
        topic: 'Vision',
        publishedDate: '2026-12-11',
        upvotes: 25,
      }),
      makePaperStub({
        arxivId: '2612.80002',
        topic: 'Robotics',
        publishedDate: '2026-12-11',
        upvotes: 20,
      }),
    ];

    const mixedRanked = rankForYouFeed({
      items: mixedItems,
      briefingsById: buildBriefingMap(mixedItems),
      tasteProfile: createDefaultTasteProfile(),
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      policy: 'balanced_v2',
      nowMs: NOW,
    });

    const sourceKeys = mixedRanked.map((r) =>
      (r.item.orgName || r.item.sourceName || r.item.sourceKind || 'paper').toLowerCase(),
    );
    for (let i = 2; i < sourceKeys.length; i++) {
      expect(
        sourceKeys[i] === sourceKeys[i - 1] && sourceKeys[i - 1] === sourceKeys[i - 2],
      ).toBe(false);
    }

    // Single-source user choice still returns all items cleanly without dropping any
    const singleSourceItems = [1, 2, 3, 4].map((n) =>
      makePaperStub({
        arxivId: `2612.9000${n}`,
        topic: ['Agents', 'Systems', 'LLMs', 'Vision'][n - 1],
        publishedDate: '2026-12-11',
        upvotes: 20 - n,
      }),
    );
    const singleRanked = rankForYouFeed({
      items: singleSourceItems,
      briefingsById: buildBriefingMap(singleSourceItems),
      tasteProfile: createDefaultTasteProfile(),
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      policy: 'balanced_v2',
      nowMs: NOW,
    });
    expect(singleRanked).toHaveLength(4);
  });

  it('guarantees cold-start For You top 3 mixes AI Papers and Tech even across distinct tech sources (Issue #37)', () => {
    const techHeavyFeed = [
      makePaperStub({
        arxivId: 'hn:9001',
        topic: 'Systems',
        sourceKind: 'hackernews',
        sourceName: 'Hacker News',
        orgName: 'Hacker News',
        publishedDate: '2026-12-11T10:00:00Z',
        upvotes: 600,
        githubRepo: 'https://github.com/org/tool1',
      }),
      makePaperStub({
        arxivId: 'blog-anthropic:9002',
        topic: 'Agents',
        sourceKind: 'lab_blog',
        sourceName: 'Anthropic',
        orgName: 'Anthropic',
        publishedDate: '2026-12-11T10:00:00Z',
        upvotes: 200,
        githubRepo: 'https://github.com/org/tool2',
      }),
      makePaperStub({
        arxivId: 'blog-openai:9003',
        topic: 'LLMs',
        sourceKind: 'lab_blog',
        sourceName: 'OpenAI',
        orgName: 'OpenAI',
        publishedDate: '2026-12-11T10:00:00Z',
        upvotes: 180,
        githubRepo: 'https://github.com/org/tool3',
      }),
      makePaperStub({
        arxivId: '2612.95001',
        topic: 'Vision',
        publishedDate: '2026-12-10',
        upvotes: 12,
      }),
      makePaperStub({
        arxivId: '2612.95002',
        topic: 'Robotics',
        publishedDate: '2026-12-10',
        upvotes: 8,
      }),
    ];

    const ranked = rankForYouFeed({
      items: techHeavyFeed,
      briefingsById: buildBriefingMap(techHeavyFeed),
      tasteProfile: createDefaultTasteProfile(),
      savedPapers: [],
      watches: [],
      sessionSeenSnapshot: {},
      policy: 'balanced_v2',
      nowMs: NOW,
    });

    const top3 = ranked.slice(0, 3);
    const hasPaperInTop3 = top3.some((r) => !r.item.sourceKind || r.item.sourceKind === 'paper');
    const hasTechInTop3 = top3.some(
      (r) => r.item.sourceKind === 'hackernews' || r.item.sourceKind === 'lab_blog',
    );
    expect(hasPaperInTop3).toBe(true);
    expect(hasTechInTop3).toBe(true);
  });
});


