#!/usr/bin/env node
/**
 * Fetches source material for Offprint deck authors.
 *
 * Default mode: today's trending Hugging Face Daily Papers that are not yet in
 * data/daily-decks.json. `--ids` mode: specific arXiv IDs (for re-authoring),
 * regardless of the deck cache.
 *
 * Per paper the output contains HF metadata, current arXiv metadata
 * (paperTitle, primaryCategory, categories), and structured extracts from the
 * arXiv HTML rendering: sections, result tables, display equations and
 * HEAD-verified figures. Dependency-free Node (>= 20).
 *
 * Usage:
 *   node scripts/fetch-papers-for-decks.mjs [--limit 20] [--out /tmp/pending-papers.json]
 *   node scripts/fetch-papers-for-decks.mjs --ids 2612.04464,2611.31397 --out /tmp/x.json
 *   node scripts/fetch-papers-for-decks.mjs --ids ... --out-dir ./sources   # one <id>.json per paper
 * Flags:
 *   --refresh          include papers already present in data/daily-decks.json (default mode)
 *   --all-categories   disable the AI-relevant arXiv category filter
 */
import fs from 'node:fs';
import path from 'node:path';

const HF_DAILY_ENDPOINT = 'https://huggingface.co/api/daily_papers?limit=60';
const HF_PAPER_ENDPOINT = 'https://huggingface.co/api/papers/';
const ARXIV_API_ENDPOINT = 'https://export.arxiv.org/api/query';
const USER_AGENT = 'OffprintPaperTracker/1.0 (+https://papers.quantafeed.com)';
const SUPPORTED_MEDIA_RE = /\.(mp4|webm|png|jpe?g|webp|gif)(\?.*)?$/i;
const VALID_IMAGE_MIME_RE = /^image\/(png|jpe?g|webp|gif|svg\+xml)\b/i;

const EXCERPT_CAP = 12_000;
const MAX_TABLES = 5;
const MAX_EQUATIONS = 6;
const MAX_FIGURES = 8;
const MAX_FIGURE_CANDIDATES = 14;
const FIGURE_CAPTION_CAP = 400;
const TABLE_MAX_ROWS = 25;
const TABLE_MAX_COLS = 14;
const TABLE_CELL_CAP = 90;

const AI_CATEGORY_EXACT = new Set(['stat.ML', 'eess.IV', 'eess.AS', 'eess.SP', 'eess.SY']);

function parseArgs(argv) {
  const opts = {
    limit: 20,
    out: '/tmp/pending-papers.json',
    outDir: '',
    refresh: false,
    ids: [],
    allCategories: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--limit' && argv[i + 1]) {
      const n = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n > 0) opts.limit = Math.min(n, 60);
    } else if (arg === '--out' && argv[i + 1]) {
      opts.out = argv[++i];
    } else if (arg === '--out-dir' && argv[i + 1]) {
      opts.outDir = argv[++i];
    } else if (arg === '--refresh') {
      opts.refresh = true;
    } else if (arg === '--all-categories') {
      opts.allCategories = true;
    } else if (arg === '--ids' && argv[i + 1]) {
      opts.ids = argv[++i]
        .split(/[,\s]+/)
        .map((s) => normalizeArxivId(s))
        .filter(Boolean);
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/fetch-papers-for-decks.mjs [--limit N] [--ids a,b,c] [--out file.json] [--out-dir dir] [--refresh] [--all-categories]',
      );
      process.exit(0);
    }
  }
  return opts;
}

function normalizeArxivId(raw) {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^arxiv:/i, '')
    .replace(/^https?:\/\/arxiv\.org\/(abs|html|pdf)\//i, '')
    .replace(/v\d+$/i, '')
    .trim();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchWithTimeout(url, { timeoutMs = 15000, ...init } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      redirect: 'follow',
      ...init,
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT, ...(init.headers || {}) },
    });
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

const NAMED_ENTITIES = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  ndash: '–',
  mdash: '—',
  hellip: '…',
  times: '×',
  rarr: '→',
  larr: '←',
  le: '≤',
  ge: '≥',
  plusmn: '±',
  deg: '°',
  middot: '·',
  thinsp: ' ',
  ensp: ' ',
  emsp: ' ',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  dagger: '†',
  Dagger: '‡',
};

function decodeHtmlEntities(str) {
  return str
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&([a-zA-Z]+);/g, (m, name) => (name in NAMED_ENTITIES ? NAMED_ENTITIES[name] : m));
}

function stripBasicLatex(raw) {
  if (!raw) return '';
  return raw
    .replace(/\\(?:textbf|textit|emph|texttt|textrm|mathrm|textsf|underline|mbox)\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:cite|citep|citet|ref|eqref|label)\{[^}]*\}/g, '')
    .replace(/\$([^$]{1,60})\$/g, (_, inner) => latexToText(inner))
    .replace(/[{}]/g, '')
    .replace(/\s+([.,;!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const LATEX_SYMBOLS = {
  times: '×',
  cdot: '·',
  to: '→',
  rightarrow: '→',
  Rightarrow: '⇒',
  leftarrow: '←',
  leftrightarrow: '↔',
  uparrow: '↑',
  downarrow: '↓',
  leq: '≤',
  le: '≤',
  geq: '≥',
  ge: '≥',
  neq: '≠',
  ne: '≠',
  approx: '≈',
  sim: '~',
  simeq: '≃',
  pm: '±',
  mp: '∓',
  infty: '∞',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  cup: '∪',
  cap: '∩',
  sum: 'Σ',
  prod: 'Π',
  int: '∫',
  partial: '∂',
  nabla: '∇',
  ldots: '…',
  dots: '…',
  cdots: '⋯',
  checkmark: '✓',
  dagger: '†',
  ddagger: '‡',
  star: '*',
  ast: '*',
  circ: '°',
  degree: '°',
  propto: '∝',
  mid: '|',
  vert: '|',
  lvert: '|',
  rvert: '|',
  langle: '⟨',
  rangle: '⟩',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'ϑ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
};

const BLACKBOARD = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', E: '𝔼', P: 'ℙ' };

/** Converts short inline LaTeX (from <math alttext>) to readable Unicode text. */
function latexToText(raw) {
  if (!raw) return '';
  let s = decodeHtmlEntities(raw);
  s = s
    .replace(/\\(?:displaystyle|textstyle|scriptstyle|left|right|big|Big|bigg|Bigg)(?![a-zA-Z])/g, '')
    .replace(/\\mathbb\{([A-Z])\}/g, (_, c) => BLACKBOARD[c] || c)
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\sqrt\{([^{}]*)\}/g, '√($1)')
    .replace(/\\(?:text|textbf|textit|textrm|texttt|mathrm|mathbf|mathit|mathsf|mathcal|mathtt|operatorname|boldsymbol|bm|emph|mbox|hat|widehat|tilde|widetilde|bar|overline|vec)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\rm\b/g, '')
    .replace(/\\%/g, '%')
    .replace(/\\&/g, '&')
    .replace(/\\#/g, '#')
    .replace(/\\_/g, '_')
    .replace(/\\(?:,|;|:|!|quad|qquad| )/g, ' ')
    .replace(/~/g, ' ')
    .replace(/\\([a-zA-Z]+)/g, (m, name) => (name in LATEX_SYMBOLS ? LATEX_SYMBOLS[name] : name))
    .replace(/\^\{\\?prime\}|\^\\prime/g, "'")
    .replace(/([_^])\{([^{}]*)\}/g, (_, op, inner) => (inner.length <= 1 ? `${op}${inner}` : `${op}(${inner})`))
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // "^∘" / "^°" style degree marks
  s = s.replace(/\^(°|\*|†|‡)/g, '$1');
  return s;
}

function getAttr(tagHtml, name) {
  const m = tagHtml.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'));
  return m ? m[1] : '';
}

/** Index just past the element that opens at `startIdx`, honoring nesting of the same tag. */
function findBalancedEnd(html, startIdx, tag) {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*?(/?)>`, 'gi');
  re.lastIndex = startIdx;
  let depth = 0;
  let m;
  while ((m = re.exec(html))) {
    if (m[1] === '/') {
      depth--;
      if (depth === 0) return re.lastIndex;
    } else if (m[2] !== '/') {
      depth++;
    }
  }
  return html.length;
}

/**
 * Finds elements whose opening tag matches `openRe` (must be global). Returns
 * { start, end, open, inner }. With `skipNested`, elements inside a previously
 * returned element are skipped.
 */
function findElements(html, openRe, tag, { skipNested = true } = {}) {
  const out = [];
  let lastEnd = -1;
  openRe.lastIndex = 0;
  let m;
  while ((m = openRe.exec(html))) {
    const start = m.index;
    if (skipNested && start < lastEnd) continue;
    const end = findBalancedEnd(html, start, tag);
    const closeLen = `</${tag}>`.length;
    out.push({
      start,
      end,
      open: m[0],
      inner: html.slice(start + m[0].length, Math.max(start + m[0].length, end - closeLen)),
    });
    lastEnd = Math.max(lastEnd, end);
  }
  return out;
}

function removeElements(html, openRe, tag, replacement = ' ') {
  const els = findElements(html, openRe, tag);
  if (els.length === 0) return html;
  let out = '';
  let cursor = 0;
  for (const el of els) {
    out += html.slice(cursor, el.start) + (typeof replacement === 'function' ? replacement(el) : replacement);
    cursor = el.end;
  }
  return out + html.slice(cursor);
}

const classRe = (cls, tag = '[a-z0-9]+') =>
  new RegExp(`<${tag}\\b[^>]*\\bclass="[^"]*\\b${cls}\\b(?![-_])[^"]*"[^>]*>`, 'gi');

const FOOTNOTE_MARK_RE = /^[\s†‡*§¶♣♠♢♡♯#,a-e\d]*$/;

/**
 * Converts an arXiv (LaTeXML) HTML fragment to plain text: footnotes and
 * citations removed, inline math converted to Unicode, display equations
 * replaced by "[Eq. N]" placeholders, paragraphs separated by newlines.
 */
function htmlToText(html, { keepParagraphs = false, dropFigures = false } = {}) {
  let s = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
  s = removeElements(s, classRe('ltx_note', 'span'), 'span', '');
  s = removeElements(s, classRe('ltx_note', 'div'), 'div', '');
  if (dropFigures) {
    s = removeElements(s, /<figure\b[^>]*>/gi, 'figure', ' ');
  }
  s = removeElements(s, classRe('ltx_equation(?:group)?', 'table'), 'table', (el) => {
    const tag = el.inner.match(/<span[^>]*ltx_tag_equation[^>]*>([\s\S]*?)<\/span>/i);
    const label = tag ? htmlToText(tag[1]) : '';
    return ` [Eq.${label ? ` ${label}` : ''}] \u0000P`;
  });
  s = s
    .replace(/<cite\b[\s\S]*?<\/cite>/gi, '')
    .replace(/<math\b([^>]*)>[\s\S]*?<\/math>/gi, (_, attrs) => ` ${latexToText(getAttr(` ${attrs}`, 'alttext'))} `)
    .replace(/<sup\b[^>]*>([\s\S]*?)<\/sup>/gi, (_, inner) => {
      const t = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
      if (!t || FOOTNOTE_MARK_RE.test(t) && !/^\d{1,2}$/.test(t)) return '';
      return /^\d{1,2}$/.test(t) ? '' : `^${t}`;
    })
    .replace(/<\/(p|div|h[1-6]|li|tr|figcaption|section)>|<br\s*\/?>/gi, keepParagraphs ? '\u0000P' : ' ')
    .replace(/<[^>]+>/g, ' ');
  s = decodeHtmlEntities(s)
    .replace(/\u200b/g, '')
    .replace(/[ \t\r\n\f\v\u00a0]+/g, ' ')
    .replace(/\s+([.,;:!?)\]])/g, '$1')
    .replace(/([(\[])\s+/g, '$1')
    .replace(/\(\s*[,;]?\s*\)|\[\s*[,;]?\s*\]/g, '');
  if (keepParagraphs) {
    s = s
      .replace(/\s*\u0000P\s*/g, '\n')
      .replace(/\n{2,}/g, '\n')
      .replace(/\n(?=\S{0,2}\n)/g, '');
  } else {
    s = s.replace(/\u0000P/g, ' ');
  }
  return s.replace(/ {2,}/g, ' ').trim();
}

function capText(text, max) {
  if (!text) return '';
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'));
  return (lastStop > max * 0.7 ? cut.slice(0, lastStop + 1) : cut.trimEnd()) + ' …';
}

/* ------------------------------------------------------------------ */
/* arXiv API                                                           */
/* ------------------------------------------------------------------ */

function parseArxivAtom(xml) {
  const entries = {};
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const idUrl = (e.match(/<id>([^<]+)<\/id>/) || [])[1] || '';
    const idMatch = idUrl.match(/abs\/([^\s<]+?)(v\d+)?$/);
    if (!idMatch) continue;
    const arxivId = idMatch[1];
    const text = (tag) => {
      const t = e.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
      return t ? decodeHtmlEntities(t[1]).replace(/\s+/g, ' ').trim() : '';
    };
    const categories = [...e.matchAll(/<category[^>]*term="([^"]+)"/g)].map((c) => c[1]);
    entries[arxivId.toLowerCase()] = {
      arxivId,
      version: idMatch[2] || '',
      paperTitle: text('title'),
      abstract: text('summary'),
      published: text('published').slice(0, 10),
      updated: text('updated').slice(0, 10),
      authors: [...e.matchAll(/<author>\s*<name>([^<]+)<\/name>/g)].map((a) => decodeHtmlEntities(a[1]).trim()),
      primaryCategory: (e.match(/<arxiv:primary_category[^>]*term="([^"]+)"/) || [])[1] || categories[0] || '',
      categories: [...new Set(categories)],
      comment: text('arxiv:comment'),
    };
  }
  return entries;
}

async function fetchArxivMetadata(ids) {
  const result = {};
  const chunks = [];
  for (let i = 0; i < ids.length; i += 40) chunks.push(ids.slice(i, i + 40));
  for (const chunk of chunks) {
    const url = `${ARXIV_API_ENDPOINT}?id_list=${chunk.join(',')}&max_results=${chunk.length}`;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetchWithTimeout(url, { timeoutMs: 30000 });
        if (res.ok) {
          Object.assign(result, parseArxivAtom(await res.text()));
          break;
        }
        console.warn(`arXiv API HTTP ${res.status} (attempt ${attempt + 1})`);
      } catch (err) {
        console.warn(`arXiv API error (attempt ${attempt + 1}): ${err.message}`);
      }
      await sleep(3500);
    }
    if (chunks.length > 1) await sleep(3100);
  }
  return result;
}

function isAiRelevant(categories) {
  return categories.some((c) => c.startsWith('cs.') || AI_CATEGORY_EXACT.has(c));
}

/* ------------------------------------------------------------------ */
/* Hugging Face                                                        */
/* ------------------------------------------------------------------ */

function filterMediaUrls(list) {
  return Array.isArray(list)
    ? list.filter(
        (m) =>
          typeof m === 'string' &&
          m.startsWith('https://') &&
          SUPPORTED_MEDIA_RE.test(m) &&
          !m.includes('cdn-thumbnails.huggingface.co'),
      )
    : [];
}

function normalizeHfEntry(entry) {
  const p = entry?.paper ?? entry;
  const arxivId = p?.id?.trim();
  if (!arxivId) return null;
  return {
    arxivId,
    title: stripBasicLatex(entry.title ?? p?.title ?? ''),
    abstract: stripBasicLatex(p?.summary ?? entry.summary ?? ''),
    aiSummary: typeof p?.ai_summary === 'string' ? stripBasicLatex(p.ai_summary) : '',
    aiKeywords: Array.isArray(p?.ai_keywords)
      ? p.ai_keywords.filter((k) => typeof k === 'string' && k.trim()).slice(0, 12)
      : [],
    authors: Array.isArray(p?.authors)
      ? p.authors.map((a) => (a?.name ?? '').trim()).filter(Boolean).slice(0, 12)
      : [],
    publishedDate: (p?.publishedAt ?? entry.publishedAt ?? '').slice(0, 10),
    upvotes: typeof p?.upvotes === 'number' && Number.isFinite(p.upvotes) ? p.upvotes : 0,
    orgName:
      entry.organization?.fullname?.trim() ||
      entry.organization?.name?.trim() ||
      p?.organization?.fullname?.trim() ||
      p?.organization?.name?.trim() ||
      '',
    githubRepo: typeof p?.githubRepo === 'string' && p.githubRepo.startsWith('https://') ? p.githubRepo : '',
    githubStars: typeof p?.githubStars === 'number' ? p.githubStars : 0,
    projectPage: typeof p?.projectPage === 'string' && p.projectPage.startsWith('http') ? p.projectPage : '',
    authorMediaUrls: filterMediaUrls(entry.mediaUrls ?? p?.mediaUrls),
  };
}

async function fetchHfPaper(arxivId) {
  try {
    const res = await fetchWithTimeout(`${HF_PAPER_ENDPOINT}${arxivId}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return normalizeHfEntry(await res.json());
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* arXiv HTML extraction                                               */
/* ------------------------------------------------------------------ */

function resolveCandidateUrl(rawSrc, arxivId, finalUrl) {
  if (!rawSrc) return null;
  const trimmed = decodeHtmlEntities(rawSrc.trim());
  if (
    !trimmed ||
    trimmed.startsWith('data:') ||
    trimmed.includes('static.arxiv.org') ||
    trimmed.includes('cdn-thumbnails.huggingface.co')
  ) {
    return null;
  }
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('http://')) return `https://${trimmed.slice(7)}`;
  if (trimmed.startsWith(arxivId)) {
    return `https://arxiv.org/html/${trimmed}`;
  }
  try {
    const base = finalUrl.endsWith('/') ? finalUrl : `${finalUrl}/`;
    const resolved = new URL(trimmed, base).toString();
    return resolved.startsWith('https://') ? resolved : null;
  } catch {
    return null;
  }
}

async function verifyImageUrl(url) {
  try {
    const res = await fetchWithTimeout(url, { method: 'HEAD', timeoutMs: 8000 });
    if (!res.ok) return false;
    return VALID_IMAGE_MIME_RE.test(res.headers.get('content-type') || '');
  } catch {
    return false;
  }
}

function stripSectionNumber(title) {
  return title
    .replace(/^(appendix\s+)?([A-Z]|\d+)(\.\d+)*\.?\s+/i, '')
    .replace(/^appendix\s+/i, '')
    .trim();
}

function extractSectionsTree(html, appendixStart) {
  const openRe = /<section\b[^>]*class="[^"]*\b(ltx_section|ltx_subsection|ltx_subsubsection|ltx_paragraph|ltx_appendix)\b[^"]*"[^>]*>/gi;
  const LEVEL = { ltx_section: 1, ltx_appendix: 1, ltx_subsection: 2, ltx_subsubsection: 3, ltx_paragraph: 4 };
  const sections = [];
  for (const el of findElements(html, openRe, 'section', { skipNested: false })) {
    const cls = el.open.match(/\b(ltx_section|ltx_subsection|ltx_subsubsection|ltx_paragraph|ltx_appendix)\b/)[1];
    const titleM = el.inner.match(/<h([1-6])\b[^>]*class="[^"]*ltx_title[^"]*"[^>]*>([\s\S]*?)<\/h\1>/i);
    const rawTitle = titleM ? htmlToText(titleM[2]) : '';
    const body = titleM ? el.inner.replace(titleM[0], ' ') : el.inner;
    sections.push({
      id: getAttr(el.open, 'id'),
      level: LEVEL[cls],
      start: el.start,
      end: el.end,
      title: rawTitle,
      name: stripSectionNumber(rawTitle),
      appendix: cls === 'ltx_appendix' || el.start >= appendixStart,
      body,
      _text: null,
    });
  }
  return sections;
}

function sectionText(sec) {
  if (sec._text === null) {
    sec._text = htmlToText(sec.body, { keepParagraphs: true, dropFigures: true });
  }
  return sec._text;
}

const EXCLUDE_FOR_METHOD_RE =
  /introduction|related|background|prior work|experiment|result|evaluat|conclusion|discussion|limitation|acknowledg|reference|appendix|impact|ethic|future/i;

function pickSections(html, sections, abstractText) {
  const main = sections.filter((s) => !s.appendix);
  const top = main.filter((s) => s.level === 1);
  const byName = (list, re) => list.find((s) => re.test(s.name));

  const intro = byName(top, /introduction/i) || top[0];
  const introIdx = intro ? top.indexOf(intro) : -1;

  let introContributions = '';
  if (intro) {
    const text = sectionText(intro);
    const m =
      text.match(/(?:our|main|key|primary)\s+contributions|contributions\s+(?:are|of this|can be)|we\s+make\s+the\s+following/i) ||
      null;
    if (m) {
      const paraStart = text.lastIndexOf('\n', m.index) + 1;
      introContributions = capText(text.slice(paraStart), 2000);
    } else if (text.length <= 2000) {
      introContributions = text;
    } else {
      introContributions = `${capText(text, 900)}\n…\n${text.slice(-1000).replace(/^\S*\s/, '')}`;
    }
  }

  const afterIntro = top.slice(introIdx + 1);
  const method =
    afterIntro.find((s) => /method|approach|framework|architecture|\bour\b|algorithm|model design|pipeline/i.test(s.name) && !EXCLUDE_FOR_METHOD_RE.test(s.name)) ||
    afterIntro.find((s) => !EXCLUDE_FOR_METHOD_RE.test(s.name));

  const resultsTop =
    byName(top, /^(main |experimental )?results?\b|results/i) ||
    byName(top, /experiment/i) ||
    byName(top, /evaluat|benchmark|empirical|analysis|findings/i);
  let resultsText = '';
  let resultsTitle = '';
  if (resultsTop) {
    const sub = main.find(
      (s) => s.level > 1 && s.start > resultsTop.start && s.end <= resultsTop.end && /main result|results|comparison|performance/i.test(s.name),
    );
    const chosen = sub || resultsTop;
    resultsTitle = chosen.title;
    resultsText = capText(sectionText(chosen), 3000);
  }

  const limSec =
    sections.find((s) => /limitation/i.test(s.name)) ||
    sections.find((s) => /broader impact|future work|future direction|open problem/i.test(s.name));
  const conclusion =
    [...top].reverse().find((s) => /conclu|summary/i.test(s.name)) || [...top].reverse().find((s) => /discussion/i.test(s.name));

  let limitations = limSec ? capText(sectionText(limSec), 2000) : '';
  let limitationsSource = limSec ? limSec.title : '';
  if (!limitations) {
    for (const s of [conclusion, ...top.filter((t) => /discussion/i.test(t.name))].filter(Boolean)) {
      const text = sectionText(s);
      const m = text.match(/limitation|limited to|does not|do not address|future work|remains? (?:an )?open/i);
      if (m) {
        const start = Math.max(text.lastIndexOf('. ', m.index) + 2, text.lastIndexOf('\n', m.index) + 1, 0);
        limitations = capText(text.slice(start), 1500);
        limitationsSource = `${s.title} (excerpt)`;
        break;
      }
    }
  }

  return {
    abstract: abstractText,
    introContributions,
    method: method ? capText(sectionText(method), 2000) : '',
    methodTitle: method ? method.title : '',
    results: resultsText,
    resultsTitle,
    limitations,
    limitationsTitle: limitationsSource,
    conclusion: conclusion ? capText(sectionText(conclusion), 1500) : '',
    conclusionTitle: conclusion ? conclusion.title : '',
  };
}

function sectionTitleAt(sections, idx) {
  let best = null;
  for (const s of sections) {
    if (s.start <= idx && idx < s.end && (!best || s.level >= best.level)) best = s;
  }
  return best ? best.title : '';
}

const NUMERIC_CELL_RE = /^[\s(~≈<>≤≥±+\-–−]*\d[\d.,]*\s*(%|×|x|k|K|M|B|G|T|ms|s|h|pp|pts)?[\s)*†‡]*(\s*±\s*[\d.]+)?\s*[↑↓]?$/;

function cleanCell(html) {
  return htmlToText(html)
    .replace(/[†‡§¶♣♠♢♡]+/g, '')
    .replace(/(\d)\*+(?=\s|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, TABLE_CELL_CAP);
}

function parseTabular(tabHtml) {
  const rowsRaw = [];
  const theadEnd = (() => {
    const m = tabHtml.match(/<\/thead>/i);
    return m ? m.index : -1;
  })();
  for (const tr of tabHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [];
    for (const c of tr[1].matchAll(/<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
      cells.push({
        isTh: c[1].toLowerCase() === 'th' || /\bltx_th\b/.test(c[2]),
        colspan: Math.min(Number.parseInt(getAttr(` ${c[2]}`, 'colspan') || '1', 10) || 1, TABLE_MAX_COLS),
        rowspan: Math.min(Number.parseInt(getAttr(` ${c[2]}`, 'rowspan') || '1', 10) || 1, 30),
        text: cleanCell(c[3]),
      });
    }
    rowsRaw.push({ inThead: theadEnd >= 0 && tr.index < theadEnd, cells });
  }

  // Lay out the grid honoring rowspan/colspan (rowspan text is repeated; colspan
  // text is repeated in header rows and left blank in body rows).
  const grid = [];
  const carry = []; // carry[col] = { text, remaining }
  rowsRaw.forEach((row) => {
    const out = [];
    let col = 0;
    const place = () => {
      while (carry[col] && carry[col].remaining > 0) {
        out[col] = carry[col].text;
        carry[col].remaining--;
        col++;
      }
    };
    place();
    for (const cell of row.cells) {
      place();
      for (let k = 0; k < cell.colspan; k++) {
        out[col + k] = k === 0 ? cell.text : null; // null → resolved below
        if (cell.rowspan > 1) carry[col + k] = { text: cell.text, remaining: cell.rowspan - 1 };
      }
      col += cell.colspan;
    }
    place();
    grid.push({
      inThead: row.inThead,
      allTh: row.cells.length > 0 && row.cells.every((c) => c.isTh),
      cells: out,
      spanText: row.cells.flatMap((c) => Array(c.colspan).fill(c.text)),
    });
  });

  let headerCount = 0;
  if (grid.some((r) => r.inThead)) {
    headerCount = grid.findIndex((r) => !r.inThead);
    if (headerCount < 0) headerCount = 0;
  } else {
    while (headerCount < Math.min(3, grid.length - 1)) {
      const r = grid[headerCount];
      const nonEmpty = r.cells.filter((c) => c);
      const hasNumeric = r.cells.some((c, i) => i > 0 && c && NUMERIC_CELL_RE.test(c));
      if ((r.allTh || nonEmpty.length > 0) && !hasNumeric) headerCount++;
      else break;
    }
  }

  const width = Math.min(TABLE_MAX_COLS, Math.max(0, ...grid.map((r) => r.cells.length)));
  const toRow = (r, isHeader) => {
    const cells = [];
    for (let i = 0; i < width; i++) {
      let v = r.cells[i];
      if (v === null || v === undefined) v = isHeader ? (r.spanText[i] ?? '') : '';
      if (isHeader && v === '' && r.cells[i] === null) v = r.spanText[i] ?? '';
      cells.push(v);
    }
    return cells;
  };

  const header = grid.slice(0, headerCount).map((r) => toRow(r, true));
  const rows = grid
    .slice(headerCount)
    .map((r) => toRow(r, false))
    .filter((r) => r.some((c) => c));

  // Drop trailing columns that are empty everywhere.
  let lastCol = width - 1;
  while (lastCol >= 0 && [...header, ...rows].every((r) => !r[lastCol])) lastCol--;
  const trim = (r) => r.slice(0, lastCol + 1);
  const numericCells = rows.flat().filter((c) => NUMERIC_CELL_RE.test(c)).length;
  const totalCells = rows.flat().filter((c) => c).length || 1;

  return {
    header: header.map(trim),
    rows: rows.slice(0, TABLE_MAX_ROWS).map(trim),
    truncatedRows: Math.max(0, rows.length - TABLE_MAX_ROWS),
    numericRatio: numericCells / totalCells,
  };
}

function extractTables(html, sections, appendixStart, arxivId, finalUrl) {
  const figs = findElements(html, classRe('ltx_table', 'figure'), 'figure');
  const parsed = [];
  for (const fig of figs) {
    const capM = fig.inner.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i);
    let label = '';
    let caption = '';
    if (capM) {
      const tagM = capM[1].match(/<span[^>]*class="[^"]*ltx_tag[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
      label = tagM ? htmlToText(tagM[1]).replace(/[:.]\s*$/, '').trim() : '';
      caption = htmlToText(tagM ? capM[1].replace(tagM[0], ' ') : capM[1]);
    }
    const tabulars = findElements(fig.inner, classRe('ltx_tabular', 'table'), 'table');
    const panels = tabulars.map((t) => parseTabular(t.inner)).filter((p) => p.rows.length > 0);
    const entry = {
      label: label || getAttr(fig.open, 'id'),
      caption: capText(caption, 600),
      section: sectionTitleAt(sections, fig.start),
      appendix: fig.start >= appendixStart,
      header: panels[0]?.header ?? [],
      rows: panels[0]?.rows ?? [],
      _start: fig.start,
      _numeric: panels[0]?.numericRatio ?? 0,
    };
    if (panels[0]?.truncatedRows) entry.truncatedRows = panels[0].truncatedRows;
    if (panels.length > 1) {
      entry.extraPanels = panels.slice(1, 4).map((p) => ({ header: p.header, rows: p.rows }));
    }
    if (panels.length === 0) {
      const imgM = fig.inner.match(/<img[^>]+src="([^"]+)"/i);
      const url = imgM ? resolveCandidateUrl(imgM[1], arxivId, finalUrl) : null;
      if (!url) continue;
      entry.imageUrl = url;
    }
    parsed.push(entry);
  }

  const score = (t) => {
    let s = 0;
    if (!t.appendix) s += 3;
    if (/result|comparison|compar|performance|benchmark|accuracy|evaluat|baseline|state-of-the-art|sota|main/i.test(t.caption)) s += 2;
    if (/main result|comparison with|compared (to|with)|state-of-the-art/i.test(t.caption)) s += 1;
    if (/ablation/i.test(t.caption)) s += 1;
    if (t._numeric > 0.3) s += 2;
    if (t.imageUrl) s -= 2;
    if (/hyper-?parameter|notation|prompt|statistics of|dataset statistics|example/i.test(t.caption)) s -= 2;
    return s;
  };
  return parsed
    .map((t, i) => ({ t, i, s: score(t) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, MAX_TABLES)
    .sort((a, b) => a.i - b.i)
    .map(({ t }) => {
      const { _start, _numeric, ...rest } = t;
      return rest;
    });
}

function cleanEquationLatex(latex) {
  let s = decodeHtmlEntities(latex)
    .replace(/\\(?:displaystyle|textstyle|nonumber|notag)(?![a-zA-Z])/g, '')
    .replace(/\\(?:label|tag)\{[^}]*\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/\\begin\{/.test(s)) s = s.replace(/(^|[^\\])&/g, '$1');
  return s.replace(/[\s,.;]+$/, '').trim();
}

function nearestParagraphText(html, idx, direction) {
  if (direction < 0) {
    const win = html.slice(Math.max(0, idx - 12000), idx);
    const ms = [...win.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)];
    const last = ms[ms.length - 1];
    if (!last) return '';
    const t = htmlToText(last[1]);
    return t.length > 260 ? `… ${t.slice(-260).replace(/^\S*\s/, '')}` : t;
  }
  const win = html.slice(idx, idx + 12000);
  const m = win.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
  return m ? capText(htmlToText(m[1]), 300) : '';
}

function extractEquations(html, sections, appendixStart) {
  const els = findElements(html, classRe('ltx_equation(?:group)?', 'table'), 'table');
  const all = [];
  for (const el of els) {
    const rows = [];
    for (const tr of el.inner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const parts = [...tr[1].matchAll(/<math\b([^>]*)>/gi)]
        .map((m) => cleanEquationLatex(getAttr(` ${m[1]}`, 'alttext')))
        .filter(Boolean);
      if (parts.length) rows.push(parts.join(' '));
    }
    if (rows.length === 0) continue;
    const latex = rows.length > 1 ? `\\begin{aligned} ${rows.join(' \\\\ ')} \\end{aligned}` : rows[0];
    const tags = [...el.inner.matchAll(/<span[^>]*ltx_tag_equation[^>]*>([\s\S]*?)<\/span>/gi)].map((t) => htmlToText(t[1]));
    all.push({
      label: tags.join(', '),
      latex: latex.slice(0, 1200),
      section: sectionTitleAt(sections, el.start),
      appendix: el.start >= appendixStart,
      contextBefore: nearestParagraphText(html, el.start, -1),
      contextAfter: nearestParagraphText(html, el.end, 1),
      _len: rows.join('').length,
    });
  }
  const useful = all.filter((e) => e._len >= 10);
  const ordered = [...useful.filter((e) => !e.appendix), ...useful.filter((e) => e.appendix)];
  return ordered.slice(0, MAX_EQUATIONS).map(({ _len, ...rest }) => rest);
}

async function extractFigures(html, sections, appendixStart, arxivId, finalUrl) {
  const figs = findElements(html, classRe('ltx_figure', 'figure'), 'figure');
  const candidates = [];
  const seen = new Set();
  for (const fig of figs) {
    const imgs = [...fig.inner.matchAll(/<img[^>]+src="([^"]+)"/gi)].map((m) => m[1]);
    const objM =
      fig.inner.match(/<object[^>]+type="image\/svg\+xml"[^>]+data="([^"]+)"/i) ||
      fig.inner.match(/<object[^>]+data="([^"]+\.svg(?:\?[^"]*)?)"/i);
    const urls = [...imgs, ...(objM ? [objM[1]] : [])]
      .map((src) => resolveCandidateUrl(src, arxivId, finalUrl))
      .filter(Boolean);
    const url = urls[0];
    if (!url || seen.has(url)) continue;
    seen.add(url);

    // Outermost caption = last figcaption directly in this figure (subfigure captions come first).
    const caps = [...fig.inner.matchAll(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/gi)];
    const capHtml = caps.length ? caps[caps.length - 1][1] : '';
    const tagM = capHtml.match(/<span[^>]*class="[^"]*ltx_tag_figure[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const label = tagM ? htmlToText(tagM[1]).replace(/[:.]\s*$/, '').trim() : '';
    const caption = htmlToText(tagM ? capHtml.replace(tagM[0], ' ') : capHtml);
    const item = {
      url,
      label: label || getAttr(fig.open, 'id'),
      caption: capText(caption, FIGURE_CAPTION_CAP),
      section: sectionTitleAt(sections, fig.start),
      appendix: fig.start >= appendixStart,
    };
    if (urls.length > 1) item.panelUrls = [...new Set(urls.slice(1))].slice(0, 4);
    candidates.push(item);
    if (candidates.length >= MAX_FIGURE_CANDIDATES) break;
  }
  const checks = await Promise.all(candidates.map(async (c) => ({ c, ok: await verifyImageUrl(c.url) })));
  return checks
    .filter((x) => x.ok)
    .map((x) => x.c)
    .slice(0, MAX_FIGURES);
}

function emptyHtmlDetails(reason) {
  return {
    htmlAvailable: false,
    htmlUnavailableReason: reason,
    htmlUrl: '',
    excerpt: '',
    outline: [],
    sections: null,
    tables: [],
    equations: [],
    verifiedFigures: [],
  };
}

async function fetchArxivHtmlDetails(arxivId, fallbackAbstract) {
  const target = `https://arxiv.org/html/${arxivId}`;
  let res;
  try {
    res = await fetchWithTimeout(target, { timeoutMs: 45000, headers: { Accept: 'text/html' } });
  } catch (err) {
    return emptyHtmlDetails(`fetch failed: ${err.message}`);
  }
  if (!res.ok) return emptyHtmlDetails(`HTTP ${res.status}`);
  try {
    const html = (await res.text()).slice(0, 8_000_000);
    if (!/ltx_document|ltx_page_main|ltx_section/.test(html)) {
      return emptyHtmlDetails('no LaTeXML content');
    }
    const finalUrl = res.url || target;

    const bibIdx = html.search(/<section\b[^>]*class="[^"]*\bltx_bibliography\b/i);
    const appIdx = html.search(/<section\b[^>]*class="[^"]*\bltx_appendix\b/i);
    const appendixStart = Math.min(bibIdx >= 0 ? bibIdx : Infinity, appIdx >= 0 ? appIdx : Infinity, html.length);

    const abstractEl = findElements(html, classRe('ltx_abstract', 'div'), 'div')[0];
    const abstractText = abstractEl
      ? htmlToText(abstractEl.inner.replace(/<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/i, ' '), { keepParagraphs: true })
      : fallbackAbstract || '';

    const sections = extractSectionsTree(html, appendixStart);
    const picked = pickSections(html, sections, abstractText);

    // General excerpt: abstract followed by main-body top-level sections in order.
    let excerpt = abstractText ? `Abstract: ${abstractText}` : '';
    for (const s of sections.filter((x) => x.level === 1 && !x.appendix)) {
      if (excerpt.length >= EXCERPT_CAP) break;
      excerpt += `\n\n## ${s.title}\n${sectionText(s)}`;
    }
    excerpt = capText(excerpt.trim(), EXCERPT_CAP);

    const outline = sections
      .filter((s) => s.level <= 2 && s.title)
      .map((s) => `${'  '.repeat(s.level - 1)}${s.title}${s.appendix ? ' [appendix]' : ''}`)
      .slice(0, 60);

    const tables = extractTables(html, sections, appendixStart, arxivId, finalUrl);
    const equations = extractEquations(html, sections, appendixStart);
    const verifiedFigures = await extractFigures(html, sections, appendixStart, arxivId, finalUrl);

    return {
      htmlAvailable: true,
      htmlUrl: finalUrl,
      excerpt,
      outline,
      sections: picked,
      tables,
      equations,
      verifiedFigures,
    };
  } catch (err) {
    return emptyHtmlDetails(`parse failed: ${err.message}`);
  }
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

function loadCachedIds(decksPath) {
  const cachedIds = new Set();
  if (fs.existsSync(decksPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(decksPath, 'utf8'));
      if (existing && typeof existing.decks === 'object' && existing.decks !== null) {
        for (const id of Object.keys(existing.decks)) cachedIds.add(id.trim().toLowerCase());
      }
    } catch (err) {
      console.warn(`Warning: unable to parse ${decksPath}: ${err.message}`);
    }
  }
  return cachedIds;
}

async function loadTrending() {
  const hfRes = await fetchWithTimeout(HF_DAILY_ENDPOINT, { headers: { Accept: 'application/json' }, timeoutMs: 30000 });
  if (!hfRes.ok) throw new Error(`HF Daily Papers API returned HTTP ${hfRes.status}`);
  const rawList = await hfRes.json();
  if (!Array.isArray(rawList)) throw new Error('Unexpected HF Daily Papers payload (expected array)');
  const seen = new Set();
  const normalized = [];
  for (const entry of rawList) {
    const item = normalizeHfEntry(entry);
    if (!item || !item.title || seen.has(item.arxivId.toLowerCase())) continue;
    seen.add(item.arxivId.toLowerCase());
    normalized.push(item);
  }
  normalized.sort((a, b) => b.upvotes - a.upvotes);
  return normalized;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const cachedIds = loadCachedIds(path.join(repoRoot, 'data', 'daily-decks.json'));
  const mode = opts.ids.length ? 'ids' : 'trending';

  let candidates;
  let totalTrending = 0;
  if (mode === 'ids') {
    candidates = [];
    for (const id of [...new Set(opts.ids)]) {
      const hf = await fetchHfPaper(id);
      candidates.push(
        hf ?? {
          arxivId: id,
          title: '',
          abstract: '',
          aiSummary: '',
          aiKeywords: [],
          authors: [],
          publishedDate: '',
          upvotes: 0,
          orgName: '',
          githubRepo: '',
          githubStars: 0,
          projectPage: '',
          authorMediaUrls: [],
          hfMissing: true,
        },
      );
    }
  } else {
    const trending = await loadTrending();
    totalTrending = trending.length;
    candidates = opts.refresh ? trending : trending.filter((p) => !cachedIds.has(p.arxivId.toLowerCase()));
  }

  const meta = await fetchArxivMetadata(candidates.map((c) => c.arxivId));
  const skipped = [];
  const kept = [];
  for (const c of candidates) {
    const m = meta[c.arxivId.toLowerCase()];
    if (!opts.allCategories && m && m.categories.length && !isAiRelevant(m.categories)) {
      skipped.push({ arxivId: c.arxivId, title: m.paperTitle || c.title, categories: m.categories, reason: 'no AI-relevant arXiv category' });
      continue;
    }
    kept.push({ c, m });
  }
  const pending = mode === 'ids' ? kept : kept.slice(0, opts.limit);

  const enriched = [];
  for (const { c, m } of pending) {
    const abstract = m?.abstract ? stripBasicLatex(m.abstract) : c.abstract;
    const details = await fetchArxivHtmlDetails(c.arxivId, abstract);
    const paper = {
      ...c,
      title: c.title || stripBasicLatex(m?.paperTitle ?? ''),
      abstract: c.abstract || abstract,
      authors: c.authors.length ? c.authors : (m?.authors ?? []).slice(0, 12),
      publishedDate: c.publishedDate || m?.published || '',
      paperTitle: m?.paperTitle ?? '',
      arxivVersion: m?.version ?? '',
      arxivUpdated: m?.updated ?? '',
      arxivComment: m?.comment ?? '',
      primaryCategory: m?.primaryCategory ?? '',
      categories: m?.categories ?? [],
      categoriesUnknown: !m,
      absUrl: `https://arxiv.org/abs/${c.arxivId}`,
      htmlAvailable: details.htmlAvailable,
      ...(details.htmlUnavailableReason ? { htmlUnavailableReason: details.htmlUnavailableReason } : {}),
      htmlUrl: details.htmlUrl,
      outline: details.outline,
      sections: details.sections ?? {
        abstract,
        introContributions: '',
        method: '',
        results: '',
        limitations: '',
        conclusion: '',
      },
      tables: details.tables,
      equations: details.equations,
      verifiedFigures: details.verifiedFigures,
      htmlExcerpt: details.excerpt,
    };
    enriched.push(paper);
    console.error(
      `  ${c.arxivId}: html=${paper.htmlAvailable ? 'yes' : `no (${details.htmlUnavailableReason})`} tables=${paper.tables.length} equations=${paper.equations.length} figures=${paper.verifiedFigures.length} media=${paper.authorMediaUrls.length}`,
    );
    await sleep(400);
  }

  const outPayload = {
    fetchedAt: new Date().toISOString(),
    mode,
    totalTrending,
    alreadyCached: cachedIds.size,
    pendingCount: enriched.length,
    skipped,
    papers: enriched,
  };

  if (opts.outDir) {
    fs.mkdirSync(opts.outDir, { recursive: true });
    for (const p of enriched) {
      fs.writeFileSync(path.join(opts.outDir, `${p.arxivId}.json`), JSON.stringify(p, null, 2) + '\n', 'utf8');
    }
  }
  if (!opts.outDir || process.argv.includes('--out')) {
    fs.writeFileSync(opts.out, JSON.stringify(outPayload, null, 2), 'utf8');
  }
  console.log(
    JSON.stringify({
      out: opts.outDir && !process.argv.includes('--out') ? opts.outDir : opts.out,
      ...(opts.outDir ? { outDir: opts.outDir } : {}),
      mode,
      totalTrending,
      alreadyCached: cachedIds.size,
      pendingCount: enriched.length,
      skipped: skipped.map((s) => `${s.arxivId} [${s.categories.join(', ')}]`),
      htmlUnavailable: enriched.filter((p) => !p.htmlAvailable).map((p) => p.arxivId),
    }),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
