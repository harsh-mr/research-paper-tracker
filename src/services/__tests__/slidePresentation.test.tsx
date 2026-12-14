import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeckResultsTable } from '../../components/DeckResultsTable';
import { PaperSlide } from '../../components/PaperSlide';
import {
  buildCarouselSlides,
  extractPaperBriefing,
  isSingleNumericCell,
} from '../deckBuilder';
import type { TrendingPaper } from '../../types/paper';

function makeFlowLikePaper(): TrendingPaper {
  return {
    arxivId: '2612.16508',
    title: 'Flow Model Post-Training as Representation Distribution Matching',
    abstract: 'Post-training flow models with local neighbor steering.',
    aiSummary: 'Local neighbor steering for flow generators.',
    aiKeywords: ['flow models', 'post-training'],
    authors: ['Lan Feng', 'Marco Pavone'],
    orgName: 'EPFL VITA Lab',
    publishedDate: '2026-12-13',
    upvotes: 42,
    numComments: 3,
    thumbnailUrl: '',
    mediaUrls: [],
    url: 'https://arxiv.org/abs/2612.16508',
    pdfUrl: 'https://arxiv.org/pdf/2612.16508',
    topic: 'AI Research',
    bullets: [],
    deck: {
      arxivId: '2612.16508',
      generatedAt: '2026-12-13T00:00:00Z',
      topic: 'AI Research',
      paperTitle: 'Flow Model Post-Training as Representation Distribution Matching',
      kind: 'empirical',
      gist: 'FlowRDM steers weak attempts toward similar high-scoring peers.',
      builder: {
        code: 'Open on GitHub (vita-epfl/FlowRDM)',
        scope: 'SD3.5-Medium, FLUX.1-dev',
        baseline: 'DiffusionART vs FlowRDM',
        catch: 'Needs domain similarity feature space',
      },
      slides: [
        {
          type: 'cover',
          tag: 'AI Generator Coaching',
          heading: 'Coaching AI generators toward nearby winners',
          metric: { value: '3.215', label: 'Image quality score', baseline: 'vs 2.014 base' },
        },
        {
          type: 'compare',
          tag: 'Context & Problem',
          heading: 'Why fine-tuning image generators with scores is hard',
          setup: 'Modern image AIs generate outputs step by step from noise.',
          before: { label: 'Today', text: 'Global averaging blurs distinct valid styles.' },
          after: { label: 'FlowRDM', text: 'Pulls each attempt toward similar high-scoring peers.' },
          takeawayLabel: 'Mental Model',
          takeaway: 'Match each runner to a faster peer with a similar stride.',
        },
        {
          type: 'steps',
          tag: 'How It Works',
          heading: 'Two steps inside each round',
          steps: [
            { title: 'Sample a batch', text: 'Generate several candidates from the same prompt.' },
            { title: 'Steer locally', text: 'Update saved steps toward nearby high-scoring peers.' },
          ],
        },
        {
          type: 'bullets',
          tag: 'What Happened',
          heading: 'Consistent gains across domains',
          bullets: [
            { stat: '2.4×', lead: 'Higher video realism', text: 'Reached 0.52 vs. 0.22 for prior best.' },
            { stat: '+45%', lead: 'Safer driving', text: 'Traveled 2.75 km vs. 1.89 km between mistakes.' },
          ],
        },
        {
          type: 'results',
          tag: 'Image Benchmarks',
          heading: 'Top quality with less GPU time',
          columns: [
            { label: 'Score', better: 'higher' },
            { label: 'GPU', better: 'lower' },
          ],
          rows: [
            { method: 'FLUX.1-dev', sublabel: 'Untuned 12B base', values: ['2.80', '—'] },
            { method: '+ DiffusionART', sublabel: 'Prior best', values: ['3.11', '302h'] },
            { method: '+ FlowRDM (ours)', values: ['3.20', '205h'], highlight: true, badge: 'Best · −32% GPU' },
          ],
          takeawayLabel: 'Why it is not reward hacking',
          takeaway: 'Also led on an unseen held-out quality judge (4.44 vs. 4.34).',
          source: 'Table 2',
        },
        {
          type: 'catch',
          tag: 'The Catch',
          heading: 'Key trade-offs',
          limitations: [
            { lead: 'Needs similarity metric', text: 'Engineers still pick the comparison feature space.' },
          ],
          bestUsedWhen: 'Best used when you have a black-box scorer and a clean similarity space.',
        },
        {
          type: 'outro',
          tag: 'Takeaways',
          heading: 'Why it matters',
          points: ['Steers weak tries toward nearby winners.', 'Works across images, video, driving, and robots.'],
        },
      ],
    },
  };
}

describe('Slide presentation upgrades (Issue #37)', () => {
  it('identifies single-value numeric cells and rejects slash/arrow multi-value cells', () => {
    expect(isSingleNumericCell('3.20')).toBe(true);
    expect(isSingleNumericCell('205h')).toBe(true);
    expect(isSingleNumericCell('57.1%')).toBe(true);
    expect(isSingleNumericCell('—')).toBe(false);
    expect(isSingleNumericCell('58.98 / 66.19')).toBe(false);
    expect(isSingleNumericCell('0.811 → 0.772')).toBe(false);
  });

  it('renders upgraded Compare, Steps flow, Stat-Callout Bullets, Results, and Catch slides', () => {
    const item = makeFlowLikePaper();
    const briefing = extractPaperBriefing(item);
    const slides = buildCarouselSlides(briefing);

    const compareHtml = renderToStaticMarkup(
      createElement(PaperSlide, {
        slide: slides[1],
        briefing,
        isActive: true,
        hasNext: true,
        onBrokenImage: () => {},
      }),
    );
    expect(compareHtml).toContain('post-compare-setup');
    expect(compareHtml).toContain('post-compare-bridge-node');
    expect(compareHtml).toContain('Mental Model');

    const stepsHtml = renderToStaticMarkup(
      createElement(PaperSlide, {
        slide: slides[2],
        briefing,
        isActive: true,
        hasNext: true,
        onBrokenImage: () => {},
      }),
    );
    expect(stepsHtml).toContain('post-steps-list--flow');
    expect(stepsHtml).toContain('post-step-num--node');
    expect(stepsHtml).toContain('post-step-line');

    const bulletsHtml = renderToStaticMarkup(
      createElement(PaperSlide, {
        slide: slides[3],
        briefing,
        isActive: true,
        hasNext: true,
        onBrokenImage: () => {},
      }),
    );
    expect(bulletsHtml).toContain('post-stat-cards-list');
    expect(bulletsHtml).toContain('2.4×');
    expect(bulletsHtml).toContain('+45%');

    const resultsHtml = renderToStaticMarkup(
      createElement(PaperSlide, {
        slide: slides[4],
        briefing,
        isActive: true,
        hasNext: true,
        onBrokenImage: () => {},
      }),
    );
    expect(resultsHtml).toContain('deck-results-method-sub');
    expect(resultsHtml).toContain('Untuned 12B base');
    expect(resultsHtml).toContain('deck-results-takeaway');
    expect(resultsHtml).toContain('Why it is not reward hacking');

    const catchHtml = renderToStaticMarkup(
      createElement(PaperSlide, {
        slide: slides[5],
        briefing,
        isActive: true,
        hasNext: true,
        onBrokenImage: () => {},
      }),
    );
    expect(catchHtml).toContain('post-catch-badge');
    expect(catchHtml).toContain('post-best-used--highlight');
    // Both Mental Model and Best Used When must live INSIDE .post-slide-body so
    // narrow mobile screens never slice the middle card in half above a pinned callout.
    const compareDoc = document.createElement('div');
    compareDoc.innerHTML = compareHtml;
    expect(compareDoc.querySelector('.post-slide-body .post-compare-takeaway')).not.toBeNull();
    const catchDoc = document.createElement('div');
    catchDoc.innerHTML = catchHtml;
    expect(catchDoc.querySelector('.post-slide-body .post-best-used--highlight')).not.toBeNull();
  });

  it('classifies long 4-line Compare headings as dense and setup-bearing long Compare slides as very-dense', () => {
    const item = makeFlowLikePaper();
    const briefing = extractPaperBriefing(item);
    const baseCompare = buildCarouselSlides(briefing)[1];
    if (baseCompare.kind !== 'compare') throw new Error('expected compare slide');

    const denseHtml = renderToStaticMarkup(
      createElement(PaperSlide, {
        slide: {
          ...baseCompare,
          setup: undefined,
          heading: 'Frozen one-off tests vs measuring true compounding self-improvement',
        },
        briefing,
        isActive: true,
        hasNext: true,
        onBrokenImage: () => {},
      }),
    );
    expect(denseHtml).toContain('post-slide--dense');

    const veryDenseHtml = renderToStaticMarkup(
      createElement(PaperSlide, {
        slide: {
          ...baseCompare,
          setup: 'A'.repeat(160),
          before: { label: 'Old', text: 'B'.repeat(200) },
          after: { label: 'New', text: 'C'.repeat(200) },
          takeaway: 'D'.repeat(120),
        },
        briefing,
        isActive: true,
        hasNext: true,
        onBrokenImage: () => {},
      }),
    );
    expect(veryDenseHtml).toContain('post-slide--very-dense');
  });

  it('uses min-anchored bars on narrow positive ranges and suppresses bars on slash cells', () => {
    const html = renderToStaticMarkup(
      createElement(DeckResultsTable, {
        columns: [
          { label: 'Score', better: 'higher' },
          { label: 'Paired', better: 'higher' },
        ],
        rows: [
          { method: 'Base', values: ['2.80', '58.98 / 66.19'] },
          { method: 'Ours', values: ['3.20', '81.35 / 86.84'], highlight: true },
        ],
      }),
    );
    // Min-anchored bar widths: 2.80 -> 15%, 3.20 -> 100%
    expect(html).toContain('width:15%');
    expect(html).toContain('width:100%');
    // Only 2 bars rendered (for Score column); Paired slash cells get 0 bars
    const barMatches = html.match(/deck-results-bar-fill/g) ?? [];
    expect(barMatches).toHaveLength(2);
  });
});

describe('CI validator regression guards (Issue #37)', () => {
  const repoRoot = path.resolve(__dirname, '../../..');

  function runValidator(scriptRelPath: string, payload: unknown): { ok: boolean; stderr: string } {
    const tmpFile = path.join(
      os.tmpdir(),
      `qf-val-test-${Date.now()}-${Math.random().toString(16).slice(2)}.json`,
    );
    fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf8');
    try {
      execFileSync(process.execPath, [path.join(repoRoot, scriptRelPath), '--check', tmpFile], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return { ok: true, stderr: '' };
    } catch (err: unknown) {
      const e = err as { stderr?: string; stdout?: string };
      return { ok: false, stderr: String(e.stderr || e.stdout || '') };
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  }

  it('rejects Phase-1 jargon leaks, ± cell clutter, and Slide-2 ordering violations in validate-decks.mjs', () => {
    const badDeck = makeFlowLikePaper().deck!;
    // Put results before compare (Slide-2 violation), leak GRPO in Phase 1, and add ± clutter in results cell
    const brokenSlides = [
      badDeck.slides[0],
      {
        ...badDeck.slides[4],
        rows: [
          { method: 'Base', values: ['2.80 ± 0.1', '—'] },
          { method: 'Ours', values: ['3.20', '205h'], highlight: true },
        ],
      },
      {
        ...badDeck.slides[1],
        before: { label: 'Old', text: 'Uses GRPO and KV cache without explaining them.' },
      },
      badDeck.slides[2],
      badDeck.slides[5],
      badDeck.slides[6],
    ];
    const res = runValidator('scripts/validate-decks.mjs', [{ ...badDeck, slides: brokenSlides }]);
    expect(res.ok).toBe(false);
    expect(res.stderr).toContain('Understand-First violation');
    expect(res.stderr).toContain('contains "±" noise clutter');

    // Also verify Phase-1 jargon error when ordering is valid
    const jargonOnlySlides = [
      badDeck.slides[0],
      {
        ...badDeck.slides[1],
        before: { label: 'Old', text: 'Uses GRPO and speculative decoding directly.' },
      },
      badDeck.slides[2],
      badDeck.slides[4],
      badDeck.slides[5],
      badDeck.slides[6],
    ];
    const res2 = runValidator('scripts/validate-decks.mjs', [{ ...badDeck, slides: jargonOnlySlides }]);
    expect(res2.ok).toBe(false);
    expect(res2.stderr).toContain('untranslated jargon "GRPO"');
    expect(res2.stderr).toContain('untranslated jargon "speculative decoding"');
  });

  it('rejects Phase-1 jargon leaks, ± cell clutter, and Slide-2 ordering violations in validate-tech-decks.mjs', () => {
    const badTechEntry = {
      id: 'hn:999999',
      sourceKind: 'hackernews',
      sourceName: 'Hacker News',
      title: 'Test Systems Post',
      url: 'https://example.com/post',
      discussionUrl: 'https://news.ycombinator.com/item?id=999999',
      articleDomain: 'example.com',
      publishedDate: '2026-12-13',
      deck: {
        arxivId: 'hn:999999',
        generatedAt: '2026-12-13T00:00:00Z',
        topic: 'Systems',
        paperTitle: 'Test Systems Post',
        kind: 'system',
        gist: 'Test system speedup summary.',
        builder: {
          code: 'Open on GitHub (org/repo)',
          scope: 'Linux tests',
          baseline: 'Baseline vs tool',
          catch: 'Early beta',
        },
        slides: [
          { type: 'cover', tag: 'Systems', heading: 'Faster builds' },
          {
            type: 'results',
            tag: 'Benchmarks',
            heading: 'Speedups',
            columns: [{ label: 'Time (s)', better: 'lower' }],
            rows: [
              { method: 'Old', values: ['10.0 ± 0.4'] },
              { method: 'New', values: ['2.0'], highlight: true },
            ],
          },
          {
            type: 'compare',
            tag: 'Problem',
            heading: 'Contrast',
            before: { label: 'Old', text: 'Checks TCB and MIR directly.' },
            after: { label: 'New', text: 'Skips overhead.' },
          },
          {
            type: 'catch',
            tag: 'The Catch',
            heading: 'Limits',
            limitations: [{ lead: 'FP8 only', text: 'Requires FP8 support.' }],
            bestUsedWhen: 'Best used when testing.',
          },
          {
            type: 'outro',
            tag: 'Takeaways',
            heading: 'Why it matters',
            points: ['Point one.', 'Point two.'],
          },
        ],
      },
    };
    const res = runValidator('scripts/validate-tech-decks.mjs', [badTechEntry]);
    expect(res.ok).toBe(false);
    expect(res.stderr).toContain('Understand-First violation');
    expect(res.stderr).toContain('has "±" noise clutter');
    expect(res.stderr).toContain('contains untranslated jargon "FP8"');
  });
});
