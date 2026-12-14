#!/usr/bin/env node
/**
 * Strictly validates and merges curated Tech & HN v2 editorial decks into data/tech-decks.json.
 *
 * Usage:
 *   node scripts/validate-tech-decks.mjs --check /tmp/new-tech-decks.json --strict --verify-media
 *   node scripts/validate-tech-decks.mjs --merge /tmp/new-tech-decks.json
 *   node scripts/validate-tech-decks.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DEFAULT_FILE = path.join(REPO_ROOT, 'data', 'tech-decks.json');

const ALLOWED_TOPICS = new Set([
  'Agents',
  'Video & 3D',
  'LLMs',
  'Vision',
  'Systems',
  'Robotics',
  'AI Research',
]);

const ALLOWED_KINDS = new Set([
  'empirical',
  'benchmark',
  'system',
  'vision',
  'survey',
  'theory',
]);

const BANNED_OVERCLAIM_RE =
  /\b(proves|proved|proof|guarantees|guaranteed|solves|solved|revolutionary|breakthrough|game-changing|reliably|always|never)\b/i;

const BANNED_OPS_NOTICE_RE =
  /\b(?:security update regarding|scheduled maintenance|status update|rotate.*host keys|will rotate the ssh|multiyear agreement|settlement)\b/i;

const RAW_LATEX_RE =
  /\\(?:cite|citep|citet|textbf|textit|emph|ref|eqref|label|frac|sum|mathbb|mathcal|operatorname)\b|\$(?![\d.,]+\b)[^$\n]{1,50}\$/;

function parseArgs(argv) {
  const opts = { file: DEFAULT_FILE, check: '', merge: '', strict: false, verifyMedia: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--file' && argv[i + 1]) opts.file = path.resolve(argv[++i]);
    else if (argv[i] === '--check' && argv[i + 1]) opts.check = path.resolve(argv[++i]);
    else if (argv[i] === '--merge' && argv[i + 1]) opts.merge = path.resolve(argv[++i]);
    else if (argv[i] === '--strict') opts.strict = true;
    else if (argv[i] === '--verify-media') opts.verifyMedia = true;
  }
  return opts;
}

function isStr(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function walkStrings(obj, fn, skipEq = false) {
  if (typeof obj === 'string') {
    fn(obj);
  } else if (Array.isArray(obj)) {
    for (const x of obj) walkStrings(x, fn, skipEq);
  } else if (obj && typeof obj === 'object') {
    const isEq = obj.type === 'equation';
    for (const [k, v] of Object.entries(obj)) {
      if (skipEq && isEq && (k === 'latex' || k === 'symbol')) continue;
      walkStrings(v, fn, skipEq);
    }
  }
}

async function verifyMediaUrl(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'QuantaFeed/1.0 (+https://quantafeed.com)' },
    });
    if (!res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return ct.startsWith('image/') || ct.startsWith('video/');
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function validateEntry(entry, opts, errors, warnings) {
  const ctx = entry?.id || entry?.title || 'unknown';
  if (!entry || typeof entry !== 'object') {
    errors.push(`${ctx}: entry must be an object`);
    return;
  }

  for (const field of ['id', 'sourceName', 'title', 'url', 'articleDomain', 'publishedDate']) {
    if (!isStr(entry[field])) errors.push(`${ctx}: missing required string field "${field}"`);
  }
  if (entry.sourceKind !== 'hackernews' && entry.sourceKind !== 'lab_blog') {
    errors.push(`${ctx}: sourceKind must be "hackernews" or "lab_blog"`);
  }
  if (!/^https?:\/\//i.test(entry.url || '')) {
    errors.push(`${ctx}: url must be a valid http(s) URL`);
  }
  if (entry.sourceKind === 'hackernews' && !/^https:\/\/news\.ycombinator\.com\/item\?id=\d+/i.test(entry.discussionUrl || '')) {
    errors.push(`${ctx}: hackernews entry must include a valid discussionUrl`);
  }
  if (BANNED_OPS_NOTICE_RE.test(`${entry.title} ${entry.deck?.gist || ''}`)) {
    errors.push(`${ctx}: appears to be an ops/maintenance/PR notice rather than a technical deep dive`);
  }

  const deck = entry.deck;
  if (!deck || typeof deck !== 'object') {
    errors.push(`${ctx}: missing embedded v2 "deck"`);
    return;
  }
  if (deck.arxivId !== entry.id) {
    errors.push(`${ctx}: deck.arxivId ("${deck.arxivId}") must match entry.id ("${entry.id}")`);
  }
  if (!ALLOWED_TOPICS.has(deck.topic)) {
    errors.push(`${ctx}: invalid deck.topic "${deck.topic}"`);
  }
  if (deck.kind && !ALLOWED_KINDS.has(deck.kind)) {
    errors.push(`${ctx}: invalid deck.kind "${deck.kind}"`);
  }
  if (!isStr(deck.gist) || deck.gist.length > 300) {
    errors.push(`${ctx}: deck.gist required and must be <= 300 chars`);
  }
  if (!deck.builder || !isStr(deck.builder.code) || !isStr(deck.builder.scope) || !isStr(deck.builder.baseline) || !isStr(deck.builder.catch)) {
    errors.push(`${ctx}: deck.builder requires code, scope, baseline, and catch`);
  }

  const slides = Array.isArray(deck.slides) ? deck.slides : [];
  if (slides.length < 4 || slides.length > 10) {
    errors.push(`${ctx}: curated tech deck must have 4–10 slides (found ${slides.length})`);
  }
  if (slides[0]?.type !== 'cover') {
    errors.push(`${ctx}: slide 0 must be "cover"`);
  }
  const last = slides[slides.length - 1];
  if (last?.type !== 'outro' || !Array.isArray(last.points) || last.points.length < 2 || last.points.length > 3) {
    errors.push(`${ctx}: final slide must be v2 "outro" with 2–3 concrete takeaway points`);
  }

  const hasTeachingSlide = slides.some(
    (s) => s?.type === 'steps' || s?.type === 'compare' || s?.type === 'results' || s?.type === 'bullets',
  );
  if (!hasTeachingSlide) {
    errors.push(`${ctx}: deck must include at least one substantive teaching slide (compare, steps, results, or bullets)`);
  }

  const hasCatch = slides.some((s) => s?.type === 'catch');
  if (opts.strict && !hasCatch) {
    errors.push(`${ctx}: strict mode requires a "catch" slide with limitations + bestUsedWhen`);
  }

  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    if (!s || typeof s !== 'object') {
      errors.push(`${ctx}: slide ${i} invalid`);
      continue;
    }
    if (s.type === 'cover' && (!isStr(s.tag) || !isStr(s.heading))) {
      errors.push(`${ctx}: cover slide missing tag or heading`);
    }
    if (s.type === 'compare' && (!isStr(s.before?.label) || !isStr(s.before?.text) || !isStr(s.after?.label) || !isStr(s.after?.text))) {
      errors.push(`${ctx}: compare slide ${i} missing before/after fields`);
    }
    if (s.type === 'steps' && (!Array.isArray(s.steps) || s.steps.length < 2 || s.steps.length > 4)) {
      errors.push(`${ctx}: steps slide ${i} must have 2–4 steps`);
    }
    if (s.type === 'bullets' && (!Array.isArray(s.bullets) || s.bullets.length < 2 || s.bullets.length > 4)) {
      errors.push(`${ctx}: bullets slide ${i} must have 2–4 bullets`);
    }
    if (s.type === 'results') {
      if (!Array.isArray(s.columns) || s.columns.length < 1 || s.columns.length > 3) {
        errors.push(`${ctx}: results slide ${i} must have 1–3 columns`);
      }
      if (!Array.isArray(s.rows) || s.rows.length < 2 || s.rows.length > 6) {
        errors.push(`${ctx}: results slide ${i} must have 2–6 rows`);
      }
      for (const col of s.columns || []) {
        if (/[↑↓]\s*$/u.test(col.label || '') && col.better) {
          warnings.push(`${ctx}: results column "${col.label}" already ends with an arrow; omit arrow from label when better is set`);
        }
      }
    }
    if (s.type === 'catch') {
      if (!Array.isArray(s.limitations) || s.limitations.length < 1 || s.limitations.length > 3) {
        errors.push(`${ctx}: catch slide ${i} must have 1–3 limitations`);
      }
      if (opts.strict && !isStr(s.bestUsedWhen)) {
        errors.push(`${ctx}: catch slide ${i} must include bestUsedWhen`);
      }
    }
    if (s.type === 'visual') {
      if (!/^https:\/\//i.test(s.mediaUrl || '')) {
        errors.push(`${ctx}: visual slide ${i} requires https mediaUrl`);
      } else if (opts.verifyMedia) {
        const ok = await verifyMediaUrl(s.mediaUrl);
        if (!ok) errors.push(`${ctx}: visual slide ${i} mediaUrl failed HTTP verification (${s.mediaUrl})`);
      }
    }
  }

  walkStrings(deck, (str) => {
    if (RAW_LATEX_RE.test(str)) {
      errors.push(`${ctx}: raw LaTeX found outside equation slide: "${str.slice(0, 60)}"`);
    }
    if (opts.strict && BANNED_OVERCLAIM_RE.test(str)) {
      warnings.push(`${ctx}: possible overclaim word in "${str.slice(0, 80)}"`);
    }
  }, true);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.check) {
    const raw = JSON.parse(fs.readFileSync(opts.check, 'utf8'));
    const list = Array.isArray(raw) ? raw : raw.items || [];
    const errors = [];
    const warnings = [];
    for (const item of list) {
      await validateEntry(item, opts, errors, warnings);
    }
    if (warnings.length > 0) {
      console.warn(`Warnings (${warnings.length}):\n` + warnings.map((w) => `  - ${w}`).join('\n'));
    }
    if (errors.length > 0) {
      console.error(`Errors (${errors.length}):\n` + errors.map((e) => `  - ${e}`).join('\n'));
      process.exit(1);
    }
    console.log(`Validated ${list.length} curated tech decks cleanly.`);
    return;
  }

  if (opts.merge) {
    const incomingRaw = JSON.parse(fs.readFileSync(opts.merge, 'utf8'));
    const incoming = Array.isArray(incomingRaw) ? incomingRaw : incomingRaw.items || [];
    const errors = [];
    const warnings = [];
    for (const item of incoming) {
      await validateEntry(item, { ...opts, strict: true }, errors, warnings);
    }
    if (errors.length > 0) {
      console.error(`Refusing merge due to ${errors.length} errors:\n` + errors.map((e) => `  - ${e}`).join('\n'));
      process.exit(1);
    }

    let existing = [];
    if (fs.existsSync(opts.file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(opts.file, 'utf8'));
        existing = Array.isArray(parsed.items) ? parsed.items : [];
      } catch {}
    }

    const byId = new Map();
    for (const item of existing) byId.set(item.id, item);
    for (const item of incoming) byId.set(item.id, item);

    // Keep freshest 500 curated tech decks sorted by publishedDate desc, then points desc; the API paginates them to clients.
    const merged = Array.from(byId.values())
      .sort(
        (a, b) =>
          (b.publishedDate || '').localeCompare(a.publishedDate || '') ||
          (b.points || 0) - (a.points || 0),
      )
      .slice(0, 500);

    const payload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      items: merged,
    };
    fs.mkdirSync(path.dirname(opts.file), { recursive: true });
    fs.writeFileSync(opts.file, JSON.stringify(payload, null, 2) + '\n');
    console.log(`Merged ${incoming.length} curated tech decks -> ${opts.file} (total: ${merged.length}).`);
    return;
  }

  // Default: validate existing data/tech-decks.json
  if (!fs.existsSync(opts.file)) {
    console.error(`File not found: ${opts.file}`);
    process.exit(1);
  }
  const data = JSON.parse(fs.readFileSync(opts.file, 'utf8'));
  const items = Array.isArray(data.items) ? data.items : [];
  const errors = [];
  const warnings = [];
  for (const item of items) {
    await validateEntry(item, opts, errors, warnings);
  }
  if (warnings.length > 0) {
    console.warn(`Warnings (${warnings.length}):\n` + warnings.map((w) => `  - ${w}`).join('\n'));
  }
  if (errors.length > 0) {
    console.error(`Errors (${errors.length}):\n` + errors.map((e) => `  - ${e}`).join('\n'));
    process.exit(1);
  }
  console.log(`OK: ${items.length} curated tech decks in ${opts.file} are valid.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
