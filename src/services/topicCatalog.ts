import type { TrendingPaper } from '../types/paper';
import { parseNumericCell, type PaperBriefing } from './deckBuilder';
import { isTechFeedItem } from './techFeedApi';
import { stripLatex } from './paperSummary';
import { UNKNOWN_CREATOR } from '../components/feedFormat';
import { matchesParsedSearchQuery, parseSearchQuery } from './searchQuery';

export type SmartLensId = 'open-code' | 'benchmarks' | 'systems-infra' | 'surveys';

export type CodeLinkKind =
  | 'implementation'
  | 'resource_list'
  | 'weights'
  | 'project_page'
  | 'unknown'
  | 'none';

export interface CodeLinkClassification {
  kind: CodeLinkKind;
  label: string;
  url?: string;
}

export interface BriefsFilter {
  kind: 'topic' | 'lens' | 'org' | 'search';
  value: string;
  label: string;
}

export interface SmartLensMeta {
  id: SmartLensId;
  label: string;
  subtitle: string;
  paletteTopic: string;
  paletteSeed: string;
}

export const SMART_LENSES: SmartLensMeta[] = [
  {
    id: 'open-code',
    label: 'Open Code',
    subtitle: 'Papers & launches with public implementation repos',
    paletteTopic: 'Systems',
    paletteSeed: 'lens-open-code',
  },
  {
    id: 'benchmarks',
    label: 'Benchmarks',
    subtitle: 'Measured SOTA gains & baseline tables',
    paletteTopic: 'LLMs',
    paletteSeed: 'lens-benchmarks',
  },
  {
    id: 'systems-infra',
    label: 'Systems & Infra',
    subtitle: 'Kernels, inference, security & tooling',
    paletteTopic: 'Systems',
    paletteSeed: 'lens-systems-infra',
  },
  {
    id: 'surveys',
    label: 'Surveys & Guides',
    subtitle: 'Field-mapping deep dives & foundations',
    paletteTopic: 'AI Research',
    paletteSeed: 'lens-surveys',
  },
];

export interface TopicMeta {
  id: string;
  label: string;
  subtitle: string;
  paletteTopic: string;
  radarCategories: string[];
  radarKeywords: string;
}

export const TOPIC_CATALOG: TopicMeta[] = [
  {
    id: 'LLMs',
    label: 'LLMs',
    subtitle: 'Foundation models, reasoning, post-training & evals',
    paletteTopic: 'LLMs',
    radarCategories: ['cs.CL', 'cs.LG'],
    radarKeywords: 'llm, language model, reasoning, post-training, rlhf',
  },
  {
    id: 'Agents',
    label: 'Agents',
    subtitle: 'Tool use, coding agents, memory & autonomous workflows',
    paletteTopic: 'Agents',
    radarCategories: ['cs.AI', 'cs.CL', 'cs.SE'],
    radarKeywords: 'agent, agentic, tool use, coding agent, multi-agent',
  },
  {
    id: 'Systems',
    label: 'Systems',
    subtitle: 'Inference engines, compilers, hardware & security',
    paletteTopic: 'Systems',
    radarCategories: ['cs.DC', 'cs.LG', 'cs.PF'],
    radarKeywords: 'inference, kv cache, kernel, quantization, systems',
  },
  {
    id: 'Robotics',
    label: 'Robotics',
    subtitle: 'Embodied AI, VLA policies, manipulation & world models',
    paletteTopic: 'Robotics',
    radarCategories: ['cs.RO', 'cs.AI'],
    radarKeywords: 'robotics, manipulation, vla, embodied, locomotion',
  },
  {
    id: 'Vision',
    label: 'Vision',
    subtitle: 'Multimodal perception, segmentation & image generation',
    paletteTopic: 'Vision',
    radarCategories: ['cs.CV'],
    radarKeywords: 'vision, multimodal, vlm, diffusion, image generation',
  },
  {
    id: 'Video & 3D',
    label: 'Video & 3D',
    subtitle: 'Video generation, Gaussian splatting & spatial worlds',
    paletteTopic: 'Video & 3D',
    radarCategories: ['cs.CV', 'cs.GR'],
    radarKeywords: 'video generation, 3d, world model, gaussian splatting',
  },
  {
    id: 'AI Research',
    label: 'AI Research',
    subtitle: 'Theory, interpretability, alignment & architectures',
    paletteTopic: 'AI Research',
    radarCategories: ['cs.LG', 'cs.AI'],
    radarKeywords: 'interpretability, scaling laws, alignment, architecture',
  },
  {
    id: 'Tech & Labs',
    label: 'Tech & Labs',
    subtitle: 'Hacker News breakouts & official engineering blogs',
    paletteTopic: 'Systems',
    radarCategories: ['cs.SE', 'cs.AI'],
    radarKeywords: 'engineering, open weights, compiler, benchmark',
  },
];

const RESOURCE_LIST_PATH_RE =
  /(?:^|\/)awesome(?:$|[-_/])|(?:^|[/_-])(?:reading[-_]?list|papers?[-_]?list|curated[-_]?list)(?:$|[/_-])/i;
const SURVEY_RESOURCE_PATH_RE =
  /(?:^|\/|[-_])(?:awesome|papers?|reading|survey|list|resources?)(?:$|\/|[-_])/i;
const SURVEY_RESOURCE_TITLE_RE =
  /\b(?:awesome|papers?\s+list|reading\s+list|curated\s+list|resource\s+list|resources)\b/i;

const CODE_HOSTS = new Set([
  'github.com',
  'gitlab.com',
  'codeberg.org',
  'bitbucket.org',
  'sr.ht',
  'git.sr.ht',
]);

const NON_REPO_FIRST_SEGMENTS = new Set([
  'orgs',
  'topics',
  'explore',
  'sponsors',
  'settings',
  'search',
  'marketplace',
  'features',
]);

function isCodeHostRepoPath(host: string, pathname: string): boolean {
  if (!CODE_HOSTS.has(host)) return false;
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length < 2) return false;
  return !NON_REPO_FIRST_SEGMENTS.has(segments[0].toLowerCase());
}

export function classifyCodeLink(item: TrendingPaper): CodeLinkClassification {
  const raw = item.githubRepo?.trim();
  if (!raw) {
    return { kind: 'none', label: '' };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(raw);
  } catch {
    return { kind: 'none', label: '' };
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    return { kind: 'none', label: '' };
  }

  const url = parsedUrl.toString();
  const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  const path = parsedUrl.pathname.replace(/\/+$/, '');
  const builderCode = item.deck?.builder?.code ?? item.catalogMeta?.builderCode ?? '';
  const deckKind = item.deck?.kind ?? item.catalogMeta?.deckKind;

  // 1. Resource / reading / awesome lists (must never qualify as runnable implementation code)
  const isSurveyResourceList =
    deckKind === 'survey' &&
    (SURVEY_RESOURCE_PATH_RE.test(path) || SURVEY_RESOURCE_TITLE_RE.test(item.title));
  if (RESOURCE_LIST_PATH_RE.test(path) || isSurveyResourceList) {
    return { kind: 'resource_list', label: 'Resource list', url };
  }

  // 2. Weights / checkpoints
  const isCodeRepo = isCodeHostRepoPath(host, path);
  const isHfWeights = host === 'huggingface.co' && !/^\/papers(?:\/|$)/i.test(parsedUrl.pathname);
  const isWeightsText =
    /\bweights?\s+only\b/i.test(builderCode) || (!isCodeRepo && /\bcheckpoints?\b/i.test(builderCode));
  if (isHfWeights || isWeightsText) {
    return { kind: 'weights', label: 'Weights', url };
  }

  // 3. Verified code host repository (<owner>/<repo>)
  if (isCodeRepo) {
    return { kind: 'implementation', label: 'Code', url };
  }

  // 4. Project pages (*.github.io or explicit project page label)
  if (host.endsWith('.github.io') || /\bproject\s+page\b/i.test(builderCode)) {
    return { kind: 'project_page', label: 'Project page', url };
  }

  // 5. Any other valid external URL
  return { kind: 'unknown', label: 'Link', url };
}

export function hasImplementationCode(item: TrendingPaper): boolean {
  return classifyCodeLink(item).kind === 'implementation';
}

const BENCHMARK_EVAL_UNIT_RE =
  /%|pass@|\b(?:accuracy|acc|f1|bleu|fid|fvd|psnr|ssim|iou|miou|wer|elo|sota|mmlu|gsm8k|swe|humaneval|speedup|latency|throughput|fps|error|loss|score|rate|success|ndcg|auc|nauc|lpips|recall|precision)\b|tok\/s|×|\bx\s+faster\b|\d+(?:\.\d+)?x\b/i;
const CASE_SENSITIVE_MAP_RE = /\bmAP(?:@\d+)?\b/;
const STRUCTURAL_COUNT_RE =
  /\b\d+(?:\.\d+)?[kKmMbB]?\s*[- ]?(?:part|stage|step|layer|pillar|module|component|axis|axes|track|category|categories|paper|model|smell|sample|param|parameter)s?\b/i;
const HN_ENGAGEMENT_BASELINE_RE =
  /^\s*[\d,]+\s+pts\s*·\s*[\d,]+\s+comments?\s+on\s+(?:Hacker News|Show HN)\s*$/i;

function hasEvalTerms(text: string): boolean {
  return BENCHMARK_EVAL_UNIT_RE.test(text) || CASE_SENSITIVE_MAP_RE.test(text);
}

export function isMeasuredBenchmarkMetric(
  metric: { value: string; label?: string; baseline?: string } | undefined | null,
): boolean {
  if (!metric || !metric.value?.trim()) return false;
  if (parseNumericCell(metric.value) === null) return false;

  const trimmedBaseline = metric.baseline?.trim() ?? '';
  const hasBaseline =
    trimmedBaseline.length > 0 && !HN_ENGAGEMENT_BASELINE_RE.test(trimmedBaseline);
  const valueHasEvalUnit = /%/.test(metric.value) || hasEvalTerms(metric.value);
  const labelOrValueHasEvalUnit = hasEvalTerms(`${metric.value} ${metric.label ?? ''}`);

  if (STRUCTURAL_COUNT_RE.test(metric.value) && !valueHasEvalUnit && !hasBaseline) {
    return false;
  }

  return hasBaseline || labelOrValueHasEvalUnit;
}

export function hasMeasuredBenchmark(item: TrendingPaper, briefing?: PaperBriefing): boolean {
  const slides = item.deck?.slides;
  if (slides) {
    const hasMeasuredResultsTable = slides.some(
      (s) =>
        s.type === 'results' &&
        s.rows.length >= 2 &&
        s.rows.some((row) => row.values.some((cell) => parseNumericCell(cell) !== null)),
    );
    if (hasMeasuredResultsTable) return true;
  } else if (item.catalogMeta?.hasResults) {
    return true;
  }

  const deckKind = item.deck?.kind ?? item.catalogMeta?.deckKind;
  if (deckKind === 'benchmark') {
    const coverMetric =
      slides?.find((s): s is Extract<typeof s, { type: 'cover' }> => s.type === 'cover')
        ?.metric ?? item.catalogMeta?.metric;
    const metric = briefing !== undefined ? briefing.metric : coverMetric;
    return Boolean(metric && isMeasuredBenchmarkMetric(metric));
  }

  return false;
}

export function isSystemsInfraItem(item: TrendingPaper): boolean {
  return item.topic === 'Systems' || (item.deck?.kind ?? item.catalogMeta?.deckKind) === 'system';
}

const SURVEY_TITLE_RE =
  /\b(survey|literature review|systematic review|comprehensive review|state[- ]of[- ]the[- ]art review|a review of|field guide|taxonomy|primer on|tutorial on)\b/i;
const NON_SURVEY_REVIEW_RE = /\b(?:code|peer|pr|pull request)\s+review\b/i;

export function isSurveyOrDeepGuide(item: TrendingPaper): boolean {
  if ((item.deck?.kind ?? item.catalogMeta?.deckKind) === 'survey') return true;
  return SURVEY_TITLE_RE.test(item.title) && !NON_SURVEY_REVIEW_RE.test(item.title);
}

export function matchesSmartLens(
  item: TrendingPaper,
  lens: SmartLensId,
  briefing?: PaperBriefing,
): boolean {
  switch (lens) {
    case 'open-code':
      return hasImplementationCode(item);
    case 'benchmarks':
      return hasMeasuredBenchmark(item, briefing);
    case 'systems-infra':
      return isSystemsInfraItem(item);
    case 'surveys':
      return isSurveyOrDeepGuide(item);
  }
}

export function matchesBriefsFilter(
  item: TrendingPaper,
  briefing: PaperBriefing | undefined,
  filter: BriefsFilter,
): boolean {
  if (filter.kind === 'topic') {
    if (filter.value === 'Tech & Labs') return isTechFeedItem(item);
    return item.topic === filter.value;
  }
  if (filter.kind === 'lens') {
    return matchesSmartLens(item, filter.value as SmartLensId, briefing);
  }
  if (filter.kind === 'org') {
    const target = filter.value.toLowerCase();
    const label = (item.orgName || item.sourceName || item.authors[0] || UNKNOWN_CREATOR).toLowerCase();
    return label === target;
  }
  if (filter.kind === 'search') {
    const parsed = parseSearchQuery(filter.value);
    if (parsed.inputKind === 'empty') return true;
    const baseFields: Array<string | undefined> = [
      item.title,
      item.topic,
      item.arxivId,
      item.orgName,
      item.sourceName,
      ...item.authors,
      briefing?.paperTitle,
      briefing?.hookHeadline ?? item.catalogMeta?.coverHeading,
      briefing?.gist ?? item.abstract,
      briefing?.metric?.value ?? item.catalogMeta?.metric?.value,
    ];
    const searchFields =
      parsed.inputKind === 'url' || parsed.inputKind === 'doi'
        ? [...baseFields, item.url, item.discussionUrl, item.githubRepo, item.articleDomain]
        : baseFields;
    return matchesParsedSearchQuery(
      {
        arxivId: item.arxivId,
        fields: searchFields,
      },
      parsed,
    );
  }
  return true;
}

export interface FrontierHubSummary {
  meta: TopicMeta;
  items: TrendingPaper[];
  codeCount: number;
  benchmarkCount: number;
  leadItem: TrendingPaper;
  leadHeadline: string;
  leadMetric?: { value: string; label?: string };
}

export function buildFrontierHubs(
  items: TrendingPaper[],
  briefingsById: Map<string, PaperBriefing>,
): FrontierHubSummary[] {
  const hubs: FrontierHubSummary[] = [];

  for (const meta of TOPIC_CATALOG) {
    const matching = items
      .filter((it) =>
        meta.id === 'Tech & Labs' ? isTechFeedItem(it) : it.topic === meta.id,
      )
      .sort(
        (a, b) =>
          (b.deck || (b.catalogMeta?.slideCount ?? 0) > 0 ? 1 : 0) -
            (a.deck || (a.catalogMeta?.slideCount ?? 0) > 0 ? 1 : 0) ||
          b.upvotes - a.upvotes ||
          b.publishedDate.localeCompare(a.publishedDate),
      );
    if (matching.length === 0) continue;

    const leadItem = matching[0];
    const leadBriefing = briefingsById.get(leadItem.arxivId);
    let codeCount = 0;
    let benchmarkCount = 0;
    for (const it of matching) {
      if (hasImplementationCode(it)) codeCount += 1;
      if (hasMeasuredBenchmark(it, briefingsById.get(it.arxivId))) benchmarkCount += 1;
    }

    hubs.push({
      meta,
      items: matching,
      codeCount,
      benchmarkCount,
      leadItem,
      leadHeadline:
        leadBriefing?.hookHeadline ||
        leadItem.catalogMeta?.coverHeading ||
        stripLatex(leadItem.title),
      leadMetric: leadBriefing?.metric ?? leadItem.catalogMeta?.metric,
    });
  }

  return hubs;
}

export interface LabSourceSummary {
  name: string;
  count: number;
  topUpvotes: number;
  isTechSource: boolean;
}

export function buildActiveLabs(items: TrendingPaper[], limit = 14): LabSourceSummary[] {
  const map = new Map<string, LabSourceSummary>();

  for (const item of items) {
    const rawName = (item.orgName || item.sourceName || '').trim();
    if (!rawName || rawName === UNKNOWN_CREATOR) continue;
    const key = rawName.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      existing.topUpvotes = Math.max(existing.topUpvotes, item.upvotes);
    } else {
      map.set(key, {
        name: rawName,
        count: 1,
        topUpvotes: item.upvotes,
        isTechSource: isTechFeedItem(item),
      });
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.count - a.count || b.topUpvotes - a.topUpvotes || a.name.localeCompare(b.name))
    .slice(0, limit);
}
