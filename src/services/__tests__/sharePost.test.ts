import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Paper, PaperDeck, TrendingPaper } from '../../types/paper';
import { extractPaperBriefing } from '../deckBuilder';
import {
  buildConciseShareChannels,
  buildPostShareUrl,
  buildShareChannels,
  getFallbackExternalUrlForPostId,
  paperToShareablePost,
  parseShareLocation,
  pickCompleteSentence,
  resolveSharedPostById,
  trendingItemToShareablePost,
} from '../sharePost';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('buildPostShareUrl', () => {
  it('builds canonical ?paper= URLs for arXiv, HN, and AI lab blog posts', () => {
    expect(buildPostShareUrl('2601.12345', { origin: 'https://quantafeed.com' })).toBe(
      'https://quantafeed.com/?paper=2601.12345',
    );
    expect(buildPostShareUrl('hn:43210987', { origin: 'https://quantafeed.com' })).toBe(
      'https://quantafeed.com/?paper=hn:43210987',
    );
    expect(
      buildPostShareUrl('blog-anthropic-claude-4', { origin: 'https://quantafeed.com' }),
    ).toBe('https://quantafeed.com/?paper=blog-anthropic-claude-4');
  });

  it('omits slide=1 and appends slide=N for slide >= 2', () => {
    expect(
      buildPostShareUrl('2601.12345', { origin: 'https://quantafeed.com', slideNumber: 1 }),
    ).toBe('https://quantafeed.com/?paper=2601.12345');
    expect(
      buildPostShareUrl('2601.12345', { origin: 'https://quantafeed.com', slideNumber: 4 }),
    ).toBe('https://quantafeed.com/?paper=2601.12345&slide=4');
  });
});

describe('parseShareLocation', () => {
  it('parses canonical ?paper= and optional &slide= query params', () => {
    expect(
      parseShareLocation({ pathname: '/', search: '?paper=2601.12345&slide=4', hash: '' }),
    ).toEqual({
      view: 'feed',
      focusedArxivId: '2601.12345',
      focusedSlideIndex: 3,
    });

    expect(
      parseShareLocation({ pathname: '/', search: '?paper=hn:43210987', hash: '' }),
    ).toEqual({
      view: 'feed',
      focusedArxivId: 'hn:43210987',
      focusedSlideIndex: undefined,
    });
  });

  it('parses clean /p/<id> path aliases and legacy #feed/<id> hashes', () => {
    expect(
      parseShareLocation({ pathname: '/p/blog-anthropic-claude', search: '?slide=3', hash: '' }),
    ).toEqual({
      view: 'feed',
      focusedArxivId: 'blog-anthropic-claude',
      focusedSlideIndex: 2,
    });

    expect(
      parseShareLocation({ pathname: '/', search: '', hash: '#feed/2505.01234' }),
    ).toEqual({
      view: 'feed',
      focusedArxivId: '2505.01234',
      focusedSlideIndex: undefined,
    });
  });

  it('ignores invalid or slide=1 query values and handles other app views', () => {
    expect(
      parseShareLocation({ pathname: '/', search: '?paper=2601.12345&slide=1', hash: '' }),
    ).toEqual({
      view: 'feed',
      focusedArxivId: '2601.12345',
      focusedSlideIndex: undefined,
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '' })).toEqual({
      view: 'flow',
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#feed' })).toEqual({
      view: 'feed',
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#radar' })).toEqual({
      view: 'radar',
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#topics' })).toEqual({
      view: 'explore',
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#explore' })).toEqual({
      view: 'explore',
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#briefs' })).toEqual({
      view: 'flow',
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#flow' })).toEqual({
      view: 'flow',
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#paper/p-123' })).toEqual({
      view: 'library',
      selectedPaperId: 'p-123',
    });
  });

  it('hydrates SEO pillar and topic paths directly into the matching app view, channel, or room', () => {
    expect(parseShareLocation({ pathname: '/papers', search: '', hash: '' })).toEqual({
      view: 'flow',
      initialBriefsChannel: 'papers',
    });
    expect(parseShareLocation({ pathname: '/tech-news/', search: '', hash: '' })).toEqual({
      view: 'flow',
      initialBriefsChannel: 'tech',
    });
    expect(parseShareLocation({ pathname: '/topics', search: '', hash: '' })).toEqual({
      view: 'explore',
    });
    expect(parseShareLocation({ pathname: '/topics/robotics', search: '', hash: '' })).toEqual({
      view: 'explore',
      initialTopicRoom: { kind: 'topic', value: 'Robotics', label: 'Robotics' },
    });
    expect(parseShareLocation({ pathname: '/topics/video-3d', search: '', hash: '' })).toEqual({
      view: 'explore',
      initialTopicRoom: { kind: 'topic', value: 'Video & 3D', label: 'Video & 3D' },
    });
    expect(parseShareLocation({ pathname: '/open-code', search: '', hash: '' })).toEqual({
      view: 'explore',
      initialTopicRoom: { kind: 'lens', value: 'open-code', label: 'Open Code' },
    });
    expect(parseShareLocation({ pathname: '/benchmarks', search: '', hash: '' })).toEqual({
      view: 'explore',
      initialTopicRoom: { kind: 'lens', value: 'benchmarks', label: 'Benchmarks' },
    });
  });

  it('parses legacy #topics/<slug> and #explore/<slug> hash routes including lenses', () => {
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#topics/agents' })).toEqual({
      view: 'explore',
      initialTopicRoom: { kind: 'topic', value: 'Agents', label: 'Agents' },
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#explore/video-3d' })).toEqual({
      view: 'explore',
      initialTopicRoom: { kind: 'topic', value: 'Video & 3D', label: 'Video & 3D' },
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#topics/open-code' })).toEqual({
      view: 'explore',
      initialTopicRoom: { kind: 'lens', value: 'open-code', label: 'Open Code' },
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#explore/benchmarks' })).toEqual({
      view: 'explore',
      initialTopicRoom: { kind: 'lens', value: 'benchmarks', label: 'Benchmarks' },
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#topics/ai-research/' })).toEqual({
      view: 'explore',
      initialTopicRoom: { kind: 'topic', value: 'AI Research', label: 'AI Research' },
    });
    expect(parseShareLocation({ pathname: '/', search: '', hash: '#topics/nonexistent' })).toEqual({
      view: 'explore',
    });
  });
});

describe('pickCompleteSentence', () => {
  it('strips LaTeX, normalizes whitespace, and picks complete sentences within maxLen', () => {
    const raw =
      'We propose \\textbf{UrbanAtlas}, improving by 35.9\\% over \\textit{Qwen3-VL} with $O(n^2)$ bounds \\cite{liu2025}.   Evaluation spans 8 cities across Europe and Asia with consistent gains.';
    const picked = pickCompleteSentence(raw, 100);
    expect(picked).toBe('We propose UrbanAtlas, improving by 35.9% over Qwen3-VL with O(n^2) bounds.');
    expect(picked.length).toBeLessThanOrEqual(100);
  });

  it('does not falsely split on abbreviations or decimal numbers and never cuts mid-word', () => {
    const text =
      'Achieves 69.6% vs. 55.4% in Fig. 2 on v2.0 benchmarks, beating prior autoregressive baselines across multi-turn coding environments.';
    const picked = pickCompleteSentence(text, 84);
    expect(picked.endsWith('…')).toBe(true);
    expect(picked.length).toBeLessThanOrEqual(84);
    // Must not cut "autoregressive" or "baselines" mid-word
    expect(picked).not.toMatch(/autoregressiv…$/);
    expect(picked).not.toMatch(/baselin…$/);
  });

  it('handles non-ASCII Unicode and CJK sentences cleanly', () => {
    const cjk = '本論文では新しい推論手法を提案する。実験により従来手法を大幅に上回る性能を達成した。';
    expect(pickCompleteSentence(cjk, 25)).toBe('本論文では新しい推論手法を提案する。');

    const unicode =
      'Bielik 11B v3.2 improves Polish and Czech reasoning by 12.4%. Łukasz Flis & Asbjørn Munk publish weights.';
    expect(pickCompleteSentence(unicode, 70)).toBe(
      'Bielik 11B v3.2 improves Polish and Czech reasoning by 12.4%.',
    );
  });
});

describe('buildShareChannels & buildConciseShareChannels & trendingItemToShareablePost', () => {
  it('keeps canonical Quanta Feed postId for Hacker News and AI Lab blog items', () => {
    const hnItem: TrendingPaper = {
      arxivId: 'hn:43210987',
      title: 'Fast SIMD JSON Parser in Rust',
      abstract: 'Parses 4 GB/s with zero heap allocations.',
      aiKeywords: ['Systems'],
      authors: ['alice'],
      publishedDate: '2026-12-08',
      upvotes: 420,
      numComments: 180,
      thumbnailUrl: '',
      mediaUrls: [],
      url: 'https://example.com/simd-json',
      pdfUrl: 'https://example.com/simd-json',
      topic: 'Systems',
      bullets: [{ kind: 'what', label: 'Core finding', text: 'Parses 4 GB/s with zero heap allocations.' }],
      sourceKind: 'hackernews',
      sourceName: 'Hacker News',
      discussionUrl: 'https://news.ycombinator.com/item?id=43210987',
      articleDomain: 'example.com',
    };

    const shareable = trendingItemToShareablePost(hnItem, undefined, 2, 5);
    expect(shareable.postId).toBe('hn:43210987');

    const channels = buildShareChannels(shareable, {
      origin: 'https://quantafeed.com',
      includeSlide: true,
    });
    expect(channels.url).toBe('https://quantafeed.com/?paper=hn:43210987&slide=3');
    expect(channels.whatsappUrl).toContain(encodeURIComponent(channels.url));
    expect(channels.xUrl).toContain(encodeURIComponent(channels.url));
    expect(channels.linkedinUrl).toContain(encodeURIComponent(channels.url));
    expect(channels.emailUrl).toContain('mailto:?subject=');
  });

  it('builds concise share text with 1 complete finding, optional metric/caveat, attribution, and &slide=3', () => {
    const deck: PaperDeck = {
      arxivId: '2612.14777',
      generatedAt: '2026-12-10T00:00:00Z',
      topic: 'Video & 3D',
      paperTitle:
        'Fault Limits of Key-Bound Masked Publication for ML-DSA-44: Cross-ISA Counterexamples, Key Recovery, and a Hardened Release Decision',
      authors: ['Asbjørn Munk', 'Łukasz Flis', 'Amélie Royer', 'Mads Nielsen'],
      kind: 'empirical',
      gist: 'Object Anchor improves consistency in generative video rendering via InstRoPE. Extra secondary note omitted from 1-sentence finding.',
      builder: {
        catch: 'Indoor artist scenes only; high latency without few-step distillation',
      },
      slides: [
        {
          type: 'cover',
          tag: 'Video & 3D',
          heading: 'Consistent object appearance',
          metric: {
            value: '71.3',
            label: '6-metric average score (Table 2)',
            baseline: 'vs 63.2 for Cosmos3-Nano',
          },
        },
        {
          type: 'bullets',
          tag: 'Method',
          heading: 'How it works',
          bullets: [
            { lead: 'Identity', text: 'Uses persistent 6-DoF anchors.' },
            { lead: 'Data', text: 'Trained on 22k scenes.' },
          ],
        },
      ],
    };

    const item: TrendingPaper = {
      arxivId: '2612.14777',
      title: deck.paperTitle!,
      abstract: 'Long abstract.',
      aiKeywords: ['Video & 3D'],
      authors: deck.authors!,
      publishedDate: '2026-12-10',
      upvotes: 15,
      numComments: 2,
      thumbnailUrl: '',
      mediaUrls: [],
      url: 'https://arxiv.org/abs/2612.14777',
      pdfUrl: 'https://arxiv.org/pdf/2612.14777',
      topic: 'Video & 3D',
      bullets: [],
      deck,
    };

    const briefing = extractPaperBriefing(item);
    const post = trendingItemToShareablePost(item, briefing, 2, 5, {
      enableConciseCard: true,
      surface: 'feed',
    });

    expect(post.enableConciseCard).toBe(true);
    expect(post.surface).toBe('feed');
    expect(post.authorsLine).toBe('Asbjørn Munk, Łukasz Flis et al.');
    expect(post.publishedDate).toBe('2026-12-10');
    expect(post.finding).toBe(
      'Object Anchor improves consistency in generative video rendering via InstRoPE.',
    );
    expect(post.metricValue).toBe('71.3');
    expect(post.caveat).toBe('Indoor artist scenes only; high latency without few-step distillation');

    const channels = buildConciseShareChannels(post, {
      origin: 'https://quantafeed.com',
      includeSlide: true,
    });
    expect(channels.url).toBe('https://quantafeed.com/?paper=2612.14777&slide=3');
    expect(channels.shareText).toContain('(Slide 3)');
    expect(channels.shareText).toContain(
      'Object Anchor improves consistency in generative video rendering via InstRoPE.',
    );
    expect(channels.shareText).not.toContain('Extra secondary note omitted');
    expect(channels.shareText).toContain('Result: 71.3 6-metric average score (Table 2) (vs 63.2 for Cosmos3-Nano)');
    expect(channels.shareText).toContain('Caveat: Indoor artist scenes only');
    expect(channels.shareText).toContain('Source: arXiv:2612.14777');
    expect(channels.textWithUrl.endsWith('https://quantafeed.com/?paper=2612.14777&slide=3')).toBe(
      true,
    );
  });

  it('never fabricates metrics for surveys or metric-less posts', () => {
    const surveyDeck: PaperDeck = {
      arxivId: '2612.17181',
      generatedAt: '2026-12-09T00:00:00Z',
      topic: 'Video & 3D',
      paperTitle: '3D Coding: Foundations, Representations, Methods, Benchmarks, and Applications',
      kind: 'survey',
      gist: 'This 115-page survey unifies 3D coding across 500+ methods, 50 datasets, and 71 benchmarks.',
      builder: {
        catch: 'Purposive survey; includes 2025–2026 preprints without kappa coding',
      },
      slides: [
        {
          type: 'cover',
          tag: 'Video & 3D',
          heading: '3D coding survey',
        },
        {
          type: 'catch',
          tag: 'The Catch',
          heading: 'Scope',
          limitations: [{ lead: 'Purposive census', text: 'Non-exhaustive survey.' }],
          bestUsedWhen: 'When picking a 3D representation.',
        },
      ],
    };

    const surveyItem: TrendingPaper = {
      arxivId: '2612.17181',
      title: surveyDeck.paperTitle!,
      abstract: 'Survey of 3D coding.',
      aiKeywords: ['3D'],
      authors: ['Jane Doe'],
      publishedDate: '2026-12-09',
      upvotes: 10,
      numComments: 1,
      thumbnailUrl: '',
      mediaUrls: [],
      url: 'https://arxiv.org/abs/2612.17181',
      pdfUrl: 'https://arxiv.org/pdf/2612.17181',
      topic: 'Video & 3D',
      bullets: [],
      deck: surveyDeck,
    };

    const briefing = extractPaperBriefing(surveyItem);
    const post = trendingItemToShareablePost(surveyItem, briefing, 0, 4, {
      enableConciseCard: true,
    });
    expect(post.metricValue).toBeUndefined();
    expect(post.metricLabel).toBeUndefined();
    expect(post.metricBaseline).toBeUndefined();

    const channels = buildConciseShareChannels(post, { origin: 'https://quantafeed.com' });
    expect(channels.shareText).not.toContain('Result:');
    expect(channels.shareText).toContain('Caveat: Purposive survey');
    expect(channels.shareText).toContain('Source: arXiv:2612.17181');
  });

  it('never leaks personal notes or local library IDs in paperToShareablePost URLs or share text', () => {
    const libraryPaper: Paper = {
      id: 'local-lib-secret-id-999',
      title: 'Memory-Efficient Transformers',
      authors: ['Alice Smith'],
      abstract: 'Reduces memory footprint during training.',
      publishedDate: '2026-12-01',
      year: 2026,
      venue: 'arXiv',
      categories: ['cs.LG'],
      arxivId: '2612.01010',
      url: 'https://arxiv.org/abs/2612.01010',
      pdfUrl: 'https://arxiv.org/pdf/2612.01010',
      status: 'reading',
      priority: 'high',
      rating: 5,
      tags: ['LLMs'],
      collectionIds: ['private-grant-collection'],
      summary: 'Reduces memory footprint during training.',
      takeaways: [{ id: 't1', category: 'finding', text: 'Private personal takeaway' }],
      notes: 'SECRET PERSONAL NOTES DO NOT SHARE',
      bibtexKey: 'smith2026memory',
      sourceWatchIds: ['watch-secret-1'],
      addedAt: '2026-12-02T00:00:00Z',
      updatedAt: '2026-12-02T00:00:00Z',
    };

    const post = paperToShareablePost(libraryPaper);
    const channels = buildShareChannels(post, { origin: 'https://quantafeed.com' });
    const serialized = JSON.stringify({ post, channels });

    expect(channels.url).toBe('https://quantafeed.com/?paper=2612.01010');
    expect(serialized).not.toContain('local-lib-secret-id-999');
    expect(serialized).not.toContain('SECRET PERSONAL NOTES');
    expect(serialized).not.toContain('private-grant-collection');
    expect(serialized).not.toContain('Private personal takeaway');
    expect(serialized).not.toContain('watch-secret-1');

    const urlOnlyPost = paperToShareablePost({
      ...libraryPaper,
      arxivId: undefined,
      doi: undefined,
      url: 'https://example.org/paper-landing',
    });
    const urlOnlyChannels = buildShareChannels(urlOnlyPost, { origin: 'https://quantafeed.com' });
    expect(urlOnlyChannels.url).toBe('https://example.org/paper-landing');
    expect(urlOnlyChannels.url).not.toContain('local-lib-secret-id-999');
    expect(JSON.stringify({ urlOnlyPost, urlOnlyChannels })).not.toContain('SECRET PERSONAL NOTES');
  });
});

describe('getFallbackExternalUrlForPostId', () => {
  it('maps arXiv, HN, and DOI IDs to sensible external fallbacks', () => {
    expect(getFallbackExternalUrlForPostId('2601.12345')?.url).toBe(
      'https://arxiv.org/abs/2601.12345',
    );
    expect(getFallbackExternalUrlForPostId('hn:43210987')?.url).toBe(
      'https://news.ycombinator.com/item?id=43210987',
    );
    expect(getFallbackExternalUrlForPostId('doi:10.1145/12345')?.url).toContain('https://doi.org/');
    expect(getFallbackExternalUrlForPostId('unknown-token')).toBeNull();
  });
});

describe('resolveSharedPostById', () => {
  it('resolves older authored curated decks directly from curatedDecks without network calls', async () => {
    const sampleDeck: PaperDeck = {
      arxivId: '2511.99999',
      paperTitle: 'Sparse Attention at 1M Context',
      topic: 'LLMs',
      gist: 'Cuts prefill memory by 4.2x at 1M tokens.',
      generatedAt: '2026-11-15T00:00:00Z',
      slides: [
        {
          type: 'cover',
          tag: 'LLMs',
          heading: '1M-token prefill in 4.2x less memory',
        },
        {
          type: 'bullets',
          tag: 'How it works',
          heading: 'Block-sparse routing',
          bullets: [{ lead: 'Block mask', text: 'Selects top-k KV blocks per head.' }],
        },
      ],
    };

    const resolved = await resolveSharedPostById('2511.99999', { '2511.99999': sampleDeck });
    expect(resolved).not.toBeNull();
    expect(resolved?.arxivId).toBe('2511.99999');
    expect(resolved?.deck?.paperTitle).toBe('Sparse Attention at 1M Context');
  });

  it('resolves shared HN stories via /api/post', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          item: {
            id: 'hn:43210987',
            sourceKind: 'hackernews',
            sourceName: 'Hacker News',
            title: 'Zero-Copy IPC in Linux',
            summary: 'A benchmarked walkthrough of io_uring shared rings.',
            url: 'https://example.com/ipc',
            discussionUrl: 'https://news.ycombinator.com/item?id=43210987',
            articleDomain: 'example.com',
            authors: ['bob'],
            publishedDate: '2026-12-01',
            points: 310,
            numComments: 95,
            tags: ['Hacker News'],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const resolved = await resolveSharedPostById('hn:43210987', {});
    expect(resolved).not.toBeNull();
    expect(resolved?.arxivId).toBe('hn:43210987');
    expect(resolved?.sourceKind).toBe('hackernews');
    expect(resolved?.title).toBe('Zero-Copy IPC in Linux');
  });
});
