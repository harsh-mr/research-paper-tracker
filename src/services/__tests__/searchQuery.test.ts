import { describe, expect, it } from 'vitest';
import {
  canonicalizePaperId,
  matchesParsedSearchQuery,
  parseSearchQuery,
  type SearchInputKind,
} from '../searchQuery';

describe('canonicalizePaperId', () => {
  it('normalizes bare and prefixed arXiv IDs and strips version suffixes', () => {
    expect(canonicalizePaperId('2612.17181')).toBe('2612.17181');
    expect(canonicalizePaperId(' 2612.17181V2 ')).toBe('2612.17181');
    expect(canonicalizePaperId('arXiv:2612.17181v3')).toBe('2612.17181');
    expect(canonicalizePaperId('ARXIV:HEP-TH/9901001v1')).toBe('hep-th/9901001');
  });

  it('lowercases non-arXiv post IDs without stripping trailing v<N>', () => {
    expect(canonicalizePaperId('HN:123456')).toBe('hn:123456');
    expect(canonicalizePaperId('blog-openai:gpt5-v2')).toBe('blog-openai:gpt5-v2');
    expect(canonicalizePaperId('doi:10.1038/Nature14539')).toBe('doi:10.1038/nature14539');
    expect(canonicalizePaperId('   ')).toBe('');
  });
});

describe('parseSearchQuery', () => {
  it.each<{
    label: string;
    input: string;
    inputKind: SearchInputKind;
    canonicalPaperId?: string;
    arxivId?: string;
  }>([
    { label: 'empty string', input: '', inputKind: 'empty' },
    { label: 'whitespace only', input: '   \t ', inputKind: 'empty' },
    {
      label: 'bare modern arXiv ID',
      input: '2612.17181',
      inputKind: 'arxiv_id',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'bare arXiv ID with v2 suffix',
      input: '2612.17181v2',
      inputKind: 'arxiv_id',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'legacy arXiv ID with v1 suffix',
      input: 'hep-th/9901001v1',
      inputKind: 'arxiv_id',
      canonicalPaperId: 'hep-th/9901001',
      arxivId: 'hep-th/9901001',
    },
    {
      label: 'arXiv: prefixed ID',
      input: 'arXiv:2612.17181',
      inputKind: 'arxiv_id',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'uppercase ARXIV: prefixed ID with v2',
      input: 'ARXIV:2612.17181v2',
      inputKind: 'arxiv_id',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'arxiv.org /abs/ URL',
      input: 'https://arxiv.org/abs/2612.17181',
      inputKind: 'arxiv_url',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'arxiv.org /pdf/ URL with .pdf extension',
      input: 'https://arxiv.org/pdf/2612.17181.pdf',
      inputKind: 'arxiv_url',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'arxiv.org /html/ URL with version and trailing slash',
      input: 'https://arxiv.org/html/2612.17181v1/',
      inputKind: 'arxiv_url',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'export.arxiv.org URL with query & hash',
      input: 'https://export.arxiv.org/abs/2612.17181?utm_source=feed#abstract',
      inputKind: 'arxiv_url',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'alphaxiv.org URL',
      input: 'https://alphaxiv.org/abs/2612.17181v2',
      inputKind: 'arxiv_url',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'protocol-less arxiv.org /abs/ URL',
      input: 'arxiv.org/abs/2612.17181',
      inputKind: 'arxiv_url',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'Hugging Face paper URL',
      input: 'https://huggingface.co/papers/2612.17181',
      inputKind: 'hf_url',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'protocol-less Hugging Face paper URL with version and hash',
      input: 'huggingface.co/papers/2612.17181v2#community',
      inputKind: 'hf_url',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'Quanta Feed ?paper= URL with &slide=3',
      input: 'https://quantafeed.com/?paper=2612.17181&slide=3',
      inputKind: 'quanta_url',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'Quanta Feed /p/ URL with ?slide=2',
      input: 'https://papers.quantafeed.com/p/2612.17181?slide=2',
      inputKind: 'quanta_url',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'protocol-less Quanta Feed ?paper=hn:123456 URL',
      input: 'quantafeed.com/?paper=hn:123456',
      inputKind: 'quanta_url',
      canonicalPaperId: 'hn:123456',
      arxivId: undefined,
    },
    {
      label: 'Quanta Feed blog post share URL',
      input: 'https://quantafeed.com/?paper=blog-cloudflare:blog-cloudflare-com-open-sourcing-infire&slide=4',
      inputKind: 'quanta_url',
      canonicalPaperId: 'blog-cloudflare:blog-cloudflare-com-open-sourcing-infire',
      arxivId: undefined,
    },
    {
      label: 'bare arXiv DOI',
      input: '10.48550/arXiv.2612.17181',
      inputKind: 'doi',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'doi.org arXiv DOI URL',
      input: 'https://doi.org/10.48550/arXiv.2612.17181',
      inputKind: 'doi',
      canonicalPaperId: '2612.17181',
      arxivId: '2612.17181',
    },
    {
      label: 'non-arXiv DOI leaves canonicalPaperId unset',
      input: '10.1038/nature14539',
      inputKind: 'doi',
      canonicalPaperId: undefined,
      arxivId: undefined,
    },
    {
      label: 'non-arXiv doi.org URL leaves canonicalPaperId unset',
      input: 'https://doi.org/10.1038/nature14539',
      inputKind: 'doi',
      canonicalPaperId: undefined,
      arxivId: undefined,
    },
    {
      label: 'non-paper Hugging Face model URL',
      input: 'https://huggingface.co/meta-llama/Llama-3.1-8B',
      inputKind: 'url',
      canonicalPaperId: undefined,
      arxivId: undefined,
    },
    {
      label: 'non-paper Quanta topic URL',
      input: 'https://quantafeed.com/topics/agents',
      inputKind: 'url',
      canonicalPaperId: undefined,
      arxivId: undefined,
    },
    {
      label: 'generic external URL',
      input: 'https://blog.cloudflare.com/open-sourcing-infire/',
      inputKind: 'url',
      canonicalPaperId: undefined,
      arxivId: undefined,
    },
    {
      label: 'partial text phrase',
      input: '3D Coding',
      inputKind: 'text',
      canonicalPaperId: undefined,
      arxivId: undefined,
    },
    {
      label: 'author name',
      input: 'Junwei He',
      inputKind: 'text',
      canonicalPaperId: undefined,
      arxivId: undefined,
    },
    {
      label: 'topic label',
      input: 'Video & 3D',
      inputKind: 'text',
      canonicalPaperId: undefined,
      arxivId: undefined,
    },
  ])('$label', ({ input, inputKind, canonicalPaperId, arxivId }) => {
    const parsed = parseSearchQuery(input);
    expect(parsed.inputKind).toBe(inputKind);
    expect(parsed.canonicalPaperId).toBe(canonicalPaperId);
    expect(parsed.arxivId).toBe(arxivId);
  });
});

describe('matchesParsedSearchQuery', () => {
  const candidates = [
    {
      arxivId: '2612.17181',
      doi: '10.48550/arXiv.2612.17181',
      fields: [
        '3D Coding: Foundations, Representations, Methods, Benchmarks, and Applications',
        'Video & 3D',
        'Junwei He',
        'Halley-Lab',
        'Related to 2612.99999 in discussion',
      ],
    },
    {
      arxivId: 'hn:123456',
      fields: [
        'Open-sourcing Infire in Rust',
        'Systems',
        'Sven Sauleau',
        'Cloudflare',
        'https://blog.cloudflare.com/open-sourcing-infire',
      ],
    },
    {
      arxivId: '2612.1718',
      fields: ['Older 4-digit arXiv paper', 'LLMs', 'Alice Researcher'],
    },
  ];

  const matchIds = (query: string) => {
    const parsed = parseSearchQuery(query);
    return candidates.filter((c) => matchesParsedSearchQuery(c, parsed)).map((c) => c.arxivId);
  };

  it('matches exact arXiv paper across bare ID, prefix, version, URLs, HF, Quanta & arXiv DOI', () => {
    const variants = [
      '2612.17181',
      '2612.17181v2',
      'arXiv:2612.17181',
      'ARXIV:2612.17181v2',
      'https://arxiv.org/abs/2612.17181',
      'https://arxiv.org/pdf/2612.17181.pdf',
      'https://arxiv.org/html/2612.17181v1',
      'arxiv.org/abs/2612.17181',
      'https://huggingface.co/papers/2612.17181',
      'huggingface.co/papers/2612.17181v2#community',
      'https://quantafeed.com/?paper=2612.17181&slide=3',
      'https://papers.quantafeed.com/p/2612.17181?slide=2',
      '10.48550/arXiv.2612.17181',
      'https://doi.org/10.48550/arXiv.2612.17181',
    ];
    for (const q of variants) {
      expect(matchIds(q), `variant failed: ${q}`).toEqual(['2612.17181']);
    }
  });

  it('matches Quanta post links for non-arXiv items like HN stories', () => {
    expect(matchIds('quantafeed.com/?paper=hn:123456')).toEqual(['hn:123456']);
  });

  it('returns 0 items for unknown arXiv IDs without substring leakage', () => {
    expect(matchIds('2612.99999')).toEqual([]);
    expect(matchIds('https://arxiv.org/abs/2612.99999')).toEqual([]);
    expect(matchIds('https://quantafeed.com/?paper=2612.99999&slide=3')).toEqual([]);
    // 2612.1718 must match ONLY exact '2612.1718', never '2612.17181'
    expect(matchIds('2612.1718')).toEqual(['2612.1718']);
  });

  it('matches partial text, author names, topics, and empty query cleanly', () => {
    expect(matchIds('')).toEqual(['2612.17181', 'hn:123456', '2612.1718']);
    expect(matchIds('3D Coding')).toEqual(['2612.17181']);
    expect(matchIds('junwei he')).toEqual(['2612.17181']);
    expect(matchIds('Systems')).toEqual(['hn:123456']);
    expect(matchIds('https://blog.cloudflare.com/open-sourcing-infire/')).toEqual(['hn:123456']);
  });
});
