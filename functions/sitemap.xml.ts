import {
  loadDecksFile,
  loadTechDecksFile,
  paperUrl,
  postUrl,
  SEO_COLLECTION_PAGES,
  SITE_ORIGIN,
  sortedDecks,
  sortedTechItems,
} from '../shared/seo.ts';

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function isoDate(value: string | undefined, fallback: string): string {
  return typeof value === 'string' && value.length >= 10 ? value.slice(0, 10) : fallback;
}

async function handleSitemap(method: string): Promise<Response> {
  const today = new Date().toISOString().slice(0, 10);
  const [decksFile, techFile] = await Promise.all([
    loadDecksFile(5_000),
    loadTechDecksFile(5_000),
  ]);

  const decks = sortedDecks(decksFile);
  const techItems = sortedTechItems(techFile);

  const deckUpdated = isoDate(decksFile?.updatedAt, '');
  const techUpdated = isoDate(techFile?.updatedAt, '');
  const updatedDate = [deckUpdated, techUpdated].filter(Boolean).sort().pop() || today;

  const urls: string[] = [
    `  <url><loc>${escapeXml(`${SITE_ORIGIN}/`)}</loc><lastmod>${escapeXml(updatedDate)}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>`,
  ];

  // High-priority programmatic SEO pillar & topic landing pages
  for (const page of SEO_COLLECTION_PAGES) {
    urls.push(
      `  <url><loc>${escapeXml(`${SITE_ORIGIN}${page.path}`)}</loc><lastmod>${escapeXml(updatedDate)}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>`,
    );
  }

  for (const deck of decks) {
    const loc = paperUrl(deck.arxivId);
    const lastmod = isoDate(deck.generatedAt, deckUpdated || updatedDate);
    urls.push(
      `  <url><loc>${escapeXml(loc)}</loc><lastmod>${escapeXml(lastmod)}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`,
    );
  }

  for (const item of techItems) {
    const loc = postUrl(item.id);
    const lastmod = isoDate(item.deck?.generatedAt || item.publishedDate, techUpdated || updatedDate);
    urls.push(
      `  <url><loc>${escapeXml(loc)}</loc><lastmod>${escapeXml(lastmod)}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`,
    );
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;

  return new Response(method === 'HEAD' ? null : xml, {
    status: 200,
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=1800',
    },
  });
}

export const onRequestGet: PagesFunction = () => handleSitemap('GET');
export const onRequestHead: PagesFunction = () => handleSitemap('HEAD');
