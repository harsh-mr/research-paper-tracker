import { describe, expect, it } from 'vitest';
import { generateBibtexKey, paperToBibtex, parseBibtex } from '../bibtex';

describe('bibtex service', () => {
  it('generates clean ASCII BibTeX keys', () => {
    expect(generateBibtexKey(['Ashish Vaswani', 'Noam Shazeer'], 2017, 'Attention Is All You Need')).toBe(
      'vaswani2017attention',
    );
    expect(generateBibtexKey(['Kwon, Woosuk'], 2023, 'The Efficient Memory')).toBe(
      'kwon2023efficient',
    );
  });

  it('serializes and parses nested-brace BibTeX round-trip', () => {
    const bib = paperToBibtex({
      title: 'Attention & Scaling: 100% Fast',
      authors: ['Ashish Vaswani', 'Noam Shazeer'],
      year: 2017,
      venue: 'NeurIPS 2017',
      arxivId: '1706.03762',
      doi: '10.48550/arXiv.1706.03762',
      url: 'https://arxiv.org/abs/1706.03762',
      primaryCategory: 'cs.CL',
      bibtexKey: 'vaswani2017attention',
    });

    expect(bib).toContain('@inproceedings{vaswani2017attention,');
    expect(bib).toContain('eprint    = {1706.03762}');

    const parsed = parseBibtex(bib);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      bibtexKey: 'vaswani2017attention',
      title: 'Attention & Scaling: 100% Fast',
      authors: ['Ashish Vaswani', 'Noam Shazeer'],
      year: 2017,
      venue: 'NeurIPS 2017',
      arxivId: '1706.03762',
      doi: '10.48550/arXiv.1706.03762',
    });
  });

  it('parses quoted and multi-entry BibTeX strings', () => {
    const raw = `
      @article{lecun2015deep,
        title = "Deep {Learning}",
        author = {LeCun, Yann and Bengio, Yoshua and Hinton, Geoffrey},
        journal = {Nature},
        year = 2015,
        doi = {10.1038/nature14539}
      }
      @misc{yao2022react,
        title = {{ReAct}: Synergizing Reasoning and Acting},
        author = {Shunyu Yao and Jeffrey Zhao},
        year = {2022},
        eprint = {2210.03629}
      }
    `;
    const parsed = parseBibtex(raw);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].authors).toEqual(['Yann LeCun', 'Yoshua Bengio', 'Geoffrey Hinton']);
    expect(parsed[0].title).toBe('Deep Learning');
    expect(parsed[1].arxivId).toBe('2210.03629');
  });
});
