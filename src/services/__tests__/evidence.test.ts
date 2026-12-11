import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TrendingPaper } from '../../types/paper';
import { DeckResultsTable } from '../../components/DeckResultsTable';
import { extractPaperBriefing } from '../deckBuilder';
import {
  buildCorrectionIssueUrl,
  CURATED_EVIDENCE_SAMPLE,
  extractEvidenceSummary,
  sanitizeEvidenceUrl,
} from '../evidence';

function makePaper(overrides: Partial<TrendingPaper> = {}): TrendingPaper {
  return {
    arxivId: '2612.99999',
    title: 'Sample Paper',
    abstract: 'Sample abstract.',
    aiKeywords: [],
    authors: ['A. Researcher'],
    publishedDate: '2026-12-11',
    upvotes: 10,
    numComments: 0,
    thumbnailUrl: '',
    mediaUrls: [],
    url: 'https://arxiv.org/abs/2612.99999',
    pdfUrl: 'https://arxiv.org/pdf/2612.99999',
    topic: 'Agents',
    bullets: [],
    ...overrides,
  };
}

describe('evidence service (Issue #28)', () => {
  it('sanitizeEvidenceUrl allows only valid https:// URLs and rejects unsafe schemes', () => {
    expect(sanitizeEvidenceUrl('https://arxiv.org/abs/2612.17172')).toBe(
      'https://arxiv.org/abs/2612.17172',
    );
    expect(sanitizeEvidenceUrl('  https://huggingface.co/blog/training-swarms-part-2  ')).toBe(
      'https://huggingface.co/blog/training-swarms-part-2',
    );
    expect(sanitizeEvidenceUrl('http://arxiv.org/abs/2612.17172')).toBeUndefined();
    expect(sanitizeEvidenceUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeEvidenceUrl('data:text/html,<script>alert(1)</script>')).toBeUndefined();
    expect(sanitizeEvidenceUrl('not a url')).toBeUndefined();
    expect(sanitizeEvidenceUrl('https://user:pass@example.com/path')).toBeUndefined();
    expect(sanitizeEvidenceUrl('')).toBeUndefined();
    expect(sanitizeEvidenceUrl(undefined)).toBeUndefined();
  });

  it('populates CURATED_EVIDENCE_SAMPLE with 3 real verified entries from daily-decks and tech-decks', () => {
    const keys = Object.keys(CURATED_EVIDENCE_SAMPLE);
    expect(keys).toHaveLength(3);

    const dailyRaw = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'data/daily-decks.json'), 'utf8'),
    ) as { decks: Record<string, { paperTitle?: string; kind?: string }> };
    const techRaw = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'data/tech-decks.json'), 'utf8'),
    ) as { items: Array<{ id: string; sourceKind: string }> };

    expect(dailyRaw.decks['2612.17172']).toBeDefined();
    expect(dailyRaw.decks['2612.17181']?.kind).toBe('survey');
    expect(
      techRaw.items.find(
        (i) => i.id === 'blog-huggingface:huggingface-co-blog-training-swarms-part-2',
      )?.sourceKind,
    ).toBe('lab_blog');

    for (const refs of Object.values(CURATED_EVIDENCE_SAMPLE)) {
      expect(refs.length).toBeGreaterThan(0);
      for (const ref of refs) {
        expect(sanitizeEvidenceUrl(ref.sourceUrl)).toBeTruthy();
        expect(ref.location).toBeTruthy();
        expect(ref.evaluation).toBeTruthy();
        expect(ref.units).toBeTruthy();
        expect(ref.baseline).toBeTruthy();
        expect(ref.setup).toBeTruthy();
        expect(ref.reportedBy).toBe('authors');
        expect(typeof ref.differentSetup).toBe('boolean');
      }
    }
  });

  it('extractEvidenceSummary maps reporter labels, suppresses delta when setups differ or baseline is missing, and falls back honestly', () => {
    const curatedPaper = makePaper({
      arxivId: '2612.17172v1',
      url: 'https://arxiv.org/abs/2612.17172',
      deck: {
        arxivId: '2612.17172',
        generatedAt: '2026-12-11T00:00:00Z',
        topic: 'Robotics',
        gist: 'Robot control agent.',
        slides: [
          { type: 'cover', tag: 'Robotics', heading: 'PyRUA-Coder' },
          {
            type: 'results',
            tag: 'Results',
            heading: 'RoboTwin 2.0',
            columns: [{ label: 'Success (%)', better: 'higher' }],
            rows: [
              { method: 'Dream-1', values: ['15.0'] },
              { method: 'PyRUA-Coder', values: ['57.1'], highlight: true, badge: '3.8× Dream-1' },
            ],
            source: 'Table 5',
          },
          { type: 'outro', tag: 'Takeaways', heading: 'Why', points: ['A', 'B'] },
        ],
      },
    });
    const curatedBriefing = extractPaperBriefing(curatedPaper);
    const curatedSummary = extractEvidenceSummary(curatedPaper, curatedBriefing);

    expect(curatedSummary.hasDetailedEvidence).toBe(true);
    expect(curatedSummary.reportedByLabel).toBe('Reported by authors');
    expect(curatedSummary.primarySourceUrl).toBe('https://arxiv.org/abs/2612.17172');
    expect(curatedSummary.differentSetup).toBe(false);
    expect(curatedSummary.canCompareDirectly).toBe(true);
    expect(curatedSummary.improvementDelta).toBe('3.8× Dream-1');

    // Different setup suppresses fabricated improvement delta
    const diffSetupPaper = makePaper({
      arxivId: '2612.77777',
      deck: {
        arxivId: '2612.77777',
        generatedAt: '2026-12-11T00:00:00Z',
        topic: 'LLMs',
        gist: 'Independent benchmark.',
        evidence: [
          {
            claim: 'Score 80%',
            sourceUrl: 'javascript:alert(1)',
            reportedBy: 'independent',
            differentSetup: true,
          },
        ],
        slides: [
          { type: 'cover', tag: 'LLMs', heading: 'Model' },
          {
            type: 'results',
            tag: 'Results',
            heading: 'Eval',
            columns: [{ label: 'Score', better: 'higher' }],
            rows: [
              { method: 'Baseline', values: ['70'] },
              { method: 'New', values: ['80'], highlight: true, badge: '+10 pts' },
            ],
            differentSetup: true,
            reportedBy: 'independent',
            sourceUrl: 'https://example.org/eval',
          },
          { type: 'outro', tag: 'Takeaways', heading: 'Why', points: ['A', 'B'] },
        ],
      },
    });
    const diffSummary = extractEvidenceSummary(diffSetupPaper, extractPaperBriefing(diffSetupPaper));
    expect(diffSummary.differentSetup).toBe(true);
    expect(diffSummary.canCompareDirectly).toBe(false);
    expect(diffSummary.improvementDelta).toBeUndefined();
    expect(diffSummary.reportedByLabel).toBe('Independent evaluation');
    expect(diffSummary.primarySourceUrl).toBe('https://example.org/eval');

    // Missing baseline never fabricates improvement delta
    const noBaselinePaper = makePaper({
      arxivId: '2612.88888',
      deck: {
        arxivId: '2612.88888',
        generatedAt: '2026-12-11T00:00:00Z',
        topic: 'Systems',
        gist: 'Single-system profiling.',
        slides: [
          { type: 'cover', tag: 'Systems', heading: 'Profiler' },
          {
            type: 'results',
            tag: 'Results',
            heading: 'Throughput',
            columns: [{ label: 'Tok/s', better: 'higher' }],
            rows: [{ method: 'Ours', values: ['1200'], highlight: true, badge: '2× faster' }],
            reportedBy: 'community',
          },
          { type: 'outro', tag: 'Takeaways', heading: 'Why', points: ['A', 'B'] },
        ],
      },
    });
    const noBaselineSummary = extractEvidenceSummary(
      noBaselinePaper,
      extractPaperBriefing(noBaselinePaper),
    );
    expect(noBaselineSummary.hasBaseline).toBe(false);
    expect(noBaselineSummary.improvementDelta).toBeUndefined();
    expect(noBaselineSummary.reportedByLabel).toBe('Community report');

    // Unannotated tech & paper fallback labels
    const plainPaper = makePaper();
    const plainSummary = extractEvidenceSummary(plainPaper, extractPaperBriefing(plainPaper));
    expect(plainSummary.hasDetailedEvidence).toBe(false);
    expect(plainSummary.primarySourceLabel).toBe('Source paper');
    expect(plainSummary.primarySourceUrl).toBe('https://arxiv.org/abs/2612.99999');

    const plainTech = makePaper({
      arxivId: 'hn:123456',
      sourceKind: 'hackernews',
      url: 'https://example.com/post',
    });
    const techSummary = extractEvidenceSummary(plainTech, extractPaperBriefing(plainTech));
    expect(techSummary.primarySourceLabel).toBe('Original post');
    expect(techSummary.primarySourceUrl).toBe('https://example.com/post');
  });

  it('buildCorrectionIssueUrl includes only public fields and excludes personal notes, library IDs, and client IDs', () => {
    const leakyInput = {
      ...makePaper({
        arxivId: '2612.17172',
        title: 'PyRUA-Coder 1.0',
        url: 'https://arxiv.org/abs/2612.17172',
      }),
      id: 'private-lib-999',
      notes: 'SECRET_PERSONAL_NOTE_XYZ',
      clientId: 'secret-client-uuid-1234',
    } as unknown as TrendingPaper;

    const urlStr = buildCorrectionIssueUrl(leakyInput, 'Table 5');
    const parsed = new URL(urlStr);

    expect(parsed.origin + parsed.pathname).toBe(
      'https://github.com/harsh-mr/research-paper-tracker/issues/new',
    );
    expect(parsed.searchParams.get('labels')).toBe('bug');
    expect(parsed.searchParams.get('title')).toContain('2612.17172');
    expect(parsed.searchParams.get('title')).toContain('Table 5');

    const body = parsed.searchParams.get('body') ?? '';
    expect(body).toContain('2612.17172');
    expect(body).toContain('PyRUA-Coder 1.0');
    expect(body).toContain('Table 5');
    expect(body).toContain('https://arxiv.org/abs/2612.17172');

    expect(urlStr).not.toContain('private-lib-999');
    expect(urlStr).not.toContain('SECRET_PERSONAL_NOTE_XYZ');
    expect(urlStr).not.toContain('secret-client-uuid-1234');
  });
});

describe('DeckResultsTable evidence props (Issue #28)', () => {
  const baseProps = {
    columns: [{ label: 'Accuracy (%)', better: 'higher' as const }],
    rows: [
      { method: 'Baseline', values: ['70.0'] },
      { method: 'Method X', values: ['85.0'], highlight: true, badge: '+15.0' },
    ],
    footnote: 'Evaluated on benchmark X',
    source: 'Table 2',
  };

  it('renders cleanly for existing callers without optional evidence props', () => {
    const html = renderToStaticMarkup(createElement(DeckResultsTable, baseProps));
    expect(html).toContain('Table 2');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('Different test setups');
  });

  it('renders sanitized https source link, reporter label, and Different test setups badge', () => {
    const html = renderToStaticMarkup(
      createElement(DeckResultsTable, {
        ...baseProps,
        sourceUrl: 'https://arxiv.org/abs/2612.17172',
        differentSetup: true,
        reportedBy: 'independent',
      }),
    );

    expect(html).toContain('href="https://arxiv.org/abs/2612.17172"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('Independent evaluation');
    expect(html).toContain('Different test setups');
  });

  it('rejects unsafe javascript:/http: sourceUrl and falls back to plain span text', () => {
    const html = renderToStaticMarkup(
      createElement(DeckResultsTable, {
        ...baseProps,
        sourceUrl: 'javascript:alert(1)',
      }),
    );
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('Table 2');

    const httpHtml = renderToStaticMarkup(
      createElement(DeckResultsTable, {
        ...baseProps,
        sourceUrl: 'http://example.com/table',
      }),
    );
    expect(httpHtml).not.toContain('<a ');
  });
});
