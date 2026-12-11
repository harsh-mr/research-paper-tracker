import { parseIdentifier, stripArxivVersion } from './identifierParser';
import { parseShareLocation } from './sharePost';

export type SearchInputKind =
  | 'empty'
  | 'arxiv_id'
  | 'arxiv_url'
  | 'hf_url'
  | 'quanta_url'
  | 'doi'
  | 'url'
  | 'text';

export interface ParsedSearchQuery {
  raw: string;
  trimmed: string;
  lower: string;
  inputKind: SearchInputKind;
  canonicalPaperId?: string;
  arxivId?: string;
}

const NEW_ARXIV_RE = /^\d{4}\.\d{4,5}(?:v\d+)?$/i;
const OLD_ARXIV_RE = /^[a-z-]+(?:\.[a-z-]+)?\/\d{7}(?:v\d+)?$/i;
const ARXIV_DOI_RE = /^(?:doi:)?10\.48550\/arXiv\.(.+)$/i;
const KNOWN_PROTOCOL_LESS_URL_RE =
  /^(?:www\.)?(?:(?:export\.)?arxiv\.org|alphaxiv\.org|huggingface\.co|(?:papers\.)?quantafeed\.com|(?:dx\.)?doi\.org)(?:[/?#])/i;
const ARXIV_HOSTS = new Set([
  'arxiv.org',
  'www.arxiv.org',
  'export.arxiv.org',
  'alphaxiv.org',
  'www.alphaxiv.org',
]);

function isArxivIdToken(value: string): boolean {
  return NEW_ARXIV_RE.test(value) || OLD_ARXIV_RE.test(value);
}

/**
 * Normalizes a canonical paper or Quanta post ID:
 * - trims and lowercases
 * - strips `arXiv:` prefix and trailing `v<N>` version suffix ONLY for arXiv IDs
 *   (preserves post IDs like `hn:123456`, `blog-...-v2`, `doi:...`).
 */
export function canonicalizePaperId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withoutPrefix = trimmed.replace(/^arXiv:/i, '').trim();
  if (isArxivIdToken(withoutPrefix)) {
    return stripArxivVersion(withoutPrefix).toLowerCase();
  }
  return trimmed.toLowerCase();
}

function extractNormalizedDoi(raw: string): string | undefined {
  const cleaned = raw.trim().replace(/^<|>$/g, '').trim();
  if (!cleaned) return undefined;

  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const u = new URL(cleaned);
      const host = u.hostname.toLowerCase();
      if (host === 'doi.org' || host === 'dx.doi.org') {
        const pathDoi = decodeURIComponent(u.pathname.replace(/^\/+|\/+$/g, '')).trim();
        return pathDoi ? pathDoi.toLowerCase() : undefined;
      }
    } catch {
      return undefined;
    }
  }

  const parsed = parseIdentifier(cleaned);
  if (parsed.kind === 'doi') {
    return parsed.doi.trim().toLowerCase();
  }
  if (/^(?:doi:)?10\.\d{4,9}\//i.test(cleaned)) {
    return cleaned.replace(/^doi:/i, '').trim().replace(/[.,;]+$/, '').toLowerCase();
  }
  return undefined;
}

function extractArxivIdFromUrl(u: URL): string | undefined {
  const parsed = parseIdentifier(u.toString());
  if (parsed.kind === 'arxiv') {
    const clean = parsed.id.trim().replace(/\/+$/, '');
    if (isArxivIdToken(clean)) {
      return stripArxivVersion(clean).toLowerCase();
    }
  }

  const host = u.hostname.toLowerCase();
  if (ARXIV_HOSTS.has(host)) {
    const m = u.pathname.match(
      /^\/(?:abs|pdf|html|e-print|overview)\/(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+(?:\.[a-z-]+)?\/\d{7}(?:v\d+)?)(?:\/|\.pdf|$)/i,
    );
    if (m?.[1] && isArxivIdToken(m[1])) {
      return stripArxivVersion(m[1]).toLowerCase();
    }
  }

  if (host === 'huggingface.co' || host === 'www.huggingface.co') {
    const m = u.pathname.match(
      /^\/papers\/(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+(?:\.[a-z-]+)?\/\d{7}(?:v\d+)?)\/?$/i,
    );
    if (m?.[1] && isArxivIdToken(m[1])) {
      return stripArxivVersion(m[1]).toLowerCase();
    }
  }

  return undefined;
}

export function parseSearchQuery(raw: string): ParsedSearchQuery {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed) {
    return { raw, trimmed, lower, inputKind: 'empty' };
  }

  const cleaned = trimmed.replace(/^<|>$/g, '').trim();
  const urlCandidate = /^https?:\/\//i.test(cleaned)
    ? cleaned
    : KNOWN_PROTOCOL_LESS_URL_RE.test(cleaned)
      ? `https://${cleaned}`
      : null;

  if (urlCandidate) {
    try {
      const u = new URL(urlCandidate);
      const host = u.hostname.toLowerCase();

      // 1. Quanta Feed URLs (quantafeed.com, papers.quantafeed.com, www.quantafeed.com)
      if (host === 'quantafeed.com' || host.endsWith('.quantafeed.com')) {
        const loc = parseShareLocation({
          pathname: u.pathname,
          search: u.search,
          hash: u.hash,
        });
        const focused = loc.focusedArxivId?.trim();
        if (focused) {
          const innerId = parseIdentifier(focused);
          if (innerId.kind === 'arxiv' && isArxivIdToken(innerId.id.replace(/\/+$/, ''))) {
            const norm = stripArxivVersion(innerId.id.replace(/\/+$/, '')).toLowerCase();
            return {
              raw,
              trimmed,
              lower,
              inputKind: 'quanta_url',
              canonicalPaperId: norm,
              arxivId: norm,
            };
          }
          const canonical = canonicalizePaperId(focused);
          return {
            raw,
            trimmed,
            lower,
            inputKind: 'quanta_url',
            canonicalPaperId: canonical || undefined,
            arxivId: isArxivIdToken(canonical) ? canonical : undefined,
          };
        }
        return { raw, trimmed, lower, inputKind: 'url' };
      }

      // 2. Hugging Face paper URLs
      if (host === 'huggingface.co' || host === 'www.huggingface.co') {
        const arxivId = extractArxivIdFromUrl(u);
        if (arxivId) {
          return {
            raw,
            trimmed,
            lower,
            inputKind: 'hf_url',
            canonicalPaperId: arxivId,
            arxivId,
          };
        }
        return { raw, trimmed, lower, inputKind: 'url' };
      }

      // 3. arXiv / export.arxiv / alphaXiv paper URLs
      if (ARXIV_HOSTS.has(host)) {
        const arxivId = extractArxivIdFromUrl(u);
        if (arxivId) {
          return {
            raw,
            trimmed,
            lower,
            inputKind: 'arxiv_url',
            canonicalPaperId: arxivId,
            arxivId,
          };
        }
        return { raw, trimmed, lower, inputKind: 'url' };
      }

      // 4. doi.org / dx.doi.org URLs (arXiv DOIs vs general DOIs)
      if (host === 'doi.org' || host === 'dx.doi.org') {
        const pathDoi = decodeURIComponent(u.pathname.replace(/^\/+|\/+$/g, '')).trim();
        const arxivDoiMatch = pathDoi.match(/^10\.48550\/arXiv\.(.+?)(?:\.pdf)?$/i);
        if (arxivDoiMatch?.[1] && isArxivIdToken(arxivDoiMatch[1])) {
          const arxivId = stripArxivVersion(arxivDoiMatch[1]).toLowerCase();
          return {
            raw,
            trimmed,
            lower,
            inputKind: 'doi',
            canonicalPaperId: arxivId,
            arxivId,
          };
        }
        const parsedDoi = parseIdentifier(u.toString());
        if (parsedDoi.kind === 'doi') {
          return { raw, trimmed, lower, inputKind: 'doi' };
        }
        return { raw, trimmed, lower, inputKind: 'url' };
      }

      return { raw, trimmed, lower, inputKind: 'url' };
    } catch {
      return { raw, trimmed, lower, inputKind: 'text' };
    }
  }

  // Non-URL identifiers (bare/prefixed arXiv IDs, arXiv DOIs, generic DOIs, or free text)
  const parsed = parseIdentifier(cleaned);
  if (parsed.kind === 'arxiv') {
    const arxivId = parsed.id.trim().toLowerCase();
    if (ARXIV_DOI_RE.test(cleaned)) {
      return {
        raw,
        trimmed,
        lower,
        inputKind: 'doi',
        canonicalPaperId: arxivId,
        arxivId,
      };
    }
    return {
      raw,
      trimmed,
      lower,
      inputKind: 'arxiv_id',
      canonicalPaperId: arxivId,
      arxivId,
    };
  }

  if (parsed.kind === 'doi') {
    return { raw, trimmed, lower, inputKind: 'doi' };
  }

  return { raw, trimmed, lower, inputKind: 'text' };
}

export function matchesParsedSearchQuery(
  candidate: { arxivId?: string; doi?: string; fields: Array<string | undefined> },
  parsed: ParsedSearchQuery,
): boolean {
  if (parsed.inputKind === 'empty' || !parsed.trimmed) {
    return true;
  }

  // Exact canonical comparison when query resolved to a specific paper or post ID
  if (parsed.canonicalPaperId) {
    const target = parsed.canonicalPaperId;

    if (candidate.arxivId) {
      if (canonicalizePaperId(candidate.arxivId) === target) {
        return true;
      }
    }

    if (candidate.doi) {
      const candDoiParsed = parseIdentifier(candidate.doi);
      if (candDoiParsed.kind === 'arxiv') {
        if (candDoiParsed.id.trim().toLowerCase() === target) {
          return true;
        }
      } else if (candDoiParsed.kind === 'doi') {
        if (`doi:${candDoiParsed.doi.trim().toLowerCase()}` === target) {
          return true;
        }
      }
    }

    return false;
  }

  // Non-arXiv DOI lookup
  if (parsed.inputKind === 'doi') {
    const needleDoi = extractNormalizedDoi(parsed.trimmed);
    if (!needleDoi) return false;
    if (candidate.doi && extractNormalizedDoi(candidate.doi) === needleDoi) {
      return true;
    }
    if (candidate.arxivId && canonicalizePaperId(candidate.arxivId) === `doi:${needleDoi}`) {
      return true;
    }
    return candidate.fields.some(
      (field) => typeof field === 'string' && field.toLowerCase().includes(needleDoi),
    );
  }

  // Non-paper URL lookup
  if (parsed.inputKind === 'url') {
    const normalizedNeedle = parsed.lower.replace(/\/+$/, '');
    const withoutScheme = normalizedNeedle.replace(/^https?:\/\/(?:www\.)?/i, '');
    return candidate.fields.some((field) => {
      if (typeof field !== 'string' || !field) return false;
      const lowerField = field.toLowerCase().replace(/\/+$/, '');
      return (
        lowerField.includes(normalizedNeedle) ||
        (withoutScheme.length >= 4 && lowerField.includes(withoutScheme))
      );
    });
  }

  // Ordinary text, partial phrases, author names, and topics
  return candidate.fields.some(
    (field) => typeof field === 'string' && field.toLowerCase().includes(parsed.lower),
  );
}
