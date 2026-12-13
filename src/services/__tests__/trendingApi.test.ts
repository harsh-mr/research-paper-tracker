import { describe, expect, it } from 'vitest';
import type { PaperDeck } from '../../types/paper';
import {
  buildFallbackTrendingFromDecks,
  buildOrderedMediaSlides,
  mergeCuratedDecks,
  normalizeArxivId,
  normalizeDailyPapersResponse,
} from '../trendingApi';

const SAMPLE_RESPONSE = [
  {
    title: 'InterPlay: Bridging Physical Simulation and Flexible Video Generation',
    publishedAt: '2026-12-03T19:00:00.000Z',
    numComments: 2,
    thumbnail: 'https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/2612.05419.png',
    mediaUrls: [
      'https://cdn-uploads.huggingface.co/production/uploads/1/demo.mp4',
      'https://cdn-uploads.huggingface.co/production/uploads/1/fig.png',
      'https://example.com/ignored.exe',
    ],
    organization: {
      name: 'GenIntelLab',
      avatar: 'https://cdn-avatars.huggingface.co/v1/avatar.jpeg',
    },
    paper: {
      id: '2612.05419',
      summary: 'We introduce InterPlay for simulation-grounded video generation. Achieves 2x realism.',
      ai_summary: 'InterPlay coordinates a physics simulator with a frozen video model for accurate I2V.',
      ai_keywords: ['video model', 'physics simulator'],
      authors: [{ name: 'Leon Begiristain' }, { name: 'Adam Kortylewski' }],
      upvotes: 19,
      githubRepo: 'https://github.com/example/interplay',
      githubStars: 420,
    },
  },
  // Duplicate id should be ignored
  {
    title: 'Duplicate entry',
    paper: { id: '2612.05419', summary: 'dup', authors: [] },
  },
];

describe('trendingApi', () => {
  it('normalizes HF daily papers JSON, filters valid media, and deduplicates IDs', () => {
    const items = normalizeDailyPapersResponse(SAMPLE_RESPONSE);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      arxivId: '2612.05419',
      title: 'InterPlay: Bridging Physical Simulation and Flexible Video Generation',
      topic: 'Video & 3D',
      upvotes: 19,
      orgName: 'GenIntelLab',
      githubRepo: 'https://github.com/example/interplay',
      githubStars: 420,
      authors: ['Leon Begiristain', 'Adam Kortylewski'],
    });
    expect(items[0].mediaUrls).toEqual([
      'https://cdn-uploads.huggingface.co/production/uploads/1/demo.mp4',
      'https://cdn-uploads.huggingface.co/production/uploads/1/fig.png',
    ]);
    expect(items[0].bullets).toHaveLength(3);
  });

  it('orders demo videos first and appends unique thumbnail slide', () => {
    const items = normalizeDailyPapersResponse(SAMPLE_RESPONSE);
    const slides = buildOrderedMediaSlides(items[0]);
    expect(slides.map((s) => s.kind)).toEqual(['video', 'image', 'image']);
    expect(slides[0].url).toContain('demo.mp4');
    expect(slides[2].url).toContain('2612.05419.png');
  });

  it('builds fallback TrendingPaper entries from curated decks with repo, media, and pdfUrl', () => {
    const sampleDeck: PaperDeck = {
      arxivId: '2612.04464',
      generatedAt: '2026-12-07T14:55:00Z',
      topic: 'Agents',
      gist: 'ORGWorld tests AI agents across 56 simulated nine-hour workdays.',
      builder: {
        code: 'Open on GitHub (SecondAct-AI/ORGWorld)',
        scope: '56 simulated workdays',
        baseline: '69.6% pass rate',
        catch: 'Synthetic sandbox',
      },
      slides: [
        {
          type: 'cover',
          tag: 'Workplace Agents',
          heading: 'Can an AI agent finish a full company workday?',
        },
        {
          type: 'bullets',
          tag: 'How it works',
          heading: 'Three mechanics',
          bullets: [
            { lead: 'Discover duties', text: 'Infer tasks from handbooks.' },
            { lead: 'Coordinate', text: 'Balance handoffs with coworkers.' },
          ],
        },
        {
          type: 'visual',
          tag: 'Architecture',
          heading: 'ORGWorld Figure',
          mediaUrl: 'https://example.com/fig1.png',
          mediaKind: 'image',
          caption: 'Simulation loop',
        },
      ],
    };

    const fallback = buildFallbackTrendingFromDecks({ '2612.04464': sampleDeck });
    expect(fallback).toHaveLength(1);
    expect(fallback[0]).toMatchObject({
      arxivId: '2612.04464',
      title: 'Can an AI agent finish a full company workday?',
      topic: 'Agents',
      githubRepo: 'https://github.com/SecondAct-AI/ORGWorld',
      pdfUrl: 'https://arxiv.org/pdf/2612.04464',
      mediaUrls: ['https://example.com/fig1.png'],
      deck: sampleDeck,
    });
    expect(fallback[0].bullets).toHaveLength(2);
  });

  it('keeps recent authored visual decks visible when live trending papers rotate with zero overlap', () => {
    const live = normalizeDailyPapersResponse(SAMPLE_RESPONSE);
    const recentDeck: PaperDeck = {
      arxivId: '2612.04464',
      generatedAt: '2026-12-07T18:30:00Z',
      topic: 'Agents',
      gist: 'ORGWorld benchmarks 18 frontier AI agents.',
      builder: {
        code: 'Open on GitHub (SecondAct-AI/ORGWorld)',
        scope: '56 workdays',
        baseline: '69.6% Pass@1',
        catch: 'Fixed-script coworkers',
      },
      slides: [
        { type: 'cover', tag: 'Agents', heading: 'Can an AI agent finish a full company workday?' },
      ],
    };

    const merged = mergeCuratedDecks(live, { '2612.04464': recentDeck });
    expect(merged.map((m) => m.arxivId)).toEqual(['2612.04464', '2612.05419']);
    expect(merged[0].deck?.arxivId).toBe('2612.04464');
  });

  it('appends loaded archive decks after 6+ matched trending papers and promotes pinned links first', () => {
    const deckFor = (arxivId: string, generatedAt = '2026-12-07T18:30:00Z'): PaperDeck => ({
      arxivId,
      generatedAt,
      topic: 'Agents',
      gist: `Gist for ${arxivId}.`,
      slides: [{ type: 'cover', tag: 'Agents', heading: `Heading ${arxivId}` }],
    });
    const live = normalizeDailyPapersResponse(
      Array.from({ length: 6 }, (_, i) => ({
        ...SAMPLE_RESPONSE[0],
        paper: { ...SAMPLE_RESPONSE[0].paper, id: `2612.1000${i}` },
      })),
    );
    const decks: Record<string, PaperDeck> = {};
    for (const item of live) decks[item.arxivId] = deckFor(item.arxivId, '2026-12-08T18:30:00Z');
    decks['2611.31397'] = deckFor('2611.31397', '2026-12-05T10:00:00Z');

    // Loaded older curated decks stay browsable after live trending papers instead of being dropped.
    const unpinned = mergeCuratedDecks(live, decks);
    expect(unpinned).toHaveLength(7);
    expect(unpinned[6].arxivId).toBe('2611.31397');
    expect(unpinned[6].deck?.arxivId).toBe('2611.31397');

    // When the reader arrived on a linked older paper, promote it to index 0 (in any id spelling).
    const pinned = mergeCuratedDecks(live, decks, ['arXiv:2611.31397v2']);
    expect(pinned[0].arxivId).toBe('2611.31397');
    expect(pinned[0].deck?.arxivId).toBe('2611.31397');
    expect(pinned).toHaveLength(7);
  });

  it('normalizes arXiv ids the same way the server does', () => {
    expect(normalizeArxivId(' arXiv:2612.04464v3 ')).toBe('2612.04464');
    expect(normalizeArxivId('2612.04464')).toBe('2612.04464');
  });

  it('preserves deck authors and orgName on rotated fallback decks and fills missing authors during merge', () => {
    const roboDeck: PaperDeck = {
      arxivId: '2612.00957',
      generatedAt: '2026-12-08T20:50:00Z',
      topic: 'Robotics',
      paperTitle: 'RoboSimReady: Can Coding Agents Construct Simulation from Real Observation for Robot Interaction?',
      authors: ['Bingxuan Li', 'Siqi Song', 'Rui Yang'],
      orgName: 'RoboSimLab',
      gist: 'RoboSimReady benchmarks coding agents on MuJoCo and Isaac Sim assets.',
      slides: [{ type: 'cover', tag: 'Real2Sim Benchmark', heading: 'RoboSimReady' }],
    };

    const fallback = buildFallbackTrendingFromDecks({ '2612.00957': roboDeck });
    expect(fallback).toHaveLength(1);
    expect(fallback[0].authors).toEqual(['Bingxuan Li', 'Siqi Song', 'Rui Yang']);
    expect(fallback[0].orgName).toBe('RoboSimLab');

    const liveWithEmptyAuthors = normalizeDailyPapersResponse([
      {
        title: roboDeck.paperTitle,
        paper: { id: '2612.00957', summary: 'Summary', authors: [] },
      },
    ]);
    const merged = mergeCuratedDecks(liveWithEmptyAuthors, { '2612.00957': roboDeck });
    expect(merged[0].authors).toEqual(['Bingxuan Li', 'Siqi Song', 'Rui Yang']);
    expect(merged[0].orgName).toBe('RoboSimLab');
  });
});
