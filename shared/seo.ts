/**
 * Server-side SEO / AEO rendering for the single-page app shell.
 *
 * The React app mounts into an empty `<div id="root">`, so crawlers that do not run
 * JavaScript (most AI answer-engine bots) would otherwise see only the default title.
 * These helpers turn the shell into a real page per URL:
 *   - `/?paper=<arxivId>` gets the briefing's own title, description, canonical URL,
 *     Open Graph tags, Article JSON-LD and the full briefing as static HTML.
 *   - `/` gets a static intro plus links to every current briefing.
 * React's `createRoot` replaces the static markup when the app boots.
 *
 * Used by `functions/_middleware.ts` (Cloudflare Pages), `functions/llms.txt.ts`
 * and the Vite dev mirror in `vite.config.ts`. Pure string functions only.
 */
import type { DailyDecksFile, DeckSlide, PaperDeck } from '../src/types/paper.ts';
import { stripLatex } from '../src/services/paperSummary.ts';

export const SITE_ORIGIN = 'https://quantafeed.com';
export const SITE_NAME = 'Quanta Feed';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og-image.png`;
export const DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/daily-decks.json';
export const SITE_SUMMARY =
  'Quanta Feed turns new AI research papers from arXiv and Hugging Face into plain-English visual briefings: the problem, the method, key results against named baselines, and the limitations. It also has an arXiv radar, a local-first reading library with BibTeX export, and a citation graph. No account needed.';

/** Markers in index.html around the tags that change per URL. */
export const SEO_START = '<!-- seo:start -->';
export const SEO_END = '<!-- seo:end -->';
const EMPTY_ROOT = '<div id="root"></div>';

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function plain(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

/** arXiv titles can carry inline LaTeX; curated deck prose does not (and uses literal `$` for prices). */
function titleText(value: string | undefined): string {
  return plain(stripLatex(value ?? ''));
}

/** Escaped plain text, safe inside element content and attribute values. */
function t(value: string | undefined): string {
  return escapeHtml(plain(value));
}

export function truncate(value: string, max = 160): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s,;:.–—-]+$/, '')}…`;
}

function normalizeArxivId(id: string): string {
  return id.trim().replace(/^arxiv:/i, '').replace(/v\d+$/i, '');
}

export function paperPath(arxivId: string): string {
  return `/?paper=${encodeURIComponent(arxivId)}`;
}

export function paperUrl(arxivId: string): string {
  return `${SITE_ORIGIN}${paperPath(arxivId)}`;
}

function arxivAbsUrl(arxivId: string): string {
  return `https://arxiv.org/abs/${encodeURIComponent(arxivId)}`;
}

function isHttpsUrl(value: string | undefined): value is string {
  return typeof value === 'string' && /^https:\/\/[^\s"'<>]+$/.test(value);
}

/** Decks newest first, each with a usable arXiv id. */
export function sortedDecks(file: DailyDecksFile | null | undefined): PaperDeck[] {
  return Object.entries(file?.decks ?? {})
    .map(([key, deck]) => ({ ...deck, arxivId: (deck?.arxivId || key || '').trim() }))
    .filter((deck) => deck.arxivId && Array.isArray(deck.slides))
    .sort((a, b) => (b.generatedAt || '').localeCompare(a.generatedAt || ''));
}

export function findDeck(decks: PaperDeck[], requestedId: string): PaperDeck | undefined {
  const wanted = normalizeArxivId(requestedId);
  if (!wanted) return undefined;
  return decks.find((deck) => normalizeArxivId(deck.arxivId) === wanted);
}

export function deckTitle(deck: PaperDeck): string {
  const cover = deck.slides.find((slide) => slide.type === 'cover');
  return titleText(deck.paperTitle) || plain(cover?.heading) || `arXiv:${deck.arxivId}`;
}

function deckImage(deck: PaperDeck): string | undefined {
  for (const slide of deck.slides) {
    if (slide.type !== 'visual') continue;
    if (slide.mediaKind === 'image' && isHttpsUrl(slide.mediaUrl)) return slide.mediaUrl;
    if (isHttpsUrl(slide.posterUrl)) return slide.posterUrl;
  }
  return undefined;
}

/** JSON-LD script tag; `<` is escaped so data can never close the script element. */
export function jsonLdScript(data: unknown): string {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<script type="application/ld+json">${json}</script>`;
}

export function renderPaperHead(deck: PaperDeck): string {
  const name = deckTitle(deck);
  const title = `${name} — explained | ${SITE_NAME}`;
  const description = truncate(plain(deck.gist), 160);
  const url = paperUrl(deck.arxivId);
  const image = deckImage(deck) ?? DEFAULT_OG_IMAGE;
  const cover = deck.slides.find((slide) => slide.type === 'cover');

  const article = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: truncate(plain(cover?.heading) || name, 110),
    name: `${name} — explained`,
    description: plain(deck.gist),
    url,
    mainEntityOfPage: url,
    image: [image],
    inLanguage: 'en',
    ...(deck.generatedAt ? { datePublished: deck.generatedAt, dateModified: deck.generatedAt } : {}),
    ...(deck.topic ? { keywords: [plain(deck.topic), 'AI research', 'arXiv'] } : {}),
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    publisher: { '@type': 'Organization', name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    about: {
      '@type': 'ScholarlyArticle',
      name,
      identifier: `arXiv:${deck.arxivId}`,
      url: arxivAbsUrl(deck.arxivId),
      sameAs: arxivAbsUrl(deck.arxivId),
    },
  };

  return [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta property="og:title" content="${escapeHtml(`${name} — explained`)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(`${name} — explained`)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
    jsonLdScript(article),
  ].join('\n    ');
}

const STATIC_STYLE =
  '<style>.qf-static{max-width:720px;margin:0 auto;padding:32px 20px 64px;line-height:1.55}' +
  '.qf-static h1,.qf-static h2{font-family:"Source Serif 4 Variable",Georgia,serif;line-height:1.2}' +
  '.qf-static img{max-width:100%;height:auto}.qf-static table{border-collapse:collapse;width:100%}' +
  '.qf-static th,.qf-static td{border-bottom:1px solid #ddd9ce;padding:4px 8px;text-align:left}</style>';

function renderSlide(slide: DeckSlide): string {
  const heading = `<h2>${t(slide.heading)}</h2>`;
  switch (slide.type) {
    case 'cover': {
      const metric = slide.metric
        ? `<p><strong>${t(slide.metric.value)}</strong> ${t(slide.metric.label)}${
            slide.metric.baseline ? ` (${t(slide.metric.baseline)})` : ''
          }</p>`
        : '';
      return `<section>${heading}${metric}</section>`;
    }
    case 'compare':
      return `<section>${heading}<p><strong>${t(slide.before.label)}:</strong> ${t(slide.before.text)}</p><p><strong>${t(
        slide.after.label,
      )}:</strong> ${t(slide.after.text)}</p>${slide.takeaway ? `<p>${t(slide.takeaway)}</p>` : ''}</section>`;
    case 'visual': {
      const src = slide.mediaKind === 'image' ? slide.mediaUrl : slide.posterUrl;
      const img = isHttpsUrl(src)
        ? `<img src="${escapeHtml(src)}" alt="${t(slide.caption)}" loading="lazy" decoding="async" />`
        : '';
      const lookAt = slide.lookAt ? ` ${t(slide.lookAt)}` : '';
      return `<section>${heading}<figure>${img}<figcaption>${t(slide.caption)}${lookAt}</figcaption></figure></section>`;
    }
    case 'steps':
      return `<section>${heading}<ol>${slide.steps
        .map((step) => `<li><strong>${t(step.title)}.</strong> ${t(step.text)}</li>`)
        .join('')}</ol></section>`;
    case 'results': {
      const head = `<tr><th>Method</th>${slide.columns
        .map((col) => {
          const arrow = col.better === 'higher' ? ' ↑' : col.better === 'lower' ? ' ↓' : '';
          return `<th>${t(col.label)}${arrow}</th>`;
        })
        .join('')}</tr>`;
      const rows = slide.rows
        .map((row) => {
          const method = row.highlight ? `<strong>${t(row.method)}</strong>` : t(row.method);
          const badge = row.badge ? ` (${t(row.badge)})` : '';
          return `<tr><td>${method}${badge}</td>${row.values.map((v) => `<td>${t(v)}</td>`).join('')}</tr>`;
        })
        .join('');
      const note = [slide.footnote, slide.source ? `Source: ${slide.source}` : '']
        .filter(Boolean)
        .map((part) => t(part))
        .join(' ');
      return `<section>${heading}<table><thead>${head}</thead><tbody>${rows}</tbody></table>${
        note ? `<p><small>${note}</small></p>` : ''
      }</section>`;
    }
    case 'equation':
      return `<section>${heading}<p>${t(slide.meaning)}</p><p><code>${escapeHtml(slide.latex)}</code></p><ul>${slide.symbols
        .map((sym) => `<li><code>${escapeHtml(sym.symbol)}</code>: ${t(sym.text)}</li>`)
        .join('')}</ul></section>`;
    case 'bullets':
      return `<section>${heading}<ul>${slide.bullets
        .map((b) => `<li><strong>${t(b.lead)}:</strong> ${t(b.text)}</li>`)
        .join('')}</ul></section>`;
    case 'catch':
      return `<section>${heading}<ul>${slide.limitations
        .map((l) => `<li><strong>${t(l.lead)}:</strong> ${t(l.text)}</li>`)
        .join('')}</ul>${slide.bestUsedWhen ? `<p>${t(slide.bestUsedWhen)}</p>` : ''}${
        slide.whyItMatters ? `<p>${t(slide.whyItMatters)}</p>` : ''
      }</section>`;
    case 'outro':
      return `<section>${heading}<ul>${slide.points.map((p) => `<li>${t(p)}</li>`).join('')}</ul></section>`;
    default:
      return '';
  }
}

export function renderPaperBody(deck: PaperDeck): string {
  const id = escapeHtml(deck.arxivId);
  const abs = escapeHtml(arxivAbsUrl(deck.arxivId));
  const pdf = escapeHtml(`https://arxiv.org/pdf/${encodeURIComponent(deck.arxivId)}`);
  const builder = deck.builder ?? {};
  const facts = (
    [
      ['Code', builder.code],
      ['Scope', builder.scope],
      ['Baseline', builder.baseline],
      ['Catch', builder.catch],
    ] as const
  )
    .filter(([, value]) => value)
    .map(([label, value]) => `<dt>${label}</dt><dd>${t(value)}</dd>`)
    .join('');
  const date = deck.generatedAt ? ` · <time datetime="${escapeHtml(deck.generatedAt)}">${escapeHtml(deck.generatedAt.slice(0, 10))}</time>` : '';

  return [
    STATIC_STYLE,
    '<main class="qf-static"><article>',
    `<p><a href="/">${SITE_NAME}</a> · ${t(deck.topic)} · arXiv:${id}${date}</p>`,
    `<h1>${t(deckTitle(deck))}</h1>`,
    `<p>${t(deck.gist)}</p>`,
    facts ? `<dl>${facts}</dl>` : '',
    `<p>Paper: <a href="${abs}">arXiv abstract</a> · <a href="${pdf}">PDF</a></p>`,
    ...deck.slides.map(renderSlide),
    `<p><a href="/">More AI paper briefings on ${SITE_NAME}</a></p>`,
    '</article></main>',
  ].join('');
}

export function renderHomeBody(decks: PaperDeck[]): string {
  const items = decks
    .map(
      (deck) =>
        `<li><h3><a href="${escapeHtml(paperPath(deck.arxivId))}">${t(deckTitle(deck))}</a></h3><p>${t(
          deck.topic,
        )} · arXiv:${escapeHtml(deck.arxivId)}</p><p>${t(deck.gist)}</p></li>`,
    )
    .join('');
  return [
    STATIC_STYLE,
    '<main class="qf-static">',
    `<h1>${SITE_NAME}: new AI research papers, explained visually</h1>`,
    `<p>${escapeHtml(SITE_SUMMARY)}</p>`,
    '<h2>Latest paper briefings</h2>',
    `<ul>${items}</ul>`,
    '</main>',
  ].join('');
}

/** Swap the marked head block and/or fill the empty root. Leaves the shell untouched if markers are missing. */
export function injectSeo(html: string, parts: { head?: string; body?: string }): string {
  let out = html;
  if (parts.head) {
    const start = out.indexOf(SEO_START);
    const end = out.indexOf(SEO_END);
    if (start !== -1 && end > start) {
      out = `${out.slice(0, start + SEO_START.length)}\n    ${parts.head}\n    ${out.slice(end)}`;
    }
  }
  if (parts.body) {
    const root = out.indexOf(EMPTY_ROOT);
    if (root !== -1) {
      out = `${out.slice(0, root)}<div id="root">${parts.body}</div>${out.slice(root + EMPTY_ROOT.length)}`;
    }
  }
  return out;
}

/** Rewrite the app shell for one request. `paperParam` is the `?paper=` value, if any. */
export function renderSeoHtml(
  html: string,
  paperParam: string | null | undefined,
  file: DailyDecksFile | null | undefined,
): string {
  const decks = sortedDecks(file);
  if (paperParam) {
    const deck = findDeck(decks, paperParam);
    // Papers without a curated briefing keep the default shell (canonical = home).
    return deck ? injectSeo(html, { head: renderPaperHead(deck), body: renderPaperBody(deck) }) : html;
  }
  return decks.length ? injectSeo(html, { body: renderHomeBody(decks) }) : html;
}

export function renderLlmsTxt(file: DailyDecksFile | null | undefined): string {
  const decks = sortedDecks(file);
  const updated = file?.updatedAt ? ` Briefings last updated ${file.updatedAt.slice(0, 10)}.` : '';
  const lines = [
    `# ${SITE_NAME}`,
    '',
    `> ${SITE_SUMMARY}`,
    '',
    `Each briefing page below is server-rendered HTML with the paper's one-line gist, method steps, results table with baselines, and limitations.${updated}`,
    '',
    '## Paper briefings',
    '',
    ...(decks.length
      ? decks.map((deck) => `- [${plain(deckTitle(deck))}](${paperUrl(deck.arxivId)}): ${plain(deck.gist)}`)
      : ['- No briefings are available right now.']),
    '',
    '## About',
    '',
    `- [${SITE_NAME}](${SITE_ORIGIN}/): the visual paper feed, arXiv radar and reading library`,
    '- [Source code](https://github.com/harsh-mr/research-paper-tracker): React, TypeScript and Cloudflare Pages Functions',
    '',
  ];
  return lines.join('\n');
}

/** Fetch the curated decks; `null` on any failure so callers can fall back to the plain shell. */
export async function loadDecksFile(timeoutMs = 2500): Promise<DailyDecksFile | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const init = {
      signal: controller.signal,
      headers: {
        'User-Agent': `QuantaFeed/1.0 (+${SITE_ORIGIN})`,
        Accept: 'application/json',
      },
      // Cloudflare edge cache; ignored outside Workers.
      cf: { cacheTtl: 300, cacheEverything: true },
    } as RequestInit;
    const res = await fetch(DECKS_RAW_URL, init);
    if (!res.ok) return null;
    const payload = (await res.json()) as DailyDecksFile;
    return payload && typeof payload === 'object' && payload.decks ? payload : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
