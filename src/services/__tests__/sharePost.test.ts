import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PaperDeck, TrendingPaper } from '../../types/paper';
import {
  buildPostShareUrl,
  buildShareChannels,
  getFallbackExternalUrlForPostId,
  parseShareLocation,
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
});

describe('buildShareChannels & trendingItemToShareablePost', () => {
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
