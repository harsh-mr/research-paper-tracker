import { describe, expect, it } from 'vitest';
import { parseIdentifier, stripArxivVersion } from '../identifierParser';

describe('identifierParser', () => {
  it('parses bare modern arXiv IDs and strips version suffixes', () => {
    expect(parseIdentifier('1706.03762')).toEqual({ kind: 'arxiv', id: '1706.03762' });
    expect(parseIdentifier('arXiv:2309.06180v2')).toEqual({ kind: 'arxiv', id: '2309.06180' });
    expect(stripArxivVersion('2401.00001v3')).toBe('2401.00001');
  });

  it('parses legacy arXiv IDs and arXiv DOIs', () => {
    expect(parseIdentifier('hep-th/9901001v1')).toEqual({ kind: 'arxiv', id: 'hep-th/9901001' });
    expect(parseIdentifier('10.48550/arXiv.2210.03629')).toEqual({
      kind: 'arxiv',
      id: '2210.03629',
    });
    expect(parseIdentifier('https://doi.org/10.48550/arXiv.1706.03762')).toEqual({
      kind: 'arxiv',
      id: '1706.03762',
    });
  });

  it('parses arXiv and Hugging Face URLs', () => {
    expect(parseIdentifier('https://arxiv.org/abs/2305.18290')).toEqual({
      kind: 'arxiv',
      id: '2305.18290',
    });
    expect(parseIdentifier('https://arxiv.org/pdf/2305.18290v1.pdf')).toEqual({
      kind: 'arxiv',
      id: '2305.18290',
    });
    expect(parseIdentifier('https://huggingface.co/papers/2402.17764')).toEqual({
      kind: 'arxiv',
      id: '2402.17764',
    });
    expect(parseIdentifier('https://www.alphaxiv.org/abs/2305.18290')).toEqual({
      kind: 'arxiv',
      id: '2305.18290',
    });
    expect(parseIdentifier('https://alphaxiv.org/overview/2402.17764')).toEqual({
      kind: 'arxiv',
      id: '2402.17764',
    });
  });

  it('parses DOIs and generic HTTPS URLs', () => {
    expect(parseIdentifier('10.1038/nature14539')).toEqual({
      kind: 'doi',
      doi: '10.1038/nature14539',
    });
    expect(parseIdentifier('doi:10.1145/1327452.1327492')).toEqual({
      kind: 'doi',
      doi: '10.1145/1327452.1327492',
    });
    expect(parseIdentifier('https://doi.org/10.1038/nature14539')).toEqual({
      kind: 'doi',
      doi: '10.1038/nature14539',
    });
    expect(parseIdentifier('https://proceedings.neurips.cc/paper/2017/hash/3f5ee243')).toEqual({
      kind: 'url',
      url: 'https://proceedings.neurips.cc/paper/2017/hash/3f5ee243',
    });
  });

  it('returns unknown for invalid tokens', () => {
    expect(parseIdentifier('not a paper id')).toEqual({
      kind: 'unknown',
      raw: 'not a paper id',
    });
  });
});
