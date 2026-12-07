import type { CitationLink, CitationRelation, Paper } from '../types/paper';

export interface SuggestedCitationLink {
  fromPaperId: string;
  toPaperId: string;
  relation: CitationRelation;
  note: string;
}

const GENERIC_TAGS = new Set([
  'ai',
  'ml',
  'llm',
  'llms',
  'paper',
  'research',
  'deep-learning',
  'machine-learning',
  'arxiv',
  'starter',
  'preprint',
]);

const BROAD_CATEGORIES = new Set(['cs.lg', 'cs.ai', 'cs.cl', 'cs.cv']);

function canonicalPairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasDirectReference(source: Paper, target: Paper): boolean {
  const targetDoi = target.doi?.trim().toLowerCase();
  if (targetDoi && source.referenceDois?.some((doi) => doi.trim().toLowerCase() === targetDoi)) {
    return true;
  }

  const haystack = `${source.abstract}\n${source.notes}\n${source.summary}`;

  const rawArxiv = target.arxivId?.trim().replace(/v\d+$/i, '');
  if (rawArxiv && rawArxiv.length >= 7) {
    const arxivPattern = new RegExp(`(?:^|[^0-9a-z])${escapeRegex(rawArxiv)}(?:v\\d+)?(?=$|[^0-9a-z])`, 'i');
    if (arxivPattern.test(haystack)) {
      return true;
    }
  }

  const bibKey = target.bibtexKey.trim();
  if (bibKey.length >= 6) {
    const bibPattern = new RegExp(`\\b${escapeRegex(bibKey)}\\b`, 'i');
    if (bibPattern.test(haystack)) {
      return true;
    }
  }

  return false;
}

function getNormalizedAuthors(paper: Paper): Map<string, string> {
  const map = new Map<string, string>();
  for (const raw of paper.authors) {
    const clean = raw.trim().replace(/\s+/g, ' ');
    const norm = clean.toLowerCase();
    if (norm.split(' ').length >= 2 && !map.has(norm)) {
      map.set(norm, clean);
    }
  }
  return map;
}

function getSpecificTags(paper: Paper): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of paper.tags) {
    const norm = raw.trim().toLowerCase();
    if (!norm || GENERIC_TAGS.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

function getSpecializedCategories(paper: Paper): Map<string, string> {
  const map = new Map<string, string>();
  const rawList = [...paper.categories, ...(paper.primaryCategory ? [paper.primaryCategory] : [])];
  for (const raw of rawList) {
    const clean = raw.trim();
    const norm = clean.toLowerCase();
    if (!norm || BROAD_CATEGORIES.has(norm) || map.has(norm)) continue;
    map.set(norm, clean);
  }
  return map;
}

export function discoverSuggestedLinks(
  papers: Paper[],
  existingLinks: CitationLink[],
): SuggestedCitationLink[] {
  const knownPairs = new Set<string>();
  for (const link of existingLinks) {
    knownPairs.add(canonicalPairKey(link.fromPaperId, link.toPaperId));
  }

  const suggestions: SuggestedCitationLink[] = [];

  for (let i = 0; i < papers.length; i += 1) {
    for (let j = i + 1; j < papers.length; j += 1) {
      const pA = papers[i];
      const pB = papers[j];
      if (!pA || !pB || pA.id === pB.id) continue;

      const pairKey = canonicalPairKey(pA.id, pB.id);
      if (knownPairs.has(pairKey)) continue;

      // 1. Direct reference via referenceDois, arXiv ID, or BibTeX key mention
      if (hasDirectReference(pA, pB)) {
        suggestions.push({
          fromPaperId: pA.id,
          toPaperId: pB.id,
          relation: 'cites',
          note: `References ${pB.bibtexKey || pB.arxivId || pB.title.slice(0, 32)}`,
        });
        knownPairs.add(pairKey);
        continue;
      }

      if (hasDirectReference(pB, pA)) {
        suggestions.push({
          fromPaperId: pB.id,
          toPaperId: pA.id,
          relation: 'cites',
          note: `References ${pA.bibtexKey || pA.arxivId || pA.title.slice(0, 32)}`,
        });
        knownPairs.add(pairKey);
        continue;
      }

      const [newer, older] = pB.year > pA.year ? [pB, pA] : [pA, pB];

      // 2. Shared exact full author name (>= 2 words)
      const authorsA = getNormalizedAuthors(pA);
      const authorsB = getNormalizedAuthors(pB);
      let sharedAuthor: string | null = null;
      for (const [norm, display] of authorsA.entries()) {
        if (authorsB.has(norm)) {
          sharedAuthor = display;
          break;
        }
      }
      if (sharedAuthor) {
        suggestions.push({
          fromPaperId: newer.id,
          toPaperId: older.id,
          relation: newer.year > older.year ? 'extends' : 'related',
          note: `Shared author: ${sharedAuthor}`,
        });
        knownPairs.add(pairKey);
        continue;
      }

      // 3. Shared specific tags (>= 2 non-generic tags)
      const tagsA = getSpecificTags(pA);
      const tagsB = new Set(getSpecificTags(pB));
      const sharedTags = tagsA.filter((tag) => tagsB.has(tag));
      if (sharedTags.length >= 2) {
        suggestions.push({
          fromPaperId: newer.id,
          toPaperId: older.id,
          relation: 'related',
          note: `Shared topics: ${sharedTags.slice(0, 3).join(', ')}`,
        });
        knownPairs.add(pairKey);
        continue;
      }

      // 4. Shared specialized arXiv domain categories (>= 2 non-broad categories)
      const catsA = getSpecializedCategories(pA);
      const catsB = getSpecializedCategories(pB);
      const sharedCats: string[] = [];
      for (const [norm, display] of catsA.entries()) {
        if (catsB.has(norm)) {
          sharedCats.push(display);
        }
      }
      if (sharedCats.length >= 2) {
        suggestions.push({
          fromPaperId: newer.id,
          toPaperId: older.id,
          relation: 'related',
          note: `Shared domains: ${sharedCats.slice(0, 3).join(', ')}`,
        });
        knownPairs.add(pairKey);
      }
    }
  }

  return suggestions;
}
