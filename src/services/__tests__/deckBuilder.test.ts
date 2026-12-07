import { describe, expect, it } from 'vitest';
import type { TrendingPaper } from '../../types/paper';
import {
  buildFallbackDeck,
  extractPaperBriefing,
  getSlidePillLabel,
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

    expect(briefing.hookHeadline).toContain('full company workday');
    expect(briefing.metric?.value).toBe('69.6%');
    expect(briefing.glanceBullets).toHaveLength(2);
    expect(briefing.visuals[0].mediaKind).toBe('video');
    expect(briefing.visuals[1].mediaKind).toBe('image');
    expect(briefing.builder.code).toBe('Open on GitHub (1.2k★)');
    expect(briefing.builder.catch).toBe('Scripted colleagues');
    expect(JSON.stringify(briefing)).not.toContain('cdn-thumbnails.huggingface.co');
  });
});
