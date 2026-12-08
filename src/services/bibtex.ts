import type { Paper, RadarEntry, RadarWatch } from '../types/paper';

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'on',
  'in',
  'of',
  'for',
  'to',
  'and',
  'with',
  'via',
  'by',
  'is',
  'are',
  'from',
  'toward',
  'towards',
]);

function toAsciiSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function generateBibtexKey(authors: string[], year: number, title: string): string {
  const firstAuthor = (authors[0] ?? 'paper').trim();
  let lastName = 'paper';
  if (firstAuthor.includes(',')) {
    lastName = firstAuthor.split(',')[0].trim();
  } else {
    const parts = firstAuthor.split(/\s+/).filter(Boolean);
    lastName = parts[parts.length - 1] ?? 'paper';
  }
  const authorSlug = toAsciiSlug(lastName) || 'paper';

  const titleWords = title
    .split(/[^a-zA-Z0-9]+/)
    .map((w) => w.toLowerCase())
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
  const titleSlug = toAsciiSlug(titleWords[0] ?? 'work') || 'work';
  const y = Number.isFinite(year) && year > 0 ? year : new Date().getFullYear();

  return `${authorSlug}${y}${titleSlug}`;
}

function escapeBibtexValue(value: string): string {
  return value
    .replace(/\\/g, '\\textbackslash ')
    .replace(/([&%_$#])/g, '\\$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function paperToBibtex(
  paper: Pick<
    Paper,
    'title' | 'authors' | 'year' | 'venue' | 'arxivId' | 'doi' | 'url' | 'primaryCategory' | 'bibtexKey'
  >,
): string {
  const key = (paper.bibtexKey || generateBibtexKey(paper.authors, paper.year, paper.title)).replace(
    /[^a-zA-Z0-9:_-]/g,
    '',
  );

  const venue = (paper.venue ?? '').trim();
  const isProc = /neurips|icml|iclr|cvpr|acl|emnlp|sosp|osdi|atc|nsdi|sigcomm|ccs|usenix|proceedings|workshop|conference/i.test(
    venue,
  );
  const entryType = isProc ? 'inproceedings' : venue && !/^arxiv/i.test(venue) ? 'article' : 'misc';

  const fields: string[] = [];
  fields.push(`  title     = {${escapeBibtexValue(paper.title)}}`);
  if (paper.authors.length > 0) {
    fields.push(`  author    = {${paper.authors.map(escapeBibtexValue).join(' and ')}}`);
  }
  fields.push(`  year      = {${paper.year}}`);

  if (entryType === 'inproceedings' && venue) {
    fields.push(`  booktitle = {${escapeBibtexValue(venue)}}`);
  } else if (entryType === 'article' && venue) {
    fields.push(`  journal   = {${escapeBibtexValue(venue)}}`);
  } else if (venue) {
    fields.push(`  howpublished = {${escapeBibtexValue(venue)}}`);
  }

  if (paper.arxivId) {
    fields.push(`  eprint    = {${paper.arxivId}}`);
    fields.push(`  archivePrefix = {arXiv}`);
    if (paper.primaryCategory) {
      fields.push(`  primaryClass = {${paper.primaryCategory}}`);
    }
  }
  if (paper.doi) {
    fields.push(`  doi       = {${paper.doi}}`);
  }
  if (paper.url) {
    fields.push(`  url       = {${paper.url}}`);
  }

  return `@${entryType}{${key},\n${fields.join(',\n')}\n}`;
}

export function papersToBibtex(papers: Paper[]): string {
  return papers.map((p) => paperToBibtex(p)).join('\n\n');
}

export interface ParsedBibtexEntry {
  entryType: string;
  bibtexKey: string;
  title: string;
  authors: string[];
  year: number;
  venue: string;
  doi?: string;
  arxivId?: string;
  primaryCategory?: string;
  url?: string;
  abstract?: string;
}

function unescapeBibtex(raw: string): string {
  return raw
    .replace(/\\([&%_$#])/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitAuthors(rawAuthor: string): string[] {
  return rawAuthor
    .split(/\s+and\s+/i)
    .map((part) => {
      const clean = unescapeBibtex(part);
      if (clean.includes(',')) {
        const [last, first] = clean.split(',').map((s) => s.trim());
        return first ? `${first} ${last}` : last;
      }
      return clean;
    })
    .filter(Boolean);
}

function readBracedOrQuoted(input: string, start: number): { value: string; next: number } {
  let i = start;
  while (i < input.length && /\s/.test(input[i])) i++;
  if (i >= input.length) return { value: '', next: i };

  const opener = input[i];
  if (opener === '{') {
    let depth = 0;
    let out = '';
    for (; i < input.length; i++) {
      const ch = input[i];
      if (ch === '{') {
        if (depth > 0) out += ch;
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          return { value: out, next: i + 1 };
        }
        out += ch;
      } else {
        out += ch;
      }
    }
    return { value: out, next: i };
  }

  if (opener === '"') {
    i++;
    let out = '';
    let depth = 0;
    for (; i < input.length; i++) {
      const ch = input[i];
      if (ch === '{') depth++;
      if (ch === '}' && depth > 0) depth--;
      if (ch === '"' && depth === 0 && input[i - 1] !== '\\') {
        return { value: out, next: i + 1 };
      }
      out += ch;
    }
    return { value: out, next: i };
  }

  // Bare number or macro word
  let end = i;
  while (end < input.length && /[^\s,}]/.test(input[end])) end++;
  return { value: input.slice(i, end), next: end };
}

export function parseBibtex(raw: string): ParsedBibtexEntry[] {
  const entries: ParsedBibtexEntry[] = [];
  let idx = 0;

  while (idx < raw.length) {
    const atPos = raw.indexOf('@', idx);
    if (atPos === -1) break;

    const headerMatch = raw.slice(atPos).match(/^@([a-zA-Z]+)\s*[({]/);
    if (!headerMatch) {
      idx = atPos + 1;
      continue;
    }

    const entryType = headerMatch[1].toLowerCase();
    const openBracePos = atPos + headerMatch[0].length - 1;
    const closeChar = raw[openBracePos] === '(' ? ')' : '}';
    const openChar = raw[openBracePos];

    let depth = 0;
    let endPos = openBracePos;
    let inQuotes = false;
    for (; endPos < raw.length; endPos++) {
      const ch = raw[endPos];
      if (ch === '"' && raw[endPos - 1] !== '\\') inQuotes = !inQuotes;
      if (!inQuotes) {
        if (ch === openChar) depth++;
        else if (ch === closeChar) {
          depth--;
          if (depth === 0) break;
        }
      }
    }

    const body = raw.slice(openBracePos + 1, endPos);
    idx = endPos + 1;

    if (entryType === 'comment' || entryType === 'preamble' || entryType === 'string') {
      continue;
    }

    const commaPos = body.indexOf(',');
    if (commaPos === -1) continue;
    const bibtexKey = body.slice(0, commaPos).trim();
    const fieldsBody = body.slice(commaPos + 1);

    const fields: Record<string, string> = {};
    let pos = 0;
    while (pos < fieldsBody.length) {
      while (pos < fieldsBody.length && /[\s,]/.test(fieldsBody[pos])) pos++;
      if (pos >= fieldsBody.length) break;

      const eqPos = fieldsBody.indexOf('=', pos);
      if (eqPos === -1) break;

      const fieldName = fieldsBody.slice(pos, eqPos).trim().toLowerCase();
      const { value, next } = readBracedOrQuoted(fieldsBody, eqPos + 1);
      if (fieldName) {
        fields[fieldName] = value.trim();
      }
      pos = next;
    }

    const title = unescapeBibtex(fields.title ?? '');
    if (!title) continue;

    const authors = fields.author ? splitAuthors(fields.author) : [];
    const parsedYear = Number.parseInt(unescapeBibtex(fields.year ?? ''), 10);
    const year = Number.isFinite(parsedYear) ? parsedYear : new Date().getFullYear();
    const venue = unescapeBibtex(
      fields.booktitle || fields.journal || fields.howpublished || fields.publisher || '',
    );
    const doi = fields.doi ? unescapeBibtex(fields.doi) : undefined;
    const arxivId = fields.eprint ? unescapeBibtex(fields.eprint).replace(/^arXiv:/i, '') : undefined;
    const primaryCategory = fields.primaryclass ? unescapeBibtex(fields.primaryclass) : undefined;
    const url = fields.url
      ? unescapeBibtex(fields.url)
      : arxivId
        ? `https://arxiv.org/abs/${arxivId}`
        : doi
          ? `https://doi.org/${doi}`
          : undefined;
    const abstract = fields.abstract ? unescapeBibtex(fields.abstract) : undefined;

    entries.push({
      entryType,
      bibtexKey: bibtexKey || generateBibtexKey(authors, year, title),
      title,
      authors,
      year,
      venue,
      doi,
      arxivId,
      primaryCategory,
      url,
      abstract,
    });
  }

  return entries;
}

export function formatCitation(paper: Paper, style: 'apa' | 'ieee'): string {
  const year = paper.year || new Date().getFullYear();
  const authors = paper.authors;
  const venue = paper.venue || (paper.arxivId ? `arXiv preprint arXiv:${paper.arxivId}` : 'Preprint');
  const locator = paper.doi ? `https://doi.org/${paper.doi}` : paper.url;

  if (style === 'ieee') {
    const authorText =
      authors.length === 0
        ? 'Unknown'
        : authors.length > 3
          ? `${authors[0]} et al.`
          : authors.join(', ');
    return `${authorText}, "${paper.title}," ${venue}, ${year}.${locator ? ` ${locator}` : ''}`;
  }

  // APA style
  const apaAuthors =
    authors.length === 0
      ? 'Unknown.'
      : authors.length === 1
        ? `${authors[0]}.`
        : authors.length <= 5
          ? `${authors.slice(0, -1).join(', ')}, & ${authors[authors.length - 1]}.`
          : `${authors[0]} et al.`;
  return `${apaAuthors} (${year}). ${paper.title}. ${venue}.${locator ? ` ${locator}` : ''}`;
}

export function exportDigestMarkdown(
  entries: RadarEntry[],
  watches: RadarWatch[],
  heading = 'Quanta Feed arXiv Radar Digest',
): string {
  const watchMap = new Map(watches.map((w) => [w.id, w.name]));
  const lines: string[] = [
    `# ${heading}`,
    '',
    `Generated: ${new Date().toISOString().slice(0, 10)} · ${entries.length} paper${entries.length === 1 ? '' : 's'}`,
    '',
  ];

  for (const entry of entries) {
    const matchedNames = entry.matchedWatchIds
      .map((id) => watchMap.get(id))
      .filter((n): n is string => Boolean(n));
    const authorLine =
      entry.authors.length > 4
        ? `${entry.authors.slice(0, 4).join(', ')} et al.`
        : entry.authors.join(', ');

    lines.push(`## [${entry.title}](${entry.url})`);
    lines.push(
      `- **arXiv:** \`${entry.arxivId}\` (${entry.primaryCategory}) · **Published:** ${entry.publishedDate}${matchedNames.length ? ` · **Watches:** ${matchedNames.join(', ')}` : ''}`,
    );
    if (authorLine) {
      lines.push(`- **Authors:** ${authorLine}`);
    }
    if (entry.pdfUrl) {
      lines.push(`- **PDF:** ${entry.pdfUrl}`);
    }
    lines.push('');
    lines.push(entry.abstract);
    lines.push('');
  }

  return lines.join('\n');
}
