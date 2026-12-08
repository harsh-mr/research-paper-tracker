const DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/daily-decks.json';

interface RawDecksPayload {
  updatedAt?: string;
  decks?: Record<string, { arxivId?: string; generatedAt?: string }>;
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function normalizeOrigin(url: URL): string {
  if (url.hostname === 'papers.quantafeed.com') {
    return 'https://papers.quantafeed.com';
  }
  return 'https://quantafeed.com';
}

export const onRequestGet: PagesFunction = async ({ request }) => {
  const reqUrl = new URL(request.url);
  const origin = normalizeOrigin(reqUrl);
  const today = new Date().toISOString().slice(0, 10);

  let updatedDate = today;
  const paperEntries: Array<{ id: string; lastmod: string }> = [];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    const upstream = await fetch(DECKS_RAW_URL, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'QuantaFeed/1.0 (+https://quantafeed.com)',
        Accept: 'application/json',
      },
    });
    if (upstream.ok) {
      const payload = (await upstream.json()) as RawDecksPayload;
      if (typeof payload.updatedAt === 'string' && payload.updatedAt.length >= 10) {
        updatedDate = payload.updatedAt.slice(0, 10);
      }
      const decks = payload.decks ?? {};
      for (const [key, deck] of Object.entries(decks)) {
        const id = (deck?.arxivId || key).trim();
        if (!id) continue;
        const lastmod =
          typeof deck?.generatedAt === 'string' && deck.generatedAt.length >= 10
            ? deck.generatedAt.slice(0, 10)
            : updatedDate;
        paperEntries.push({ id, lastmod });
      }
    }
  } catch {
    // Fall back to core root entry if GitHub raw fetch times out
  } finally {
    clearTimeout(timeout);
  }

  const urls: string[] = [
    `  <url><loc>${escapeXml(`${origin}/`)}</loc><lastmod>${escapeXml(updatedDate)}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>`,
  ];

  for (const entry of paperEntries) {
    const loc = `${origin}/?paper=${encodeURIComponent(entry.id)}`;
    urls.push(
      `  <url><loc>${escapeXml(loc)}</loc><lastmod>${escapeXml(entry.lastmod)}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`,
    );
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;

  return new Response(xml, {
    status: 200,
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=1800',
    },
  });
};
