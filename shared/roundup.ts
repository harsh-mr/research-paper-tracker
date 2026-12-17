/**
 * Weekly AI research roundup synthesis & topic-level RSS 2.0 rendering.
 *
 * Strictly uses valid, published public decks (`data/daily-decks.json`) and
 * curated tech items (`data/tech-decks.json`) — never personal watches, reading
 * history, emails, or private library state.
 *
 * Pure functions only; safe for Cloudflare Pages Functions, Vite dev server,
 * and unit tests without DOM globals.
 */
import type { DailyDecksFile, DeckSlide, PaperDeck } from '../src/types/paper.ts';
import {
  arxivAbsUrl,
  buildBreadcrumbList,
  classifyDeckCodeStatus,
  deckHasBenchmark,
  deckHasCode,
  deckTitle,
  DEFAULT_OG_IMAGE,
  DEFAULT_OG_IMAGE_ALT,
  escapeHtml,
  escapeXml,
  isHttpsUrl,
  isTechPostId,
  jsonLdScript,
  markdownLinkText,
  normalizeArxivId,
  paperPath,
  paperUrl,
  plain,
  postUrl,
  SEO_COLLECTION_PAGES,
  SITE_NAME,
  SITE_ORIGIN,
  sortedTechItems,
  STATIC_STYLE,
  techItemDescription,
  techItemTitle,
  topicPathForName,
  toRfc2822Date,
  truncate,
  type CuratedTechFile,
  type CuratedTechItem,
  type DeckCodeStatus,
  type SeoCollectionPage,
} from './seo.ts';

const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/;

export interface WeeklyRoundupOptions {
  weekEnding?: string;
  nowMs?: number;
  maxItems?: number;
}

export interface WeeklyRoundupEntry {
  arxivId: string;
  title: string;
  topic: string;
  publishedDate: string;
  generatedAt: string;
  finding: string;
  limitation: string;
  sourceUrl: string;
  briefingUrl: string;
  codeStatus: DeckCodeStatus;
  orgName?: string;
}

export interface WeeklyRoundup {
  startDate: string;
  endDate: string;
  latestDeckDate: string | null;
  isStale: boolean;
  totalInWindow: number;
  entries: WeeklyRoundupEntry[];
}

interface ParsedDeckRecord {
  deck: PaperDeck;
  canonicalId: string;
  publishedDate: string;
  generatedAtMs: number;
  versionNum: number;
  richness: number;
}

function parseStrictCalendarDateMs(dateStr: string): number | null {
  const m = dateStr.trim().match(ISO_DATE_RE);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, month - 1, day);
  const dt = new Date(ms);
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

export function isValidWeeklyDate(dateStr: string): boolean {
  return parseStrictCalendarDateMs(dateStr) !== null;
}

function parseDeckGeneratedAt(raw: unknown): { ms: number; dateStr: string } | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const prefix = trimmed.match(ISO_PREFIX_RE);
  if (!prefix) return null;
  const dateOnly = `${prefix[1]}-${prefix[2]}-${prefix[3]}`;
  const calendarMs = parseStrictCalendarDateMs(dateOnly);
  if (calendarMs === null) return null;
  if (trimmed.length === 10) {
    return { ms: calendarMs, dateStr: dateOnly };
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return { ms: parsed, dateStr: new Date(parsed).toISOString().slice(0, 10) };
}

function addUtcDays(dateStr: string, deltaDays: number): string {
  const baseMs = parseStrictCalendarDateMs(dateStr);
  if (baseMs === null) return dateStr;
  return new Date(baseMs + deltaDays * DAY_MS).toISOString().slice(0, 10);
}

function parseArxivVersionNumber(arxivId: string): number {
  const m = arxivId.trim().match(/v(\d+)$/i);
  return m?.[1] ? Number.parseInt(m[1], 10) : 0;
}

function computeDeckRichness(deck: PaperDeck): number {
  let score = Array.isArray(deck.slides) ? deck.slides.length * 10 : 0;
  if (deckHasBenchmark(deck)) score += 30;
  if (deckHasCode(deck)) score += 15;
  if (plain(deck.paperTitle)) score += 5;
  if (Array.isArray(deck.authors) && deck.authors.length > 0) score += 3;
  if (plain(deck.builder?.code)) score += 3;
  if (plain(deck.builder?.catch)) score += 3;
  if (plain(deck.orgName)) score += 2;
  if (Array.isArray(deck.evidence) && deck.evidence.length > 0) score += 2;
  return score;
}

function isPublishedPublicDeck(raw: unknown): raw is PaperDeck {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const candidate = raw as PaperDeck & {
    draft?: unknown;
    isDraft?: unknown;
    published?: unknown;
    status?: unknown;
    visibility?: unknown;
  };
  if (
    candidate.draft === true ||
    candidate.isDraft === true ||
    candidate.published === false ||
    candidate.status === 'draft' ||
    candidate.visibility === 'private'
  ) {
    return false;
  }
  if (typeof candidate.arxivId !== 'string' || candidate.arxivId.trim().length === 0) {
    return false;
  }
  if (isTechPostId(candidate.arxivId)) return false;
  if (typeof candidate.gist !== 'string' || plain(candidate.gist).length === 0) {
    return false;
  }
  if (!Array.isArray(candidate.slides) || candidate.slides.length === 0) {
    return false;
  }
  return parseDeckGeneratedAt(candidate.generatedAt) !== null;
}

/**
 * Extracts validated, published public decks and deduplicates arXiv versions
 * (`2612.17181v1` and `2612.17181v2` -> canonical `2612.17181`), keeping the
 * newest/richest deck. Sorted newest-first deterministically.
 */
function collectValidDeduplicatedRecords(
  decksFile: DailyDecksFile | null | undefined,
): ParsedDeckRecord[] {
  const byCanonical = new Map<string, ParsedDeckRecord>();
  const rawDecks = decksFile?.decks;
  if (!rawDecks || typeof rawDecks !== 'object') return [];

  for (const rawDeck of Object.values(rawDecks)) {
    if (!isPublishedPublicDeck(rawDeck)) continue;
    const parsedDate = parseDeckGeneratedAt(rawDeck.generatedAt);
    if (!parsedDate) continue;

    const canonicalId = normalizeArxivId(rawDeck.arxivId);
    if (!canonicalId) continue;

    const record: ParsedDeckRecord = {
      deck: { ...rawDeck, arxivId: canonicalId },
      canonicalId,
      publishedDate: parsedDate.dateStr,
      generatedAtMs: parsedDate.ms,
      versionNum: parseArxivVersionNumber(rawDeck.arxivId),
      richness: computeDeckRichness(rawDeck),
    };

    const existing = byCanonical.get(canonicalId);
    if (!existing) {
      byCanonical.set(canonicalId, record);
      continue;
    }

    const candidateWins =
      record.generatedAtMs > existing.generatedAtMs ||
      (record.generatedAtMs === existing.generatedAtMs &&
        (record.versionNum > existing.versionNum ||
          (record.versionNum === existing.versionNum &&
            (record.richness > existing.richness ||
              (record.richness === existing.richness &&
                rawDeck.arxivId.localeCompare(existing.deck.arxivId) > 0)))));
    if (candidateWins) {
      byCanonical.set(canonicalId, record);
    }
  }

  return Array.from(byCanonical.values()).sort(
    (a, b) =>
      b.generatedAtMs - a.generatedAtMs || a.canonicalId.localeCompare(b.canonicalId),
  );
}

/** Canonical, version-deduplicated public decks (newest first). */
export function deduplicateValidDecks(
  decksFile: DailyDecksFile | null | undefined,
): PaperDeck[] {
  return collectValidDeduplicatedRecords(decksFile).map((r) => r.deck);
}

function ensureSentenceEnding(text: string): string {
  const clean = plain(text);
  if (!clean) return '';
  return /[.!?]["”’)]*$/.test(clean) ? clean : `${clean}.`;
}

function buildEntryFinding(deck: PaperDeck): string {
  const rawGist = plain(deck.gist);
  const gistSentence = ensureSentenceEnding(
    rawGist.length > 260 ? truncate(rawGist, 260) : rawGist,
  );
  const cover = deck.slides.find(
    (s): s is Extract<DeckSlide, { type: 'cover' }> => s.type === 'cover',
  );
  if (!cover?.metric?.value) return gistSentence;

  const metricVal = plain(cover.metric.value);
  const metricLabel = plain(cover.metric.label);
  const metricBaseline = plain(cover.metric.baseline);
  if (!metricVal || gistSentence.toLowerCase().includes(metricVal.toLowerCase())) {
    return gistSentence;
  }
  const metricText = [metricVal, metricLabel, metricBaseline ? `(${metricBaseline})` : '']
    .filter(Boolean)
    .join(' ');
  return `${gistSentence} Key result: ${metricText}.`;
}

function buildEntryLimitation(deck: PaperDeck): string {
  const builderCatch = plain(deck.builder?.catch);
  if (builderCatch) return builderCatch;
  const catchSlide = deck.slides.find(
    (s): s is Extract<DeckSlide, { type: 'catch' }> => s.type === 'catch',
  );
  const firstLim = catchSlide?.limitations?.[0];
  if (firstLim) {
    const lead = plain(firstLim.lead);
    const text = plain(firstLim.text);
    if (lead && text) return `${lead}: ${text}`;
    if (text) return text;
    if (lead) return lead;
  }
  return 'See full briefing for scope and limitations.';
}

function computeRoundupQualityScore(record: ParsedDeckRecord): number {
  const { deck } = record;
  const cover = deck.slides.find(
    (s): s is Extract<DeckSlide, { type: 'cover' }> => s.type === 'cover',
  );
  const hasVisual = deck.slides.some((s) => s.type === 'visual');
  return (
    (deckHasBenchmark(deck) ? 4 : 0) +
    (deckHasCode(deck) ? 3 : 0) +
    (cover?.metric?.value ? 2 : 0) +
    (hasVisual ? 1 : 0) +
    Math.min(deck.slides.length, 12) * 0.05
  );
}

export function buildWeeklyRoundup(
  decksFile: DailyDecksFile | null | undefined,
  options: WeeklyRoundupOptions = {},
): WeeklyRoundup {
  const nowMs = options.nowMs ?? Date.now();
  const maxItems =
    typeof options.maxItems === 'number' && Number.isFinite(options.maxItems)
      ? Math.max(0, Math.floor(options.maxItems))
      : 7;

  const now = new Date(nowMs);
  const todayUtc = now.toISOString().slice(0, 10);
  const todayStartUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  const records = collectValidDeduplicatedRecords(decksFile);
  const latestDeckDate = records[0]?.publishedDate ?? null;

  let endDate: string;
  if (options.weekEnding !== undefined) {
    if (!isValidWeeklyDate(options.weekEnding)) {
      throw new Error(`Invalid weekEnding date: ${options.weekEnding}`);
    }
    endDate = options.weekEnding;
  } else {
    endDate = latestDeckDate ?? todayUtc;
  }
  const startDate = addUtcDays(endDate, -6);

  const latestDayMs = latestDeckDate ? parseStrictCalendarDateMs(latestDeckDate) : null;
  const endDayMs = parseStrictCalendarDateMs(endDate)!;
  const isStale =
    (latestDayMs !== null && todayStartUtcMs - latestDayMs > 7 * DAY_MS) ||
    (records.length > 0 && todayStartUtcMs - endDayMs > 7 * DAY_MS);

  const inWindow = records.filter(
    (r) => r.publishedDate >= startDate && r.publishedDate <= endDate,
  );

  // Group by topic and round-robin pick top-scoring entries per topic
  const byTopic = new Map<string, Array<{ record: ParsedDeckRecord; score: number }>>();
  for (const record of inWindow) {
    const topic = plain(record.deck.topic) || 'AI Research';
    const list = byTopic.get(topic) ?? [];
    list.push({ record, score: computeRoundupQualityScore(record) });
    byTopic.set(topic, list);
  }

  for (const list of byTopic.values()) {
    list.sort(
      (a, b) =>
        b.score - a.score ||
        b.record.generatedAtMs - a.record.generatedAtMs ||
        a.record.canonicalId.localeCompare(b.record.canonicalId),
    );
  }

  const orderedTopics = Array.from(byTopic.entries())
    .sort(
      (a, b) =>
        b[1][0].score - a[1][0].score ||
        b[1][0].record.generatedAtMs - a[1][0].record.generatedAtMs ||
        a[0].localeCompare(b[0]),
    )
    .map(([, list]) => list);

  const picked: ParsedDeckRecord[] = [];
  let round = 0;
  while (picked.length < maxItems) {
    let addedInRound = false;
    for (const bucket of orderedTopics) {
      if (picked.length >= maxItems) break;
      if (round < bucket.length) {
        picked.push(bucket[round].record);
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }

  picked.sort(
    (a, b) =>
      b.generatedAtMs - a.generatedAtMs || a.canonicalId.localeCompare(b.canonicalId),
  );

  const entries: WeeklyRoundupEntry[] = picked.map((r) => {
    const orgName = plain(r.deck.orgName) || undefined;
    return {
      arxivId: r.canonicalId,
      title: deckTitle(r.deck),
      topic: plain(r.deck.topic) || 'AI Research',
      publishedDate: r.publishedDate,
      generatedAt: r.deck.generatedAt,
      finding: buildEntryFinding(r.deck),
      limitation: buildEntryLimitation(r.deck),
      sourceUrl: arxivAbsUrl(r.canonicalId),
      briefingUrl: paperUrl(r.canonicalId),
      codeStatus: classifyDeckCodeStatus(r.deck),
      ...(orgName ? { orgName } : {}),
    };
  });

  return {
    startDate,
    endDate,
    latestDeckDate,
    isStale,
    totalInWindow: inWindow.length,
    entries,
  };
}

export function listWeeklyEditionDates(
  decksFile: DailyDecksFile | null | undefined,
  maxEditions = 4,
): string[] {
  if (maxEditions <= 0) return [];
  const records = collectValidDeduplicatedRecords(decksFile);
  if (records.length === 0) return [];

  const editions: string[] = [];
  let cursorIdx = 0;
  while (cursorIdx < records.length && editions.length < maxEditions) {
    const editionEnd = records[cursorIdx].publishedDate;
    editions.push(editionEnd);
    const editionStart = addUtcDays(editionEnd, -6);
    while (cursorIdx < records.length && records[cursorIdx].publishedDate >= editionStart) {
      cursorIdx += 1;
    }
  }
  return editions;
}

function weeklyPageHeading(roundup: WeeklyRoundup): string {
  const prefix = roundup.isStale
    ? 'Weekly AI Research Roundup — Archive Edition'
    : 'Weekly AI Research Roundup';
  return `${prefix} (${roundup.startDate} to ${roundup.endDate})`;
}

export function renderWeeklyHead(roundup: WeeklyRoundup): string {
  const canonicalUrl = `${SITE_ORIGIN}/weekly/${roundup.endDate}`;
  const heading = weeklyPageHeading(roundup);
  const title = `${heading} | ${SITE_NAME}`;
  const rawDesc = roundup.entries.length
    ? roundup.isStale
      ? `Archive AI research roundup covering ${roundup.startDate} to ${roundup.endDate}: ${roundup.entries.length} briefings with findings, caveats, and code status.`
      : `Weekly AI research roundup covering ${roundup.startDate} to ${roundup.endDate}: ${roundup.entries.length} curated briefings across topics with measured findings, caveats, and code status.`
    : `Weekly AI research roundup for ${roundup.startDate} to ${roundup.endDate} on ${SITE_NAME}.`;
  const description = truncate(rawDesc, 160);

  const collectionSchema = {
    '@type': 'CollectionPage',
    name: heading,
    description: rawDesc,
    url: canonicalUrl,
    inLanguage: 'en',
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: roundup.entries.length,
      itemListElement: roundup.entries.map((entry, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: entry.title,
        url: entry.briefingUrl,
      })),
    },
  };

  const breadcrumbs = buildBreadcrumbList([
    { name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    { name: 'Weekly Roundup', url: `${SITE_ORIGIN}/weekly` },
    { name: roundup.endDate, url: canonicalUrl },
  ]);

  const graph = {
    '@context': 'https://schema.org',
    '@graph': [collectionSchema, breadcrumbs],
  };

  return [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    `<link rel="alternate" type="application/rss+xml" title="Quanta Feed Weekly Roundup RSS" href="${SITE_ORIGIN}/weekly/rss.xml" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${DEFAULT_OG_IMAGE}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(DEFAULT_OG_IMAGE_ALT)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${DEFAULT_OG_IMAGE}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(DEFAULT_OG_IMAGE_ALT)}" />`,
    jsonLdScript(graph),
  ].join('\n    ');
}

export function renderWeeklyBody(
  roundup: WeeklyRoundup,
  editionDates: string[] = [],
): string {
  const navLinks = [
    ...SEO_COLLECTION_PAGES.map(
      (p) => `<a href="${escapeHtml(p.path)}">${escapeHtml(p.label)}</a>`,
    ),
    '<a href="/weekly">Weekly Roundup</a>',
  ].join(' · ');

  const heading = weeklyPageHeading(roundup);
  const staleNotice = roundup.isStale
    ? `<p><strong>Archive edition:</strong> ${
        roundup.latestDeckDate
          ? `Latest published briefing is from <time datetime="${escapeHtml(roundup.latestDeckDate)}">${escapeHtml(roundup.latestDeckDate)}</time> (older than 7 days).`
          : 'This edition is from an older archive window.'
      }</p>`
    : '';

  const entriesHtml = roundup.entries.length
    ? `<section><h2>Curated highlights (${roundup.entries.length} of ${roundup.totalInWindow} in window)</h2><ul>${roundup.entries
        .map((entry) => {
          const topicHref = topicPathForName(entry.topic);
          const orgPart = entry.orgName ? ` · ${escapeHtml(entry.orgName)}` : '';
          return (
            `<li>` +
            `<h3><a href="${escapeHtml(paperPath(entry.arxivId))}">${escapeHtml(entry.title)}</a></h3>` +
            `<p><a href="${escapeHtml(topicHref)}">${escapeHtml(entry.topic)}</a>${orgPart} · ` +
            `<time datetime="${escapeHtml(entry.publishedDate)}">${escapeHtml(entry.publishedDate)}</time> · ` +
            `<strong>${escapeHtml(entry.codeStatus)}</strong> · ` +
            `<a href="${escapeHtml(entry.sourceUrl)}" rel="noopener noreferrer">arXiv:${escapeHtml(entry.arxivId)}</a></p>` +
            `<p>${escapeHtml(entry.finding)}</p>` +
            `<p><strong>Catch:</strong> ${escapeHtml(entry.limitation)}</p>` +
            `</li>`
          );
        })
        .join('')}</ul></section>`
    : `<p>No published paper briefings matched the 7-day window from ${escapeHtml(roundup.startDate)} to ${escapeHtml(roundup.endDate)}.</p>`;

  const editionsHtml =
    editionDates.length > 0
      ? `<section><h2>Recent editions</h2><p>${editionDates
          .map((d) => `<a href="/weekly/${escapeHtml(d)}">${escapeHtml(d)}</a>`)
          .join(' · ')}</p></section>`
      : '';

  return [
    STATIC_STYLE,
    '<main class="qf-static">',
    `<nav aria-label="Quanta Feed sections"><p><a href="/">${SITE_NAME}</a> · ${navLinks}</p></nav>`,
    `<h1>${escapeHtml(heading)}</h1>`,
    `<p class="qf-gist">Seven-day digest across AI frontiers covering ${escapeHtml(roundup.startDate)} through ${escapeHtml(roundup.endDate)} with key findings, caveats, and implementation availability.</p>`,
    staleNotice,
    '<p><a href="/weekly/rss.xml">Weekly Roundup RSS feed</a> · <a href="/papers">All AI paper briefings</a> · <a href="/topics">Browse by topic</a></p>',
    entriesHtml,
    editionsHtml,
    '</main>',
  ].join('');
}

const WEEKLY_THEME_STYLE =
  '<style>' +
  ':root{--bg:#f6f5f0;--ink:#141413;--ink-muted:#65635b;--accent:#d64218;--border:#ddd9ce}' +
  'html[data-theme="dark"]{--bg:#0e0f11;--ink:#f2f0ea;--ink-muted:#a3a098;--accent:#f06a43;--border:#2a2c31}' +
  'html,body{margin:0;padding:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
  '.qf-static{max-width:740px;margin:0 auto;padding:32px 20px 64px;line-height:1.6}' +
  '.qf-static a{text-underline-offset:2px}' +
  '</style>';

const WEEKLY_THEME_SCRIPT =
  '<script>(function(){try{var s=localStorage.getItem("offprint_theme");var t=s==="dark"||s==="light"?s:window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t;}catch(e){document.documentElement.dataset.theme="light";}})();</script>';

/**
 * Complete standalone HTML document for `/weekly` and `/weekly/<YYYY-MM-DD>`.
 * Intentionally does NOT boot the React SPA bundle so Googlebot WRS and human readers
 * see the full weekly roundup without getting redirected or replaced by the Briefs home view.
 */
export function renderWeeklyDocument(
  roundup: WeeklyRoundup,
  editionDates: string[] = [],
): string {
  return [
    '<!doctype html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="UTF-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />',
    `    ${renderWeeklyHead(roundup)}`,
    '    <link rel="sitemap" type="application/xml" title="Sitemap" href="/sitemap.xml" />',
    '    <link rel="icon" href="/favicon.ico" sizes="any" />',
    '    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
    '    <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />',
    `    ${WEEKLY_THEME_STYLE}`,
    `    ${WEEKLY_THEME_SCRIPT}`,
    '  </head>',
    '  <body>',
    `    ${renderWeeklyBody(roundup, editionDates)}`,
    '  </body>',
    '</html>',
    '',
  ].join('\n');
}

export function renderWeeklyMarkdown(roundup: WeeklyRoundup): string {
  const heading = weeklyPageHeading(roundup);
  const canonicalUrl = `${SITE_ORIGIN}/weekly/${roundup.endDate}`;
  const lines: string[] = [
    `# ${heading}`,
    '',
    `Canonical URL: ${canonicalUrl}`,
    `RSS feed: ${SITE_ORIGIN}/weekly/rss.xml`,
    `Window: ${roundup.startDate} to ${roundup.endDate} (${roundup.entries.length} selected of ${roundup.totalInWindow})`,
  ];

  if (roundup.isStale) {
    lines.push(
      `Archive notice: Latest published briefing is from ${roundup.latestDeckDate ?? roundup.endDate} (older than 7 days).`,
    );
  }
  lines.push('');

  if (roundup.entries.length === 0) {
    lines.push(
      `No published paper briefings matched the window ${roundup.startDate} to ${roundup.endDate}.`,
      '',
    );
    return lines.join('\n');
  }

  for (const entry of roundup.entries) {
    lines.push(`## [${markdownLinkText(entry.title)}](${entry.briefingUrl})`);
    lines.push(
      `- Topic: ${entry.topic} | Date: ${entry.publishedDate} | Code: ${entry.codeStatus}${
        entry.orgName ? ` | Org: ${entry.orgName}` : ''
      }`,
    );
    lines.push(`- Source: ${entry.sourceUrl} (arXiv:${entry.arxivId})`);
    lines.push(`- Finding: ${entry.finding}`);
    lines.push(`- Limitation: ${entry.limitation}`);
    lines.push('');
  }

  return lines.join('\n');
}

export function renderWeeklyRssXml(
  decksFile: DailyDecksFile | null | undefined,
  options: WeeklyRoundupOptions = {},
): string {
  const roundup = buildWeeklyRoundup(decksFile, options);
  const fallbackNow = new Date(options.nowMs ?? Date.now());
  const channelTitle = roundup.isStale
    ? `${SITE_NAME} Weekly Roundup — Archive (${roundup.startDate} to ${roundup.endDate})`
    : `${SITE_NAME} Weekly Roundup (${roundup.startDate} to ${roundup.endDate})`;
  const channelDesc = roundup.isStale
    ? `Archive AI research roundup covering ${roundup.startDate} to ${roundup.endDate} with measured findings, caveats, and code status.`
    : `Curated 7-day AI research roundup covering ${roundup.startDate} to ${roundup.endDate} with measured findings, caveats, and code status.`;

  const seenGuids = new Set<string>();
  const itemsXml: string[] = [];

  for (const entry of roundup.entries) {
    const guid = paperUrl(entry.arxivId);
    if (seenGuids.has(guid)) continue;
    seenGuids.add(guid);

    const description = `${entry.finding} Limitation: ${entry.limitation} (${entry.codeStatus} · arXiv:${entry.arxivId})`;
    itemsXml.push(
      [
        '    <item>',
        `      <title>${escapeXml(entry.title)}</title>`,
        `      <link>${escapeXml(guid)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(guid)}</guid>`,
        `      <pubDate>${escapeXml(toRfc2822Date(entry.generatedAt || entry.publishedDate, fallbackNow))}</pubDate>`,
        `      <category>${escapeXml(entry.topic)}</category>`,
        `      <description>${escapeXml(description)}</description>`,
        '    </item>',
      ].join('\n'),
    );
  }

  const lastBuildIso =
    roundup.entries[0]?.generatedAt ||
    (roundup.latestDeckDate ? `${roundup.latestDeckDate}T00:00:00Z` : undefined) ||
    `${roundup.endDate}T00:00:00Z`;
  const lastBuild = toRfc2822Date(lastBuildIso, fallbackNow);

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(channelTitle)}</title>`,
    `    <link>${SITE_ORIGIN}/weekly</link>`,
    `    <atom:link href="${SITE_ORIGIN}/weekly/rss.xml" rel="self" type="application/rss+xml" />`,
    `    <description>${escapeXml(channelDesc)}</description>`,
    '    <language>en-us</language>',
    `    <lastBuildDate>${escapeXml(lastBuild)}</lastBuildDate>`,
    ...(itemsXml.length ? [itemsXml.join('\n')] : []),
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

interface TopicRssItem {
  title: string;
  link: string;
  guid: string;
  description: string;
  category: string;
  isoDate: string;
}

function matchesCollectionForRss(
  page: SeoCollectionPage,
  deck: PaperDeck | null,
  techItem: CuratedTechItem | null,
): boolean {
  if (page.kind === 'vertical') {
    if (page.filterValue === 'papers') return Boolean(deck);
    if (page.filterValue === 'tech') return Boolean(techItem);
    return true;
  }
  if (page.kind === 'lens') {
    if (page.filterValue === 'open-code') {
      if (deck) return deckHasCode(deck);
      if (techItem) {
        return Boolean(
          isHttpsUrl(techItem.githubRepo) &&
            (!techItem.deck || classifyDeckCodeStatus(techItem.deck) !== 'Resource list'),
        );
      }
      return false;
    }
    if (page.filterValue === 'benchmarks') {
      if (deck) return deckHasBenchmark(deck);
      if (techItem?.deck) return deckHasBenchmark(techItem.deck);
      return false;
    }
    return false;
  }
  // kind === 'topic'
  if (page.filterValue === 'Tech & Labs') {
    return Boolean(techItem);
  }
  const target = page.filterValue.toLowerCase();
  if (deck) return plain(deck.topic).toLowerCase() === target;
  if (techItem) return plain(techItem.deck?.topic).toLowerCase() === target;
  return false;
}

export function renderTopicRssXml(
  page: SeoCollectionPage,
  decksFile: DailyDecksFile | null | undefined,
  techFile?: CuratedTechFile | null | undefined,
  limit = 40,
): string {
  const now = new Date();
  const safeLimit =
    typeof limit === 'number' && Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 40;
  const decks = deduplicateValidDecks(decksFile);
  const techItems = sortedTechItems(techFile);

  const entries: TopicRssItem[] = [];
  const seenGuids = new Set<string>();

  for (const deck of decks) {
    if (!matchesCollectionForRss(page, deck, null)) continue;
    const guid = paperUrl(deck.arxivId);
    if (seenGuids.has(guid)) continue;
    seenGuids.add(guid);

    const cover = deck.slides.find((s) => s.type === 'cover');
    const metricPrefix =
      cover && cover.type === 'cover' && cover.metric?.value
        ? `[${plain(cover.metric.value)}] `
        : '';
    const orgSuffix = plain(deck.orgName) ? ` · ${plain(deck.orgName)}` : '';
    entries.push({
      title: deckTitle(deck),
      link: guid,
      guid,
      description: `${metricPrefix}${plain(deck.gist)} (arXiv:${deck.arxivId}${orgSuffix})`,
      category: plain(deck.topic) || page.label,
      isoDate: deck.generatedAt || decksFile?.updatedAt || now.toISOString(),
    });
  }

  for (const item of techItems) {
    if (!matchesCollectionForRss(page, null, item)) continue;
    const guid = postUrl(item.id);
    if (seenGuids.has(guid)) continue;
    seenGuids.add(guid);

    entries.push({
      title: techItemTitle(item),
      link: guid,
      guid,
      description: `${techItemDescription(item)} (${plain(item.sourceName) || 'Tech News'})`,
      category: plain(item.deck?.topic) || plain(item.sourceName) || page.label,
      isoDate:
        item.deck?.generatedAt ||
        item.publishedDate ||
        techFile?.updatedAt ||
        now.toISOString(),
    });
  }

  entries.sort((a, b) => b.isoDate.localeCompare(a.isoDate) || a.guid.localeCompare(b.guid));

  const itemsXml = entries
    .slice(0, safeLimit)
    .map((entry) =>
      [
        '    <item>',
        `      <title>${escapeXml(entry.title)}</title>`,
        `      <link>${escapeXml(entry.link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(entry.guid)}</guid>`,
        `      <pubDate>${escapeXml(toRfc2822Date(entry.isoDate, now))}</pubDate>`,
        `      <category>${escapeXml(entry.category)}</category>`,
        `      <description>${escapeXml(entry.description)}</description>`,
        '    </item>',
      ].join('\n'),
    )
    .join('\n');

  const selfHref =
    page.kind === 'topic' ? `${SITE_ORIGIN}/topics/${page.slug}/rss.xml` : `${SITE_ORIGIN}/rss.xml`;
  const lastBuild = toRfc2822Date(
    entries[0]?.isoDate ?? decksFile?.updatedAt ?? techFile?.updatedAt,
    now,
  );

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(`${page.label} — ${SITE_NAME}`)}</title>`,
    `    <link>${escapeXml(`${SITE_ORIGIN}${page.path}`)}</link>`,
    `    <atom:link href="${escapeXml(selfHref)}" rel="self" type="application/rss+xml" />`,
    `    <description>${escapeXml(page.description)}</description>`,
    '    <language>en-us</language>',
    `    <lastBuildDate>${escapeXml(lastBuild)}</lastBuildDate>`,
    ...(itemsXml ? [itemsXml] : []),
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}
