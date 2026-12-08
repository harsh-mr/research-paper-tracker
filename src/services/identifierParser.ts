export type ParsedIdentifier =
  | { kind: 'arxiv'; id: string }
  | { kind: 'doi'; doi: string }
  | { kind: 'url'; url: string }
  | { kind: 'unknown'; raw: string };

const NEW_ARXIV_RE = /^(\d{4}\.\d{4,5})(v\d+)?$/i;
const OLD_ARXIV_RE = /^([a-z-]+(?:\.[a-z-]+)?\/\d{7})(v\d+)?$/i;
const DOI_RE = /^(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)$/i;

export function stripArxivVersion(id: string): string {
  return id.trim().replace(/^arXiv:/i, '').replace(/v\d+$/i, '');
}

export function parseIdentifier(rawInput: string): ParsedIdentifier {
  const cleaned = rawInput.trim().replace(/^<|>$/g, '').trim();
  if (!cleaned) {
    return { kind: 'unknown', raw: rawInput };
  }

  // arXiv prefix like "arXiv:2309.06180v1"
  if (/^arXiv:/i.test(cleaned)) {
    const candidate = cleaned.replace(/^arXiv:/i, '').trim();
    if (NEW_ARXIV_RE.test(candidate) || OLD_ARXIV_RE.test(candidate)) {
      return { kind: 'arxiv', id: stripArxivVersion(candidate) };
    }
  }

  // Bare new or legacy arXiv ID
  if (NEW_ARXIV_RE.test(cleaned) || OLD_ARXIV_RE.test(cleaned)) {
    return { kind: 'arxiv', id: stripArxivVersion(cleaned) };
  }

  // arXiv DOI: 10.48550/arXiv.1706.03762
  const arxivDoiMatch = cleaned.match(/(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:)?10\.48550\/arXiv\.([a-z0-9./-]+)$/i);
  if (arxivDoiMatch?.[1]) {
    const candidate = arxivDoiMatch[1].replace(/\.pdf$/i, '');
    if (NEW_ARXIV_RE.test(candidate) || OLD_ARXIV_RE.test(candidate)) {
      return { kind: 'arxiv', id: stripArxivVersion(candidate) };
    }
  }

  // doi: prefix
  if (/^doi:/i.test(cleaned)) {
    const candidate = cleaned.replace(/^doi:/i, '').trim().replace(/[.,;]+$/, '');
    if (DOI_RE.test(candidate)) {
      return { kind: 'doi', doi: candidate };
    }
  }

  // Bare DOI
  if (DOI_RE.test(cleaned)) {
    return { kind: 'doi', doi: cleaned };
  }

  // URL parsing
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const u = new URL(cleaned);
      const host = u.hostname.toLowerCase();

      // doi.org / dx.doi.org URLs
      if (host === 'doi.org' || host === 'dx.doi.org') {
        const pathDoi = decodeURIComponent(u.pathname.replace(/^\/+/, '')).trim();
        const arxivInDoi = pathDoi.match(/^10\.48550\/arXiv\.(.+)$/i);
        if (arxivInDoi?.[1]) {
          return { kind: 'arxiv', id: stripArxivVersion(arxivInDoi[1]) };
        }
        if (DOI_RE.test(pathDoi)) {
          return { kind: 'doi', doi: pathDoi };
        }
      }

      // arxiv.org / export.arxiv.org / alphaXiv / huggingface papers URLs
      if (
        host === 'arxiv.org' ||
        host === 'www.arxiv.org' ||
        host === 'export.arxiv.org' ||
        host === 'alphaxiv.org' ||
        host === 'www.alphaxiv.org'
      ) {
        const pathMatch = u.pathname.match(/^\/(?:abs|pdf|html|e-print|overview)\/(.+?)(?:\.pdf)?\/?$/i);
        if (pathMatch?.[1]) {
          const candidate = pathMatch[1];
          if (NEW_ARXIV_RE.test(candidate) || OLD_ARXIV_RE.test(candidate)) {
            return { kind: 'arxiv', id: stripArxivVersion(candidate) };
          }
        }
      }

      if (host === 'huggingface.co' || host === 'www.huggingface.co') {
        const hfMatch = u.pathname.match(/^\/papers\/(\d{4}\.\d{4,5}(?:v\d+)?)\/?$/i);
        if (hfMatch?.[1]) {
          return { kind: 'arxiv', id: stripArxivVersion(hfMatch[1]) };
        }
      }

      return { kind: 'url', url: u.toString() };
    } catch {
      return { kind: 'unknown', raw: rawInput };
    }
  }

  return { kind: 'unknown', raw: rawInput };
}
