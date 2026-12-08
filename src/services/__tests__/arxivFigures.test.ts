import { describe, expect, it } from 'vitest';
import { extractArxivFiguresFromHtml, isValidArxivId } from '../../../shared/arxivFigures';
import { fetchedDraftToTrendingPaper } from '../paperApis';

describe('arxivFigures', () => {
  it('validates modern and legacy arXiv IDs', () => {
    expect(isValidArxivId('2305.18290')).toBe(true);
    expect(isValidArxivId('2305.18290v3')).toBe(true);
    expect(isValidArxivId('hep-th/9901001')).toBe(true);
    expect(isValidArxivId('https://evil.example/foo')).toBe(false);
    expect(isValidArxivId('../etc/passwd')).toBe(false);
  });

  it('extracts clean paper figures while skipping logos and resolving relative URLs', () => {
    const html = `
      <header><img src="https://static.arxiv.org/static/logos/arxiv-logo.svg" /></header>
      <figure><img src="2305.18290v3/logos/lab-logo.png" /></figure>
      <figure>
        <img src="2305.18290v3/figures/diagrams/teaser.png" />
        <figcaption>Figure 1: Direct Preference Optimization replaces reward modeling.</figcaption>
      </figure>
      <figure>
        <img src="2305.18290v3/figures/results/survey.png" />
        <figcaption>Figure 2: Win rate across temperatures.</figcaption>
      </figure>
    `;
    const figs = extractArxivFiguresFromHtml(html, 'https://arxiv.org/html/2305.18290v3', 2);
    expect(figs).toEqual([
      {
        url: 'https://arxiv.org/html/2305.18290v3/figures/diagrams/teaser.png',
        caption: 'Figure 1: Direct Preference Optimization replaces reward modeling.',
      },
      {
        url: 'https://arxiv.org/html/2305.18290v3/figures/results/survey.png',
        caption: 'Figure 2: Win rate across temperatures.',
      },
    ]);
  });

  it('converts a fetched draft into a TrendingPaper card with media and topic', () => {
    const card = fetchedDraftToTrendingPaper({
      title: 'Direct Preference Optimization: Your Language Model is Secretly a Reward Model',
      authors: ['Rafael Rafailov', 'Archit Sharma'],
      abstract:
        'We introduce Direct Preference Optimization (DPO), a stable alignment method for large language models that matches RLHF without a separate reward model. Code at https://github.com/eric-mitchell/direct-preference-optimization.',
      publishedDate: '2023-05-29',
      year: 2023,
      venue: 'arXiv (cs.LG)',
      primaryCategory: 'cs.LG',
      categories: ['cs.LG', 'cs.AI'],
      arxivId: '2305.18290',
      url: 'https://arxiv.org/abs/2305.18290',
      pdfUrl: 'https://arxiv.org/pdf/2305.18290',
      mediaUrls: ['https://arxiv.org/html/2305.18290v3/figures/diagrams/teaser.png'],
      sourceLabel: 'arXiv API',
    });

    expect(card.arxivId).toBe('2305.18290');
    expect(card.mediaUrls).toEqual([
      'https://arxiv.org/html/2305.18290v3/figures/diagrams/teaser.png',
    ]);
    expect(card.githubRepo).toBe('https://github.com/eric-mitchell/direct-preference-optimization');
    expect(card.bullets.length).toBeGreaterThan(0);
  });
});
