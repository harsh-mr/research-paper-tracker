import { describe, expect, it } from 'vitest';
import type { PaperDeck, TrendingPaper } from '../../types/paper';
import { extractPaperBriefing, type PaperBriefing } from '../deckBuilder';
import {
  buildFrontierHubs,
  classifyCodeLink,
  hasImplementationCode,
  hasMeasuredBenchmark,
  isMeasuredBenchmarkMetric,
  isSurveyOrDeepGuide,
  matchesBriefsFilter,
  matchesSmartLens,
  SMART_LENSES,
} from '../topicCatalog';

function makeItem(overrides: Partial<TrendingPaper> = {}): TrendingPaper {
  return {
    arxivId: '2612.00001',
    title: 'Sample Method Paper',
    abstract: 'Sample abstract.',
    aiKeywords: ['LLMs'],
    authors: ['Alice Researcher'],
    publishedDate: '2026-12-10',
    upvotes: 20,
    numComments: 2,
    thumbnailUrl: '',
    mediaUrls: [],
    url: 'https://arxiv.org/abs/2612.00001',
    pdfUrl: 'https://arxiv.org/pdf/2612.00001',
    topic: 'LLMs',
    bullets: [{ kind: 'what', label: 'Summary', text: 'Sample bullet.' }],
    ...overrides,
  };
}

function makeDeck(overrides: Partial<PaperDeck> = {}): PaperDeck {
  return {
    arxivId: '2612.00001',
    generatedAt: '2026-12-10T12:00:00Z',
    topic: 'LLMs',
    gist: 'Sample gist.',
    kind: 'empirical',
    slides: [
      { type: 'cover', tag: 'LLMs', heading: 'Sample heading' },
      {
        type: 'bullets',
        tag: 'Method',
        heading: 'How it works',
        bullets: [
          { lead: 'Step 1', text: 'First detail.' },
          { lead: 'Step 2', text: 'Second detail.' },
        ],
      },
    ],
    ...overrides,
  };
}

describe('isSurveyOrDeepGuide', () => {
  it('never qualifies a 9+ slide methods paper as a survey', () => {
    const nineSlides = Array.from({ length: 9 }, (_, idx) =>
      idx === 0
        ? { type: 'cover' as const, tag: 'Method', heading: 'Method paper' }
        : {
            type: 'bullets' as const,
            tag: `Slide ${idx}`,
            heading: `Detail ${idx}`,
            bullets: [
              { lead: 'A', text: 'Alpha' },
              { lead: 'B', text: 'Beta' },
            ],
          },
    );
    const methodsItem = makeItem({
      title: 'Memory-Efficient Speculative Decoding for Long Contexts',
      deck: makeDeck({ kind: 'empirical', slides: nineSlides }),
    });
    expect(isSurveyOrDeepGuide(methodsItem)).toBe(false);
    expect(matchesSmartLens(methodsItem, 'surveys')).toBe(false);
  });

  it('qualifies kind=survey and genuine survey/guide titles while rejecting code/peer/senior review', () => {
    const surveyDeckItem = makeItem({
      title: '3D Coding: Foundations, Representations, Methods, Benchmarks, and Applications',
      deck: makeDeck({ kind: 'survey' }),
    });
    expect(isSurveyOrDeepGuide(surveyDeckItem)).toBe(true);

    expect(
      isSurveyOrDeepGuide(makeItem({ title: 'A Survey of Agentic Tool Use' })),
    ).toBe(true);
    expect(
      isSurveyOrDeepGuide(makeItem({ title: 'A Systematic Review of KV Cache Compression' })),
    ).toBe(true);
    expect(
      isSurveyOrDeepGuide(makeItem({ title: 'Field Guide to Diffusion Policy Evaluation' })),
    ).toBe(true);
    expect(
      isSurveyOrDeepGuide(makeItem({ title: 'Taxonomy of Multi-Agent Failure Modes' })),
    ).toBe(true);
    expect(
      isSurveyOrDeepGuide(makeItem({ title: 'Primer on Speculative Decoding' })),
    ).toBe(true);
    expect(
      isSurveyOrDeepGuide(makeItem({ title: 'Tutorial on Discrete Diffusion' })),
    ).toBe(true);

    expect(
      isSurveyOrDeepGuide(makeItem({ title: 'Automated Code Review with Frontier LLMs' })),
    ).toBe(false);
    expect(
      isSurveyOrDeepGuide(makeItem({ title: 'Peer Review Quality at NeurIPS' })),
    ).toBe(false);
    expect(
      isSurveyOrDeepGuide(makeItem({ title: 'PR Review Agents in Monorepos' })),
    ).toBe(false);
    expect(
      isSurveyOrDeepGuide(
        makeItem({
          title: 'Finance Last Exam: Can Frontier Agents Survive Senior Review on Financial Work?',
          deck: makeDeck({ kind: 'benchmark' }),
        }),
      ),
    ).toBe(false);
  });
});

describe('classifyCodeLink & hasImplementationCode', () => {
  it('classifies Awesome-3D-Coding survey repo as resource_list (not implementation) while preserving url', () => {
    const surveyWithAwesomeRepo = makeItem({
      arxivId: '2612.17181',
      title: '3D Coding: Foundations, Representations, Methods, Benchmarks, and Applications',
      githubRepo: 'https://github.com/Halley-Lab/Awesome-3D-Coding',
      deck: makeDeck({
        arxivId: '2612.17181',
        kind: 'survey',
        builder: { code: 'Open on GitHub (Halley-Lab/Awesome-3D-Coding)' },
      }),
    });

    const classified = classifyCodeLink(surveyWithAwesomeRepo);
    expect(classified).toEqual({
      kind: 'resource_list',
      label: 'Resource list',
      url: 'https://github.com/Halley-Lab/Awesome-3D-Coding',
    });
    expect(hasImplementationCode(surveyWithAwesomeRepo)).toBe(false);
    expect(matchesSmartLens(surveyWithAwesomeRepo, 'open-code')).toBe(false);
  });

  it('classifies reading-list, weights, project pages, verified code hosts, and missing/unknown links', () => {
    expect(classifyCodeLink(makeItem({ githubRepo: undefined }))).toEqual({
      kind: 'none',
      label: '',
    });

    expect(
      classifyCodeLink(
        makeItem({ githubRepo: 'https://github.com/org/llm-reading-list' }),
      ).kind,
    ).toBe('resource_list');

    expect(
      classifyCodeLink(
        makeItem({ githubRepo: 'https://github.com/org/agent-papers-list' }),
      ).kind,
    ).toBe('resource_list');

    expect(
      classifyCodeLink(
        makeItem({ githubRepo: 'https://huggingface.co/VLM-VLA/VLM-VLA' }),
      ),
    ).toEqual({
      kind: 'weights',
      label: 'Weights',
      url: 'https://huggingface.co/VLM-VLA/VLM-VLA',
    });

    expect(
      classifyCodeLink(
        makeItem({ githubRepo: 'https://huggingface.co/papers/2612.17181' }),
      ).kind,
    ).toBe('unknown');

    expect(
      classifyCodeLink(
        makeItem({
          githubRepo: 'https://example.org/model.safetensors',
          deck: makeDeck({ builder: { code: 'Weights only (example.org/model.safetensors)' } }),
        }),
      ).kind,
    ).toBe('weights');

    expect(
      classifyCodeLink(
        makeItem({
          githubRepo: 'https://baojudezeze.github.io/DaRo',
          deck: makeDeck({ builder: { code: 'Open on GitHub (baojudezeze.github.io/DaRo)' } }),
        }),
      ),
    ).toEqual({
      kind: 'project_page',
      label: 'Project page',
      url: 'https://baojudezeze.github.io/DaRo',
    });

    expect(
      classifyCodeLink(
        makeItem({
          githubRepo: 'https://gigaevo-robotics.com',
          deck: makeDeck({ builder: { code: 'Paper only (project page: gigaevo-robotics.com)' } }),
        }),
      ).kind,
    ).toBe('project_page');

    expect(
      classifyCodeLink(
        makeItem({ githubRepo: 'https://aka.ms/research-ai-agent' }),
      ),
    ).toEqual({
      kind: 'unknown',
      label: 'Link',
      url: 'https://aka.ms/research-ai-agent',
    });

    const verifiedRepos = [
      'https://github.com/cloudflareresearch/infire',
      'https://gitlab.com/group/project',
      'https://codeberg.org/user/repo',
      'https://bitbucket.org/team/repo',
      'https://git.sr.ht/~user/repo',
    ];
    for (const url of verifiedRepos) {
      const item = makeItem({ githubRepo: url });
      expect(classifyCodeLink(item)).toEqual({
        kind: 'implementation',
        label: 'Code',
        url,
      });
      expect(hasImplementationCode(item)).toBe(true);
      expect(matchesSmartLens(item, 'open-code')).toBe(true);
    }

    // Org profile URL without <owner>/<repo> is not an implementation repo
    expect(
      hasImplementationCode(makeItem({ githubRepo: 'https://github.com/Halley-Lab' })),
    ).toBe(false);
  });
});

describe('isMeasuredBenchmarkMetric & hasMeasuredBenchmark', () => {
  it('rejects structural counts and non-measured metrics like "4-part TCB"', () => {
    expect(
      isMeasuredBenchmarkMetric({
        value: '4-part TCB',
        label: 'Small audited trusted computing base checking Rust MIR in Lean 4',
        baseline: '752 pts · 207 comments on Hacker News',
      }),
    ).toBe(false);
    expect(isMeasuredBenchmarkMetric({ value: '4-part TCB', label: 'TCB' })).toBe(false);
    expect(isMeasuredBenchmarkMetric({ value: '3 stages', label: 'Pipeline stages' })).toBe(false);
    expect(
      isMeasuredBenchmarkMetric({ value: '3 stages', label: 'Success rate pipeline' }),
    ).toBe(false);
    expect(isMeasuredBenchmarkMetric({ value: '100K samples', label: 'Dataset size' })).toBe(false);
    expect(isMeasuredBenchmarkMetric({ value: '7B params', label: 'Model size' })).toBe(false);
    expect(isMeasuredBenchmarkMetric({ value: '12', label: 'Feature map blocks' })).toBe(false);
  });

  it('accepts genuine measured benchmark metrics', () => {
    expect(
      isMeasuredBenchmarkMetric({ value: '88.5%', label: 'MMLU accuracy' }),
    ).toBe(true);
    expect(
      isMeasuredBenchmarkMetric({ value: '2.35×', label: 'H100 speedup' }),
    ).toBe(true);
    expect(
      isMeasuredBenchmarkMetric({
        value: '0.845',
        label: 'Correlation',
        baseline: 'Across 5 adapted backbones',
      }),
    ).toBe(true);
    expect(
      isMeasuredBenchmarkMetric({ value: '65.4', label: 'AI SWE pass@1' }),
    ).toBe(true);
    expect(
      isMeasuredBenchmarkMetric({ value: '48.2', label: 'COCO mAP@50' }),
    ).toBe(true);
  });

  it('requires a numeric results table (2+ rows) or benchmark-kind measured metric', () => {
    const hnSystemWithTcb = makeItem({
      arxivId: 'hn:50818064',
      sourceKind: 'hackernews',
      sourceName: 'Hacker News',
      topic: 'Systems',
      title: 'Anneal – Formal verification for Rust programs in Lean 4',
      deck: makeDeck({
        arxivId: 'hn:50818064',
        topic: 'Systems',
        kind: 'system',
        slides: [
          {
            type: 'cover',
            tag: 'Systems',
            heading: 'Verifying Rust MIR in Lean 4',
            metric: {
              value: '4-part TCB',
              label: 'Small audited TCB',
              baseline: '752 pts · 207 comments on Hacker News',
            },
          },
          {
            type: 'bullets',
            tag: 'How',
            heading: 'Overview',
            bullets: [
              { lead: 'A', text: 'One' },
              { lead: 'B', text: 'Two' },
            ],
          },
        ],
      }),
    });
    expect(hasMeasuredBenchmark(hnSystemWithTcb, extractPaperBriefing(hnSystemWithTcb))).toBe(
      false,
    );

    const paperWithResults = makeItem({
      arxivId: '2612.01299',
      deck: makeDeck({
        arxivId: '2612.01299',
        kind: 'empirical',
        slides: [
          { type: 'cover', tag: 'Video & 3D', heading: 'Fast reconstruction' },
          {
            type: 'results',
            tag: 'Results',
            heading: 'DL3DV benchmark',
            columns: [{ label: 'LPIPS', better: 'lower' }],
            rows: [
              { method: 'Baseline', values: ['0.279'] },
              { method: 'Ours', values: ['0.239'], highlight: true },
            ],
          },
        ],
      }),
    });
    expect(hasMeasuredBenchmark(paperWithResults, extractPaperBriefing(paperWithResults))).toBe(
      true,
    );

    const nonNumericResults = makeItem({
      deck: makeDeck({
        kind: 'empirical',
        slides: [
          { type: 'cover', tag: 'LLMs', heading: 'Qualitative' },
          {
            type: 'results',
            tag: 'Comparison',
            heading: 'Feature matrix',
            columns: [{ label: 'Support' }],
            rows: [
              { method: 'A', values: ['Yes'] },
              { method: 'B', values: ['No'] },
            ],
          },
        ],
      }),
    });
    expect(hasMeasuredBenchmark(nonNumericResults)).toBe(false);

    const benchmarkWithoutResultsTable = makeItem({
      deck: makeDeck({
        kind: 'benchmark',
        slides: [
          {
            type: 'cover',
            tag: 'Benchmark',
            heading: 'Agent Safety Bench',
            metric: {
              value: '69.1%',
              label: 'Joint completion + safety score',
              baseline: 'vs 64.4% GPT-6-Astra',
            },
          },
          {
            type: 'bullets',
            tag: 'Tasks',
            heading: 'Design',
            bullets: [
              { lead: 'A', text: 'One' },
              { lead: 'B', text: 'Two' },
            ],
          },
        ],
      }),
    });
    expect(
      hasMeasuredBenchmark(
        benchmarkWithoutResultsTable,
        extractPaperBriefing(benchmarkWithoutResultsTable),
      ),
    ).toBe(true);
  });
});

describe('matchesBriefsFilter search & buildFrontierHubs consistency', () => {
  it('supports canonical arXiv URL / Quanta URL / text search and blocks unknown IDs', () => {
    const items = [
      makeItem({
        arxivId: '2612.17181',
        title: '3D Coding: Foundations and Applications',
        topic: 'Video & 3D',
        authors: ['Junwei He'],
      }),
      makeItem({
        arxivId: 'hn:50818064',
        sourceKind: 'hackernews',
        sourceName: 'Hacker News',
        title: 'Anneal – Formal verification for Rust programs',
        topic: 'Systems',
        authors: ['Rust Team'],
      }),
    ];
    const briefings = new Map<string, PaperBriefing>(
      items.map((it) => [it.arxivId, extractPaperBriefing(it)]),
    );

    const search = (q: string) =>
      items
        .filter((it) =>
          matchesBriefsFilter(it, briefings.get(it.arxivId), {
            kind: 'search',
            value: q,
            label: q,
          }),
        )
        .map((it) => it.arxivId);

    expect(search('https://arxiv.org/pdf/2612.17181.pdf')).toEqual(['2612.17181']);
    expect(search('https://quantafeed.com/?paper=2612.17181&slide=3')).toEqual(['2612.17181']);
    expect(search('quantafeed.com/?paper=hn:50818064')).toEqual(['hn:50818064']);
    expect(search('2612.99999')).toEqual([]);
    expect(search('Junwei He')).toEqual(['2612.17181']);
  });

  it('keeps buildFrontierHubs counts identical to opened room & Smart Lens counts', () => {
    const items: TrendingPaper[] = [
      makeItem({
        arxivId: '2612.17181',
        topic: 'Video & 3D',
        title: '3D Coding Survey',
        githubRepo: 'https://github.com/Halley-Lab/Awesome-3D-Coding',
        deck: makeDeck({
          arxivId: '2612.17181',
          topic: 'Video & 3D',
          kind: 'survey',
        }),
      }),
      makeItem({
        arxivId: '2612.01299',
        topic: 'Video & 3D',
        title: 'Fast 3D Reconstruction',
        githubRepo: 'https://github.com/org/fast-3d',
        deck: makeDeck({
          arxivId: '2612.01299',
          topic: 'Video & 3D',
          kind: 'empirical',
          slides: [
            { type: 'cover', tag: 'Video & 3D', heading: 'Fast 3D' },
            {
              type: 'results',
              tag: 'Results',
              heading: 'DL3DV',
              columns: [{ label: 'PSNR', better: 'higher' }],
              rows: [
                { method: 'Base', values: ['24.1'] },
                { method: 'Ours', values: ['27.5'], highlight: true },
              ],
            },
          ],
        }),
      }),
      makeItem({
        arxivId: '2612.05783',
        topic: 'Video & 3D',
        title: 'Project page only paper',
        githubRepo: 'https://baojudezeze.github.io/DaRo',
        deck: makeDeck({
          arxivId: '2612.05783',
          topic: 'Video & 3D',
          kind: 'empirical',
          builder: { code: 'Open on GitHub (baojudezeze.github.io/DaRo)' },
        }),
      }),
      makeItem({
        arxivId: 'hn:50818064',
        sourceKind: 'hackernews',
        sourceName: 'Hacker News',
        topic: 'Systems',
        title: 'Anneal in Lean 4',
        githubRepo: 'https://github.com/google/anneal',
        deck: makeDeck({
          arxivId: 'hn:50818064',
          topic: 'Systems',
          kind: 'system',
          slides: [
            {
              type: 'cover',
              tag: 'Systems',
              heading: 'Anneal',
              metric: {
                value: '4-part TCB',
                label: 'Small TCB',
                baseline: '752 pts · 207 comments on Hacker News',
              },
            },
            {
              type: 'bullets',
              tag: 'How',
              heading: 'Details',
              bullets: [
                { lead: '1', text: 'One' },
                { lead: '2', text: 'Two' },
              ],
            },
          ],
        }),
      }),
    ];

    const briefings = new Map<string, PaperBriefing>(
      items.map((it) => [it.arxivId, extractPaperBriefing(it)]),
    );

    const hubs = buildFrontierHubs(items, briefings);
    const videoHub = hubs.find((h) => h.meta.id === 'Video & 3D');
    expect(videoHub).toBeDefined();
    expect(videoHub!.items).toHaveLength(3);
    expect(videoHub!.codeCount).toBe(1); // Only 2612.01299 has verified implementation code
    expect(videoHub!.benchmarkCount).toBe(1); // Only 2612.01299 has measured results

    for (const hub of hubs) {
      const openedItems = items.filter((it) =>
        matchesBriefsFilter(it, briefings.get(it.arxivId), {
          kind: 'topic',
          value: hub.meta.id,
          label: hub.meta.label,
        }),
      );
      expect(hub.items.length).toBe(openedItems.length);
      expect(hub.codeCount).toBe(
        openedItems.filter((it) =>
          matchesSmartLens(it, 'open-code', briefings.get(it.arxivId)),
        ).length,
      );
      expect(hub.benchmarkCount).toBe(
        openedItems.filter((it) =>
          matchesSmartLens(it, 'benchmarks', briefings.get(it.arxivId)),
        ).length,
      );
    }

    for (const lens of SMART_LENSES) {
      const lensCount = items.filter((it) =>
        matchesSmartLens(it, lens.id, briefings.get(it.arxivId)),
      ).length;
      const openedLensItems = items.filter((it) =>
        matchesBriefsFilter(it, briefings.get(it.arxivId), {
          kind: 'lens',
          value: lens.id,
          label: lens.label,
        }),
      );
      expect(lensCount).toBe(openedLensItems.length);
    }
  });
});
