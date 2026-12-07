import { describe, expect, it } from 'vitest';
import { buildOrderedMediaSlides, normalizeDailyPapersResponse } from '../trendingApi';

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
});
