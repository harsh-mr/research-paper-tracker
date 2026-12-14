import type {
  Paper,
  RadarWatch,
  TasteProfile,
  TasteSignalKind,
  TrendingPaper,
} from '../types/paper';
import type { PaperBriefing } from './deckBuilder';
import { DEFAULT_WATCHES } from '../data/seedData';
import { parseStrictPublishedMs } from './feedPulse';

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

export type FeedRankingPolicy = 'legacy' | 'balanced_v2';

export const FEED_RANKING_POLICY_KEY = 'quanta.feed_ranking_policy.v1';

export function loadFeedRankingPolicy(): FeedRankingPolicy {
  try {
    if (typeof window !== 'undefined' && typeof window.location?.search === 'string') {
      const qp = new URLSearchParams(window.location.search)
        .get('rank')
        ?.trim()
        .toLowerCase();
      if (qp === 'legacy' || qp === 'balanced_v2') {
        return qp;
      }
    }
  } catch {
    // ignore location access errors
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(FEED_RANKING_POLICY_KEY)?.trim().toLowerCase();
      if (saved === 'legacy' || saved === 'balanced_v2') {
        return saved;
      }
    }
  } catch {
    // ignore storage access errors
  }

  return 'balanced_v2';
}

export function saveFeedRankingPolicy(policy: FeedRankingPolicy): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(FEED_RANKING_POLICY_KEY, policy);
    }
  } catch {
    // ignore storage quota errors
  }
}

function canonicalFeedId(raw: string): string {
  return raw.trim().toLowerCase().replace(/^arxiv:/, '').replace(/v\d+$/, '');
}

type BalancedSourceGroup = 'paper' | 'hackernews' | 'lab_blog';
type BalancedAgeBand = '0-2d' | '3-7d' | '8d+';

function getBalancedSourceGroup(item: TrendingPaper): BalancedSourceGroup {
  if (item.sourceKind === 'hackernews') return 'hackernews';
  if (item.sourceKind === 'lab_blog') return 'lab_blog';
  return 'paper';
}

function getBalancedSourceKey(item: TrendingPaper): string {
  return (item.orgName || item.sourceName || item.sourceKind || 'paper')
    .trim()
    .toLowerCase();
}

function conservativeSourcePopularity(sourceGroup: BalancedSourceGroup, upvotes: number): number {
  const safeVotes = Math.max(0, Number.isFinite(upvotes) ? upvotes : 0);
  const scaled = sourceGroup === 'hackernews' ? safeVotes / 8 : safeVotes;
  return Math.min(12, Math.log1p(scaled) * 2.2);
}

export interface RankForYouParams {
  items: TrendingPaper[];
  briefingsById: Map<string, PaperBriefing>;
  tasteProfile: TasteProfile;
  savedPapers: Paper[];
  watches: RadarWatch[];
  sessionSeenSnapshot: Record<string, { count: number; lastSeenAt: string }>;
  followedTopics?: string[];
  policy?: FeedRankingPolicy;
  nowMs?: number;
}

export function rankForYouFeed({
  items,
  briefingsById,
  tasteProfile,
  savedPapers,
  watches,
  sessionSeenSnapshot,
  followedTopics = [],
  policy = 'legacy',
  nowMs = Date.now(),
}: RankForYouParams): RankedFeedEntry[] {
  const followedSet = new Set(
    (followedTopics ?? []).map((topic) => topic.trim()).filter(Boolean),
  );
  const mutedSet = new Set(tasteProfile.mutedArxivIds.map((id) => id.toLowerCase().trim()));
  const mutedCanonSet = new Set(
    tasteProfile.mutedArxivIds.map((id) => canonicalFeedId(id)).filter(Boolean),
  );
  const savedArxivSet = new Set(
    savedPapers
      .map((p) => p.arxivId?.toLowerCase().trim())
      .filter((id): id is string => Boolean(id)),
  );
  const savedCanonSet = new Set(
    savedPapers
      .map((p) => (p.arxivId ? canonicalFeedId(p.arxivId) : ''))
      .filter(Boolean),
  );

  const seenByCanon = new Map<string, { count: number; lastSeenAt: string }>();
  for (const [rawId, rec] of Object.entries(sessionSeenSnapshot)) {
    const canon = canonicalFeedId(rawId);
    if (!canon) continue;
    const prev = seenByCanon.get(canon);
    if (!prev || rec.count > prev.count) {
      seenByCanon.set(canon, rec);
    }
  }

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
    sourceKey: string;
    sourceGroup: BalancedSourceGroup;
    ageBand: BalancedAgeBand;
    baseNonPopScore: number;
  }

  const scored: ScoredCandidate[] = [];
  const seenCanonIds = new Set<string>();

  for (const item of items) {
    const rawLowerId = item.arxivId.toLowerCase().trim();
    const canonId = canonicalFeedId(item.arxivId);

    if (policy === 'balanced_v2') {
      if (!canonId) continue;
      if (mutedSet.has(rawLowerId) || mutedCanonSet.has(canonId)) continue;
      if (seenCanonIds.has(canonId)) continue;
      seenCanonIds.add(canonId);
    } else if (mutedSet.has(rawLowerId)) {
      continue;
    }

    const briefing = briefingsById.get(item.arxivId);
    const isCurated = Boolean(briefing?.isCurated ?? item.deck);
    const hasVisuals = (briefing?.visuals.length ?? item.mediaUrls.length) > 0;
    const hasResultsTable = Boolean(
      briefing?.results || item.deck?.slides.some((s) => s.type === 'results'),
    );
    const hasMetric = Boolean(briefing?.metric);
    const stars = item.githubStars ?? 0;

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
    const rawInferred = topicDelta + kwSum + creatorDelta + codeAlign + demoAlign;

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

    // 4. Builder Preset Boost
    const builderBoost =
      preset === 'builder' ? (item.githubRepo ? 14 : 0) + (hasMetric ? 8 : 0) : 0;

    // 5. Anti-Fatigue Seen Decay (frozen per session snapshot)
    const seenRec =
      policy === 'balanced_v2'
        ? sessionSeenSnapshot[item.arxivId] ?? seenByCanon.get(canonId)
        : sessionSeenSnapshot[item.arxivId];
    const isSaved =
      policy === 'balanced_v2'
        ? savedArxivSet.has(rawLowerId) || savedCanonSet.has(canonId)
        : savedArxivSet.has(rawLowerId);
    const seenDecay = seenRec && !isSaved ? -6 * Math.min(3, seenRec.count) : 0;

    const sourceGroup = getBalancedSourceGroup(item);
    const sourceKey = getBalancedSourceKey(item);
    const explicitFollowBoost = followedSet.has(item.topic)
      ? policy === 'balanced_v2'
        ? 14
        : 11
      : 0;

    if (policy === 'balanced_v2') {
      const pubMs = parseStrictPublishedMs(item.publishedDate);
      const ageDays = pubMs !== null ? Math.max(0, (nowMs - pubMs) / 86_400_000) : 5;
      const ageBand: BalancedAgeBand = ageDays <= 2 ? '0-2d' : ageDays <= 7 ? '3-7d' : '8d+';

      const freshnessScore = 18 * Math.exp(-ageDays / 3.5);
      const evidenceQualityScore =
        (isCurated ? 7 : 0) +
        (hasResultsTable ? 4 : hasMetric ? 2 : 0) +
        (item.githubRepo ? 4 : 0) +
        (hasVisuals ? 2 : 0);

      const personalTasteScore = clamp(rawInferred, -12, 16) * tasteMult;
      const crossPollinationScore =
        ((matchedWatchName ? 11 : 0) + (matchedLibrary ? 8 : 0)) * personalMult;

      const baseNonPopScore =
        freshnessScore +
        evidenceQualityScore +
        explicitFollowBoost +
        personalTasteScore +
        crossPollinationScore +
        builderBoost +
        seenDecay;

      scored.push({
        item,
        score: baseNonPopScore,
        isCurated,
        stars,
        matchedWatchName,
        matchedLibrary,
        sourceKey,
        sourceGroup,
        ageBand,
        baseNonPopScore,
      });
    } else {
      // 1. Anti-Hype Utility Base (legacy)
      const pubMs = new Date(`${item.publishedDate.slice(0, 10)}T00:00:00Z`).getTime();
      const ageDays = Number.isFinite(pubMs) ? Math.max(0, (nowMs - pubMs) / 86_400_000) : 3;
      const utilityBase =
        Math.log1p(Math.max(0, item.upvotes)) * 8.5 +
        (isCurated ? 12 : 0) +
        (hasMetric ? 4 : 0) +
        (hasVisuals ? 4 : 0) +
        (stars > 0 ? Math.min(18, Math.log10(stars + 1) * 5.5) : item.githubRepo ? 4 : 0) -
        Math.min(12, ageDays * 0.45);

      const personalTasteScore = rawInferred * tasteMult;
      const crossPollinationScore =
        ((matchedWatchName ? 12 : 0) + (matchedLibrary ? 10 : 0)) * personalMult;

      const totalScore =
        utilityBase +
        personalTasteScore +
        crossPollinationScore +
        explicitFollowBoost +
        builderBoost +
        seenDecay;

      scored.push({
        item,
        score: totalScore,
        isCurated,
        stars,
        matchedWatchName,
        matchedLibrary,
        sourceKey,
        sourceGroup,
        ageBand: '0-2d',
        baseNonPopScore: totalScore,
      });
    }
  }

  if (policy === 'balanced_v2' && scored.length > 0) {
    const buckets = new Map<string, ScoredCandidate[]>();
    for (const cand of scored) {
      const key = `${cand.sourceGroup}:${cand.ageBand}`;
      const list = buckets.get(key);
      if (list) list.push(cand);
      else buckets.set(key, [cand]);
    }

    for (const bucket of buckets.values()) {
      if (bucket.length >= 4) {
        const votes = bucket.map((c) =>
          Math.max(0, Number.isFinite(c.item.upvotes) ? c.item.upvotes : 0),
        );
        const minVotes = Math.min(...votes);
        const maxVotes = Math.max(...votes);
        if (maxVotes > minVotes) {
          for (let i = 0; i < bucket.length; i++) {
            const v = votes[i];
            if (v <= 0) {
              bucket[i].score = bucket[i].baseNonPopScore;
              continue;
            }
            let lessCount = 0;
            let equalCount = 0;
            for (const other of votes) {
              if (other < v) lessCount++;
              else if (other === v) equalCount++;
            }
            const percentile = (lessCount + 0.5 * (equalCount - 1)) / (bucket.length - 1);
            bucket[i].score = bucket[i].baseNonPopScore + percentile * 14;
          }
        } else {
          for (let i = 0; i < bucket.length; i++) {
            const pop =
              maxVotes <= 0
                ? 0
                : conservativeSourcePopularity(bucket[i].sourceGroup, votes[i]);
            bucket[i].score = bucket[i].baseNonPopScore + pop;
          }
        }
      } else {
        for (const cand of bucket) {
          const pop = conservativeSourcePopularity(cand.sourceGroup, cand.item.upvotes);
          cand.score = cand.baseNonPopScore + pop;
        }
      }
    }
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

  // Greedy visual pacing + 20% Frontier Wildcards + Cold-Start Papers/Tech Top-3 Mix
  const isColdStart =
    policy === 'balanced_v2' &&
    tasteProfile.interactionCount === 0 &&
    followedSet.size === 0 &&
    activeWatches.length === 0 &&
    libraryTermWeights.size === 0 &&
    libraryAuthors.size === 0 &&
    Object.keys(sessionSeenSnapshot).length === 0;
  const remaining = [...scored];
  const placedCandidates: ScoredCandidate[] = [];
  const placed: RankedFeedEntry[] = [];

  const formatReason = (c: ScoredCandidate, isWildcard: boolean): string | undefined => {
    if (isWildcard) return 'Frontier pick';
    if (c.matchedWatchName) {
      return c.matchedWatchName.length <= 15
        ? `Radar · ${c.matchedWatchName}`
        : 'Radar match';
    }
    if (c.matchedLibrary) return 'Similar to Saved';
    if (followedSet.has(c.item.topic)) {
      return `Following ${c.item.topic}`;
    }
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
    let coldStartMixed = false;

    // On first-time cold start, ensure top 3 always mixes AI Papers + Tech when both exist
    if (isColdStart && slot === 2 && placedCandidates.length === 2) {
      const hasPaper = placedCandidates.some((c) => c.sourceGroup === 'paper');
      const hasTech = placedCandidates.some((c) => c.sourceGroup !== 'paper');
      const lastTopic1 = placedCandidates[1].item.topic;
      const lastTopic2 = placedCandidates[0].item.topic;
      const avoidTopic = lastTopic1 === lastTopic2 ? lastTopic1 : null;

      if (!hasPaper) {
        const paperDiffTopicIdx = avoidTopic
          ? remaining.findIndex(
              (c) => c.sourceGroup === 'paper' && c.item.topic !== avoidTopic,
            )
          : -1;
        const paperIdx =
          paperDiffTopicIdx >= 0
            ? paperDiffTopicIdx
            : remaining.findIndex((c) => c.sourceGroup === 'paper');
        if (paperIdx >= 0) {
          pickedIdx = paperIdx;
          coldStartMixed = true;
        }
      } else if (!hasTech) {
        const topScore = remaining[0].score;
        const techDiffTopicIdx = avoidTopic
          ? remaining.findIndex(
              (c) =>
                c.sourceGroup !== 'paper' &&
                c.item.topic !== avoidTopic &&
                topScore - c.score <= 20,
            )
          : -1;
        const techIdx =
          techDiffTopicIdx >= 0
            ? techDiffTopicIdx
            : remaining.findIndex(
                (c) => c.sourceGroup !== 'paper' && topScore - c.score <= 20,
              );
        if (techIdx >= 0) {
          pickedIdx = techIdx;
          coldStartMixed = true;
        }
      }
    }

    if (!coldStartMixed && dominantTopic && slot % 5 === 4) {
      const sourceStreak =
        policy === 'balanced_v2' &&
        placedCandidates.length >= 2 &&
        placedCandidates[placedCandidates.length - 1].sourceKey ===
          placedCandidates[placedCandidates.length - 2].sourceKey
          ? placedCandidates[placedCandidates.length - 1].sourceKey
          : null;

      const wildcardIdx =
        sourceStreak !== null
          ? (() => {
              const divIdx = remaining.findIndex(
                (c) =>
                  c.item.topic !== dominantTopic &&
                  c.sourceKey !== sourceStreak &&
                  (c.item.upvotes >= 10 || c.isCurated),
              );
              if (divIdx >= 0) return divIdx;
              return remaining.findIndex(
                (c) => c.item.topic !== dominantTopic && (c.item.upvotes >= 10 || c.isCurated),
              );
            })()
          : remaining.findIndex(
              (c) => c.item.topic !== dominantTopic && (c.item.upvotes >= 10 || c.isCurated),
            );
      if (wildcardIdx >= 0) {
        pickedIdx = wildcardIdx;
        isWildcard = true;
      }
    }

    if (!coldStartMixed && !isWildcard && placedCandidates.length >= 2) {
      const lastTopic1 = placedCandidates[placedCandidates.length - 1].item.topic;
      const lastTopic2 = placedCandidates[placedCandidates.length - 2].item.topic;
      const top = remaining[0];
      const needTopicBreak = lastTopic1 === lastTopic2 && top.item.topic === lastTopic1;

      if (policy === 'balanced_v2') {
        const lastSource1 = placedCandidates[placedCandidates.length - 1].sourceKey;
        const lastSource2 = placedCandidates[placedCandidates.length - 2].sourceKey;
        const needSourceBreak = lastSource1 === lastSource2 && top.sourceKey === lastSource1;

        if (needTopicBreak && needSourceBreak) {
          const bothIdx = remaining.findIndex(
            (c) =>
              c.item.topic !== lastTopic1 &&
              c.sourceKey !== lastSource1 &&
              top.score - c.score <= 10,
          );
          if (bothIdx > 0) {
            pickedIdx = bothIdx;
          } else {
            const sourceAltIdx = remaining.findIndex(
              (c) => c.sourceKey !== lastSource1 && top.score - c.score <= 10,
            );
            if (sourceAltIdx > 0) {
              pickedIdx = sourceAltIdx;
            } else {
              const topicAltIdx = remaining.findIndex(
                (c) => c.item.topic !== lastTopic1 && top.score - c.score <= 18,
              );
              if (topicAltIdx > 0) {
                pickedIdx = topicAltIdx;
              }
            }
          }
        } else if (needSourceBreak) {
          const bothIdx =
            lastTopic1 === lastTopic2
              ? remaining.findIndex(
                  (c) =>
                    c.sourceKey !== lastSource1 &&
                    c.item.topic !== lastTopic1 &&
                    top.score - c.score <= 10,
                )
              : -1;
          if (bothIdx > 0) {
            pickedIdx = bothIdx;
          } else {
            const altIdx = remaining.findIndex(
              (c) => c.sourceKey !== lastSource1 && top.score - c.score <= 10,
            );
            if (altIdx > 0) {
              pickedIdx = altIdx;
            }
          }
        } else if (needTopicBreak) {
          const bothIdx =
            lastSource1 === lastSource2
              ? remaining.findIndex(
                  (c) =>
                    c.item.topic !== lastTopic1 &&
                    c.sourceKey !== lastSource1 &&
                    top.score - c.score <= 18,
                )
              : -1;
          if (bothIdx > 0) {
            pickedIdx = bothIdx;
          } else {
            const altIdx = remaining.findIndex(
              (c) => c.item.topic !== lastTopic1 && top.score - c.score <= 18,
            );
            if (altIdx > 0) {
              pickedIdx = altIdx;
            }
          }
        }
      } else if (needTopicBreak) {
        const altIdx = remaining.findIndex(
          (c) => c.item.topic !== lastTopic1 && top.score - c.score <= 18,
        );
        if (altIdx > 0) {
          pickedIdx = altIdx;
        }
      }
    }

    const [chosen] = remaining.splice(pickedIdx, 1);
    placedCandidates.push(chosen);
    placed.push({
      item: chosen.item,
      score: chosen.score,
      reason: formatReason(chosen, isWildcard),
      isWildcard: isWildcard || undefined,
    });
  }

  return placed;
}
