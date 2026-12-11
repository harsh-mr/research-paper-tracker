import type { EvidenceReference, TrendingPaper } from '../types/paper';
import type { PaperBriefing } from './deckBuilder';
import { isTechFeedItem } from './techFeedApi';
import { normalizeArxivId } from './trendingApi';

export type EvidenceReporter = NonNullable<EvidenceReference['reportedBy']>;

export interface SanitizedEvidenceReference extends EvidenceReference {
  sourceUrl?: string;
  reportedByLabel?: string;
}

export interface EvidenceSummary {
  references: SanitizedEvidenceReference[];
  hasDetailedEvidence: boolean;
  primarySourceUrl?: string;
  primarySourceLabel: string;
  fallbackUrl?: string;
  fallbackLabel: 'Source paper' | 'Original post';
  location?: string;
  evaluation?: string;
  units?: string;
  baseline?: string;
  setup?: string;
  reportedBy?: EvidenceReporter;
  reportedByLabel?: string;
  differentSetup: boolean;
  setupWarning?: string;
  hasBaseline: boolean;
  canCompareDirectly: boolean;
  improvementDelta?: string;
}

const REPO_ISSUES_NEW_BASE = 'https://github.com/harsh-mr/research-paper-tracker/issues/new';

const REPORTED_BY_LABELS: Record<EvidenceReporter, string> = {
  authors: 'Reported by authors',
  independent: 'Independent evaluation',
  community: 'Community report',
};

export function sanitizeEvidenceUrl(url?: string): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return undefined;
    if (parsed.username || parsed.password) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function formatReportedByLabel(reportedBy?: EvidenceReporter): string | undefined {
  if (!reportedBy) return undefined;
  return REPORTED_BY_LABELS[reportedBy];
}

/**
 * Verified sample evidence metadata grounded in real entries from
 * `data/daily-decks.json` (paper with results table + survey) and `data/tech-decks.json` (lab blog post).
 */
export const CURATED_EVIDENCE_SAMPLE: Record<string, EvidenceReference[]> = {
  '2612.17172': [
    {
      claim: '57.1% zero-shot success rate on unseen RoboTwin 2.0 (3.8× Dream-1)',
      sourceUrl: 'https://arxiv.org/abs/2612.17172',
      location: 'Table 5',
      evaluation: 'Zero-shot robot-use success rate across 50 randomized tasks in RoboTwin 2.0',
      units: 'Zero-Shot Success (%)',
      baseline: '15.0% Dream-1 (WAM); 12.2% PEAR (Robot-use agent)',
      setup:
        'Unseen Aloha-AgileX robot in SAPIEN (physics engine v3), zero RoboTwin training data (VLA/WAM baselines from Open-HumanWAM)',
      reportedBy: 'authors',
      differentSetup: false,
    },
  ],
  '2612.17181': [
    {
      claim:
        'Synthesizes 500+ methods, 50 datasets, and 71 public benchmarks across 8 programmatic 3D representation families',
      sourceUrl: 'https://arxiv.org/abs/2612.17181',
      location: 'Table 2 & Table 7',
      evaluation: 'Purposive literature synthesis and benchmark verification-channel audit',
      units: 'Methods, datasets & benchmarks cataloged',
      baseline: '20+ prior and concurrent 3D/CAD surveys audited in Table 2',
      setup:
        'Covers literature and 2025–2026 preprints across graphics, CAD, robotics, and ML; Table 7 coded from benchmark specs without multi-annotator kappa scoring',
      reportedBy: 'authors',
      differentSetup: false,
    },
  ],
  'blog-huggingface:huggingface-co-blog-training-swarms-part-2': [
    {
      claim:
        '97.2% HiddenBench accuracy with shared context + fact forwarding (+0.328 margin vs pass@n)',
      sourceUrl: 'https://huggingface.co/blog/training-swarms-part-2',
      location: 'Table 2',
      evaluation: 'Equal-budget multi-agent evaluation ladder on HiddenBench split-clue tasks',
      units: 'Accuracy (%), Budget (nB), Margin vs pass@n',
      baseline: '36.9% ordinary blackboard (−0.331 margin); 94.2% full-info solo (equal budget)',
      setup:
        'Split private clues across 4 agents (HiddenBench, He et al. Table 2); reproducible local harness runs 60 held-out questions on 4-bit Qwen3-4B-Instruct',
      reportedBy: 'authors',
      differentSetup: false,
    },
  ],
};

function sanitizeReference(ref: EvidenceReference): SanitizedEvidenceReference {
  const safeUrl = sanitizeEvidenceUrl(ref.sourceUrl);
  const reportedBy =
    ref.reportedBy === 'authors' ||
    ref.reportedBy === 'independent' ||
    ref.reportedBy === 'community'
      ? ref.reportedBy
      : undefined;

  return {
    ...ref,
    sourceUrl: safeUrl,
    reportedBy,
    reportedByLabel: formatReportedByLabel(reportedBy),
  };
}

function buildReferenceFromResults(
  results: NonNullable<PaperBriefing['results']>,
): SanitizedEvidenceReference {
  const baselineRow = results.rows.find((r) => !r.highlight);
  const columnUnits = results.columns.map((c) => c.label.trim()).filter(Boolean).join(', ');

  return sanitizeReference({
    claim: results.heading,
    sourceUrl: results.sourceUrl,
    location: results.source,
    evaluation: results.heading,
    units: columnUnits || undefined,
    baseline: baselineRow
      ? `${baselineRow.method}: ${baselineRow.values.join(' / ')}`
      : undefined,
    setup: results.footnote,
    differentSetup: results.differentSetup,
    reportedBy: results.reportedBy,
  });
}

function deduplicateReferences(
  refs: SanitizedEvidenceReference[],
): SanitizedEvidenceReference[] {
  const seen = new Set<string>();
  const out: SanitizedEvidenceReference[] = [];
  for (const ref of refs) {
    const key = [
      (ref.claim ?? '').trim().toLowerCase(),
      (ref.location ?? '').trim().toLowerCase(),
      (ref.sourceUrl ?? '').trim().toLowerCase(),
    ].join('|');
    if (key === '||' || seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}

export function extractEvidenceSummary(
  item: Pick<TrendingPaper, 'arxivId' | 'url' | 'sourceKind' | 'deck'>,
  briefing?: PaperBriefing,
): EvidenceSummary {
  const fallbackLabel: 'Source paper' | 'Original post' = isTechFeedItem(item)
    ? 'Original post'
    : 'Source paper';
  const fallbackUrl = sanitizeEvidenceUrl(item.url);

  const canonicalId = normalizeArxivId(item.arxivId);
  const deckRefs = Array.isArray(item.deck?.evidence)
    ? item.deck.evidence.map(sanitizeReference)
    : [];
  const curatedRefs = canonicalId
    ? (CURATED_EVIDENCE_SAMPLE[canonicalId] ?? []).map(sanitizeReference)
    : [];
  const resultsRef = briefing?.results
    ? [buildReferenceFromResults(briefing.results)]
    : [];

  const mergedRefs = deduplicateReferences([...deckRefs, ...curatedRefs, ...resultsRef]);

  const results = briefing?.results;
  const highlightedRow = results?.rows.find((r) => r.highlight);
  const hasResultsBaselineRow = Boolean(results && results.rows.some((r) => !r.highlight));
  const explicitBaseline =
    mergedRefs.find((r) => Boolean(r.baseline?.trim()))?.baseline?.trim() ||
    briefing?.metric?.baseline?.trim() ||
    undefined;

  const hasBaseline = Boolean(explicitBaseline || hasResultsBaselineRow);
  const differentSetup = Boolean(
    results?.differentSetup || mergedRefs.some((r) => Boolean(r.differentSetup)),
  );
  const canCompareDirectly = hasBaseline && !differentSetup;

  const reportedBy: EvidenceReporter | undefined =
    mergedRefs.find((r) => r.reportedBy)?.reportedBy ?? results?.reportedBy;
  const reportedByLabel = formatReportedByLabel(reportedBy);

  const location =
    mergedRefs.find((r) => Boolean(r.location?.trim()))?.location?.trim() ||
    results?.source?.trim() ||
    undefined;
  const evaluation =
    mergedRefs.find((r) => Boolean(r.evaluation?.trim()))?.evaluation?.trim() ||
    undefined;
  const units =
    mergedRefs.find((r) => Boolean(r.units?.trim()))?.units?.trim() || undefined;
  const setup =
    mergedRefs.find((r) => Boolean(r.setup?.trim()))?.setup?.trim() ||
    results?.footnote?.trim() ||
    undefined;

  const primarySourceUrl =
    mergedRefs.find((r) => Boolean(r.sourceUrl))?.sourceUrl ??
    sanitizeEvidenceUrl(results?.sourceUrl) ??
    fallbackUrl;
  const primarySourceLabel =
    primarySourceUrl && location ? location : fallbackLabel;

  // Never fabricate an improvement delta when baseline is missing or setups differ.
  const improvementDelta = canCompareDirectly
    ? highlightedRow?.badge?.trim() || undefined
    : undefined;

  const setupWarning = differentSetup
    ? 'Different test setups — baselines cannot be compared directly.'
    : undefined;

  return {
    references: mergedRefs,
    hasDetailedEvidence: mergedRefs.length > 0,
    primarySourceUrl,
    primarySourceLabel,
    fallbackUrl,
    fallbackLabel,
    location,
    evaluation,
    units,
    baseline: explicitBaseline,
    setup,
    reportedBy,
    reportedByLabel,
    differentSetup,
    setupWarning,
    hasBaseline,
    canCompareDirectly,
    improvementDelta,
  };
}

export function buildCorrectionIssueUrl(
  item: Pick<TrendingPaper, 'arxivId' | 'title' | 'url'>,
  claimRef?: string,
): string {
  const cleanId = (item.arxivId ?? '').trim() || 'unknown-id';
  const cleanTitle = (item.title ?? '').replace(/\s+/g, ' ').trim() || 'Untitled item';
  const cleanClaimRef = typeof claimRef === 'string' ? claimRef.replace(/\s+/g, ' ').trim() : '';
  const safeUrl = sanitizeEvidenceUrl(item.url);

  const shortTitle =
    cleanTitle.length > 72 ? `${cleanTitle.slice(0, 71).trimEnd()}…` : cleanTitle;
  const issueTitle = cleanClaimRef
    ? `[Evidence correction] ${cleanId}: ${shortTitle} (${cleanClaimRef})`
    : `[Evidence correction] ${cleanId}: ${shortTitle}`;

  const bodyLines = [
    `Item ID: ${cleanId}`,
    `Title: ${cleanTitle}`,
  ];
  if (cleanClaimRef) {
    bodyLines.push(`Claim / Table Ref: ${cleanClaimRef}`);
  }
  if (safeUrl) {
    bodyLines.push(`Source URL: ${safeUrl}`);
  }
  bodyLines.push(
    '',
    'What needs correction:',
    '- Describe the discrepancy and cite the primary table/section.',
  );

  const params = new URLSearchParams({
    labels: 'bug',
    title: issueTitle,
    body: bodyLines.join('\n'),
  });

  return `${REPO_ISSUES_NEW_BASE}?${params.toString()}`;
}
