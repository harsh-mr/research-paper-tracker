import type {
  Paper,
  RadarWatch,
  TasteProfile,
  TasteSignalKind,
  TrendingPaper,
} from '../types/paper';
import type { PaperBriefing } from './deckBuilder';
import { DEFAULT_WATCHES } from '../data/seedData';

/**
 * Seed watches a user has never edited say nothing about their taste: they are
 * broad category feeds for the Radar tab, so they must not tag or boost cards.
 */
function isUntouchedDefaultWatch(w: RadarWatch): boolean {
  const seed = DEFAULT_WATCHES.find((d) => d.id === w.id);
  if (!seed) return false;
  return (
    seed.name === w.name &&
    seed.keywords.trim().toLowerCase() === w.keywords.trim().toLowerCase() &&
    w.authors.length === 0
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface RankedFeedEntry {
  item: TrendingPaper;
  score: number;
  reason?: string;
  isWildcard?: boolean;
}

const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'via',
  'from',
  'into',
  'using',
  'based',
  'toward',
  'towards',
  'how',
  'can',
  'why',
  'what',
  'when',
  'where',
  'which',
  'that',
  'this',
  'these',
  'those',
  'are',
  'not',
  'only',
  'just',
  'all',
  'over',
  'under',
  'across',
  'without',
  'within',
  'between',
  'through',
  'paper',
  'models',
  'model',
  'large',
  'learning',
  'neural',
  'approach',
  'method',
  'framework',
  'system',
  'systems',
  'benchmark',
  'benchmarking',
]);

const SIGNAL_WEIGHTS: Record<TasteSignalKind, number> = {
  save: 5,
  open_pdf: 4,
  open_code: 4,
  compare: 4,
  deep_swipe: 3,
  upvote: 3,
  brief: 3,
  visual_swipe: 2,
  fast_skip: -0.4,
  // Deliberate left swipe in triage: clearly "not for me", but softer than a mute.
  swipe_pass: -1.5,
  // One explicit "must read" in triage: a save plus an upvote, counted as one interaction.
  must_read: 6.5,
  mute: -4,
};

/**
 * How a signal's delta spreads over the profile, as multipliers of SIGNAL_WEIGHTS.
 * A swipe pass is about this paper, not the whole track: it barely touches the broad
 * topic (-0.5) and lands on the paper's own keywords and creator (-1.5 each).
 */
const SIGNAL_SPREAD: Partial<
  Record<TasteSignalKind, { topic: number; keyword: number; creator: number }>
> = {
  swipe_pass: { topic: 1 / 3, keyword: 1, creator: 1 },
};
const DEFAULT_SPREAD = { topic: 1, keyword: 0.5, creator: 0.6 };

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function pruneRecordByMagnitude(
  record: Record<string, number>,
  maxEntries: number,
): Record<string, number> {
  const entries = Object.entries(record);
  if (entries.length <= maxEntries) return record;
  entries.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  return Object.fromEntries(entries.slice(0, maxEntries));
}

function formatCompactStars(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

export function extractPaperTokens(
  item: Pick<TrendingPaper, 'title' | 'aiKeywords' | 'topic'>,
): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();

  const pushToken = (raw: string) => {
    const clean = raw.toLowerCase().replace(/[^a-z0-9\-+]/g, '').trim();
    if (clean.length < 3 || STOPWORDS.has(clean) || seen.has(clean)) return;
    seen.add(clean);
    tokens.push(clean);
  };

  for (const kw of item.aiKeywords) {
    const cleanKw = kw.toLowerCase().trim();
    if (cleanKw.length >= 3 && !STOPWORDS.has(cleanKw) && !seen.has(cleanKw)) {
      seen.add(cleanKw);
      tokens.push(cleanKw);
    }
    for (const part of cleanKw.split(/[\s,/]+/)) {
      pushToken(part);
    }
  }

  for (const part of item.title.split(/[\s:,()/]+/)) {
    pushToken(part);
  }

  return tokens.slice(0, 14);
}

export function applyTasteSignal(
  profile: TasteProfile,
  item: TrendingPaper,
  signal: TasteSignalKind,
  nowIso = new Date().toISOString(),
): TasteProfile {
  const delta = SIGNAL_WEIGHTS[signal];
  const spread = SIGNAL_SPREAD[signal] ?? DEFAULT_SPREAD;

  const topicWeights = { ...profile.topicWeights };
  topicWeights[item.topic] = clamp(
    (topicWeights[item.topic] ?? 0) + delta * spread.topic,
    -15,
    30,
  );

  const keywordWeights = { ...profile.keywordWeights };
  const tokens = extractPaperTokens(item).slice(0, 6);
  for (const tok of tokens) {
    keywordWeights[tok] = clamp((keywordWeights[tok] ?? 0) + delta * spread.keyword, -12, 24);
  }

  const creatorWeights = { ...profile.creatorWeights };
  const creatorKey = (item.orgName || item.authors[0] || '').trim().toLowerCase();
  if (creatorKey) {
    creatorWeights[creatorKey] = clamp(
      (creatorWeights[creatorKey] ?? 0) + delta * spread.creator,
      -10,
      20,
    );
  }

  let codePreference = profile.codePreference;
  if (item.githubRepo || signal === 'open_code') {
    codePreference = clamp(
      codePreference + (signal === 'open_code' ? delta : delta * 0.5),
      -10,
      15,
    );
  }

  let demoPreference = profile.demoPreference;
  if (item.mediaUrls.length > 0 || signal === 'visual_swipe') {
    demoPreference = clamp(
      demoPreference + (signal === 'visual_swipe' ? delta : delta * 0.4),
      -10,
      15,
    );
  }

  const mutedArxivIds =
    signal === 'mute' && !profile.mutedArxivIds.includes(item.arxivId)
      ? [...profile.mutedArxivIds, item.arxivId]
      : profile.mutedArxivIds;

  return {
    ...profile,
    topicWeights,
    keywordWeights: pruneRecordByMagnitude(keywordWeights, 120),
    creatorWeights: pruneRecordByMagnitude(creatorWeights, 80),
    codePreference,
    demoPreference,
    mutedArxivIds,
    interactionCount:
      signal === 'fast_skip' ? profile.interactionCount : profile.interactionCount + 1,
    updatedAt: nowIso,
  };
}

export function recordPapersSeen(
  profile: TasteProfile,
  arxivIds: string[],
  nowIso = new Date().toISOString(),
): TasteProfile {
  if (arxivIds.length === 0) return profile;
  const nextSeen = { ...profile.seenArxivIds };
  for (const rawId of arxivIds) {
    const id = rawId.trim();
    if (!id) continue;
    const prev = nextSeen[id];
    nextSeen[id] = {
      count: Math.min(20, (prev?.count ?? 0) + 1),
      lastSeenAt: nowIso,
    };
  }

  const entries = Object.entries(nextSeen);
  if (entries.length > 300) {
    entries.sort((a, b) => b[1].lastSeenAt.localeCompare(a[1].lastSeenAt));
  }

  return {
    ...profile,
    seenArxivIds: entries.length > 300 ? Object.fromEntries(entries.slice(0, 300)) : nextSeen,
  };
}

export function getTopLearnedInterests(
  profile: TasteProfile,
  limit = 5,
): Array<{ label: string; score: number }> {
  const combined: Array<{ label: string; score: number }> = [];
  const seenLabels = new Set<string>();

  for (const [topic, score] of Object.entries(profile.topicWeights)) {
    if (score >= 1) {
      seenLabels.add(topic.toLowerCase());
      combined.push({ label: topic, score });
    }
  }

  for (const [kw, score] of Object.entries(profile.keywordWeights)) {
    if (score >= 1.5 && !seenLabels.has(kw.toLowerCase())) {
      seenLabels.add(kw.toLowerCase());
      combined.push({ label: kw, score: score * 0.8 });
    }
  }

  combined.sort((a, b) => b.score - a.score);
  return combined.slice(0, limit);
}

export interface RankForYouParams {
  items: TrendingPaper[];
  briefingsById: Map<string, PaperBriefing>;
  tasteProfile: TasteProfile;
  savedPapers: Paper[];
  watches: RadarWatch[];
  sessionSeenSnapshot: Record<string, { count: number; lastSeenAt: string }>;
  nowMs?: number;
}

export function rankForYouFeed({
  items,
  briefingsById,
  tasteProfile,
  savedPapers,
  watches,
  sessionSeenSnapshot,
  nowMs = Date.now(),
}: RankForYouParams): RankedFeedEntry[] {
  const mutedSet = new Set(tasteProfile.mutedArxivIds.map((id) => id.toLowerCase().trim()));
  const savedArxivSet = new Set(
    savedPapers
      .map((p) => p.arxivId?.toLowerCase().trim())
      .filter((id): id is string => Boolean(id)),
  );

  const preset = tasteProfile.preset;
  const tasteMult = preset === 'balanced' ? 1.0 : preset === 'builder' ? 0.7 : 0.6;
  const personalMult = preset === 'balanced' ? 1.0 : preset === 'builder' ? 0.7 : 2.0;

  // Precompute active Radar watches
  // Only explicit keywords and authors count: a watch's name ("AI, LLMs & Agents")
  // is a label, and matching its words tagged most AI papers as Radar matches.
  const activeWatches = watches
    .filter((w) => w.enabled && !isUntouchedDefaultWatch(w))
    .map((w) => {
      const kwTerms = w.keywords
        .split(/[,;\n]+/)
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length >= 3);
      const authors = w.authors.map((a) => a.trim().toLowerCase()).filter(Boolean);
      return {
        name: w.name,
        // Match at the start of a word: "agent" hits "agents"/"agentic", not "reagent".
        termPatterns: kwTerms.map((t) => new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(t)}`)),
        authors,
      };
    })
    .filter((w) => w.termPatterns.length > 0 || w.authors.length > 0);

  // Precompute Library tag/token & author weights (ignore optional isStarter examples)
  const libraryTermWeights = new Map<string, number>();
  const libraryAuthors = new Set<string>();
  for (const p of savedPapers) {
    if (p.isStarter) continue;
    const paperWeight = p.rating >= 4 ? 1.0 : 0.7;
    for (const tag of p.tags) {
      const t = tag.toLowerCase().trim();
      if (t.length >= 3 && !STOPWORDS.has(t)) {
        libraryTermWeights.set(t, (libraryTermWeights.get(t) ?? 0) + paperWeight);
      }
    }
    for (const part of p.title.toLowerCase().split(/[\s:,()/]+/)) {
      if (part.length >= 4 && !STOPWORDS.has(part)) {
        libraryTermWeights.set(part, (libraryTermWeights.get(part) ?? 0) + paperWeight * 0.5);
      }
    }
    for (const a of p.authors) {
      const cleanA = a.trim().toLowerCase();
      if (cleanA) libraryAuthors.add(cleanA);
    }
  }

  interface ScoredCandidate {
    item: TrendingPaper;
    score: number;
    isCurated: boolean;
    stars: number;
    matchedWatchName?: string;
    matchedLibrary: boolean;
  }

  const scored: ScoredCandidate[] = [];

  for (const item of items) {
    if (mutedSet.has(item.arxivId.toLowerCase().trim())) continue;

    const briefing = briefingsById.get(item.arxivId);
    const isCurated = Boolean(briefing?.isCurated ?? item.deck);
    const hasVisuals = (briefing?.visuals.length ?? item.mediaUrls.length) > 0;
    const hasMetric = Boolean(briefing?.metric);
    const stars = item.githubStars ?? 0;

    // 1. Anti-Hype Utility Base
    const pubMs = new Date(`${item.publishedDate.slice(0, 10)}T00:00:00Z`).getTime();
    const ageDays = Number.isFinite(pubMs) ? Math.max(0, (nowMs - pubMs) / 86_400_000) : 3;
    const utilityBase =
      Math.log1p(Math.max(0, item.upvotes)) * 8.5 +
      (isCurated ? 12 : 0) +
      (hasMetric ? 4 : 0) +
      (hasVisuals ? 4 : 0) +
      (stars > 0 ? Math.min(18, Math.log10(stars + 1) * 5.5) : item.githubRepo ? 4 : 0) -
      Math.min(12, ageDays * 0.45);

    // 2. Personal Micro-Behavior Match
    const topicDelta = (tasteProfile.topicWeights[item.topic] ?? 0) * 1.1;
    const itemTokens = extractPaperTokens(item);
    let kwSum = 0;
    for (const tok of itemTokens) {
      kwSum += (tasteProfile.keywordWeights[tok] ?? 0) * 0.8;
    }
    kwSum = clamp(kwSum, -12, 20);

    const creatorKey = (item.orgName || item.authors[0] || '').trim().toLowerCase();
    const creatorDelta = creatorKey ? (tasteProfile.creatorWeights[creatorKey] ?? 0) * 0.9 : 0;
    const codeAlign = item.githubRepo ? Math.max(-4, tasteProfile.codePreference * 0.5) : 0;
    const demoAlign = hasVisuals ? Math.max(-4, tasteProfile.demoPreference * 0.4) : 0;

    const personalTasteScore =
      (topicDelta + kwSum + creatorDelta + codeAlign + demoAlign) * tasteMult;

    // 3. Saved Library + arXiv Radar Cross-Pollination
    const haystack = `${item.title} ${item.abstract} ${item.aiKeywords.join(' ')} ${item.topic}`.toLowerCase();
    const lowerAuthors = item.authors.map((a) => a.toLowerCase());

    let matchedWatchName: string | undefined;
    for (const w of activeWatches) {
      const termHit = w.termPatterns.some((re) => re.test(haystack));
      const authorHit = w.authors.some((a) => lowerAuthors.includes(a));
      if (termHit || authorHit) {
        matchedWatchName = w.name;
        break;
      }
    }

    let libraryScoreSum = 0;
    let strongTermHits = 0;
    for (const tok of itemTokens) {
      const w = libraryTermWeights.get(tok);
      if (w) {
        libraryScoreSum += w;
        if (w >= 0.9) strongTermHits++;
      }
    }
    const authorLibHit = lowerAuthors.some((a) => libraryAuthors.has(a));
    const matchedLibrary = authorLibHit || libraryScoreSum >= 1.5 || strongTermHits >= 2;

    const crossPollinationScore =
      ((matchedWatchName ? 12 : 0) + (matchedLibrary ? 10 : 0)) * personalMult;

    // 4. Builder Preset Boost
    const builderBoost =
      preset === 'builder' ? (item.githubRepo ? 14 : 0) + (hasMetric ? 8 : 0) : 0;

    // 5. Anti-Fatigue Seen Decay (frozen per session snapshot)
    const seenRec = sessionSeenSnapshot[item.arxivId];
    const isSaved = savedArxivSet.has(item.arxivId.toLowerCase().trim());
    const seenDecay = seenRec && !isSaved ? -6 * Math.min(3, seenRec.count) : 0;

    const totalScore =
      utilityBase + personalTasteScore + crossPollinationScore + builderBoost + seenDecay;

    scored.push({
      item,
      score: totalScore,
      isCurated,
      stars,
      matchedWatchName,
      matchedLibrary,
    });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.item.upvotes - a.item.upvotes ||
      b.item.publishedDate.localeCompare(a.item.publishedDate),
  );

  // Determine dominant topic for 20% cross-domain serendipity wildcards
  let dominantTopic: string | undefined;
  if (tasteProfile.interactionCount >= 3) {
    let bestWeight = 2.99;
    for (const [topic, weight] of Object.entries(tasteProfile.topicWeights)) {
      if (weight > bestWeight) {
        bestWeight = weight;
        dominantTopic = topic;
      }
    }
  }

  // Greedy visual pacing + 20% Frontier Wildcards
  const remaining = [...scored];
  const placed: RankedFeedEntry[] = [];

  const formatReason = (c: ScoredCandidate, isWildcard: boolean): string | undefined => {
    if (isWildcard) return 'Frontier pick';
    if (c.matchedWatchName) {
      return c.matchedWatchName.length <= 15
        ? `Radar · ${c.matchedWatchName}`
        : 'Radar match';
    }
    if (c.matchedLibrary) return 'Similar to Saved';
    if ((tasteProfile.topicWeights[c.item.topic] ?? 0) >= 6) {
      return `More in ${c.item.topic}`;
    }
    if (c.stars >= 50) return `${formatCompactStars(c.stars)}★ Open Code`;
    return undefined;
  };

  while (remaining.length > 0) {
    const slot = placed.length;
    let pickedIdx = 0;
    let isWildcard = false;

    if (dominantTopic && slot % 5 === 4) {
      const wildcardIdx = remaining.findIndex(
        (c) => c.item.topic !== dominantTopic && (c.item.upvotes >= 10 || c.isCurated),
      );
      if (wildcardIdx >= 0) {
        pickedIdx = wildcardIdx;
        isWildcard = true;
      }
    }

    if (!isWildcard && placed.length >= 2) {
      const last1 = placed[placed.length - 1].item.topic;
      const last2 = placed[placed.length - 2].item.topic;
      const top = remaining[0];
      if (last1 === last2 && top.item.topic === last1) {
        const altIdx = remaining.findIndex(
          (c) => c.item.topic !== last1 && top.score - c.score <= 18,
        );
        if (altIdx > 0) {
          pickedIdx = altIdx;
        }
      }
    }

    const [chosen] = remaining.splice(pickedIdx, 1);
    placed.push({
      item: chosen.item,
      score: chosen.score,
      reason: formatReason(chosen, isWildcard),
      isWildcard: isWildcard || undefined,
    });
  }

  return placed;
}
