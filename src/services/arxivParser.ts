import type { RadarEntry, RadarWatch } from '../types/paper';
import { stripArxivVersion } from './identifierParser';

const ARXIV_NS = 'http://arxiv.org/schemas/atom';

function collapseSpace(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function getTagText(parent: Element, localName: string, ns?: string): string {
  if (ns) {
    const byNs = parent.getElementsByTagNameNS(ns, localName);
    if (byNs.length > 0 && byNs[0].textContent) {
      return collapseSpace(byNs[0].textContent);
    }
    const prefixed = parent.getElementsByTagName(`arxiv:${localName}`);
    if (prefixed.length > 0 && prefixed[0].textContent) {
      return collapseSpace(prefixed[0].textContent);
    }
  }
  const direct = parent.getElementsByTagName(localName);
  return direct.length > 0 ? collapseSpace(direct[0].textContent) : '';
}

function getPrimaryCategory(entry: Element, fallbackCategories: string[]): string {
  const byNs = entry.getElementsByTagNameNS(ARXIV_NS, 'primary_category');
  const fromNs = byNs[0]?.getAttribute('term')?.trim();
  if (fromNs) return fromNs;

  const byPrefix = entry.getElementsByTagName('arxiv:primary_category');
  const fromPrefix = byPrefix[0]?.getAttribute('term')?.trim();
  if (fromPrefix) return fromPrefix;

  const byBare = entry.getElementsByTagName('primary_category');
  const fromBare = byBare[0]?.getAttribute('term')?.trim();
  if (fromBare) return fromBare;

  return fallbackCategories[0] ?? 'cs.AI';
}

function formatKeywordToken(token: string): string {
  const clean = token.trim().replace(/^["']|["']$/g, '');
  if (!clean) return '';
  if (/\s/.test(clean)) {
    return `(ti:"${clean}" OR abs:"${clean}")`;
  }
  return `(ti:${clean} OR abs:${clean})`;
}

export function buildArxivQuery(watch: Pick<RadarWatch, 'categories' | 'keywords' | 'authors'>): string {
  const parts: string[] = [];

  const categories = watch.categories.map((c) => c.trim()).filter(Boolean);
  if (categories.length === 1) {
    parts.push(`cat:${categories[0]}`);
  } else if (categories.length > 1) {
    parts.push(`(${categories.map((c) => `cat:${c}`).join(' OR ')})`);
  }

  const keywordTokens = watch.keywords
    .split(/[,;\n]+|\s+OR\s+/i)
    .map((k) => formatKeywordToken(k))
    .filter(Boolean);

  if (keywordTokens.length === 1) {
    parts.push(keywordTokens[0]);
  } else if (keywordTokens.length > 1) {
    parts.push(`(${keywordTokens.join(' OR ')})`);
  }

  const authorTokens = watch.authors
    .map((a) => a.trim().replace(/"/g, ''))
    .filter(Boolean)
    .map((a) => `au:"${a}"`);

  if (authorTokens.length === 1) {
    parts.push(authorTokens[0]);
  } else if (authorTokens.length > 1) {
    parts.push(`(${authorTokens.join(' OR ')})`);
  }

  return parts.join(' AND ');
}

export function parseArxivAtom(xmlText: string, watchId?: string): RadarEntry[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parseErr = doc.getElementsByTagName('parsererror')[0];
  if (parseErr) {
    throw new Error('arXiv returned malformed XML feed.');
  }

  const entryNodes = Array.from(doc.getElementsByTagName('entry'));
  const nowIso = new Date().toISOString();
  const entries: RadarEntry[] = [];

  for (const node of entryNodes) {
    const rawId = getTagText(node, 'id');
    const idSlug = rawId.replace(/^https?:\/\/arxiv\.org\/abs\//i, '');
    const arxivId = stripArxivVersion(idSlug);
    if (!arxivId) continue;

    const title = getTagText(node, 'title');
    if (!title || title === 'Error') continue;

    const abstract = getTagText(node, 'summary');
    const publishedRaw = getTagText(node, 'published');
    const updatedRaw = getTagText(node, 'updated') || publishedRaw;
    const publishedDate = publishedRaw ? publishedRaw.slice(0, 10) : nowIso.slice(0, 10);
    const updatedDate = updatedRaw ? updatedRaw.slice(0, 10) : publishedDate;

    const authorEls = Array.from(node.getElementsByTagName('author'));
    const authors = authorEls
      .map((el) => getTagText(el, 'name'))
      .filter(Boolean);

    const catEls = Array.from(node.getElementsByTagName('category'));
    const categories = Array.from(
      new Set(
        catEls
          .map((el) => el.getAttribute('term')?.trim() ?? '')
          .filter(Boolean),
      ),
    );
    const primaryCategory = getPrimaryCategory(node, categories);
    if (primaryCategory && !categories.includes(primaryCategory)) {
      categories.unshift(primaryCategory);
    }

    const linkEls = Array.from(node.getElementsByTagName('link'));
    const pdfLink = linkEls.find(
      (el) => el.getAttribute('title') === 'pdf' || el.getAttribute('type') === 'application/pdf',
    );
    const altLink = linkEls.find((el) => el.getAttribute('rel') === 'alternate');

    const url = (altLink?.getAttribute('href') ?? `https://arxiv.org/abs/${arxivId}`).replace(
      /^http:/i,
      'https:',
    );
    const pdfUrl = (pdfLink?.getAttribute('href') ?? `https://arxiv.org/pdf/${arxivId}`).replace(
      /^http:/i,
      'https:',
    );

    const doi = getTagText(node, 'doi', ARXIV_NS) || `10.48550/arXiv.${arxivId}`;

    entries.push({
      arxivId,
      title,
      authors,
      abstract,
      publishedDate,
      updatedDate,
      primaryCategory,
      categories,
      url,
      pdfUrl,
      doi,
      matchedWatchIds: watchId ? [watchId] : [],
      firstSeenAt: nowIso,
    });
  }

  return entries;
}
