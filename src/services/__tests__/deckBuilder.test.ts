import { describe, expect, it } from 'vitest';
import type { TrendingPaper } from '../../types/paper';
import {
  buildCarouselSlides,
  buildFallbackDeck,
  computeFeedSignalScore,
  extractPaperBriefing,
  getShortPaperName,
  getSlidePillLabel,
  getTopicSlug,
  parseDailyDecksResponse,
} from '../deckBuilder';

const SAMPLE_CURATED = {
  version: 1,
  updatedAt: '2026-12-07T06:00:00Z',
  decks: {
    '2612.04464': {
      arxivId: '2612.04464',
      generatedAt: '2026-12-07T06:00:00Z',
      topic: 'Agents',
      gist: 'ORGWorld tests 56 simulated nine-hour workdays combining help requests and multi-team projects.',
      slides: [
        {
          type: 'cover',
          tag: 'Agents',
          heading: 'Can an AI agent finish a full company workday unsupervised?',
          metric: {
            value: '69.6%',
            label: 'Full-day pass rate, highest of 18 models',
          },
          readTime: '2 min',
        },
        {
          type: 'bullets',
          tag: 'How it works',
          heading: 'Routine work hides the next step',
          bullets: [
            { lead: 'Spot duties', text: 'Requests arrive across chat, email, and spreadsheets.' },
            { lead: 'Look up rules', text: 'Procedures sit in a separate company handbook.' },
          ],
        },
        {
          type: 'visual',
          tag: 'Figure 1',
          heading: 'Benchmark workdays combine concurrent tracks',
          mediaUrl: 'https://arxiv.org/html/2612.04464v1/fig1.png',
          mediaKind: 'image',
          caption: 'Work moves across teams throughout the day.',
        },
        {
          type: 'catch',
          tag: 'Limitations',
          heading: 'What this test does not settle',
          limitations: [
            { lead: 'Scripted colleagues', text: 'Simulated coworkers follow fixed scripts.' },
          ],
          whyItMatters: 'Partial check success does not mean end-to-end reliability.',
        },
      ],
    },
    'bad-thumbnail': {
      arxivId: 'bad-thumbnail',
      generatedAt: '2026-12-07T06:00:00Z',
      topic: 'LLMs',
      gist: 'Invalid deck using PDF thumbnail.',
      slides: [
        {
          type: 'cover',
          tag: 'LLMs',
          heading: 'Bad deck',
        },
        {
          type: 'visual',
          tag: 'Bad',
          heading: 'PDF screenshot should be rejected',
          mediaUrl: 'https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/2612.00001.png',
          mediaKind: 'image',
          caption: 'Should be rejected.',
        },
      ],
    },
    'too-short': {
      arxivId: 'too-short',
      generatedAt: '2026-12-07T06:00:00Z',
      topic: 'Systems',
      gist: 'Only one slide.',
      slides: [
        {
          type: 'cover',
          tag: 'Systems',
          heading: 'Not enough slides',
        },
      ],
    },
  },
};

function makeTrendingStub(overrides: Partial<TrendingPaper> = {}): TrendingPaper {
  return {
    arxivId: '2612.99999',
    title: 'Sample Visual Paper',
    abstract: 'A concise sample abstract.',
    aiSummary: 'Plain-English summary.',
    aiKeywords: ['agents', 'llm'],
    authors: ['Jane Doe'],
    publishedDate: '2026-12-07',
    upvotes: 10,
    numComments: 1,
    thumbnailUrl: 'https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/2612.99999.png',
    mediaUrls: [],
    url: 'https://arxiv.org/abs/2612.99999',
    pdfUrl: 'https://arxiv.org/pdf/2612.99999',
    topic: 'Agents',
    bullets: [
      { kind: 'what', label: 'What', text: 'Introduces a new method.' },
      { kind: 'how', label: 'How', text: 'Trains faster with sparse updates.' },
      { kind: 'signal', label: 'Signal', text: '10 community upvotes.' },
    ],
    ...overrides,
  };
}

describe('deckBuilder', () => {
  it('accepts valid dynamic multi-block decks and rejects malformed or PDF-thumbnail decks', () => {
    const parsed = parseDailyDecksResponse(SAMPLE_CURATED);
    expect(Object.keys(parsed)).toEqual(['2612.04464']);
    const deck = parsed['2612.04464'];
    expect(deck.slides).toHaveLength(4);
    expect(deck.slides.map((s, idx) => getSlidePillLabel(s, idx))).toEqual([
      'Cover',
      'Bullets',
      'Figure',
      'Catch',
    ]);
  });

  it('builds fallback deck without thumbnailUrl when no author media exists', () => {
    const fallback = buildFallbackDeck(makeTrendingStub());
    expect(fallback.slides).toHaveLength(1);
    expect(fallback.slides[0].type).toBe('bullets');
    expect(JSON.stringify(fallback)).not.toContain('cdn-thumbnails.huggingface.co');
  });

  it('orders author videos ahead of author images in fallback decks and never leaks thumbnailUrl', () => {
    const fallback = buildFallbackDeck(
      makeTrendingStub({
        mediaUrls: [
          'https://cdn-uploads.huggingface.co/fig1.png',
          'https://cdn-uploads.huggingface.co/demo.mp4',
          'https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/2612.99999.png',
        ],
      }),
    );

    expect(fallback.slides).toHaveLength(3);
    expect(fallback.slides[1]).toMatchObject({
      type: 'visual',
      mediaKind: 'video',
      mediaUrl: 'https://cdn-uploads.huggingface.co/demo.mp4',
    });
    expect(getSlidePillLabel(fallback.slides[1], 1)).toBe('Demo');
    expect(fallback.slides[2]).toMatchObject({
      type: 'visual',
      mediaKind: 'image',
      mediaUrl: 'https://cdn-uploads.huggingface.co/fig1.png',
    });
    expect(JSON.stringify(fallback)).not.toContain('cdn-thumbnails.huggingface.co');
  });

  it('extracts unified PaperBriefing with Builder signals, videos first, and zero PDF thumbnails', () => {
    const curatedDeck = parseDailyDecksResponse(SAMPLE_CURATED)['2612.04464'];
    const briefing = extractPaperBriefing(
      makeTrendingStub({
        arxivId: '2612.04464',
        orgName: 'SecondAct',
        githubRepo: 'https://github.com/SecondAct-AI/ORGWorld',
        githubStars: 1200,
        mediaUrls: ['https://cdn-uploads.huggingface.co/demo.mp4'],
        deck: curatedDeck,
      }),
    );

    expect(briefing.shortTitle).toBe('Sample Visual Paper');
    expect(briefing.isCurated).toBe(true);
    expect(briefing.hookHeadline).toContain('full company workday');
    expect(briefing.metric?.value).toBe('69.6%');
    expect(briefing.glanceBullets).toHaveLength(2);
    expect(briefing.allBullets).toHaveLength(2);
    expect(briefing.visuals[0].mediaKind).toBe('video');
    expect(briefing.visuals[1].mediaKind).toBe('image');
    expect(briefing.builder.code).toBe('Open on GitHub (1.2k★)');
    expect(briefing.builder.catch).toBe('Scripted colleagues');
    expect(JSON.stringify(briefing)).not.toContain('cdn-thumbnails.huggingface.co');
  });

  it('produces clean word-boundary short paper names without mid-word cuts', () => {
    expect(
      getShortPaperName('Learned Behavior as Ambient Authority: Confining Cross-Context Drift'),
    ).toBe('Learned Behavior as Ambient…');
    expect(
      getShortPaperName('ORGWorld: Benchmarking AI Agents as Collaborative Coworkers'),
    ).toBe('ORGWorld');
    expect(
      getShortPaperName('Suspicion of the user outlasts a refused jailbreak through context switches'),
    ).toBe('Suspicion of the user outlasts…');
  });

  it('ranks curated, visual, and high-upvote papers ahead of 0-upvote uncurated items', () => {
    const curatedDeck = parseDailyDecksResponse(SAMPLE_CURATED)['2612.04464'];
    const curatedItem = makeTrendingStub({
      arxivId: '2612.04464',
      upvotes: 75,
      githubRepo: 'https://github.com/SecondAct-AI/ORGWorld',
      githubStars: 4,
      mediaUrls: ['https://cdn-uploads.huggingface.co/demo.mp4'],
      deck: curatedDeck,
    });
    const uncuratedZero = makeTrendingStub({
      arxivId: '2612.07857',
      upvotes: 0,
      mediaUrls: [],
      deck: undefined,
    });

    const curatedScore = computeFeedSignalScore(
      curatedItem,
      extractPaperBriefing(curatedItem),
    );
    const uncuratedScore = computeFeedSignalScore(
      uncuratedZero,
      extractPaperBriefing(uncuratedZero),
    );
    expect(curatedScore).toBeGreaterThan(uncuratedScore);
  });

  it('keeps fallback approachSummary, baselineSummary, and whyItMatters distinct from gist', () => {
    const fallbackItem = makeTrendingStub({
      title: 'Test Fallback System: Efficient Decoding',
      abstract:
        'We introduce a streaming scheduler for long contexts. Compared against vLLM baselines, it achieves 2.4x faster decoding on long prompts. This lets consumer GPUs serve million-token sessions interactively.',
      aiSummary: 'A streaming scheduler accelerates long-context LLM decoding without extra memory.',
      bullets: [
        {
          kind: 'what',
          label: 'What',
          text: 'We introduce a streaming scheduler that accelerates long-context LLM decoding.',
        },
        {
          kind: 'how',
          label: 'How',
          text: 'Pre-fetches sparse key blocks two layers early to avoid GPU memory stalls.',
        },
        {
          kind: 'signal',
          label: 'Signal',
          text: '12 community upvotes.',
        },
      ],
    });

    const briefing = extractPaperBriefing(fallbackItem);
    expect(briefing.isCurated).toBe(false);
    expect(briefing.metric?.value).toBe('2.4× faster');
    expect(briefing.approachSummary).not.toBe(briefing.gist);
    expect(briefing.baselineSummary).not.toBe(briefing.gist);
    expect(briefing.baselineSummary).not.toBe(
      `${briefing.metric?.value} — ${briefing.metric?.label}`,
    );
    expect(briefing.whyItMatters).not.toBe(briefing.gist);
    expect(briefing.glanceBullets[0].text).not.toMatch(/^We introduce /i);
  });

  it('maps topics to slug tokens and builds dynamic Cover -> Explain -> Visuals -> Outro arcs', () => {
    expect(getTopicSlug('Agents')).toBe('agents');
    expect(getTopicSlug('Video & 3D')).toBe('video-3d');
    expect(getTopicSlug('Unknown Track')).toBe('ai-research');

    const curatedDeck = parseDailyDecksResponse(SAMPLE_CURATED)['2612.04464'];
    const visualBriefing = extractPaperBriefing(
      makeTrendingStub({
        arxivId: '2612.04464',
        mediaUrls: ['https://cdn-uploads.huggingface.co/demo.mp4'],
        deck: curatedDeck,
      }),
    );
    const visualSlides = buildCarouselSlides(visualBriefing);
    // Cover + Bullets + 2 Visuals + Outro = 5 slides, visuals immediately before Outro
    expect(visualSlides.map((s) => s.kind)).toEqual([
      'cover',
      'bullets',
      'visual',
      'visual',
      'outro',
    ]);
    expect(visualSlides[0]).toMatchObject({
      kind: 'cover',
      swipeCta: 'Swipe to see how it works',
    });
    expect(visualSlides[2]).toMatchObject({ kind: 'visual', mediaKind: 'video' });
    expect(visualSlides[3]).toMatchObject({ kind: 'visual', mediaKind: 'image' });
    expect(visualSlides[visualSlides.length - 1].kind).toBe('outro');

    // Text-only paper: Cover -> How It Works -> Outro (3 slides)
    const textOnlyBriefing = extractPaperBriefing(makeTrendingStub({ mediaUrls: [] }));
    const textSlides = buildCarouselSlides(textOnlyBriefing);
    expect(textSlides.map((s) => s.kind)).toEqual(['cover', 'bullets', 'outro']);

    // Dense paper with compare + 4 bullets + 1 visual expands dynamically (Cover + Compare + 2 Bullet slides + Visual + Outro = 6)
    const denseSlides = buildCarouselSlides({
      ...visualBriefing,
      allBullets: [
        { lead: 'Step 1', text: 'First core mechanism in the paper.' },
        { lead: 'Step 2', text: 'Second core mechanism in the paper.' },
        { lead: 'Step 3', text: 'Third mechanism detailing execution.' },
        { lead: 'Step 4', text: 'Fourth mechanism detailing scalability.' },
      ],
      compare: {
        heading: 'Before vs After',
        before: { label: 'Old', text: 'Slow baseline.' },
        after: { label: 'New', text: 'Fast pipeline.' },
      },
      visuals: [visualBriefing.visuals[0]],
    });
    expect(denseSlides.map((s) => s.kind)).toEqual([
      'cover',
      'compare',
      'bullets',
      'bullets',
      'visual',
      'outro',
    ]);
    expect(denseSlides[0]).toMatchObject({ swipeCta: 'Swipe for the breakdown' });
    expect(denseSlides[3]).toMatchObject({ kind: 'bullets', startIndex: 2 });
    expect(JSON.stringify(denseSlides)).not.toContain('cdn-thumbnails.huggingface.co');
  });
});
