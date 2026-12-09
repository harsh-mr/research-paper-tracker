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

    // Dense v1 paper with compare + 4 bullets + 1 visual keeps all 4 bullets on one portrait slide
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
      'visual',
      'outro',
    ]);
    expect(denseSlides[0]).toMatchObject({ swipeCta: 'Swipe for the breakdown' });
    expect(denseSlides[2]).toMatchObject({ kind: 'bullets', startIndex: 0 });
    expect(JSON.stringify(denseSlides)).not.toContain('cdn-thumbnails.huggingface.co');
  });

  it('validates v2 decks, preserves authored slide order, computes read time, and generates deterministic palettes', async () => {
    const { computeReadTime, getDeckPalette, parseNumericCell } = await import('../deckBuilder');

    const v2Raw = {
      version: 2,
      updatedAt: '2026-12-07T18:00:00Z',
      decks: {
        '2612.12345': {
          arxivId: '2612.12345',
          generatedAt: '2026-12-07T18:00:00Z',
          topic: 'Systems',
          paperTitle: 'TestSys: Fast Sparse Attention',
          kind: 'system',
          gist: 'TestSys overlaps block indexing with attention to lift throughput.',
          builder: {
            code: 'Paper only',
            scope: 'FP8 long-context attention',
            baseline: '4.0× kernel throughput vs BaselineA',
            catch: 'Requires custom sparse CUDA kernels',
          },
          slides: [
            {
              type: 'cover',
              tag: 'Long-Context Systems',
              heading: 'Can 2-layer lookahead hide sparse indexing latency?',
              metric: { value: '4.0×', label: 'Sparse kernel TFLOP/s', baseline: 'vs BaselineA' },
            },
            {
              type: 'compare',
              tag: 'Before & After',
              heading: 'Indexing no longer sits on the decode critical path',
              before: { label: 'BaselineA', text: 'Blocks decode while scoring keys.' },
              after: { label: 'TestSys', text: 'Pre-fetches blocks two layers ahead.' },
              takeaway: 'Hiding latency matters as much as cutting FLOPs.',
            },
            {
              type: 'steps',
              tag: 'How it works',
              heading: 'Three stages inside each transformer block',
              steps: [
                { title: 'Compress keys', text: 'Pool 128-token blocks with learned weights.' },
                { title: 'Score ahead', text: 'Compute top-k indices two layers early.' },
                { title: 'Overlap fetch', text: 'Stream selected KV blocks while earlier layers run.' },
              ],
            },
            {
              type: 'equation',
              tag: 'The equation',
              heading: 'Block score uses compressed keys',
              latex: 's_{i,b} = \\max_{j \\in B_b} q_i^\\top k_j',
              meaning: 'Each query scores a block by its highest-dot-product key.',
              symbols: [
                { symbol: 's_{i,b}', text: 'Relevance score for query i and block b' },
                { symbol: 'B_b', text: 'Token indices belonging to block b' },
              ],
            },
            {
              type: 'results',
              tag: 'Results',
              heading: 'Higher throughput at lower KV footprint',
              columns: [
                { label: 'TFLOP/s', better: 'higher' },
                { label: 'KV / token', better: 'lower' },
              ],
              rows: [
                { method: 'BaselineA', values: ['120', '4.0 KB'] },
                { method: 'TestSys', values: ['480', '1.0 KB'], highlight: true, badge: '4× faster' },
              ],
              footnote: 'Measured on H100 FP8 decode.',
              source: 'Table 2',
            },
            {
              type: 'catch',
              tag: 'The catch',
              heading: 'What adopting TestSys requires',
              limitations: [
                { lead: 'Custom kernels', text: 'Needs fused sparse Top-k CUDA kernels.' },
              ],
              bestUsedWhen: 'Best used when serving contexts above 128k tokens.',
            },
            {
              type: 'outro',
              tag: 'Takeaways',
              heading: 'Why it matters',
              points: [
                'Memory bandwidth bottlenecks long-context decoding before FLOPs do.',
                'Lookahead prefetching decouples sparse routing from execution.',
              ],
            },
          ],
        },
      },
    };

    const parsed = parseDailyDecksResponse(v2Raw);
    expect(Object.keys(parsed)).toEqual(['2612.12345']);
    const deck = parsed['2612.12345'];
    expect(deck.slides.map((s, idx) => getSlidePillLabel(s, idx))).toEqual([
      'Cover',
      'Compare',
      'Steps',
      'Equation',
      'Results',
      'Catch',
      'Outro',
    ]);

    const briefing = extractPaperBriefing(
      makeTrendingStub({ arxivId: '2612.12345', topic: 'Systems', deck }),
    );
    expect(briefing.isV2).toBe(true);
    expect(briefing.results?.rows).toHaveLength(2);
    expect(briefing.bestUsedWhen).toContain('128k');
    const slides = buildCarouselSlides(briefing);
    expect(slides.map((s) => s.kind)).toEqual([
      'cover',
      'compare',
      'steps',
      'equation',
      'results',
      'catch',
      'outro',
    ]);

    expect(computeReadTime(8)).toBe('2 min');
    expect(computeReadTime(10)).toBe('3 min');
    expect(computeReadTime(14)).toBe('4 min');

    expect(getDeckPalette('Systems', '2612.12345')).toEqual(
      getDeckPalette('Systems', '2612.12345'),
    );
    expect(parseNumericCell('88.55%')).toBe(88.55);
    expect(parseNumericCell('2.5k')).toBe(2500);
    expect(parseNumericCell('N/A')).toBeNull();
  });

  it('produces theme-aware deck style vars and clean outro display URLs', async () => {
    const { formatCleanDisplayUrl, getDeckPalette, getDeckStyleVars } = await import(
      '../deckBuilder'
    );
    const palette = getDeckPalette('Agents', '2612.10354');
    const vars = getDeckStyleVars(palette);

    expect(vars['--deck-accent-light']).toBe(palette.mark);
    expect(vars['--deck-accent-dark']).toBe(palette.glow);
    expect(vars['--deck-deep']).toBe(palette.deep);

    expect(formatCleanDisplayUrl('https://arxiv.org/abs/2612.10354')).toBe(
      'arxiv.org/abs/2612.10354',
    );
    expect(formatCleanDisplayUrl('https://www.github.com/NVlabs/nanolize/')).toBe(
      'github.com/NVlabs/nanolize',
    );
  });

  it('derives concise chapter labels via getCarouselSlideLabel across slide kinds and tag length boundaries', async () => {
    const { getCarouselSlideLabel } = await import('../deckBuilder');

    expect(
      getCarouselSlideLabel({
        kind: 'cover',
        tag: 'LLMs · Reasoning',
        heading: 'Cover',
        swipeCta: 'Start deck',
      }),
    ).toBe('Overview');

    expect(
      getCarouselSlideLabel({
        kind: 'visual',
        tag: 'Figure 2',
        heading: 'Architecture',
        mediaUrl: 'https://example.com/fig2.png',
        mediaKind: 'image',
        caption: 'Caption',
      }),
    ).toBe('Figure 2');

    expect(
      getCarouselSlideLabel({
        kind: 'visual',
        tag: 'Very Long Visual Section Title',
        heading: 'Demo',
        mediaUrl: 'https://example.com/demo.mp4',
        mediaKind: 'video',
        caption: 'Caption',
      }),
    ).toBe('Demo');

    expect(
      getCarouselSlideLabel({
        kind: 'visual',
        tag: 'Very Long Visual Section Title',
        heading: 'Chart',
        mediaUrl: 'https://example.com/chart.png',
        mediaKind: 'image',
        caption: 'Caption',
      }),
    ).toBe('Figure');

    expect(
      getCarouselSlideLabel({
        kind: 'compare',
        tag: '   ',
        heading: 'Old vs New',
        before: { label: 'Before', text: 'A' },
        after: { label: 'After', text: 'B' },
      }),
    ).toBe('Before & After');

    expect(
      getCarouselSlideLabel({
        kind: 'steps',
        tag: 'An Overly Verbose Method Tag Heading',
        heading: 'Pipeline',
        steps: [{ title: 'One', text: 'Do one' }],
      }),
    ).toBe('How it works');

    expect(
      getCarouselSlideLabel({
        kind: 'results',
        tag: 'Benchmark Results Table Extended',
        heading: 'Scores',
        columns: [{ label: 'Acc' }],
        rows: [{ method: 'Ours', values: ['90%'] }],
      }),
    ).toBe('Results');

    expect(
      getCarouselSlideLabel({
        kind: 'equation',
        tag: 'Objective Formulation Extended',
        heading: 'Loss',
        latex: 'x = y',
        meaning: 'Equal',
        symbols: [{ symbol: 'x', text: 'val' }],
      }),
    ).toBe('Core Equation');

    expect(
      getCarouselSlideLabel({
        kind: 'bullets',
        tag: 'Summary Points Extended Label',
        heading: 'Points',
        bullets: [{ lead: 'A', text: 'B' }],
        startIndex: 0,
      }),
    ).toBe('Key Points');

    expect(
      getCarouselSlideLabel({
        kind: 'catch',
        tag: 'Caveats And Limitations Extended',
        heading: 'Caveats',
        catchText: 'Cost',
        limitations: [{ lead: 'Cost', text: 'High' }],
        code: 'Paper only',
        scope: 'Research',
      }),
    ).toBe('Limitations');

    expect(
      getCarouselSlideLabel({
        kind: 'outro',
        tag: 'Closing Takeaways Extended Label',
        heading: 'Wrap',
        points: ['A', 'B'],
        catchText: 'Cost',
        limitations: [],
        code: 'Paper only',
        scope: 'Research',
        whyItMatters: 'Matters',
      }),
    ).toBe('Takeaways');
  });

  it('preserves fuller v2 cover gists up to 300 chars and uses Start deck CTA', () => {
    const longGist =
      'StepJEPA makes one logical step the unit of latent reasoning inside a single causal transformer trained with a Joint-Embedding Predictive Architecture transition loss, adding steps adaptively, halting when finished, and decoding any intermediate step back to text.';
    const deck = parseDailyDecksResponse({
      version: 2,
      updatedAt: '2026-12-07T06:00:00Z',
      decks: {
        '2612.54321': {
          arxivId: '2612.54321',
          generatedAt: '2026-12-07T06:00:00Z',
          topic: 'LLMs',
          gist: longGist,
          slides: [
            {
              type: 'cover',
              tag: 'LLMs',
              heading: 'Can models think without printing tokens?',
              metric: { value: '80.5%', label: '8-step arithmetic accuracy' },
            },
            {
              type: 'compare',
              tag: 'Before & After',
              heading: 'Fixed slots vs adaptive steps',
              before: { label: 'Before', text: 'Fixed slots' },
              after: { label: 'After', text: 'Adaptive halting' },
            },
            {
              type: 'outro',
              tag: 'Takeaways',
              heading: 'Why it matters',
              points: ['Adapts depth per problem.', 'Inspectable latent steps.'],
            },
          ],
        },
      },
    })['2612.54321'];

    const briefing = extractPaperBriefing(
      makeTrendingStub({ arxivId: '2612.54321', topic: 'LLMs', deck }),
    );
    const slides = buildCarouselSlides(briefing);
    expect(slides[0].kind).toBe('cover');
    if (slides[0].kind === 'cover') {
      expect(slides[0].swipeCta).toBe('Start deck');
      expect(slides[0].overview).toBe(longGist);
    }
  });
});
