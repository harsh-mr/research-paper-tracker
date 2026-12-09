import type { RadarEntry, RadarWatch, TrendingPaper } from '../types/paper';
import { buildArxivQuery, parseArxivAtom } from './arxivParser';
import { parseIdentifier, stripArxivVersion } from './identifierParser';
import { distillThreeBullets, inferTopic, stripLatex } from './paperSummary';

export interface FetchedPaperDraft {
  title: string;
  authors: string[];
  abstract: string;
  publishedDate: string;
  year: number;
  venue: string;
  primaryCategory?: string;
  categories: string[];
  arxivId?: string;
  doi?: string;
  url: string;
  pdfUrl?: string;
  mediaUrls?: string[];
  referenceDois?: string[];
  sourceLabel: string;
}

async function fetchArxivVisuals(canonicalId: string): Promise<string[]> {
  try {
    const res = await fetch(`/api/paper-visuals?id=${encodeURIComponent(canonicalId)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { visuals?: Array<{ url?: string }> };
    return (data.visuals ?? [])
      .map((v) => v.url?.trim() ?? '')
      .filter((u) => u.startsWith('https://'));
  } catch {
    return [];
  }
}

export function fetchedDraftToTrendingPaper(draft: FetchedPaperDraft): TrendingPaper {
  const cleanTitle = stripLatex(draft.title || 'Untitled paper').trim() || 'Untitled paper';
  const cleanAbstract = stripLatex(draft.abstract || '').trim();
  const fallbackId =
    draft.arxivId?.trim() ||
    (draft.doi?.trim() ? `doi:${draft.doi.trim().toLowerCase()}` : '') ||
    `custom:${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'paper'}`;
  const keywords = Array.from(
    new Set(
      [draft.primaryCategory, ...draft.categories]
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0),
    ),
  );
  const topic = inferTopic(cleanTitle, cleanAbstract, keywords);
  const mediaUrls = (draft.mediaUrls ?? []).filter((u) => u.startsWith('https://'));
  const githubMatch = `${cleanAbstract} ${draft.url}`.match(
    /https?:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/i,
  );
  const githubRepo = githubMatch ? githubMatch[0].replace(/[.,;)]+$/, '') : undefined;

  const bullets = distillThreeBullets({
    title: cleanTitle,
    abstract: cleanAbstract,
    aiKeywords: keywords,
    githubRepo,
    upvotes: 0,
    orgName: draft.venue || draft.authors[0],
    hasDemoVideo: false,
  });

  return {
    arxivId: fallbackId,
    title: cleanTitle,
    abstract: cleanAbstract,
    aiKeywords: keywords,
    authors: draft.authors,
    publishedDate: draft.publishedDate || `${draft.year || new Date().getFullYear()}-01-01`,
    upvotes: 0,
    numComments: 0,
    thumbnailUrl: '',
    mediaUrls,
    orgName: draft.venue?.trim() || draft.authors[0] || 'Added by you',
    githubRepo,
    url: draft.url,
    pdfUrl: draft.pdfUrl || draft.url,
    topic,
    bullets,
  };
}

function stripJatsXml(raw: string): string {
  return raw
    .replace(/<\/?jats:[^>]+>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseYearFromDate(dateStr: string): number {
  const m = dateStr.match(/\b(19|20)\d{2}\b/);
  return m ? Number(m[0]) : new Date().getFullYear();
}

export async function fetchWatchEntries(watch: RadarWatch): Promise<RadarEntry[]> {
  const searchQuery = buildArxivQuery(watch);
  if (!searchQuery) {
    throw new Error(`Watch "${watch.name}" has no categories, keywords, or authors configured.`);
  }

  const params = new URLSearchParams({
    search_query: searchQuery,
    sortBy: 'submittedDate',
    sortOrder: 'descending',
    start: '0',
    max_results: String(Math.min(Math.max(watch.maxResults || 15, 1), 50)),
  });

  const retryableStatuses = new Set([429, 502, 503, 504]);
  const maxAttempts = 2;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await fetch(`/api/arxiv?${params.toString()}`, {
        headers: { Accept: 'application/atom+xml, application/xml, text/xml' },
      });

      if (res.ok) {
        const xmlText = await res.text();
        return parseArxivAtom(xmlText, watch.id);
      }

      let detail = `HTTP ${res.status}`;
      try {
        const json = (await res.json()) as { error?: string };
        if (json.error) detail = json.error;
      } catch {
        // ignore non-json error body
      }
      lastError = new Error(`Failed to fetch "${watch.name}": ${detail}`);

      if (attempt < maxAttempts - 1 && retryableStatuses.has(res.status)) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }
      throw lastError;
    } catch (err) {
      const asError = err instanceof Error ? err : new Error(String(err));
      lastError = asError;
      if (attempt < maxAttempts - 1 && !asError.message.startsWith('Failed to fetch "')) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }
      throw asError;
    }
  }

  throw lastError ?? new Error(`Failed to fetch "${watch.name}"`);
}

export async function fetchArxivById(arxivId: string): Promise<FetchedPaperDraft> {
  const canonicalId = stripArxivVersion(arxivId);
  const visualsPromise = fetchArxivVisuals(canonicalId);
  try {
    const params = new URLSearchParams({
      id_list: canonicalId,
      max_results: '1',
    });
    const res = await fetch(`/api/arxiv?${params.toString()}`);
    if (res.ok) {
      const xml = await res.text();
      const entries = parseArxivAtom(xml);
      if (entries.length > 0) {
        const entry = entries[0];
        const mediaUrls = await visualsPromise;
        return {
          title: entry.title,
          authors: entry.authors,
          abstract: entry.abstract,
          publishedDate: entry.publishedDate,
          year: parseYearFromDate(entry.publishedDate),
          venue: `arXiv (${entry.primaryCategory})`,
          primaryCategory: entry.primaryCategory,
          categories: entry.categories,
          arxivId: entry.arxivId,
          doi: entry.doi,
          url: entry.url,
          pdfUrl: entry.pdfUrl,
          mediaUrls,
          sourceLabel: 'arXiv API',
        };
      }
    }
  } catch {
    // Fall through to DataCite client fallback when /api/arxiv is unavailable
  }

  // Direct CORS-enabled fallback via DataCite for arXiv DOIs
  const dcRes = await fetch(
    `https://api.datacite.org/dois/${encodeURIComponent(`10.48550/arxiv.${canonicalId}`)}`,
  );
  if (!dcRes.ok) {
    throw new Error(`Could not resolve arXiv paper ${canonicalId} from arXiv or DataCite.`);
  }
  const dcJson = (await dcRes.json()) as {
    data?: {
      attributes?: {
        titles?: Array<{ title?: string }>;
        creators?: Array<{ name?: string; givenName?: string; familyName?: string }>;
        descriptions?: Array<{ description?: string }>;
        publicationYear?: number;
        dates?: Array<{ date?: string }>;
        doi?: string;
        url?: string;
      };
    };
  };

  const attrs = dcJson.data?.attributes;
  if (!attrs?.titles?.[0]?.title) {
    throw new Error(`arXiv paper ${canonicalId} was not found.`);
  }

  const authors = (attrs.creators ?? [])
    .map((c) => {
      if (c.givenName && c.familyName) return `${c.givenName} ${c.familyName}`.trim();
      if (c.name?.includes(',')) {
        const [last, first] = c.name.split(',').map((s) => s.trim());
        return first ? `${first} ${last}` : last;
      }
      return (c.name ?? '').trim();
    })
    .filter(Boolean);

  const year = attrs.publicationYear ?? new Date().getFullYear();
  const publishedDate = attrs.dates?.[0]?.date?.slice(0, 10) || `${year}-01-01`;
  const mediaUrls = await visualsPromise;

  return {
    title: attrs.titles[0].title,
    authors,
    abstract: attrs.descriptions?.[0]?.description?.trim() ?? '',
    publishedDate,
    year,
    venue: 'arXiv preprint',
    categories: [],
    arxivId: canonicalId,
    doi: attrs.doi ?? `10.48550/arXiv.${canonicalId}`,
    url: `https://arxiv.org/abs/${canonicalId}`,
    pdfUrl: `https://arxiv.org/pdf/${canonicalId}`,
    mediaUrls,
    sourceLabel: 'DataCite (arXiv DOI)',
  };
}

export async function fetchDoiMetadata(doi: string): Promise<FetchedPaperDraft> {
  const cleanDoi = doi.trim();
  const crRes = await fetch(`https://api.crossref.org/works/${encodeURIComponent(cleanDoi)}`);

  if (crRes.ok) {
    const crJson = (await crRes.json()) as {
      message?: {
        title?: string[];
        author?: Array<{ given?: string; family?: string; name?: string }>;
        abstract?: string;
        issued?: { 'date-parts'?: number[][] };
        published?: { 'date-parts'?: number[][] };
        'container-title'?: string[];
        publisher?: string;
        DOI?: string;
        URL?: string;
        link?: Array<{ URL?: string; 'content-type'?: string }>;
        reference?: Array<{ DOI?: string }>;
        subject?: string[];
      };
    };
    const m = crJson.message;
    if (m?.title?.[0]) {
      const dateParts = m.issued?.['date-parts']?.[0] ?? m.published?.['date-parts']?.[0] ?? [];
      const year = dateParts[0] ?? new Date().getFullYear();
      const month = String(dateParts[1] ?? 1).padStart(2, '0');
      const day = String(dateParts[2] ?? 1).padStart(2, '0');
      const publishedDate = `${year}-${month}-${day}`;

      const authors = (m.author ?? [])
        .map((a) => (a.given && a.family ? `${a.given} ${a.family}`.trim() : (a.name ?? a.family ?? '').trim()))
        .filter(Boolean);

      const pdfLink = m.link?.find((l) => l['content-type']?.includes('pdf'))?.URL;
      const referenceDois = Array.from(
        new Set(
          (m.reference ?? [])
            .map((r) => r.DOI?.trim())
            .filter((d): d is string => Boolean(d)),
        ),
      );

      return {
        title: m.title[0].replace(/\s+/g, ' ').trim(),
        authors,
        abstract: m.abstract ? stripJatsXml(m.abstract) : '',
        publishedDate,
        year,
        venue: m['container-title']?.[0] ?? m.publisher ?? '',
        categories: (m.subject ?? []).slice(0, 4),
        doi: m.DOI ?? cleanDoi,
        url: m.URL ?? `https://doi.org/${cleanDoi}`,
        pdfUrl: pdfLink,
        referenceDois,
        sourceLabel: 'Crossref',
      };
    }
  }

  // Fallback to DataCite
  const dcRes = await fetch(`https://api.datacite.org/dois/${encodeURIComponent(cleanDoi)}`);
  if (!dcRes.ok) {
    throw new Error(`DOI "${cleanDoi}" could not be found in Crossref or DataCite.`);
  }
  const dcJson = (await dcRes.json()) as {
    data?: {
      attributes?: {
        titles?: Array<{ title?: string }>;
        creators?: Array<{ name?: string; givenName?: string; familyName?: string }>;
        descriptions?: Array<{ description?: string }>;
        publicationYear?: number;
        publisher?: string;
        doi?: string;
        url?: string;
      };
    };
  };
  const attrs = dcJson.data?.attributes;
  if (!attrs?.titles?.[0]?.title) {
    throw new Error(`No metadata returned for DOI "${cleanDoi}".`);
  }

  const authors = (attrs.creators ?? [])
    .map((c) => {
      if (c.givenName && c.familyName) return `${c.givenName} ${c.familyName}`.trim();
      return (c.name ?? '').trim();
    })
    .filter(Boolean);
  const year = attrs.publicationYear ?? new Date().getFullYear();

  return {
    title: attrs.titles[0].title,
    authors,
    abstract: attrs.descriptions?.[0]?.description?.trim() ?? '',
    publishedDate: `${year}-01-01`,
    year,
    venue: attrs.publisher ?? '',
    categories: [],
    doi: attrs.doi ?? cleanDoi,
    url: attrs.url ?? `https://doi.org/${cleanDoi}`,
    sourceLabel: 'DataCite',
  };
}

async function fetchUrlMetadata(url: string): Promise<FetchedPaperDraft> {
  const res = await fetch(`/api/fetch-meta?url=${encodeURIComponent(url)}`);
  const body = (await res.json()) as {
    error?: string;
    title?: string;
    authors?: string[];
    abstract?: string;
    publishedDate?: string;
    year?: number;
    venue?: string;
    doi?: string;
    arxivId?: string;
    pdfUrl?: string;
    url?: string;
  };

  if (!res.ok) {
    throw new Error(body.error ?? `Failed to inspect URL (HTTP ${res.status}).`);
  }

  // If the extracted page points to an arXiv ID or DOI, enrich from canonical source
  if (body.arxivId) {
    try {
      const arxivDraft = await fetchArxivById(body.arxivId);
      return {
        ...arxivDraft,
        url: body.url ?? arxivDraft.url,
        pdfUrl: body.pdfUrl ?? arxivDraft.pdfUrl,
        sourceLabel: 'Page Meta + arXiv',
      };
    } catch {
      // fall back to extracted HTML fields
    }
  }

  let referenceDois: string[] | undefined;
  let enrichedVenue = body.venue ?? '';
  let enrichedAbstract = body.abstract ?? '';
  let enrichedAuthors = body.authors ?? [];

  if (body.doi) {
    try {
      const doiDraft = await fetchDoiMetadata(body.doi);
      referenceDois = doiDraft.referenceDois;
      if (!enrichedVenue) enrichedVenue = doiDraft.venue;
      if (!enrichedAbstract) enrichedAbstract = doiDraft.abstract;
      if (enrichedAuthors.length === 0) enrichedAuthors = doiDraft.authors;
    } catch {
      // non-fatal enrichment miss
    }
  }

  const year = body.year ?? new Date().getFullYear();
  return {
    title: body.title ?? url,
    authors: enrichedAuthors,
    abstract: enrichedAbstract,
    publishedDate: body.publishedDate || `${year}-01-01`,
    year,
    venue: enrichedVenue,
    categories: [],
    arxivId: body.arxivId,
    doi: body.doi,
    url: body.url ?? url,
    pdfUrl: body.pdfUrl,
    referenceDois,
    sourceLabel: body.doi ? 'Page Meta + Crossref' : 'Web Page Meta',
  };
}

export async function fetchPaperMetadata(rawInput: string): Promise<FetchedPaperDraft> {
  const parsed = parseIdentifier(rawInput);

  if (parsed.kind === 'arxiv') {
    return fetchArxivById(parsed.id);
  }
  if (parsed.kind === 'doi') {
    return fetchDoiMetadata(parsed.doi);
  }
  if (parsed.kind === 'url') {
    return fetchUrlMetadata(parsed.url);
  }

  throw new Error(
    'Unrecognized identifier. Enter an arXiv ID (e.g. 1706.03762), DOI (e.g. 10.1038/nature14539), or https:// URL.',
  );
}
