#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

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

const NON_EMPIRICAL_KINDS = new Set(['vision', 'survey', 'theory']);

const RAW_LATEX_RE =
  /\\(?:cite|citep|citet|textbf|textit|emph|ref|eqref|label|frac|sum|mathbb|mathcal|operatorname)\b|\$(?![\d.,]+\b)[^$\n]{1,50}\$/;

const BANNED_OVERCLAIM_RE =
  /\b(proves|proved|proof|guarantees|guaranteed|solves|solved|revolutionary|breakthrough|game-changing|reliably|always|never)\b/i;

const HEADING_COUNT_RE =
  /^(?:(\d+)|two|three|four|five)\s*(?:-|\s+)(?:stage|step|key|core|main|finding|findings|pillar|pillars|piece|pieces|idea|ideas|fix|fixes|part|parts|way|ways|rule|rules|limit|limits|caveat|caveats)\b/i;

const WORD_TO_NUM = { two: 2, three: 3, four: 4, five: 5 };

const ACRONYM_WHITELIST = new Set([
  'AI', 'ML', 'DL', 'GPU', 'GPUS', 'CPU', 'CPUS', 'TPU', 'TPUS', 'LLM', 'LLMS',
  'VLM', 'VLMS', 'FP8', 'FP16', 'BF16', 'FP32', 'INT8', 'API', 'APIS', 'SOTA',
  'RL', 'SFT', 'DPO', 'PPO', 'GRPO', '3D', '2D', '4D', 'CNN', 'CNNS', 'RNN',
  'RNNS', 'MLP', 'MLPS', 'RGB', 'HSV', 'UI', 'GUI', 'URL', 'URLS', 'PDF', 'HTML',
  'JSON', 'SQL', 'CLI', 'SDK', 'DSL', 'FID', 'FVD', 'BLEU', 'CLIP', 'DINO', 'VAE',
  'VAES', 'MOE', 'MQA', 'GQA', 'MHA', 'KV', 'KL', 'IO', 'FPS', 'VFX', 'RPG', 'SWE',
  'COCO', 'CC12M', 'MMLU', 'RULER', 'BBH', 'GSM8K', 'VQA', 'POV', 'DPG', 'CMMD',
  'HPS', 'DMD2', 'IQA', 'AES', 'UE', 'T2V', 'T2I', 'I2V', 'HMR', 'VLA', 'VLAS',
  'WAM', 'WAMS', 'LSE', 'TFLOP', 'TFLOPS', 'FLOPS', 'FLOP', 'CUDA', 'VRAM', 'RAM',
  'GB', 'MB', 'KB', 'MS', 'CM', 'MM', 'USD', 'HTTP', 'HTTPS', 'MIT', 'ICLR',
  'NEURIPS', 'CVPR', 'ICCV', 'ECCV', 'ACL', 'EMNLP', 'RSS', 'ICRA', 'CORL',
  'USB', 'SSH', 'SVG', 'PNG', 'MP4', 'EMDB', 'RICH', '3DPW', 'GENMO', 'OPENCV',
  'FFMPEG', 'QWEN', 'GPT', 'BERT', 'VIT', 'GODOT', 'UNITY', 'UNREAL', 'SNU',
  'HKU', 'NVIDIA', 'AMD', 'GOOGLE', 'APPLE', 'META', 'TENCENT', 'MINIMAX', 'ZED',
]);

const VIDEO_EXT_RE = /\.(?:mp4|webm|mov|m4v)(?:[?#].*)?$/i;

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

function collectSlideStrings(slide) {
  const out = [];
  if (!slide || typeof slide !== 'object') return out;
  for (const k of ['tag', 'heading', 'setup', 'takeawayLabel', 'takeaway', 'bestUsedWhen', 'whyItMatters']) {
    if (isNonEmptyString(slide[k])) out.push({ field: k, text: slide[k] });
  }
  if (slide.metric) {
    if (isNonEmptyString(slide.metric.label)) out.push({ field: 'metric.label', text: slide.metric.label });
    if (isNonEmptyString(slide.metric.baseline)) out.push({ field: 'metric.baseline', text: slide.metric.baseline });
  }
  if (isNonEmptyString(slide.before?.label)) out.push({ field: 'before.label', text: slide.before.label });
  if (isNonEmptyString(slide.before?.text)) out.push({ field: 'before.text', text: slide.before.text });
  if (isNonEmptyString(slide.after?.label)) out.push({ field: 'after.label', text: slide.after.label });
  if (isNonEmptyString(slide.after?.text)) out.push({ field: 'after.text', text: slide.after.text });
  if (Array.isArray(slide.steps)) {
    slide.steps.forEach((st, i) => {
      if (isNonEmptyString(st?.title)) out.push({ field: `steps[${i}].title`, text: st.title });
      if (isNonEmptyString(st?.text)) out.push({ field: `steps[${i}].text`, text: st.text });
    });
  }
  if (Array.isArray(slide.bullets)) {
    slide.bullets.forEach((b, i) => {
      if (isNonEmptyString(b?.lead)) out.push({ field: `bullets[${i}].lead`, text: b.lead });
      if (isNonEmptyString(b?.text)) out.push({ field: `bullets[${i}].text`, text: b.text });
    });
  }
  if (Array.isArray(slide.limitations)) {
    slide.limitations.forEach((l, i) => {
      if (isNonEmptyString(l?.lead)) out.push({ field: `limitations[${i}].lead`, text: l.lead });
      if (isNonEmptyString(l?.text)) out.push({ field: `limitations[${i}].text`, text: l.text });
    });
  }
  return out;
}

function parseArgs(argv) {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const opts = {
    file: path.join(repoRoot, 'data', 'daily-decks.json'),
    merge: '',
    check: '',
    strict: false,
    verifyMedia: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--file' && argv[i + 1]) {
      opts.file = path.resolve(argv[++i]);
    } else if (arg === '--merge' && argv[i + 1]) {
      opts.merge = path.resolve(argv[++i]);
    } else if (arg === '--check' && argv[i + 1]) {
      opts.check = path.resolve(argv[++i]);
    } else if (arg === '--strict') {
      opts.strict = true;
    } else if (arg === '--verify-media') {
      opts.verifyMedia = true;
    }
  }
  return opts;
}

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

function isV2Deck(deck) {
  if (!deck || typeof deck !== 'object') return false;
  if (isNonEmptyString(deck.paperTitle) || isNonEmptyString(deck.kind)) return true;
  if (!Array.isArray(deck.slides)) return false;
  return deck.slides.some(
    (s) =>
      s &&
      (s.type === 'steps' ||
        s.type === 'results' ||
        s.type === 'equation' ||
        s.type === 'outro'),
  );
}

function checkNoRawLatex(value, ctx, errors, skipEquationFields = false) {
  if (typeof value === 'string') {
    const m = value.match(RAW_LATEX_RE);
    if (m) {
      errors.push(`${ctx}: contains raw LaTeX (${m[0]})`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => checkNoRawLatex(v, `${ctx}[${i}]`, errors, skipEquationFields));
    return;
  }
  if (value && typeof value === 'object') {
    const isEqSlide = value.type === 'equation';
    for (const [k, v] of Object.entries(value)) {
      if (skipEquationFields && isEqSlide && (k === 'latex' || k === 'symbols')) {
        if (k === 'symbols' && Array.isArray(v)) {
          v.forEach((sym, sIdx) => {
            if (sym && typeof sym.text === 'string') {
              checkNoRawLatex(sym.text, `${ctx}.symbols[${sIdx}].text`, errors, true);
            }
          });
        }
        continue;
      }
      checkNoRawLatex(v, `${ctx}.${k}`, errors, skipEquationFields);
    }
  }
}

function collectTextForWarnings(deck) {
  const texts = [];
  if (isNonEmptyString(deck.gist)) texts.push({ ctx: 'gist', text: deck.gist });
  if (deck.builder && typeof deck.builder === 'object') {
    for (const k of ['code', 'scope', 'baseline', 'catch']) {
      if (isNonEmptyString(deck.builder[k])) {
        texts.push({ ctx: `builder.${k}`, text: deck.builder[k] });
      }
    }
  }
  if (Array.isArray(deck.slides)) {
    deck.slides.forEach((s, idx) => {
      if (!s || typeof s !== 'object') return;
      const p = `slides[${idx}]`;
      for (const k of ['tag', 'heading', 'setup', 'caption', 'lookAt', 'takeawayLabel', 'takeaway', 'whyItMatters', 'bestUsedWhen', 'meaning', 'footnote']) {
        if (isNonEmptyString(s[k])) texts.push({ ctx: `${p}.${k}`, text: s[k] });
      }
      if (s.metric) {
        if (isNonEmptyString(s.metric.label)) texts.push({ ctx: `${p}.metric.label`, text: s.metric.label });
        if (isNonEmptyString(s.metric.baseline)) texts.push({ ctx: `${p}.metric.baseline`, text: s.metric.baseline });
      }
      if (s.before?.label) texts.push({ ctx: `${p}.before.label`, text: s.before.label });
      if (s.before?.text) texts.push({ ctx: `${p}.before`, text: s.before.text });
      if (s.after?.label) texts.push({ ctx: `${p}.after.label`, text: s.after.label });
      if (s.after?.text) texts.push({ ctx: `${p}.after`, text: s.after.text });
      if (Array.isArray(s.bullets)) {
        s.bullets.forEach((b, i) => {
          if (b?.lead) texts.push({ ctx: `${p}.bullets[${i}].lead`, text: b.lead });
          if (b?.text) texts.push({ ctx: `${p}.bullets[${i}].text`, text: b.text });
        });
      }
      if (Array.isArray(s.steps)) {
        s.steps.forEach((st, i) => {
          if (st?.title) texts.push({ ctx: `${p}.steps[${i}].title`, text: st.title });
          if (st?.text) texts.push({ ctx: `${p}.steps[${i}].text`, text: st.text });
        });
      }
      if (Array.isArray(s.limitations)) {
        s.limitations.forEach((l, i) => {
          if (l?.lead) texts.push({ ctx: `${p}.limitations[${i}].lead`, text: l.lead });
          if (l?.text) texts.push({ ctx: `${p}.limitations[${i}].text`, text: l.text });
        });
      }
      if (Array.isArray(s.points)) {
        s.points.forEach((pt, i) => {
          if (isNonEmptyString(pt)) texts.push({ ctx: `${p}.points[${i}]`, text: pt });
        });
      }
      if (Array.isArray(s.symbols)) {
        s.symbols.forEach((sym, i) => {
          if (isNonEmptyString(sym?.text)) texts.push({ ctx: `${p}.symbols[${i}].text`, text: sym.text });
        });
      }
    });
  }
  return texts;
}

function checkHeadingCount(heading, actualCount, ctx, warnings) {
  if (!isNonEmptyString(heading)) return;
  const m = heading.trim().match(HEADING_COUNT_RE);
  if (!m) return;
  const token = heading.trim().split(/[\s-]+/)[0].toLowerCase();
  const expected = m[1] ? Number(m[1]) : WORD_TO_NUM[token];
  if (expected && expected !== actualCount) {
    warnings.push(`${ctx}: heading "${heading}" implies ${expected} items, but slide has ${actualCount}`);
  }
}

function validateDeck(deck, idHint) {
  const errors = [];
  const warnings = [];
  const mediaUrls = [];

  if (!deck || typeof deck !== 'object' || Array.isArray(deck)) {
    return { errors: [`${idHint}: deck must be an object`], warnings, mediaUrls };
  }

  const label = isNonEmptyString(deck.arxivId) ? deck.arxivId : idHint;
  const v2 = isV2Deck(deck);

  if (!isNonEmptyString(deck.arxivId)) errors.push(`${label}: missing arxivId`);
  if (!isNonEmptyString(deck.generatedAt)) errors.push(`${label}: missing generatedAt`);
  if (!ALLOWED_TOPICS.has(deck.topic)) {
    errors.push(`${label}: invalid topic "${deck.topic}"`);
  }
  if (!isNonEmptyString(deck.gist)) {
    errors.push(`${label}: missing gist`);
  } else if (deck.gist.trim().length > 280) {
    errors.push(`${label}: gist exceeds 280 chars (${deck.gist.trim().length})`);
  }

  if (v2) {
    if (!isNonEmptyString(deck.paperTitle)) {
      errors.push(`${label}: v2 deck requires exact paperTitle`);
    }
    if (!ALLOWED_KINDS.has(deck.kind)) {
      errors.push(`${label}: v2 deck requires valid kind (${Array.from(ALLOWED_KINDS).join('|')})`);
    }
  } else if (deck.kind !== undefined && !ALLOWED_KINDS.has(deck.kind)) {
    errors.push(`${label}: invalid kind "${deck.kind}"`);
  }

  if (deck.authors !== undefined) {
    if (!Array.isArray(deck.authors) || !deck.authors.every((a) => isNonEmptyString(a))) {
      errors.push(`${label}: authors must be an array of non-empty strings when present`);
    }
  }
  if (deck.orgName !== undefined && typeof deck.orgName !== 'string') {
    errors.push(`${label}: orgName must be a string when present`);
  }

  if (deck.builder !== undefined) {
    if (!deck.builder || typeof deck.builder !== 'object' || Array.isArray(deck.builder)) {
      errors.push(`${label}: builder must be an object when present`);
    } else {
      for (const k of ['code', 'scope', 'baseline', 'catch']) {
        if (deck.builder[k] !== undefined && typeof deck.builder[k] !== 'string') {
          errors.push(`${label}.builder.${k}: must be a string`);
        }
      }
      if (isNonEmptyString(deck.builder.catch) && deck.builder.catch.trim().length > 80) {
        warnings.push(`${label}.builder.catch: exceeds 80 chars (${deck.builder.catch.trim().length})`);
      }
    }
  } else if (v2) {
    errors.push(`${label}: v2 deck requires builder object`);
  }

  if (!Array.isArray(deck.slides)) {
    errors.push(`${label}: slides must be an array`);
    return { errors, warnings, mediaUrls };
  }

  const minSlides = v2 ? 5 : 2;
  const maxSlides = v2 ? 14 : 14;
  if (deck.slides.length < minSlides || deck.slides.length > maxSlides) {
    errors.push(
      `${label}: slides count ${deck.slides.length} outside allowed range ${minSlides}..${maxSlides}`,
    );
  }

  let coverSlide = null;
  let resultsCount = 0;
  let catchCount = 0;
  let outroCount = 0;

  deck.slides.forEach((s, idx) => {
    const sCtx = `${label}.slides[${idx}]`;
    if (!s || typeof s !== 'object') {
      errors.push(`${sCtx}: slide must be an object`);
      return;
    }
    switch (s.type) {
      case 'cover': {
        coverSlide = s;
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        else if (v2 && s.heading.trim().length > 105) {
          warnings.push(`${sCtx}.heading: long cover heading (${s.heading.trim().length} chars)`);
        }
        if (s.metric !== undefined) {
          if (
            !s.metric ||
            typeof s.metric !== 'object' ||
            !isNonEmptyString(s.metric.value) ||
            !isNonEmptyString(s.metric.label)
          ) {
            errors.push(`${sCtx}.metric: must have non-empty value and label`);
          } else if (v2 && !isNonEmptyString(s.metric.baseline) && !NON_EMPIRICAL_KINDS.has(deck.kind)) {
            warnings.push(`${sCtx}.metric: missing baseline comparison`);
          }
        } else if (v2 && !NON_EMPIRICAL_KINDS.has(deck.kind)) {
          errors.push(`${sCtx}: v2 ${deck.kind} deck requires cover.metric`);
        }
        break;
      }

      case 'bullets': {
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (!Array.isArray(s.bullets) || s.bullets.length < 2 || s.bullets.length > 4) {
          errors.push(`${sCtx}: bullets must have 2..4 items`);
        } else {
          checkHeadingCount(s.tag, s.bullets.length, `${sCtx}.tag`, warnings);
          checkHeadingCount(s.heading, s.bullets.length, `${sCtx}.heading`, warnings);
          s.bullets.forEach((b, bIdx) => {
            if (!b || !isNonEmptyString(b.lead) || !isNonEmptyString(b.text)) {
              errors.push(`${sCtx}.bullets[${bIdx}]: missing lead or text`);
            } else if (v2 && b.text.trim().length > 220) {
              warnings.push(`${sCtx}.bullets[${bIdx}].text: exceeds 220 chars (${b.text.trim().length})`);
            }
            if (b?.stat !== undefined) {
              if (!isNonEmptyString(b.stat)) {
                errors.push(`${sCtx}.bullets[${bIdx}].stat: must be a non-empty string when present`);
              } else if (b.stat.trim().length > 14) {
                warnings.push(`${sCtx}.bullets[${bIdx}].stat: "${b.stat}" exceeds 14 chars`);
              }
            }
          });
        }
        break;
      }

      case 'compare': {
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (s.setup !== undefined && !isNonEmptyString(s.setup)) {
          errors.push(`${sCtx}.setup: must be a non-empty string when present`);
        }
        if (s.takeawayLabel !== undefined && !isNonEmptyString(s.takeawayLabel)) {
          errors.push(`${sCtx}.takeawayLabel: must be a non-empty string when present`);
        }
        if (
          !s.before ||
          !isNonEmptyString(s.before.label) ||
          !isNonEmptyString(s.before.text) ||
          !s.after ||
          !isNonEmptyString(s.after.label) ||
          !isNonEmptyString(s.after.text)
        ) {
          errors.push(`${sCtx}: before and after must each have label and text`);
        } else if (v2) {
          if (s.before.text.trim().length > 260) {
            warnings.push(`${sCtx}.before.text: exceeds 260 chars (${s.before.text.trim().length})`);
          }
          if (s.after.text.trim().length > 260) {
            warnings.push(`${sCtx}.after.text: exceeds 260 chars (${s.after.text.trim().length})`);
          }
        }
        break;
      }

      case 'visual': {
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (!isNonEmptyString(s.caption)) errors.push(`${sCtx}: missing caption`);
        if (s.mediaKind !== 'image' && s.mediaKind !== 'video') {
          errors.push(`${sCtx}: mediaKind must be "image" or "video"`);
        }
        if (
          typeof s.mediaUrl !== 'string' ||
          !/^https?:\/\//i.test(s.mediaUrl) ||
          s.mediaUrl.includes('cdn-thumbnails.huggingface.co')
        ) {
          errors.push(`${sCtx}: invalid mediaUrl "${s.mediaUrl}"`);
        } else {
          mediaUrls.push({ ctx: sCtx, url: s.mediaUrl, kind: s.mediaKind });
          const looksVideo = VIDEO_EXT_RE.test(s.mediaUrl);
          if (s.mediaKind === 'video' && !looksVideo) {
            warnings.push(`${sCtx}: mediaKind is video but URL does not look like a video file`);
          }
          if (s.mediaKind === 'image' && looksVideo) {
            errors.push(`${sCtx}: mediaKind is image but URL is a video file`);
          }
        }
        if (s.posterUrl !== undefined) {
          if (
            typeof s.posterUrl !== 'string' ||
            !/^https?:\/\//i.test(s.posterUrl) ||
            s.posterUrl.includes('cdn-thumbnails.huggingface.co')
          ) {
            errors.push(`${sCtx}: invalid posterUrl "${s.posterUrl}"`);
          }
        }
        if (v2 && s.mediaKind === 'image' && !isNonEmptyString(s.lookAt)) {
          warnings.push(`${sCtx}: figure slide missing guided lookAt sentence`);
        }
        break;
      }

      case 'steps': {
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (!Array.isArray(s.steps) || s.steps.length < 2 || s.steps.length > 4) {
          errors.push(`${sCtx}: steps must have 2..4 items`);
        } else {
          checkHeadingCount(s.tag, s.steps.length, `${sCtx}.tag`, warnings);
          checkHeadingCount(s.heading, s.steps.length, `${sCtx}.heading`, warnings);
          s.steps.forEach((st, stIdx) => {
            if (!st || !isNonEmptyString(st.title) || !isNonEmptyString(st.text)) {
              errors.push(`${sCtx}.steps[${stIdx}]: missing title or text`);
            } else if (st.text.trim().length > 230) {
              warnings.push(`${sCtx}.steps[${stIdx}].text: exceeds 230 chars (${st.text.trim().length})`);
            }
          });
        }
        break;
      }

      case 'results': {
        resultsCount++;
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (s.takeawayLabel !== undefined && !isNonEmptyString(s.takeawayLabel)) {
          errors.push(`${sCtx}.takeawayLabel: must be a non-empty string when present`);
        }
        if (s.takeaway !== undefined && !isNonEmptyString(s.takeaway)) {
          errors.push(`${sCtx}.takeaway: must be a non-empty string when present`);
        }
        if (!Array.isArray(s.columns) || s.columns.length < 1 || s.columns.length > 3) {
          errors.push(`${sCtx}: results.columns must have 1..3 columns`);
        } else {
          s.columns.forEach((c, cIdx) => {
            if (!c || !isNonEmptyString(c.label)) {
              errors.push(`${sCtx}.columns[${cIdx}]: missing label`);
            }
            if (c?.better !== undefined && c.better !== 'higher' && c.better !== 'lower') {
              errors.push(`${sCtx}.columns[${cIdx}].better: must be "higher" or "lower"`);
            }
          });
        }
        if (!Array.isArray(s.rows) || s.rows.length < 2 || s.rows.length > 6) {
          errors.push(`${sCtx}: results.rows must have 2..6 rows`);
        } else {
          const colLen = Array.isArray(s.columns) ? s.columns.length : 0;
          let highlighted = 0;
          let baseline = 0;
          s.rows.forEach((r, rIdx) => {
            if (!r || !isNonEmptyString(r.method)) {
              errors.push(`${sCtx}.rows[${rIdx}]: missing method`);
            }
            if (r?.sublabel !== undefined && !isNonEmptyString(r.sublabel)) {
              errors.push(`${sCtx}.rows[${rIdx}].sublabel: must be a non-empty string when present`);
            }
            if (!Array.isArray(r?.values) || r.values.length !== colLen) {
              errors.push(`${sCtx}.rows[${rIdx}]: values length must equal columns length (${colLen})`);
            } else {
              r.values.forEach((v, cIdx) => {
                if (!isNonEmptyString(v)) {
                  errors.push(`${sCtx}.rows[${rIdx}]: every cell value must be a non-empty string`);
                } else if (PLUS_MINUS_CELL_RE.test(v)) {
                  errors.push(`${sCtx}.rows[${rIdx}].values[${cIdx}]: contains "±" noise clutter ("${v}") — move variance to footnote/takeaway`);
                }
              });
            }
            if (r?.highlight) highlighted++;
            else baseline++;
          });
          if (highlighted < 1) {
            errors.push(`${sCtx}: results table needs at least 1 highlighted row`);
          }
          if (baseline < 1) {
            errors.push(`${sCtx}: results table needs at least 1 non-highlighted baseline row`);
          }
        }
        break;
      }

      case 'equation': {
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (!isNonEmptyString(s.latex)) errors.push(`${sCtx}: missing latex`);
        if (!isNonEmptyString(s.meaning)) errors.push(`${sCtx}: missing meaning`);
        if (!Array.isArray(s.symbols) || s.symbols.length < 2 || s.symbols.length > 5) {
          errors.push(`${sCtx}: equation.symbols must have 2..5 items`);
        } else {
          s.symbols.forEach((sym, symIdx) => {
            if (!sym || !isNonEmptyString(sym.symbol) || !isNonEmptyString(sym.text)) {
              errors.push(`${sCtx}.symbols[${symIdx}]: missing symbol or text`);
            }
          });
        }
        break;
      }

      case 'catch': {
        catchCount++;
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (!v2 && !isNonEmptyString(s.whyItMatters)) {
          errors.push(`${sCtx}: v1 catch slide requires whyItMatters`);
        }
        if (v2 && !isNonEmptyString(s.bestUsedWhen)) {
          errors.push(`${sCtx}: v2 catch slide requires bestUsedWhen`);
        }
        if (!Array.isArray(s.limitations) || s.limitations.length < 1 || s.limitations.length > 3) {
          errors.push(`${sCtx}: limitations must have 1..3 items`);
        } else {
          s.limitations.forEach((lim, lIdx) => {
            if (!lim || !isNonEmptyString(lim.lead) || !isNonEmptyString(lim.text)) {
              errors.push(`${sCtx}.limitations[${lIdx}]: missing lead or text`);
            }
          });
        }
        break;
      }

      case 'outro': {
        outroCount++;
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (!Array.isArray(s.points) || s.points.length < 2 || s.points.length > 3) {
          errors.push(`${sCtx}: outro.points must have 2..3 items`);
        } else {
          s.points.forEach((pt, pIdx) => {
            if (!isNonEmptyString(pt)) {
              errors.push(`${sCtx}.points[${pIdx}]: must be a non-empty string`);
            } else if (pt.trim().length > 180) {
              warnings.push(`${sCtx}.points[${pIdx}]: exceeds 180 chars (${pt.trim().length})`);
            }
          });
        }
        break;
      }

      default:
        errors.push(`${sCtx}: unknown slide type "${s.type}"`);
    }
  });

  if (v2) {
    if (!coverSlide) errors.push(`${label}: v2 deck requires a cover slide`);
    if (catchCount < 1) errors.push(`${label}: v2 deck requires a catch slide`);
    if (outroCount < 1) errors.push(`${label}: v2 deck requires an outro slide`);
    if (!NON_EMPIRICAL_KINDS.has(deck.kind) && resultsCount < 1) {
      errors.push(`${label}: v2 ${deck.kind} deck requires a results slide`);
    }

    // Understand-First Slide-2 ordering check: compare/steps must precede visual/results/equation
    const firstEvidenceIdx = deck.slides.findIndex(
      (s) => s && (s.type === 'visual' || s.type === 'results' || s.type === 'equation'),
    );
    const firstExplanationIdx = deck.slides.findIndex(
      (s) => s && (s.type === 'compare' || s.type === 'steps'),
    );
    const slide2 = deck.slides[1];
    if (slide2 && (slide2.type === 'visual' || slide2.type === 'results' || slide2.type === 'equation')) {
      errors.push(
        `${label}: Understand-First violation — slides[1] (Slide 2) must explain the context/mechanism ("compare"/"steps"/"bullets"), not "${slide2.type}"`,
      );
    }
    if (firstEvidenceIdx >= 0 && firstExplanationIdx >= 0 && firstEvidenceIdx < firstExplanationIdx) {
      errors.push(
        `${label}: Understand-First violation — "${deck.slides[firstEvidenceIdx].type}" (slides[${firstEvidenceIdx}]) appears before "${deck.slides[firstExplanationIdx].type}" (slides[${firstExplanationIdx}])`,
      );
    }

    // Phase-1 & Catch untranslated jargon-leak guard
    deck.slides.forEach((s, idx) => {
      if (!s || typeof s !== 'object') return;
      const isPhase1Slide =
        (firstEvidenceIdx === -1 ? idx <= 3 : idx < firstEvidenceIdx) &&
        (s.type === 'cover' || s.type === 'compare' || s.type === 'steps' || s.type === 'bullets');
      if (isPhase1Slide || s.type === 'catch') {
        for (const { field, text } of collectSlideStrings(s)) {
          for (const jp of PHASE1_JARGON_PATTERNS) {
            if (jp.re.test(text)) {
              errors.push(
                `${label}.slides[${idx}].${field}: untranslated jargon "${jp.label}" in ${s.type} slide`,
              );
            }
          }
        }
      }
    });
  }

  checkNoRawLatex(deck, label, errors, true);

  // Quality warnings
  const allTexts = collectTextForWarnings(deck);
  for (const { ctx, text } of allTexts) {
    const m = text.match(BANNED_OVERCLAIM_RE);
    if (m) {
      warnings.push(`${label}.${ctx}: banned overclaim word "${m[1]}"`);
    }
  }

  // Unexpanded acronyms check (3+ uppercase letters not in whitelist or method name)
  const fullCorpus = allTexts.map((t) => t.text).join(' ') + ' ' + (deck.paperTitle || '');
  const titleWords = new Set(
    ((deck.paperTitle || '').match(/\b[A-Z][A-Z0-9-]{2,}\b/g) || []).map((w) => w.toUpperCase()),
  );
  const seenAcronyms = new Set();
  for (const { ctx, text } of allTexts) {
    if (ctx === 'builder.code') continue;
    const matches = text.match(/\b[A-Z]{3,6}\b/g) || [];
    for (const acr of matches) {
      if (
        ACRONYM_WHITELIST.has(acr) ||
        titleWords.has(acr) ||
        seenAcronyms.has(acr)
      ) {
        continue;
      }
      // Check if expanded anywhere in deck as "(ACR)", "ACR (...)", "ACR-X (...)", or "ACR = ..."
      const expandedRe = new RegExp(
        `\\(${acr}(?:-[A-Za-z0-9]+)?\\)|\\b${acr}(?:-[A-Za-z0-9]+)?\\s*(?:\\([^)]{4,}\\)|=)`,
      );
      if (!expandedRe.test(fullCorpus)) {
        seenAcronyms.add(acr);
        warnings.push(`${label}: unexpanded acronym "${acr}"`);
      }
    }
  }

  return { errors, warnings, mediaUrls };
}

function extractIncomingMap(raw) {
  const out = {};
  if (Array.isArray(raw)) {
    raw.forEach((item, idx) => {
      const id = isNonEmptyString(item?.arxivId) ? item.arxivId.trim() : `index-${idx}`;
      out[id] = item;
    });
    return out;
  }
  if (raw && typeof raw === 'object') {
    const source =
      raw.decks && typeof raw.decks === 'object' && !Array.isArray(raw.decks)
        ? raw.decks
        : raw;
    for (const [key, val] of Object.entries(source)) {
      const id = isNonEmptyString(val?.arxivId) ? val.arxivId.trim() : key;
      out[id] = val;
    }
  }
  return out;
}

async function verifyMediaUrls(mediaList, errors) {
  const unique = new Map();
  for (const item of mediaList) {
    if (!unique.has(item.url)) unique.set(item.url, item);
  }
  const entries = Array.from(unique.values());
  const concurrency = 2;
  let cursor = 0;
  async function worker() {
    while (cursor < entries.length) {
      const item = entries[cursor++];
      let ok = false;
      let lastErr = '';
      for (let attempt = 0; attempt < 2 && !ok; attempt++) {
        try {
          const res = await fetch(item.url, {
            method: 'HEAD',
            redirect: 'follow',
            signal: AbortSignal.timeout(12000),
          });
          if (res.ok) {
            ok = true;
          } else {
            lastErr = `HTTP ${res.status}`;
            if (res.status === 404) break;
          }
        } catch (err) {
          lastErr = err.message;
        }
        if (!ok && attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      if (!ok) {
        errors.push(`${item.ctx}: media HEAD failed (${lastErr}) (${item.url})`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, worker));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  // Mode 1: --check <file> (validate standalone file without touching daily-decks.json)
  if (opts.check) {
    if (!fs.existsSync(opts.check)) {
      console.error(`Check target not found: ${opts.check}`);
      process.exit(1);
    }
    const raw = JSON.parse(fs.readFileSync(opts.check, 'utf8'));
    const map = extractIncomingMap(raw);
    const entries = Object.entries(map);
    if (entries.length === 0) {
      console.error(`No decks found in ${opts.check}`);
      process.exit(1);
    }
    const allErrors = [];
    const allWarnings = [];
    const allMedia = [];
    for (const [id, deck] of entries) {
      const res = validateDeck(deck, id);
      allErrors.push(...res.errors);
      allWarnings.push(...res.warnings);
      allMedia.push(...res.mediaUrls);
    }
    if (opts.verifyMedia && allMedia.length > 0) {
      await verifyMediaUrls(allMedia, allErrors);
    }
    if (allWarnings.length > 0) {
      console.warn(
        `Deck warnings (${allWarnings.length}):\n` + allWarnings.map((w) => ` ! ${w}`).join('\n'),
      );
    }
    const fatal = opts.strict ? [...allErrors, ...allWarnings] : allErrors;
    if (fatal.length > 0) {
      console.error('Deck validation failed:\n' + fatal.map((e) => ` - ${e}`).join('\n'));
      process.exit(1);
    }
    console.log(
      JSON.stringify({
        status: 'ok',
        checked: entries.length,
        warnings: allWarnings.length,
        verifiedMedia: opts.verifyMedia ? allMedia.length : 0,
      }),
    );
    return;
  }

  let currentFile = {
    version: 2,
    updatedAt: '',
    decks: {},
  };

  if (fs.existsSync(opts.file)) {
    const parsed = JSON.parse(fs.readFileSync(opts.file, 'utf8'));
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (parsed.version !== 1 && parsed.version !== 2) ||
      !parsed.decks ||
      typeof parsed.decks !== 'object' ||
      Array.isArray(parsed.decks)
    ) {
      console.error(`Invalid daily-decks structure in ${opts.file}`);
      process.exit(1);
    }
    currentFile = parsed;
  } else if (!opts.merge) {
    console.error(`File not found: ${opts.file}`);
    process.exit(1);
  }

  const allErrors = [];
  const allWarnings = [];
  const allMedia = [];

  for (const [key, deck] of Object.entries(currentFile.decks)) {
    const res = validateDeck(deck, key);
    allErrors.push(...res.errors);
    allWarnings.push(...res.warnings);
    allMedia.push(...res.mediaUrls);
  }

  if (opts.merge) {
    if (!fs.existsSync(opts.merge)) {
      console.error(`Merge source not found: ${opts.merge}`);
      process.exit(1);
    }
    const incomingRaw = JSON.parse(fs.readFileSync(opts.merge, 'utf8'));
    const incomingMap = extractIncomingMap(incomingRaw);
    const incomingEntries = Object.entries(incomingMap);
    if (incomingEntries.length === 0) {
      console.error(`No decks found in merge source: ${opts.merge}`);
      process.exit(1);
    }

    const incomingErrors = [];
    const incomingWarnings = [];
    const incomingMedia = [];
    for (const [id, deck] of incomingEntries) {
      const res = validateDeck(deck, id);
      incomingErrors.push(...res.errors);
      incomingWarnings.push(...res.warnings);
      incomingMedia.push(...res.mediaUrls);
    }

    if (opts.verifyMedia && incomingMedia.length > 0) {
      await verifyMediaUrls(incomingMedia, incomingErrors);
    }

    if (incomingWarnings.length > 0) {
      console.warn(
        `Incoming deck warnings (${incomingWarnings.length}):\n` +
          incomingWarnings.map((w) => ` ! ${w}`).join('\n'),
      );
    }

    const fatal = opts.strict
      ? [...incomingErrors, ...incomingWarnings]
      : incomingErrors;

    if (fatal.length > 0) {
      console.error('Deck validation failed:\n' + fatal.map((e) => ` - ${e}`).join('\n'));
      process.exit(1);
    }

    const merged = { ...currentFile.decks };
    for (const [id, deck] of incomingEntries) {
      merged[deck.arxivId || id] = deck;
    }

    // Keep up to 2,000 curated paper decks sorted newest-first; the API paginates them to clients.
    const sortedEntries = Object.entries(merged)
      .sort((a, b) => String(b[1].generatedAt).localeCompare(String(a[1].generatedAt)))
      .slice(0, 2000);

    const anyV2 = sortedEntries.some(([, d]) => isV2Deck(d));
    const nextPayload = {
      version: anyV2 ? 2 : 1,
      updatedAt: new Date().toISOString(),
      decks: Object.fromEntries(sortedEntries),
    };

    fs.mkdirSync(path.dirname(opts.file), { recursive: true });
    fs.writeFileSync(opts.file, JSON.stringify(nextPayload, null, 2) + '\n', 'utf8');

    console.log(
      JSON.stringify({
        status: 'ok',
        file: opts.file,
        version: nextPayload.version,
        addedOrUpdated: incomingEntries.length,
        totalDecks: sortedEntries.length,
        warnings: incomingWarnings.length,
      }),
    );
    return;
  }

  if (opts.verifyMedia && allMedia.length > 0) {
    await verifyMediaUrls(allMedia, allErrors);
  }

  if (allWarnings.length > 0) {
    console.warn(
      `Deck warnings (${allWarnings.length}):\n` + allWarnings.map((w) => ` ! ${w}`).join('\n'),
    );
  }

  const fatal = opts.strict ? [...allErrors, ...allWarnings] : allErrors;
  if (fatal.length > 0) {
    console.error('Deck validation failed:\n' + fatal.map((e) => ` - ${e}`).join('\n'));
    process.exit(1);
  }

  console.log(
    JSON.stringify({
      status: 'ok',
      file: opts.file,
      version: currentFile.version,
      totalDecks: Object.keys(currentFile.decks).length,
      warnings: allWarnings.length,
    }),
  );
}

main();
