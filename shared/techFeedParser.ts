export interface RawTechFeedItem {
  id: string;
  sourceKind: 'hackernews' | 'lab_blog';
  sourceName: string;
  title: string;
  summary: string;
  url: string;
  discussionUrl?: string;
  articleDomain: string;
  authors: string[];
  publishedDate: string;
  points: number;
  numComments: number;
  tags: string[];
  imageUrl?: string;
  githubRepo?: string;
  highlights?: string[];
  discussionHighlights?: Array<{ author: string; text: string }>;
  deck?: unknown;
}

const EXCLUDE_TITLE_RE =
  /^(?:ask hn:\s*(?:who is hiring|i['’]?m burned out|career)|who is hiring|thank you hn|ten years ago|tell hn:|freelancer\?)|(?:\b(?:ceo|lawsuit|settlement|antitrust|senate|congress|election|tariff|billionaire|real estate|housing|savings would last|movie|netflix|nba|nfl|soccer|divorce|obituary|burned out|burnout|near the end|passed away|rip|public servants|multiyear agreement|expands access to)\b)/i;

const TECH_SIGNAL_RE =
  /\b(?:ai|llm|llms|gpt|claude|gemini|deepseek|qwen|llama|mistral|anthropic|openai|deepmind|hugging\s?face|transformer|diffusion|agent|agents|agentic|rag|mcp|rlhf|benchmark|neural|inference|quantiz|vllm|cuda|gpu|tpu|triton|pytorch|jax|onnx|ml|machine learning|post-quantum|quantum|pqc|ml-kem|tls|ssh|cryptograph|zero-day|0-day|rce|cve|vulnerability|exploit|security|sandbox|ebpf|linux|kernel|tcp|http|quic|rust|zig|wasm|webassembly|compiler|llvm|postgres|sqlite|duckdb|database|redis|kubernetes|docker|cloudflare|cdn|distributed|protocol|open[\s-]?source|cli|sdk|api|framework|runtime|browser|engine|codec|video model|robotics|robot|embodied|vision|multimodal|3d|vlm|reasoning|coding|codex|copilot)\b/i;

const SHOW_HN_TECH_RE =
  /\b(?:code|cipher|enigma|splat|shader|3d|low-poly|open data|visualizer|simulator|interactive|tool|app|parser|editor|terminal|debugger|server|client|extension|plugin|library|dataset|benchmark|hardware|microcontroller|fpga|domain|url|dns|web|svg|canvas|webgl|webgpu)\b/i;

const TECH_HOST_RE =
  /(?:github\.com|gitlab\.com|arxiv\.org|huggingface\.co|openai\.com|anthropic\.com|deepmind\.google|blog\.cloudflare\.com|research\.google|ai\.meta\.com|openwall\.com|lwn\.net|kernel\.org|ietf\.org|w3\.org|rust-lang\.org|llvm\.org|postgresql\.org|sqlite\.org|v8\.dev|webkit\.org|mozilla\.org|tailscale\.com|fly\.io|vercel\.com|supabase\.com|modal\.com|together\.ai|replicate\.com|ollama\.com|langchain\.com|llamaindex\.ai|discuss\.hashicorp\.com|security\.googleblog\.com)/i;

const NOISE_IMAGE_RE =
  /(?:favicon|icon|logo-small|avatar|badge|pixel|tracker|1x1|blank\.gif|gravatar\.com)/i;

const BOILERPLATE_DESC_RE =
  /^(?:we['’]re on a journey to advance and democratize artificial intelligence|a blog post by .+ on hugging face|anthropic is an ai safety and research company)/i;

const BOILERPLATE_PARA_RE =
  /\b(?:cookie|cookies|privacy policy|terms of service|terms of use|subscribe to our|newsletter|sign up|sign in|log in|create an account|all rights reserved|copyright ©|javascript is required|enable javascript|accept all|manage preferences|share this article|copy link|follow us on|table of contents|skip to (?:main )?content|click here to|you are using an outdated browser|loading\.{2,}|join our discord|read more articles)\b/i;

const HN_META_COMMENT_RE =
  /\b(?:flagged|paywall|archive\.is|archive\.ph|archive\.today|wayback|mirror:|hug of death|title was changed|edited the title|repost|duplicate of|mods please|karma|upvote|downvote|dead link|404)\b/i;

export function decodeXmlEntities(raw: string): string {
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
      const code = Number.parseInt(n, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
      const code = Number.parseInt(h, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ');
}

export function stripHtmlToText(raw: string): string {
  return decodeXmlEntities(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

export function extractGithubRepo(rawUrl: string, text = ''): string | undefined {
  const match = `${rawUrl} ${text}`.match(
    /https?:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i,
  );
  if (!match?.[1]) return undefined;
  const repoPath = match[1].replace(/[.,;)\]]+$/, '');
  if (/^(?:topics|explore|orgs|sponsors|features|pricing|about|settings|marketplace)\//i.test(repoPath)) {
    return undefined;
  }
  return `https://github.com/${repoPath}`;
}

export function normalizeIsoDate(raw?: string): string {
  if (!raw) return new Date().toISOString().slice(0, 10);
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  const isoMatch = raw.match(/\d{4}-\d{2}-\d{2}/);
  return isoMatch ? isoMatch[0] : new Date().toISOString().slice(0, 10);
}

/**
 * Strict AI, Systems, Security & Engineering filter for Hacker News and external tech items.
 * Skips general politics, hiring threads, personal notes, and pure business/investment PR.
 */
export function isHighSignalTechStory(
  title: string,
  url: string,
  tags: string[] = [],
  summary = '',
): boolean {
  const cleanTitle = title.trim();
  if (!cleanTitle || cleanTitle.length < 10) return false;
  if (EXCLUDE_TITLE_RE.test(cleanTitle)) return false;
  if (summary && /\b(?:multiyear agreement|public servants|monthly platform fee)\b/i.test(summary)) {
    return false;
  }

  const isShowHn = /^show hn:/i.test(cleanTitle) || tags.includes('show_hn');
  const combined = `${cleanTitle} ${summary} ${tags.join(' ')}`;

  if (isShowHn) {
    return TECH_SIGNAL_RE.test(combined) || SHOW_HN_TECH_RE.test(combined) || Boolean(url && TECH_HOST_RE.test(url));
  }

  // Ask HN posts must signal technical/AI topic directly in the title
  if (/^ask hn:/i.test(cleanTitle)) {
    return TECH_SIGNAL_RE.test(cleanTitle);
  }

  if (TECH_SIGNAL_RE.test(combined)) return true;
  if (url && TECH_HOST_RE.test(url)) return true;

  return false;
}

export interface ParsedRssItem {
  title: string;
  link: string;
  description: string;
  publishedDate: string;
  authors: string[];
  categories: string[];
  imageUrl?: string;
}

function matchTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? m[1] : '';
}

function matchAllTags(block: string, tagName: string): string[] {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) {
    const val = stripHtmlToText(m[1]);
    if (val) out.push(val);
  }
  return out;
}

export function parseRssItems(xml: string, limit = 6): ParsedRssItem[] {
  const items: ParsedRssItem[] = [];
  const blockRe = /<item\b[^>]*>([\s\S]*?)<\/item>|<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  let m: RegExpExecArray | null;

  while ((m = blockRe.exec(xml)) !== null && items.length < limit) {
    const block = m[1] || m[2] || '';
    const title = stripHtmlToText(matchTag(block, 'title'));
    let link = stripHtmlToText(matchTag(block, 'link'));
    if (!link) {
      const atomLink = block.match(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/i);
      if (atomLink?.[1]) link = decodeXmlEntities(atomLink[1]).trim();
    }
    if (!title || !link || !/^https?:\/\//i.test(link)) continue;

    const rawDesc =
      matchTag(block, 'description') ||
      matchTag(block, 'summary') ||
      matchTag(block, 'content:encoded') ||
      matchTag(block, 'content');
    const description = stripHtmlToText(rawDesc).slice(0, 420);

    const pubRaw =
      stripHtmlToText(matchTag(block, 'pubDate')) ||
      stripHtmlToText(matchTag(block, 'published')) ||
      stripHtmlToText(matchTag(block, 'updated'));
    const publishedDate = normalizeIsoDate(pubRaw);

    const authors = Array.from(
      new Set([...matchAllTags(block, 'dc:creator'), ...matchAllTags(block, 'author')]),
    ).slice(0, 4);
    const categories = Array.from(new Set(matchAllTags(block, 'category'))).slice(0, 4);

    let imageUrl: string | undefined;
    const mediaMatch =
      block.match(/<media:(?:content|thumbnail)\b[^>]*\burl=["']([^"']+)["']/i) ||
      block.match(/<enclosure\b[^>]*\btype=["']image\/[^"']+["'][^>]*\burl=["']([^"']+)["']/i);
    if (mediaMatch?.[1]) {
      const candidate = decodeXmlEntities(mediaMatch[1]).trim();
      if (candidate.startsWith('https://') && !NOISE_IMAGE_RE.test(candidate)) {
        imageUrl = candidate;
      }
    }

    items.push({
      title,
      link,
      description,
      publishedDate,
      authors,
      categories,
      imageUrl,
    });
  }

  return items;
}

export function extractHeadPreview(
  html: string,
  pageUrl: string,
): { description?: string; imageUrl?: string } {
  const head = html.slice(0, 36_000);
  const metaTags = head.match(/<meta\b[^>]+>/gi) ?? [];

  let ogDesc = '';
  let stdDesc = '';
  let ogImg = '';

  for (const tag of metaTags) {
    const keyMatch = tag.match(/\b(?:property|name)=["']([^"']+)["']/i);
    const contentMatch = tag.match(/\bcontent=["']([^"']+)["']/i);
    if (!keyMatch || !contentMatch) continue;
    const key = keyMatch[1].toLowerCase().trim();
    const val = decodeXmlEntities(contentMatch[1]).replace(/\s+/g, ' ').trim();
    if (!val) continue;

    if ((key === 'og:description' || key === 'twitter:description') && !ogDesc) {
      ogDesc = val;
    } else if (key === 'description' && !stdDesc) {
      stdDesc = val;
    } else if ((key === 'og:image' || key === 'twitter:image') && !ogImg) {
      ogImg = val;
    }
  }

  let resolvedImage: string | undefined;
  if (ogImg && !ogImg.startsWith('data:')) {
    try {
      const u = new URL(ogImg, pageUrl);
      if (u.protocol === 'https:' && !NOISE_IMAGE_RE.test(u.toString())) {
        resolvedImage = u.toString();
      }
    } catch {
      // ignore invalid URL
    }
  }

  const candidateDesc = (ogDesc || stdDesc).slice(0, 360).trim();
  const description =
    candidateDesc && !BOILERPLATE_DESC_RE.test(candidateDesc) ? candidateDesc : undefined;
  return { description, imageUrl: resolvedImage };
}

function tokenSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4),
  );
}

function isNearDuplicate(a: string, b: string): boolean {
  const sa = tokenSet(a);
  const sb = tokenSet(b);
  if (sa.size < 3 || sb.size < 3) return false;
  let shared = 0;
  for (const w of sa) if (sb.has(w)) shared++;
  const union = sa.size + sb.size - shared;
  return shared / Math.min(sa.size, sb.size) >= 0.72 || shared / union >= 0.55;
}

function trimToSentence(raw: string, maxLen = 225): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  let out = '';
  for (const s of sentences) {
    const next = out ? `${out} ${s}` : s;
    if (next.length <= maxLen) {
      out = next;
    } else if (!out) {
      const cut = s.slice(0, maxLen - 1);
      const lastSpace = cut.lastIndexOf(' ');
      return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\s]+$/, '')}…`;
    } else {
      break;
    }
  }
  return out;
}

/**
 * Extracts OpenGraph preview metadata plus up to 6 high-signal body prose insights
 * directly from an article's HTML (<article> / <main> / <p> / <li>).
 */
export function extractArticleInsights(
  html: string,
  pageUrl: string,
  title = '',
  maxHighlights = 6,
): { description?: string; imageUrl?: string; highlights: string[] } {
  const head = extractHeadPreview(html, pageUrl);

  // Narrow to primary article container when available
  const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);

  let scope =
    (articleMatch?.[1] && articleMatch[1].length > 400 ? articleMatch[1] : '') ||
    (mainMatch?.[1] && mainMatch[1].length > 400 ? mainMatch[1] : '') ||
    bodyMatch?.[1] ||
    html;

  // Strip non-prose chrome & raw code dumps
  scope = scope
    .replace(/<(?:script|style|noscript|svg|nav|header|footer|aside|form|pre|table)\b[\s\S]*?<\/(?:script|style|noscript|svg|nav|header|footer|aside|form|pre|table)>/gi, ' ');

  const rawBlocks: string[] = [];
  const blockRe = /<(?:p|li)\b[^>]*>([\s\S]*?)<\/(?:p|li)>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(scope)) !== null && rawBlocks.length < 48) {
    const txt = stripHtmlToText(m[1]).replace(/\s+/g, ' ').trim();
    if (txt.length < 58 || txt.length > 720) continue;
    // Skip URL dumps, boilerplate, and pure code/brace lines
    if (txt.replace(/https?:\/\/\S+/gi, '').trim().length < 48) continue;
    if (BOILERPLATE_PARA_RE.test(txt) || BOILERPLATE_DESC_RE.test(txt)) continue;
    if (/[{};]{3,}|^\s*(?:import |const |function |class |SELECT |CREATE )/i.test(txt)) continue;
    // Must contain real prose words (at least 9 words)
    if (txt.split(/\s+/).length < 9) continue;
    rawBlocks.push(txt);
  }

  // Fallback for plain-text security advisories & mailing lists wrapped in <pre> (e.g. openwall.com)
  if (rawBlocks.length === 0) {
    const preMatch = html.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/i);
    if (preMatch?.[1]) {
      const preText = decodeXmlEntities(preMatch[1]).replace(/<[^>]+>/g, '');
      const preParas = preText.split(/\r?\n\s*\r?\n/);
      for (const p of preParas) {
        if (rawBlocks.length >= 24) break;
        const txt = p.replace(/\s+/g, ' ').trim();
        if (txt.length < 65 || txt.length > 720) continue;
        if (/^(?:Date:|From:|To:|Subject:|Message-ID:|Signed-off-by:|---|===|diff --git)/i.test(txt)) continue;
        if (/[{};]{3,}|^\s*(?:#include|int |void |struct |static |return )/.test(txt)) continue;
        if (txt.replace(/https?:\/\/\S+/gi, '').trim().length < 50) continue;
        if (txt.split(/\s+/).length < 10) continue;
        rawBlocks.push(txt);
      }
    }
  }

  // Score candidate paragraphs so concrete, informative lead takeaways rise to the top
  const scored = rawBlocks.map((txt, idx) => {
    let score = idx < 6 ? 18 - idx * 2 : 4;
    if (/\d+(?:\.\d+)?%|\d+x\b|\bCVE-\d{4}|\b\d{4}\b|\b\d+\s*(?:ms|s|GB|MB|KB|TB|M|B|K|px|bits)\b/i.test(txt)) {
      score += 10;
    }
    if (/\b(?:because|allows|enables|reduces|improves|introduces|vulnerability|bypass|protocol|architecture|benchmark|latency|memory|model|release|open-source|mitigat|patch|deploy|encrypt|quantum)\b/i.test(txt)) {
      score += 7;
    }
    if (txt.length >= 95 && txt.length <= 260) score += 5;
    return { txt: trimToSentence(txt, 225), idx, score };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const selected: Array<{ txt: string; idx: number }> = [];
  const anchors = [title, head.description].filter((s): s is string => Boolean(s));

  for (const cand of scored) {
    if (selected.length >= maxHighlights) break;
    if (anchors.some((a) => isNearDuplicate(cand.txt, a))) continue;
    if (selected.some((s) => isNearDuplicate(cand.txt, s.txt))) continue;
    selected.push({ txt: cand.txt, idx: cand.idx });
  }

  // Preserve reading order from the article so the deck tells a coherent story
  selected.sort((a, b) => a.idx - b.idx);
  const highlights = selected.map((s) => s.txt);

  return {
    description: head.description || highlights[0],
    imageUrl: head.imageUrl,
    highlights,
  };
}

export interface HnItemChild {
  author?: string | null;
  text?: string | null;
  children?: HnItemChild[];
}

/**
 * Extracts top substantive community insights from Algolia's /api/v1/items/:id children tree.
 */
export function extractHnDiscussionHighlights(
  children: HnItemChild[] | undefined,
  limit = 3,
): Array<{ author: string; text: string }> {
  if (!Array.isArray(children) || children.length === 0) return [];

  const candidates: Array<{ author: string; text: string; score: number }> = [];

  for (const child of children.slice(0, 22)) {
    const author = child?.author?.trim();
    const rawText = child?.text?.trim();
    if (!author || !rawText) continue;

    // Split on paragraphs and drop quoted "> ..." lines
    const cleanedParas = rawText
      .replace(/<p>/gi, '\n')
      .split('\n')
      .map((line) => stripHtmlToText(line).trim())
      .filter((line) => line.length >= 25 && !line.startsWith('>'));

    const combined = cleanedParas.join(' ').replace(/\s+/g, ' ').trim();
    if (combined.length < 85) continue;
    if (combined.replace(/https?:\/\/\S+/gi, '').trim().length < 70) continue;
    if (HN_META_COMMENT_RE.test(combined)) continue;
    if (/^(?:why (?:do )?people|you really couldn't|good lord|lol\b|lmao\b|honestly,? i just)/i.test(combined)) {
      continue;
    }

    const replyCount = Array.isArray(child.children) ? child.children.length : 0;
    const hasTechSubstance =
      /\d+(?:\.\d+)?%|\b(?:kernel|linux|tcp|udp|socket|port|tls|ssh|cve|bug|patch|benchmark|latency|memory|model|api|rust|postgres|browser|security|exploit|overflow|protocol|design|trade-?off|production|compiler|crypto|quantum|cipher|decoder|codec|server|client|sandbox|agent|prompt|llm|weights|training)\b/i.test(
        combined,
      );
    let score = replyCount * 4 + (combined.length >= 115 && combined.length <= 420 ? 12 : 4);
    if (hasTechSubstance) score += 14;

    candidates.push({
      author,
      text: trimToSentence(combined, 210),
      score,
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  const out: Array<{ author: string; text: string }> = [];
  for (const cand of candidates) {
    if (out.length >= limit) break;
    if (out.some((o) => isNearDuplicate(o.text, cand.text))) continue;
    out.push({ author: cand.author, text: cand.text });
  }
  return out;
}

export function buildTechSlug(prefix: string, raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${prefix}:${cleaned || 'item'}`;
}
