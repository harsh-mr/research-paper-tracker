import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Paper, RadarWatch, TrendingPaper } from '../../types/paper';
import { createDefaultTasteProfile, DEFAULT_WATCHES } from '../../data/seedData';
import { isValidArxivId } from '../../../shared/arxivFigures';
import { deckCodeUrl } from '../trendingApi';
import { fetchCommunityCounts } from '../votesApi';
import { extractPaperBriefing, trimToSentence, type PaperBriefing } from '../deckBuilder';
import { rankForYouFeed } from '../feedRanker';
import { stripLeadingConnective } from '../paperSummary';
import { loadWorkspace } from '../storage';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('deckCodeUrl', () => {
  it('links GitHub repos, project pages and Hugging Face by their real host', () => {
    expect(deckCodeUrl('Open on GitHub (kyutai-labs/mirage)')).toBe(
      'https://github.com/kyutai-labs/mirage',
    );
    expect(deckCodeUrl('Project page (vlar-group.github.io/VibeShaping.html)')).toBe(
      'https://vlar-group.github.io/VibeShaping.html',
    );
    expect(deckCodeUrl('Open on GitHub (baojudezeze.github.io/DaRo)')).toBe(
      'https://baojudezeze.github.io/DaRo',
    );
    expect(deckCodeUrl('Link in paper (aka.ms/research-ai-agent)')).toBe(
      'https://aka.ms/research-ai-agent',
    );
    expect(deckCodeUrl('Open on Hugging Face (VLM-VLA/VLM-VLA)')).toBe(
      'https://huggingface.co/VLM-VLA/VLM-VLA',
    );
    expect(deckCodeUrl('Code not released')).toBeUndefined();
    expect(deckCodeUrl(undefined)).toBeUndefined();
  });
});

describe('isValidArxivId', () => {
  it('rejects new-style IDs with impossible months', () => {
    expect(isValidArxivId('2612.10511')).toBe(true);
    expect(isValidArxivId('9999.99999')).toBe(false);
    expect(isValidArxivId('2600.12345')).toBe(false);
  });
});

describe('fetchCommunityCounts', () => {
  it('requests more than 100 IDs in batches and merges the counts', async () => {
    const ids = Array.from({ length: 143 }, (_, i) => `2612.${String(10000 + i)}`);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      const batch = (url.searchParams.get('ids') ?? '').split(',');
      const counts = Object.fromEntries(batch.map((id) => [id, { upvotes: 1, saves: 0 }]));
      return new Response(JSON.stringify({ enabled: true, counts }), { status: 200 });
    });
    const res = await fetchCommunityCounts(ids);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.enabled).toBe(true);
    expect(Object.keys(res.counts)).toHaveLength(143);
    expect(res.counts['2612.10142']).toEqual({ upvotes: 1, saves: 0 });
  });
});

function makePaper(overrides: Partial<TrendingPaper>): TrendingPaper {
  return {
    arxivId: '2612.00001',
    title: 'Paper',
    abstract: '',
    aiKeywords: [],
    authors: ['A. Author'],
    publishedDate: '2026-12-06',
    upvotes: 5,
    numComments: 0,
    thumbnailUrl: '',
    mediaUrls: [],
    url: 'https://arxiv.org/abs/2612.00001',
    pdfUrl: 'https://arxiv.org/pdf/2612.00001',
    topic: 'LLMs',
    bullets: [],
    ...overrides,
  };
}

function rank(items: TrendingPaper[], watches: RadarWatch[]) {
  const briefingsById = new Map<string, PaperBriefing>(
    items.map((p) => [p.arxivId, extractPaperBriefing(p)]),
  );
  return rankForYouFeed({
    items,
    briefingsById,
    tasteProfile: createDefaultTasteProfile(),
    savedPapers: [] as Paper[],
    watches,
    sessionSeenSnapshot: {},
    nowMs: Date.parse('2026-12-07T12:00:00Z'),
  });
}

describe('rankForYouFeed radar matches', () => {
  const agentPaper = makePaper({
    arxivId: '2612.00002',
    title: 'Reasoning agents for distributed systems',
    abstract: 'LLMs and agents doing inference on GPU clusters with consensus.',
  });

  it('does not tag cards from untouched default watches', () => {
    const ranked = rank([agentPaper], DEFAULT_WATCHES);
    expect(ranked[0].reason ?? '').not.toMatch(/^Radar/);
  });

  it('ignores watch names and matches keywords at word starts', () => {
    const named: RadarWatch = {
      ...DEFAULT_WATCHES[0],
      id: 'custom-1',
      name: 'Agents',
      keywords: '',
      authors: [],
    };
    expect(rank([agentPaper], [named])[0].reason ?? '').not.toMatch(/^Radar/);

    const reagent = makePaper({ arxivId: '2612.00003', abstract: 'A reagent screening study.' });
    const kw: RadarWatch = { ...named, id: 'custom-2', name: 'Agents', keywords: 'agent' };
    expect(rank([reagent], [kw])[0].reason ?? '').not.toMatch(/^Radar/);
    expect(rank([agentPaper], [kw])[0].reason).toBe('Radar · Agents');
  });
});

describe('auto-generated deck text', () => {
  it('drops a leading connective so the sentence reads on its own', () => {
    expect(stripLeadingConnective('However, we show that sparse attention scales.')).toBe(
      'We show that sparse attention scales.',
    );
    expect(stripLeadingConnective('We show that sparse attention scales.')).toBe(
      'We show that sparse attention scales.',
    );
  });

  it('ends on a whole sentence when one fits', () => {
    const text =
      'The model routes tokens to experts by load. It then fuses the outputs with a learned gate that adapts per layer and per batch size.';
    expect(trimToSentence(text, 80)).toBe('The model routes tokens to experts by load.');
    expect(trimToSentence('Short.', 80)).toBe('Short.');
  });
});

describe('loadWorkspace', () => {
  it('removes "Why it matters: undefined" takeaways saved by older builds', async () => {
    const paper = {
      id: 'p1',
      title: 'Saved',
      authors: [],
      takeaways: [
        { id: 't1', category: 'finding', text: 'Why it matters: undefined' },
        { id: 't2', category: 'finding', text: 'Real finding' },
      ],
    };
    localStorage.setItem('offprint-tracker-workspace-v1', JSON.stringify({ papers: [paper] }));
    const ws = await loadWorkspace();
    expect(ws.papers[0].takeaways.map((t) => t.text)).toEqual(['Real finding']);
  });
});
