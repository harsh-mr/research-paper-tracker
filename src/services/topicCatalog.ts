import type { TrendingPaper } from '../types/paper';
import type { PaperBriefing } from './deckBuilder';
import { isTechFeedItem } from './techFeedApi';
import { stripLatex } from './paperSummary';
import { UNKNOWN_CREATOR } from '../components/feedFormat';

export type SmartLensId = 'open-code' | 'benchmarks' | 'systems-infra' | 'surveys';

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
    subtitle: 'Papers & launches with public GitHub repos',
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

export function hasMeasuredBenchmark(item: TrendingPaper, briefing?: PaperBriefing): boolean {
  if (briefing?.metric?.value) return true;
  if (item.deck?.kind === 'benchmark') return true;
  return Boolean(item.deck?.slides.some((s) => s.type === 'results'));
}

export function isSystemsInfraItem(item: TrendingPaper): boolean {
  return item.topic === 'Systems' || item.deck?.kind === 'system';
}

export function isSurveyOrDeepGuide(item: TrendingPaper): boolean {
  if (item.deck?.kind === 'survey') return true;
  if (/\bsurvey\b|\breview\b|\bfield guide\b|\bfoundations\b/i.test(item.title)) return true;
  return (item.deck?.slides.length ?? 0) >= 9;
}

export function matchesSmartLens(
  item: TrendingPaper,
  lens: SmartLensId,
  briefing?: PaperBriefing,
): boolean {
  switch (lens) {
    case 'open-code':
      return Boolean(item.githubRepo);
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
    const q = filter.value.trim().toLowerCase();
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.topic.toLowerCase().includes(q) ||
      item.arxivId.toLowerCase().includes(q) ||
      (item.orgName ?? '').toLowerCase().includes(q) ||
      (item.sourceName ?? '').toLowerCase().includes(q) ||
      item.authors.some((a) => a.toLowerCase().includes(q)) ||
      (briefing?.hookHeadline.toLowerCase().includes(q) ?? false) ||
      (briefing?.gist.toLowerCase().includes(q) ?? false) ||
      (briefing?.metric?.value.toLowerCase().includes(q) ?? false)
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
          (b.deck ? 1 : 0) - (a.deck ? 1 : 0) ||
          b.upvotes - a.upvotes ||
          b.publishedDate.localeCompare(a.publishedDate),
      );
    if (matching.length === 0) continue;

    const leadItem = matching[0];
    const leadBriefing = briefingsById.get(leadItem.arxivId);
    let codeCount = 0;
    let benchmarkCount = 0;
    for (const it of matching) {
      if (it.githubRepo) codeCount += 1;
      if (hasMeasuredBenchmark(it, briefingsById.get(it.arxivId))) benchmarkCount += 1;
    }

    hubs.push({
      meta,
      items: matching,
      codeCount,
      benchmarkCount,
      leadItem,
      leadHeadline: leadBriefing?.hookHeadline || stripLatex(leadItem.title),
      leadMetric: leadBriefing?.metric,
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
