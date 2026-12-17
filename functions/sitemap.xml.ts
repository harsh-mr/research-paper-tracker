import { deduplicateValidDecks, listWeeklyEditionDates } from '../shared/roundup.ts';
import {
  escapeXml,
  loadDecksFile,
  loadTechDecksFile,
  paperUrl,
  postUrl,
  SEO_COLLECTION_PAGES,
  SITE_ORIGIN,
  sortedTechItems,
} from '../shared/seo.ts';

function isoDate(value: string | undefined, fallback: string): string {
  return typeof value === 'string' && value.length >= 10 ? value.slice(0, 10) : fallback;
}

async function handleSitemap(
  method: string,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  const today = new Date().toISOString().slice(0, 10);
  const [decksFile, techFile] = await Promise.all([
    loadDecksFile(6_000, waitUntil),
    loadTechDecksFile(6_000, waitUntil),
  ]);

  const decks = deduplicateValidDecks(decksFile);
  const techItems = sortedTechItems(techFile);
  const weeklyDates = listWeeklyEditionDates(decksFile, 4);

  const deckUpdated = isoDate(decksFile?.updatedAt, '');
  const techUpdated = isoDate(techFile?.updatedAt, '');
  const updatedDate = [deckUpdated, techUpdated].filter(Boolean).sort().pop() || today;

  const seenLocs = new Set<string>();
  const urls: string[] = [];
  const pushUrl = (loc: string, lastmod: string, changefreq: string, priority: string) => {
    if (seenLocs.has(loc)) return;
    seenLocs.add(loc);
    urls.push(
      `  <url><loc>${escapeXml(loc)}</loc><lastmod>${escapeXml(lastmod)}</lastmod><changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`,
    );
  };

  pushUrl(`${SITE_ORIGIN}/`, updatedDate, 'daily', '1.0');

  // High-priority programmatic SEO pillar & topic landing pages
  for (const page of SEO_COLLECTION_PAGES) {
    pushUrl(`${SITE_ORIGIN}${page.path}`, updatedDate, 'daily', '0.9');
  }

  // Canonical weekly roundup editions only (`/weekly` canonicalizes to `/weekly/<latest>`
  // so omitting `/weekly` from the sitemap prevents GSC "Alternate page with proper canonical tag").
  for (const [idx, editionDate] of weeklyDates.entries()) {
    pushUrl(
      `${SITE_ORIGIN}/weekly/${editionDate}`,
      editionDate,
      'weekly',
      idx === 0 ? '0.9' : '0.8',
    );
  }

  for (const deck of decks) {
    const loc = paperUrl(deck.arxivId);
    const lastmod = isoDate(deck.generatedAt, deckUpdated || updatedDate);
    pushUrl(loc, lastmod, 'weekly', '0.8');
  }

  for (const item of techItems) {
    const loc = postUrl(item.id);
    const lastmod = isoDate(item.deck?.generatedAt || item.publishedDate, techUpdated || updatedDate);
    pushUrl(loc, lastmod, 'weekly', '0.8');
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;

  return new Response(method === 'HEAD' ? null : xml, {
    status: 200,
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': decksFile || techFile ? 'public, max-age=1800' : 'no-store',
    },
  });
}

export const onRequestGet: PagesFunction = (context) =>
  handleSitemap('GET', typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined);
export const onRequestHead: PagesFunction = (context) =>
  handleSitemap('HEAD', typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined);
