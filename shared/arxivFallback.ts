/**
 * Pure helpers for parsing arXiv search queries and converting arXiv's CDN-backed
 * daily RSS feed (`https://rss.arxiv.org/rss/<cats>`) into Atom XML when
 * `export.arxiv.org/api/query` is rate-limiting or unavailable.
 */

export interface ParsedSearchQuery {
  categories: string[];
  keywords: string[];
  authors: string[];
}

const ARXIV_CAT_RE = /\bcat:([a-z-]+(?:\.[a-z-]+)?)/gi;
const ARXIV_KW_RE = /\b(?:ti|abs|all):(?:"([^"]+)"|([^\s()]+))/gi;
const ARXIV_AU_RE = /\bau:(?:"([^"]+)"|([^\s()]+))/gi;

export function parseArxivSearchQuery(searchQuery: string): ParsedSearchQuery {
  const categories = new Set<string>();
  const keywords = new Set<string>();
  const authors = new Set<string>();

  for (const match of searchQuery.matchAll(ARXIV_CAT_RE)) {
    const cat = match[1]?.trim();
    if (cat) categories.add(cat);
  }

  for (const match of searchQuery.matchAll(ARXIV_KW_RE)) {
    const kw = (match[1] ?? match[2] ?? '').trim().toLowerCase();
    if (kw && kw !== 'and' && kw !== 'or' && kw !== 'andnot') {
      keywords.add(kw);
    }
  }

  for (const match of searchQuery.matchAll(ARXIV_AU_RE)) {
    const au = (match[1] ?? match[2] ?? '').trim().toLowerCase();
    if (au) authors.add(au);
  }

  return {
    categories: Array.from(categories),
    keywords: Array.from(keywords),
    authors: Array.from(authors),
  };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&amp;/g, '&');
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function extractFirstTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]).trim() : '';
}

function extractAllTags(block: string, tagName: string): string[] {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  const out: string[] = [];
  for (const m of block.matchAll(re)) {
    const val = decodeXmlEntities(m[1]).trim();
    if (val) out.push(val);
  }
  return out;
}

function extractArxivId(link: string, guid: string, description: string): string {
  const fromLink = link.match(/arxiv\.org\/abs\/([A-Za-z0-9./_-]+)/i)?.[1];
  if (fromLink) return fromLink.trim();
  const fromGuid = guid.match(/oai:arXiv\.org:([A-Za-z0-9./_-]+)/i)?.[1];
  if (fromGuid) return fromGuid.trim();
  const fromDesc = description.match(/arXiv:([A-Za-z0-9./_-]+)/i)?.[1];
  return fromDesc ? fromDesc.trim() : '';
}

function cleanRssAbstract(description: string): string {
  const stripped = description
    .replace(/<[^>]+>/g, ' ')
    .replace(/^arXiv:\S+\s+Announce Type:\s*\S+\s*/i, '')
    .replace(/^Abstract:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped;
}

function parseCreators(raw: string): string[] {
  const cleaned = raw.replace(/<[^>]+>/g, ' ').trim();
  if (!cleaned) return [];
  return cleaned
    .split(/\s*,\s*/)
    .map((name) => name.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function toIsoDate(rawPubDate: string, fallbackIso: string): string {
  if (!rawPubDate) return fallbackIso;
  const parsed = Date.parse(rawPubDate);
  if (!Number.isFinite(parsed)) return fallbackIso;
  return new Date(parsed).toISOString();
}

export function isValidArxivAtomFeed(body: string): boolean {
  if (!body || body.length < 40) return false;
  if (!/<feed\b/i.test(body) || !/<\/feed>/i.test(body)) return false;
  // Detect arXiv's HTTP-200 error/rate-limit feed (single <entry> with <title>Error</title>)
  if (/<title>\s*Error\s*<\/title>/i.test(body)) return false;
  return true;
}

export function convertArxivRssToAtom(
  rssXml: string,
  searchQuery: string,
  options: { start?: number; maxResults?: number; fallbackCategories?: string[] } = {},
): string {
  const parsed = parseArxivSearchQuery(searchQuery);
  const start = Math.max(0, options.start ?? 0);
  const maxResults = Math.min(Math.max(options.maxResults ?? 20, 1), 50);
  const fallbackCat = options.fallbackCategories?.[0] ?? parsed.categories[0] ?? 'cs.AI';
  const nowIso = new Date().toISOString();

  const items = Array.from(rssXml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi));
  const matchedEntries: string[] = [];

  for (const match of items) {
    const block = match[1];
    const title = extractFirstTag(block, 'title').replace(/\s+/g, ' ').trim();
    const link = extractFirstTag(block, 'link');
    const guid = extractFirstTag(block, 'guid');
    const description = extractFirstTag(block, 'description');
    const arxivId = extractArxivId(link, guid, description);
    if (!title || !arxivId) continue;

    const abstract = cleanRssAbstract(description);
    const creators = extractAllTags(block, 'dc:creator').flatMap(parseCreators);
    const categories = extractAllTags(block, 'category');
    const primaryCategory = categories[0] ?? fallbackCat;
    const publishedIso = toIsoDate(extractFirstTag(block, 'pubDate'), nowIso);

    if (parsed.keywords.length > 0) {
      const haystack = `${title} ${abstract}`.toLowerCase();
      const kwMatched = parsed.keywords.some((kw) => haystack.includes(kw));
      if (!kwMatched) continue;
    }

    if (parsed.authors.length > 0) {
      const authorHaystack = creators.join(' ').toLowerCase();
      const authorMatched = parsed.authors.some((au) => authorHaystack.includes(au));
      if (!authorMatched) continue;
    }

    const canonicalNoVer = arxivId.replace(/v\d+$/i, '');
    const authorXml = creators
      .map((name) => `    <author><name>${escapeXml(name)}</name></author>`)
      .join('\n');
    const catList = categories.length > 0 ? categories : [primaryCategory];
    const catXml = catList
      .map((term) => `    <category term="${escapeXml(term)}" scheme="http://arxiv.org/schemas/atom"/>`)
      .join('\n');

    matchedEntries.push(`  <entry>
    <id>http://arxiv.org/abs/${escapeXml(arxivId)}</id>
    <updated>${escapeXml(publishedIso)}</updated>
    <published>${escapeXml(publishedIso)}</published>
    <title>${escapeXml(title)}</title>
    <summary>${escapeXml(abstract)}</summary>
${authorXml}
    <arxiv:primary_category term="${escapeXml(primaryCategory)}"/>
${catXml}
    <link href="https://arxiv.org/abs/${escapeXml(canonicalNoVer)}" rel="alternate" type="text/html"/>
    <link title="pdf" href="https://arxiv.org/pdf/${escapeXml(canonicalNoVer)}" rel="related" type="application/pdf"/>
  </entry>`);
  }

  const sliced = matchedEntries.slice(start, start + maxResults);

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <id>https://quantafeed.com/api/arxiv-rss-fallback</id>
  <title>arXiv Query (RSS fallback): ${escapeXml(searchQuery)}</title>
  <updated>${escapeXml(nowIso)}</updated>
${sliced.join('\n')}
</feed>`;
}
