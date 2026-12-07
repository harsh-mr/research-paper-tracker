export interface ExtractedHtmlMetadata {
  title: string;
  authors: string[];
  abstract: string;
  publishedDate: string;
  year: number;
  venue: string;
  doi?: string;
  arxivId?: string;
  pdfUrl?: string;
  url: string;
}

function isBlockedIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) {
    return false;
  }
  const octets = parts.map((p) => Number(p));
  if (octets.some((n) => n < 0 || n > 255)) return false;

  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && octets[2] === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isBlockedIpv6(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean.includes(':')) return false;
  if (clean === '::' || clean === '::1') return true;
  if (/^::ffff:/.test(clean)) return true; // IPv4-mapped IPv6
  if (/^f[cd][0-9a-f]{2}:/.test(clean) || /^f[cd][0-9a-f]{0,2}$/.test(clean)) return true; // ULA fc00::/7
  if (/^fe[89ab][0-9a-f]:/.test(clean)) return true; // link-local fe80::/10
  return true; // reject raw IPv6 literals for external paper URLs
}

export function validateExternalHttpsUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format. Enter a full https:// URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only https:// URLs are supported for external metadata fetch.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain') ||
    /^\d+$/.test(host) ||
    /^0x[0-9a-f]+$/i.test(host) ||
    isBlockedIpv4(host) ||
    isBlockedIpv6(host)
  ) {
    throw new Error('Private, loopback, or internal hostnames are not permitted.');
  }

  return parsed;
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _;
    });
}

function cleanText(value: string): string {
  return decodeHtmlEntities(value.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tag)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

function parseYear(dateStr: string): number {
  const match = dateStr.match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : new Date().getFullYear();
}

function normalizeDate(rawDate: string): string {
  const cleaned = rawDate.trim();
  if (!cleaned) return '';
  // Convert YYYY/MM/DD or YYYY-MM-DD -> YYYY-MM-DD
  const slashMatch = cleaned.match(/^(\d{4})[/-](\d{1,2})(?:[/-](\d{1,2}))?/);
  if (slashMatch) {
    const y = slashMatch[1];
    const m = slashMatch[2].padStart(2, '0');
    const d = (slashMatch[3] ?? '01').padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const yearOnly = cleaned.match(/^(\d{4})$/);
  if (yearOnly) return `${yearOnly[1]}-01-01`;
  const parsed = new Date(cleaned);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return '';
}

export function extractMetadataFromHtml(html: string, sourceUrl: string): ExtractedHtmlMetadata {
  const metaMap = new Map<string, string[]>();
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];

  for (const tag of metaTags) {
    const attrs = parseAttributes(tag);
    const key = (attrs.name ?? attrs.property ?? '').toLowerCase().trim();
    const content = (attrs.content ?? '').trim();
    if (!key || !content) continue;
    const list = metaMap.get(key) ?? [];
    list.push(content);
    metaMap.set(key, list);
  }

  const first = (...keys: string[]): string => {
    for (const k of keys) {
      const vals = metaMap.get(k.toLowerCase());
      if (vals && vals.length > 0 && vals[0].trim()) {
        return cleanText(vals[0]);
      }
    }
    return '';
  };

  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const rawHtmlTitle = titleMatch ? cleanText(titleMatch[1]) : '';

  const title =
    first('citation_title', 'dc.title', 'og:title', 'twitter:title') || rawHtmlTitle || sourceUrl;

  const citationAuthors = metaMap.get('citation_author') ?? metaMap.get('dc.creator') ?? [];
  const authors = citationAuthors
    .flatMap((entry) => entry.split(/\s*;\s*/))
    .map((a) => cleanText(a))
    .filter(Boolean);

  const abstract = first(
    'citation_abstract',
    'dc.description',
    'og:description',
    'description',
    'twitter:description',
  );

  const rawDate = first(
    'citation_publication_date',
    'citation_date',
    'citation_online_date',
    'dc.date',
    'article:published_time',
  );
  const publishedDate = normalizeDate(rawDate);
  const year = parseYear(rawDate || publishedDate);

  const venue = first(
    'citation_journal_title',
    'citation_conference_title',
    'citation_inbook_title',
    'citation_technical_report_institution',
    'og:site_name',
  );

  const doiRaw = first('citation_doi', 'dc.identifier');
  const doiMatch = doiRaw.match(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/);
  const doi = doiMatch ? doiMatch[0].replace(/[.,;]+$/, '') : undefined;

  const arxivRaw = first('citation_arxiv_id');
  const arxivId = arxivRaw ? arxivRaw.replace(/^arXiv:/i, '').trim() : undefined;

  const rawPdf = first('citation_pdf_url');
  let pdfUrl: string | undefined;
  if (rawPdf) {
    try {
      pdfUrl = new URL(rawPdf, sourceUrl).toString();
    } catch {
      pdfUrl = undefined;
    }
  }

  return {
    title,
    authors,
    abstract,
    publishedDate,
    year,
    venue,
    doi,
    arxivId,
    pdfUrl,
    url: sourceUrl,
  };
}
