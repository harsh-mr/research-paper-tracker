#!/usr/bin/env node
/**
 * Fetches uncached high-signal Hacker News & Official AI Lab / Engineering Blog
 * candidates with full article text, verified images, and top HN comments so an
 * AI editor can judge learning value and author curated v2 editorial decks.
 *
 * Usage:
 *   node scripts/fetch-tech-for-decks.mjs --limit 16 --out /tmp/pending-tech.json
 */
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const TECH_DECKS_PATH = path.join(REPO_ROOT, 'data', 'tech-decks.json');

const LAB_FEEDS = [
  {
    id: 'anthropic',
    name: 'Anthropic',
    url: 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_anthropic_news.xml',
    limit: 6,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    url: 'https://openai.com/news/rss.xml',
    limit: 8,
  },
  {
    id: 'deepmind',
    name: 'Google DeepMind',
    url: 'https://deepmind.google/blog/rss.xml',
    limit: 6,
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    url: 'https://huggingface.co/blog/feed.xml',
    limit: 6,
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    url: 'https://blog.cloudflare.com/rss/',
    limit: 6,
  },
];

// Ruthlessly pre-filter non-educational ops notices, incident bulletins, hiring, politics, and B2B PR
const EXCLUDE_TITLE_RE =
  /^(?:ask hn:\s*(?:who is hiring|i['’]?m burned out|career)|who is hiring|thank you hn|ten years ago|tell hn:|freelancer\?)|(?:\b(?:ceo|lawsuit|settlement|antitrust|senate|congress|election|tariff|billionaire|real estate|housing|savings would last|movie|netflix|nba|nfl|soccer|divorce|obituary|burned out|burnout|near the end|passed away|rip|public servants|multiyear agreement|expands access to|security update regarding|scheduled maintenance|status update|rotate.*host keys|is joining|acquires|announces new office|board of directors|thrift store|\$\d+\s*shirt)\b)/i;

const TECH_SIGNAL_RE =
  /\b(?:ai|llm|llms|gpt|claude|gemini|deepseek|qwen|llama|mistral|anthropic|openai|deepmind|hugging\s?face|transformer|diffusion|agent|agents|agentic|rag|mcp|rlhf|benchmark|alignment|neural|inference|quantiz|vllm|cuda|gpu|tpu|triton|pytorch|jax|onnx|ml|machine learning|post-quantum|quantum|pqc|ml-kem|tls|ssh|cryptograph|zero-day|0-day|rce|cve|vulnerability|exploit|buffer overflow|sandbox|ebpf|linux|kernel|tcp|http|quic|rust|zig|wasm|webassembly|compiler|llvm|lua|postgres|sqlite|duckdb|database|redis|kubernetes|docker|cloudflare|distributed|protocol|open[\s-]?source|cli|sdk|api|framework|runtime|browser|engine|codec|video|robotics|embodied|vision|multimodal|3d|vlm|reasoning|coding|codex|gemma|cell|adapter|harness|splat)\b/i;

const NOISE_IMAGE_RE =
  /(?:favicon|icon|logo-small|avatar|badge|pixel|tracker|1x1|blank\.gif|gravatar\.com|sprite)/i;

function parseArgs(argv) {
  const opts = { limit: 16, out: '/tmp/pending-tech.json', includeExisting: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--limit' && argv[i + 1]) opts.limit = Number(argv[++i]) || 16;
    else if (argv[i] === '--out' && argv[i + 1]) opts.out = path.resolve(argv[++i]);
    else if (argv[i] === '--all') opts.includeExisting = true;
  }
  return opts;
}

function decodeEntities(raw) {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…')
    .replace(/&#(\d+);/g, (_m, n) => {
      const c = Number.parseInt(n, 10);
      return Number.isFinite(c) && c > 0 && c < 0x10ffff ? String.fromCodePoint(c) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
      const c = Number.parseInt(h, 16);
      return Number.isFinite(c) && c > 0 && c < 0x10ffff ? String.fromCodePoint(c) : '';
    })
    .replace(/&nbsp;/gi, ' ');
}

function stripTags(raw) {
  return decodeEntities(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDomain(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function extractGithubRepo(rawUrl, text = '') {
  const m = `${rawUrl} ${text}`.match(
    /https?:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i,
  );
  if (!m?.[1]) return undefined;
  const repo = m[1].replace(/[.,;)\]]+$/, '');
  if (/^(?:topics|explore|orgs|sponsors|features|pricing|about|settings|marketplace)\//i.test(repo)) {
    return undefined;
  }
  return `https://github.com/${repo}`;
}

function normalizeIsoDate(raw) {
  if (!raw) return new Date().toISOString().slice(0, 10);
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  const m = String(raw).match(/\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : new Date().toISOString().slice(0, 10);
}

function buildTechSlug(prefix, raw) {
  const cleaned = raw
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${prefix}:${cleaned || 'item'}`;
}

async function fetchText(url, timeoutMs = 8000, maxBytes = 400 * 1024, accept = '*/*') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: accept,
      },
    });
    if (!res.ok) return null;
    const reader = res.body?.getReader();
    if (!reader) return { text: (await res.text()).slice(0, maxBytes), finalUrl: res.url || url };
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      text += decoder.decode(value, { stream: true });
      if (bytes >= maxBytes) {
        await reader.cancel();
        break;
      }
    }
    text += decoder.decode();
    return { text, finalUrl: res.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function verifyImageUrl(url) {
  if (!url || !url.startsWith('https://') || NOISE_IMAGE_RE.test(url)) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'QuantaFeed/1.0 (+https://quantafeed.com)' },
    });
    if (!res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return ct.startsWith('image/') && !ct.includes('svg') && !ct.includes('icon');
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function matchTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? m[1] : '';
}

function matchAllTags(block, tag) {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const out = [];
  let m;
  while ((m = re.exec(block)) !== null) {
    const v = stripTags(m[1]);
    if (v) out.push(v);
  }
  return out;
}

function parseRss(xml, limit) {
  const items = [];
  const re = /<item\b[^>]*>([\s\S]*?)<\/item>|<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  let m;
  while ((m = re.exec(xml)) !== null && items.length < limit) {
    const block = m[1] || m[2] || '';
    const title = stripTags(matchTag(block, 'title'));
    let link = stripTags(matchTag(block, 'link'));
    if (!link) {
      const al = block.match(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/i);
      if (al?.[1]) link = decodeEntities(al[1]).trim();
    }
    if (!title || !link || !/^https?:\/\//i.test(link)) continue;
    const desc = stripTags(
      matchTag(block, 'description') ||
        matchTag(block, 'summary') ||
        matchTag(block, 'content:encoded') ||
        matchTag(block, 'content'),
    ).slice(0, 600);
    const pubRaw =
      stripTags(matchTag(block, 'pubDate')) ||
      stripTags(matchTag(block, 'published')) ||
      stripTags(matchTag(block, 'updated'));
    items.push({
      title,
      link,
      description: desc,
      publishedDate: normalizeIsoDate(pubRaw),
      authors: Array.from(new Set([...matchAllTags(block, 'dc:creator'), ...matchAllTags(block, 'author')])).slice(0, 4),
      categories: Array.from(new Set(matchAllTags(block, 'category'))).slice(0, 4),
    });
  }
  return items;
}

function extractArticleBundle(html, pageUrl) {
  const head = html.slice(0, 48_000);
  const metaTags = head.match(/<meta\b[^>]+>/gi) ?? [];
  let ogDesc = '';
  let ogImg = '';
  for (const tag of metaTags) {
    const km = tag.match(/\b(?:property|name)=["']([^"']+)["']/i);
    const cm = tag.match(/\bcontent=["']([^"']+)["']/i);
    if (!km || !cm) continue;
    const k = km[1].toLowerCase().trim();
    const v = decodeEntities(cm[1]).replace(/\s+/g, ' ').trim();
    if ((k === 'og:description' || k === 'twitter:description' || k === 'description') && !ogDesc) {
      ogDesc = v;
    }
    if ((k === 'og:image' || k === 'twitter:image') && !ogImg) {
      ogImg = v;
    }
  }

  const candidateImages = [];
  if (ogImg && !ogImg.startsWith('data:')) {
    try {
      const u = new URL(ogImg, pageUrl).toString();
      if (u.startsWith('https://') && !NOISE_IMAGE_RE.test(u)) candidateImages.push(u);
    } catch {}
  }

  const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  let scope =
    (articleMatch?.[1] && articleMatch[1].length > 500 ? articleMatch[1] : '') ||
    (mainMatch?.[1] && mainMatch[1].length > 500 ? mainMatch[1] : '') ||
    bodyMatch?.[1] ||
    html;

  // Collect inline article images
  const imgRe = /<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let im;
  while ((im = imgRe.exec(scope)) !== null && candidateImages.length < 6) {
    const src = decodeEntities(im[1]).trim();
    if (!src || src.startsWith('data:')) continue;
    try {
      const u = new URL(src, pageUrl).toString();
      if (u.startsWith('https://') && !NOISE_IMAGE_RE.test(u) && !candidateImages.includes(u)) {
        candidateImages.push(u);
      }
    } catch {}
  }

  // Extract headings + paragraphs + list items + tables in reading order
  const extractSectionsFrom = (htmlChunk) => {
    const cleaned = htmlChunk.replace(
      /<(?:script|style|noscript|svg|nav|header|footer|aside|form)\b[\s\S]*?<\/(?:script|style|noscript|svg|nav|header|footer|aside|form)>/gi,
      ' ',
    );
    const out = [];
    const elRe = /<(h1|h2|h3|p|li|pre)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let em;
    while ((em = elRe.exec(cleaned)) !== null && out.length < 140) {
      const tag = em[1].toLowerCase();
      const rawInner = em[2];
      if (tag === 'pre') {
        const txt = decodeEntities(rawInner).replace(/<[^>]+>/g, '').trim();
        if (txt.length >= 120 && txt.length <= 8000 && !out.some((s) => s.length > 80)) {
          out.push(txt.slice(0, 5000));
        }
        continue;
      }
      const txt = stripTags(rawInner);
      if (tag.startsWith('h') && txt.length >= 4 && txt.length <= 160) {
        out.push(`## ${txt}`);
      } else if (txt.length >= 40 && txt.length <= 1200) {
        out.push(txt);
      }
    }
    return { cleaned, out };
  };

  let { cleaned: cleanScope, out: sections } = extractSectionsFrom(scope);
  if (sections.length < 3 && bodyMatch?.[1] && scope !== bodyMatch[1]) {
    const fallback = extractSectionsFrom(bodyMatch[1]);
    if (fallback.out.length > sections.length) {
      cleanScope = fallback.cleaned;
      sections = fallback.out;
    }
  }

  // Also capture simple HTML tables (benchmarks / specs!)
  const tables = [];
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tm;
  while ((tm = tableRe.exec(cleanScope)) !== null && tables.length < 4) {
    const rows = [];
    const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rm;
    while ((rm = trRe.exec(tm[1])) !== null && rows.length < 12) {
      const cells = [];
      const cellRe = /<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi;
      let cm;
      while ((cm = cellRe.exec(rm[1])) !== null) {
        cells.push(stripTags(cm[1]).slice(0, 80));
      }
      if (cells.length >= 2) rows.push(cells);
    }
    if (rows.length >= 2) tables.push(rows);
  }

  const fullText = sections.join('\n\n').slice(0, 12_000);
  const githubRepo = extractGithubRepo(pageUrl, fullText);
  return { ogDesc, candidateImages, fullText, tables, githubRepo };
}

async function fetchHnTopComments(storyId) {
  const res = await fetchText(
    `https://hn.algolia.com/api/v1/search?tags=comment,story_${storyId}&hitsPerPage=18`,
    6000,
    128 * 1024,
    'application/json',
  );
  if (!res) return [];
  try {
    const parsed = JSON.parse(res.text);
    const hits = Array.isArray(parsed.hits) ? parsed.hits : [];
    const root = hits.filter((h) => h.parent_id === Number(storyId));
    const ordered = [...root, ...hits.filter((h) => h.parent_id !== Number(storyId))];
    return ordered
      .map((h) => ({
        author: h.author || '',
        text: stripTags((h.comment_text || '').replace(/<p>/gi, '\n')).slice(0, 480),
      }))
      .filter((c) => c.author && c.text.length >= 70)
      .slice(0, 6);
  } catch {
    return [];
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const existingIds = new Set();
  const existingUrls = new Set();

  if (!opts.includeExisting && fs.existsSync(TECH_DECKS_PATH)) {
    try {
      const data = JSON.parse(fs.readFileSync(TECH_DECKS_PATH, 'utf8'));
      for (const it of data.items || []) {
        if (it.id) existingIds.add(it.id);
        if (it.url) existingUrls.add(it.url.replace(/\/+$/, '').toLowerCase());
      }
    } catch {}
  }

  const cutoff72h = Math.floor(Date.now() / 1000) - 72 * 3600;
  const cutoff48h = Math.floor(Date.now() / 1000) - 48 * 3600;
  const [hnFront, hnTop48, hnShow, ...labRes] = await Promise.allSettled([
    fetchText('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=35', 7000, 256 * 1024, 'application/json'),
    fetchText(`https://hn.algolia.com/api/v1/search_by_date?tags=story&numericFilters=created_at_i>${cutoff48h},points>120&hitsPerPage=30`, 7000, 256 * 1024, 'application/json'),
    fetchText(`https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&numericFilters=created_at_i>${cutoff72h},points>40&hitsPerPage=20`, 7000, 256 * 1024, 'application/json'),
    ...LAB_FEEDS.map((f) => fetchText(f.url, 7000, 128 * 1024, 'application/xml, text/xml')),
  ]);

  const candidates = [];
  const seenUrls = new Set(existingUrls);

  // 1. Lab blogs
  LAB_FEEDS.forEach((feed, idx) => {
    const res = labRes[idx];
    if (res.status !== 'fulfilled' || !res.value) return;
    const entries = parseRss(res.value.text, feed.limit);
    for (const e of entries) {
      const normUrl = e.link.replace(/\/+$/, '').toLowerCase();
      const id = buildTechSlug(`blog-${feed.id}`, e.link);
      if (existingIds.has(id) || seenUrls.has(normUrl)) continue;
      if (EXCLUDE_TITLE_RE.test(e.title) || EXCLUDE_TITLE_RE.test(e.description)) continue;
      if (feed.id === 'openai' && !TECH_SIGNAL_RE.test(`${e.title} ${e.description}`)) continue;
      seenUrls.add(normUrl);
      candidates.push({
        id,
        sourceKind: 'lab_blog',
        sourceName: feed.name,
        title: e.title,
        url: e.link,
        articleDomain: extractDomain(e.link),
        authors: e.authors.length > 0 ? e.authors : [feed.name],
        publishedDate: e.publishedDate,
        points: 0,
        numComments: 0,
        tags: [feed.name, ...e.categories].slice(0, 4),
        rssSummary: e.description,
      });
    }
  });

  // 2. Hacker News
  const hnHits = [];
  for (const r of [hnFront, hnTop48, hnShow]) {
    if (r.status !== 'fulfilled' || !r.value) continue;
    try {
      const p = JSON.parse(r.value.text);
      if (Array.isArray(p.hits)) hnHits.push(...p.hits);
    } catch {}
  }

  const seenHn = new Set();
  for (const hit of hnHits) {
    const oid = hit.objectID?.trim();
    const title = hit.title?.trim() || '';
    if (!oid || !title || seenHn.has(oid)) continue;
    seenHn.add(oid);
    const points = typeof hit.points === 'number' ? hit.points : 0;
    const tags = Array.isArray(hit._tags) ? hit._tags : [];
    const isShow = /^show hn:/i.test(title) || tags.includes('show_hn');
    if (points < (isShow ? 40 : 80)) continue;
    const discussionUrl = `https://news.ycombinator.com/item?id=${oid}`;
    const url = hit.url?.trim() || discussionUrl;
    if (/^https?:\/\/(?:www\.)?arxiv\.org\//i.test(url)) continue;
    if (EXCLUDE_TITLE_RE.test(title)) continue;
    const storyText = hit.story_text ? stripTags(hit.story_text).slice(0, 1200) : '';
    if (!isShow && !TECH_SIGNAL_RE.test(`${title} ${storyText}`)) continue;

    const id = `hn:${oid}`;
    const normUrl = url.replace(/\/+$/, '').toLowerCase();
    if (existingIds.has(id) || seenUrls.has(normUrl)) continue;
    seenUrls.add(normUrl);

    candidates.push({
      id,
      sourceKind: 'hackernews',
      sourceName: isShow ? 'Show HN' : 'Hacker News',
      title: title.replace(/^Show HN:\s*/i, '').trim() || title,
      url,
      discussionUrl,
      articleDomain: extractDomain(url) || 'news.ycombinator.com',
      authors: hit.author ? [hit.author] : [],
      publishedDate: normalizeIsoDate(hit.created_at),
      points,
      numComments: typeof hit.num_comments === 'number' ? hit.num_comments : 0,
      tags: isShow ? ['Show HN', 'Open Source'] : ['Hacker News'],
      rssSummary: storyText,
      hnObjectId: oid,
    });
  }

  // Interleave labs and top HN candidates
  const labs = candidates.filter((c) => c.sourceKind === 'lab_blog').sort((a, b) => b.publishedDate.localeCompare(a.publishedDate));
  const hns = candidates.filter((c) => c.sourceKind === 'hackernews').sort((a, b) => b.points - a.points);
  const picked = [];
  const maxLen = Math.max(labs.length, hns.length);
  for (let i = 0; i < maxLen && picked.length < opts.limit; i++) {
    if (hns[i] && picked.length < opts.limit) picked.push(hns[i]);
    if (labs[i] && picked.length < opts.limit) picked.push(labs[i]);
  }

  // Enrich every candidate with FULL article text, verified images, tables, and top HN comments
  const enriched = await Promise.all(
    picked.map(async (item) => {
      let article = { ogDesc: '', candidateImages: [], fullText: '', tables: [], githubRepo: undefined };
      if (item.url.startsWith('https://') && !/^https?:\/\/news\.ycombinator\.com\//i.test(item.url)) {
        const res = await fetchText(item.url, 8000, 400 * 1024, 'text/html');
        if (res) {
          article = extractArticleBundle(res.text, res.finalUrl);
        }
      }
      const verifiedImages = [];
      for (const imgUrl of article.candidateImages.slice(0, 4)) {
        if (await verifyImageUrl(imgUrl)) verifiedImages.push(imgUrl);
      }
      const hnComments = item.hnObjectId ? await fetchHnTopComments(item.hnObjectId) : [];

      return {
        id: item.id,
        sourceKind: item.sourceKind,
        sourceName: item.sourceName,
        title: item.title,
        url: item.url,
        discussionUrl: item.discussionUrl,
        articleDomain: item.articleDomain,
        authors: item.authors,
        publishedDate: item.publishedDate,
        points: item.points,
        numComments: item.numComments,
        tags: item.tags,
        githubRepo: article.githubRepo || extractGithubRepo(item.url, item.rssSummary || ''),
        ogDescription: article.ogDesc || item.rssSummary || '',
        verifiedImages,
        tables: article.tables,
        articleText: article.fullText || item.rssSummary || '',
        hnComments,
      };
    }),
  );

  const output = {
    fetchedAt: new Date().toISOString(),
    pendingCount: enriched.length,
    candidates: enriched,
  };
  fs.writeFileSync(opts.out, JSON.stringify(output, null, 2));
  console.log(`Fetched ${enriched.length} tech candidates -> ${opts.out}`);
  for (const c of enriched) {
    console.log(
      `  - [${c.sourceName}] ${c.title} (text: ${c.articleText.length} chars, imgs: ${c.verifiedImages.length}, tables: ${c.tables.length}, hnComments: ${c.hnComments.length})`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
