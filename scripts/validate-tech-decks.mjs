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

const PHASE1_JARGON_PATTERNS = [
  { label: 'GRPO', re: /\bGRPO\b/ },
  { label: 'SFT', re: /\bSFT\b/ },
  { label: 'FP8', re: /\bFP8\b/ },
  { label: 'KV cache', re: /\bKV[- ]cache\b/i },
  { label: 'VLA', re: /\bVLAs?\b/ },
  { label: 'WAM', re: /\bWAMs?\b/ },
  { label: 'TCB', re: /\bTCB\b/ },
  { label: 'MIR', re: /\bMIR\b/ },
  { label: 'gradient projection', re: /\bgradient projection\b/i },
  { label: 'backward pass', re: /\bbackward[- ]pass\b/i },
  { label: 'speculative decoding', re: /\bspeculative decoding\b/i },
];

const PLUS_MINUS_CELL_RE = /±|\+\/-/;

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

function collectSlideStrings(slide) {
  const out = [];
  if (!slide || typeof slide !== 'object') return out;
  for (const k of ['tag', 'heading', 'setup', 'takeawayLabel', 'takeaway', 'bestUsedWhen', 'whyItMatters']) {
    if (isStr(slide[k])) out.push({ field: k, text: slide[k] });
  }
  if (slide.metric) {
    if (isStr(slide.metric.label)) out.push({ field: 'metric.label', text: slide.metric.label });
    if (isStr(slide.metric.baseline)) out.push({ field: 'metric.baseline', text: slide.metric.baseline });
  }
  if (isStr(slide.before?.label)) out.push({ field: 'before.label', text: slide.before.label });
  if (isStr(slide.before?.text)) out.push({ field: 'before.text', text: slide.before.text });
  if (isStr(slide.after?.label)) out.push({ field: 'after.label', text: slide.after.label });
  if (isStr(slide.after?.text)) out.push({ field: 'after.text', text: slide.after.text });
  if (Array.isArray(slide.steps)) {
    slide.steps.forEach((st, i) => {
      if (isStr(st?.title)) out.push({ field: `steps[${i}].title`, text: st.title });
      if (isStr(st?.text)) out.push({ field: `steps[${i}].text`, text: st.text });
    });
  }
  if (Array.isArray(slide.bullets)) {
    slide.bullets.forEach((b, i) => {
      if (isStr(b?.lead)) out.push({ field: `bullets[${i}].lead`, text: b.lead });
      if (isStr(b?.text)) out.push({ field: `bullets[${i}].text`, text: b.text });
    });
  }
  if (Array.isArray(slide.limitations)) {
    slide.limitations.forEach((l, i) => {
      if (isStr(l?.lead)) out.push({ field: `limitations[${i}].lead`, text: l.lead });
      if (isStr(l?.text)) out.push({ field: `limitations[${i}].text`, text: l.text });
    });
  }
  return out;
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

  // Understand-First Slide-2 ordering check: compare/steps must precede visual/results/equation
  const firstEvidenceIdx = slides.findIndex(
    (s) => s?.type === 'visual' || s?.type === 'results' || s?.type === 'equation',
  );
  const firstExplanationIdx = slides.findIndex(
    (s) => s?.type === 'compare' || s?.type === 'steps',
  );
  if (slides[1] && (slides[1].type === 'visual' || slides[1].type === 'results' || slides[1].type === 'equation')) {
    errors.push(
      `${ctx}: Understand-First violation — slide 1 (Slide 2) must explain the context/mechanism ("compare"/"steps"/"bullets"), not "${slides[1].type}"`,
    );
  }
  if (firstEvidenceIdx >= 0 && firstExplanationIdx >= 0 && firstEvidenceIdx < firstExplanationIdx) {
    errors.push(
      `${ctx}: Understand-First violation — "${slides[firstEvidenceIdx].type}" (slides[${firstEvidenceIdx}]) appears before "${slides[firstExplanationIdx].type}" (slides[${firstExplanationIdx}])`,
    );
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
    if (s.type === 'compare') {
      if (!isStr(s.before?.label) || !isStr(s.before?.text) || !isStr(s.after?.label) || !isStr(s.after?.text)) {
        errors.push(`${ctx}: compare slide ${i} missing before/after fields`);
      }
      if (s.setup !== undefined && !isStr(s.setup)) {
        errors.push(`${ctx}: compare slide ${i} setup must be a non-empty string when present`);
      }
      if (s.takeawayLabel !== undefined && !isStr(s.takeawayLabel)) {
        errors.push(`${ctx}: compare slide ${i} takeawayLabel must be a non-empty string when present`);
      }
    }
    if (s.type === 'steps' && (!Array.isArray(s.steps) || s.steps.length < 2 || s.steps.length > 4)) {
      errors.push(`${ctx}: steps slide ${i} must have 2–4 steps`);
    }
    if (s.type === 'bullets') {
      if (!Array.isArray(s.bullets) || s.bullets.length < 2 || s.bullets.length > 4) {
        errors.push(`${ctx}: bullets slide ${i} must have 2–4 bullets`);
      } else {
        s.bullets.forEach((b, bIdx) => {
          if (b?.stat !== undefined) {
            if (!isStr(b.stat)) {
              errors.push(`${ctx}: bullets slide ${i} item ${bIdx} stat must be a non-empty string`);
            } else if (b.stat.trim().length > 14) {
              warnings.push(`${ctx}: bullets slide ${i} item ${bIdx} stat "${b.stat}" exceeds 14 chars`);
            }
          }
        });
      }
    }
    if (s.type === 'results') {
      if (!Array.isArray(s.columns) || s.columns.length < 1 || s.columns.length > 3) {
        errors.push(`${ctx}: results slide ${i} must have 1–3 columns`);
      }
      if (!Array.isArray(s.rows) || s.rows.length < 2 || s.rows.length > 6) {
        errors.push(`${ctx}: results slide ${i} must have 2–6 rows`);
      } else {
        s.rows.forEach((r, rIdx) => {
          if (r?.sublabel !== undefined && !isStr(r.sublabel)) {
            errors.push(`${ctx}: results slide ${i} row ${rIdx} sublabel must be a non-empty string`);
          }
          (r?.values || []).forEach((v, cIdx) => {
            if (typeof v === 'string' && PLUS_MINUS_CELL_RE.test(v)) {
              errors.push(`${ctx}: results slide ${i} row ${rIdx} col ${cIdx} has "±" noise clutter ("${v}") — move variance to footnote/takeaway`);
            }
          });
        });
      }
      if (s.takeawayLabel !== undefined && !isStr(s.takeawayLabel)) {
        errors.push(`${ctx}: results slide ${i} takeawayLabel must be a non-empty string`);
      }
      if (s.takeaway !== undefined && !isStr(s.takeaway)) {
        errors.push(`${ctx}: results slide ${i} takeaway must be a non-empty string`);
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

    // Phase-1 & Catch untranslated jargon-leak guard
    const isPhase1Slide =
      (firstEvidenceIdx === -1 ? i <= 3 : i < firstEvidenceIdx) &&
      (s.type === 'cover' || s.type === 'compare' || s.type === 'steps' || s.type === 'bullets');
    if (isPhase1Slide || s.type === 'catch') {
      for (const { field, text } of collectSlideStrings(s)) {
        for (const jp of PHASE1_JARGON_PATTERNS) {
          if (jp.re.test(text)) {
            errors.push(`${ctx}: slides[${i}].${field} contains untranslated jargon "${jp.label}" in ${s.type} slide`);
          }
        }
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
