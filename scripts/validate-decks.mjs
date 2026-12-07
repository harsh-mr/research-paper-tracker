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

const RAW_LATEX_RE = /\\(?:cite|citep|citet|textbf|textit|emph|ref|eqref|label)\{/;

function parseArgs(argv) {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const opts = {
    file: path.join(repoRoot, 'data', 'daily-decks.json'),
    merge: '',
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--file' && argv[i + 1]) {
      opts.file = path.resolve(argv[++i]);
    } else if (argv[i] === '--merge' && argv[i + 1]) {
      opts.merge = path.resolve(argv[++i]);
    }
  }
  return opts;
}

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

function checkNoRawLatex(value, ctx, errors) {
  if (typeof value === 'string') {
    if (RAW_LATEX_RE.test(value)) {
      errors.push(`${ctx}: contains raw LaTeX command (${value.match(RAW_LATEX_RE)[0]})`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => checkNoRawLatex(v, `${ctx}[${i}]`, errors));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      checkNoRawLatex(v, `${ctx}.${k}`, errors);
    }
  }
}

function validateDeck(deck, idHint) {
  const errors = [];
  if (!deck || typeof deck !== 'object' || Array.isArray(deck)) {
    return [`${idHint}: deck must be an object`];
  }
  const label = isNonEmptyString(deck.arxivId) ? deck.arxivId : idHint;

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

  if (deck.builder !== undefined) {
    if (!deck.builder || typeof deck.builder !== 'object' || Array.isArray(deck.builder)) {
      errors.push(`${label}: builder must be an object when present`);
    } else {
      for (const k of ['code', 'scope', 'baseline', 'catch']) {
        if (deck.builder[k] !== undefined && typeof deck.builder[k] !== 'string') {
          errors.push(`${label}.builder.${k}: must be a string`);
        }
      }
    }
  }

  if (!Array.isArray(deck.slides) || deck.slides.length < 2 || deck.slides.length > 7) {
    errors.push(`${label}: slides must be an array of 2..7 items`);
    return errors;
  }

  deck.slides.forEach((s, idx) => {
    const sCtx = `${label}.slides[${idx}]`;
    if (!s || typeof s !== 'object') {
      errors.push(`${sCtx}: slide must be an object`);
      return;
    }
    switch (s.type) {
      case 'cover': {
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (s.metric !== undefined) {
          if (
            !s.metric ||
            typeof s.metric !== 'object' ||
            !isNonEmptyString(s.metric.value) ||
            !isNonEmptyString(s.metric.label)
          ) {
            errors.push(`${sCtx}.metric: must have non-empty value and label`);
          }
        }
        break;
      }
      case 'bullets': {
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (!Array.isArray(s.bullets) || s.bullets.length < 2 || s.bullets.length > 4) {
          errors.push(`${sCtx}: bullets must have 2..4 items`);
        } else {
          s.bullets.forEach((b, bIdx) => {
            if (!b || !isNonEmptyString(b.lead) || !isNonEmptyString(b.text)) {
              errors.push(`${sCtx}.bullets[${bIdx}]: missing lead or text`);
            }
          });
        }
        break;
      }
      case 'compare': {
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (
          !s.before ||
          !isNonEmptyString(s.before.label) ||
          !isNonEmptyString(s.before.text) ||
          !s.after ||
          !isNonEmptyString(s.after.label) ||
          !isNonEmptyString(s.after.text)
        ) {
          errors.push(`${sCtx}: before and after must each have label and text`);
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
          !s.mediaUrl.startsWith('https://') ||
          s.mediaUrl.includes('cdn-thumbnails.huggingface.co')
        ) {
          errors.push(`${sCtx}: invalid mediaUrl "${s.mediaUrl}"`);
        }
        break;
      }
      case 'catch': {
        if (!isNonEmptyString(s.tag)) errors.push(`${sCtx}: missing tag`);
        if (!isNonEmptyString(s.heading)) errors.push(`${sCtx}: missing heading`);
        if (!isNonEmptyString(s.whyItMatters)) errors.push(`${sCtx}: missing whyItMatters`);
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
      default:
        errors.push(`${sCtx}: unknown slide type "${s.type}"`);
    }
  });

  checkNoRawLatex(deck, label, errors);
  return errors;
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
    const source = raw.decks && typeof raw.decks === 'object' && !Array.isArray(raw.decks)
      ? raw.decks
      : raw;
    for (const [key, val] of Object.entries(source)) {
      const id = isNonEmptyString(val?.arxivId) ? val.arxivId.trim() : key;
      out[id] = val;
    }
  }
  return out;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  let currentFile = {
    version: 1,
    updatedAt: '',
    decks: {},
  };

  if (fs.existsSync(opts.file)) {
    const parsed = JSON.parse(fs.readFileSync(opts.file, 'utf8'));
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.version !== 1 ||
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

  // Validate existing file first
  const allErrors = [];
  for (const [key, deck] of Object.entries(currentFile.decks)) {
    allErrors.push(...validateDeck(deck, key));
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

    for (const [id, deck] of incomingEntries) {
      allErrors.push(...validateDeck(deck, id));
    }

    if (allErrors.length > 0) {
      console.error('Deck validation failed:\n' + allErrors.map((e) => ` - ${e}`).join('\n'));
      process.exit(1);
    }

    const merged = { ...currentFile.decks };
    for (const [id, deck] of incomingEntries) {
      merged[deck.arxivId || id] = deck;
    }

    // Cap at newest 250 decks sorted by generatedAt descending
    const sortedEntries = Object.entries(merged)
      .sort((a, b) => String(b[1].generatedAt).localeCompare(String(a[1].generatedAt)))
      .slice(0, 250);

    const nextPayload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      decks: Object.fromEntries(sortedEntries),
    };

    fs.mkdirSync(path.dirname(opts.file), { recursive: true });
    fs.writeFileSync(opts.file, JSON.stringify(nextPayload, null, 2) + '\n', 'utf8');

    console.log(
      JSON.stringify({
        status: 'ok',
        file: opts.file,
        addedOrUpdated: incomingEntries.length,
        totalDecks: sortedEntries.length,
      }),
    );
    return;
  }

  if (allErrors.length > 0) {
    console.error('Deck validation failed:\n' + allErrors.map((e) => ` - ${e}`).join('\n'));
    process.exit(1);
  }

  console.log(
    JSON.stringify({
      status: 'ok',
      file: opts.file,
      totalDecks: Object.keys(currentFile.decks).length,
    }),
  );
}

main();
