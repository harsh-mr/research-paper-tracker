import { describe, expect, it } from 'vitest';
import { discoverSuggestedLinks } from '../citationLinker';
import { STARTER_LINKS, STARTER_PAPERS } from '../../data/seedData';
import type { CitationLink, Paper } from '../../types/paper';

function makePaper(overrides: Partial<Paper> & { id: string; title: string }): Paper {
  return {
    authors: ['Alice Example', 'Bob Researcher'],
    abstract: 'Abstract body.',
    publishedDate: '2025-01-01',
    year: 2025,
    venue: 'arXiv',
    categories: ['cs.LG'],
    url: 'https://arxiv.org/abs/2501.00001',
    status: 'to_read',
    priority: 'medium',
    rating: 0,
    tags: [],
    collectionIds: [],
    summary: '',
    takeaways: [],
    notes: '',
    bibtexKey: `example${overrides.year ?? 2025}`,
    addedAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('discoverSuggestedLinks', () => {
  it('detects direct cites links from arXiv ID, DOI, or BibTeX key mentions', () => {
    const base = makePaper({
      id: 'p-base',
      title: 'Attention Baseline',
      arxivId: '1706.03762',
      doi: '10.48550/arXiv.1706.03762',
      bibtexKey: 'vaswani2017attention',
      year: 2017,
      authors: ['Ashish Vaswani'],
    });

    const followerByNotes = makePaper({
      id: 'p-follow-1',
      title: 'Sparse Attention Notes',
      notes: 'Directly builds upon vaswani2017attention for decoder routing.',
      bibtexKey: 'smith2025sparse',
      year: 2025,
      authors: ['Jane Smith'],
    });

    const followerByDoi = makePaper({
      id: 'p-follow-2',
      title: 'Flash Extension',
      referenceDois: ['10.48550/ARXIV.1706.03762'],
      bibtexKey: 'dao2024flash',
      year: 2024,
      authors: ['Tri Dao'],
    });

    const followerByArxiv = makePaper({
      id: 'p-follow-3',
      title: 'Long Context Study',
      summary: 'Evaluates modifications over 1706.03762v5 embeddings.',
      bibtexKey: 'chen2025long',
      year: 2025,
      authors: ['Lin Chen'],
    });

    const results = discoverSuggestedLinks(
      [base, followerByNotes, followerByDoi, followerByArxiv],
      [],
    );

    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fromPaperId: 'p-follow-1',
          toPaperId: 'p-base',
          relation: 'cites',
        }),
        expect.objectContaining({
          fromPaperId: 'p-follow-2',
          toPaperId: 'p-base',
          relation: 'cites',
        }),
        expect.objectContaining({
          fromPaperId: 'p-follow-3',
          toPaperId: 'p-base',
          relation: 'cites',
        }),
      ]),
    );
  });

  it('detects shared authors as extends across years and ignores single-token names', () => {
    const older = makePaper({
      id: 'p-2023',
      title: 'System V1',
      year: 2023,
      authors: ['Woosuk Kwon', 'Admin'],
    });
    const newer = makePaper({
      id: 'p-2025',
      title: 'System V2',
      year: 2025,
      authors: ['  woosuk   kwon  ', 'Admin'],
    });

    const results = discoverSuggestedLinks([older, newer], []);
    expect(results).toEqual([
      {
        fromPaperId: 'p-2025',
        toPaperId: 'p-2023',
        relation: 'extends',
        note: 'Shared author: Woosuk Kwon',
      },
    ]);
  });

  it('requires at least two specific non-generic tags for related topic links', () => {
    const a = makePaper({
      id: 'p-a',
      title: 'Paper A',
      year: 2024,
      authors: ['Author One'],
      tags: ['ai', 'llm', 'kv-cache', 'speculative-decoding'],
    });
    const b = makePaper({
      id: 'p-b',
      title: 'Paper B',
      year: 2022,
      authors: ['Author Two'],
      tags: ['ai', 'llm', 'ml', 'kv-cache'],
    });
    const c = makePaper({
      id: 'p-c',
      title: 'Paper C',
      year: 2023,
      authors: ['Author Three'],
      tags: ['kv-cache', 'speculative-decoding'],
    });

    const results = discoverSuggestedLinks([a, b, c], []);
    expect(results).toHaveLength(1);
    expect(results[0]).toEqual({
      fromPaperId: 'p-a',
      toPaperId: 'p-c',
      relation: 'related',
      note: 'Shared topics: kv-cache, speculative-decoding',
    });
  });

  it('suppresses pairs already linked in either direction', () => {
    const older = makePaper({
      id: 'p-1',
      title: 'Older',
      year: 2022,
      authors: ['Ion Stoica'],
    });
    const newer = makePaper({
      id: 'p-2',
      title: 'Newer',
      year: 2025,
      authors: ['Ion Stoica'],
    });
    const existing: CitationLink[] = [
      {
        id: 'link-existing',
        fromPaperId: 'p-1',
        toPaperId: 'p-2',
        relation: 'related',
        createdAt: '2026-01-01T00:00:00Z',
      },
    ];

    expect(discoverSuggestedLinks([older, newer], existing)).toEqual([]);
  });

  it('discovers PagedAttention -> Raft on starter papers and is idempotent on repeat', () => {
    const firstPass = discoverSuggestedLinks(STARTER_PAPERS, STARTER_LINKS);
    expect(firstPass).toHaveLength(1);
    expect(firstPass[0]).toMatchObject({
      fromPaperId: 'paper-kwon-2023-pagedattention',
      toPaperId: 'paper-ongaro-2014-raft',
      relation: 'related',
    });

    const updatedLinks: CitationLink[] = [
      ...STARTER_LINKS,
      {
        id: 'link-auto-1',
        fromPaperId: firstPass[0].fromPaperId,
        toPaperId: firstPass[0].toPaperId,
        relation: firstPass[0].relation,
        note: firstPass[0].note,
        createdAt: '2026-12-07T00:00:00Z',
      },
    ];
    expect(discoverSuggestedLinks(STARTER_PAPERS, updatedLinks)).toEqual([]);
  });
});
