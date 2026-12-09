function buildSitemapIndex(method: string): Response {
  const today = new Date().toISOString().slice(0, 10);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap>
    <loc>https://quantafeed.com/sitemap.xml</loc>
    <lastmod>${today}</lastmod>
  </sitemap>
</sitemapindex>
`;

  return new Response(method === 'HEAD' ? null : xml, {
    status: 200,
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
}

export const onRequestGet: PagesFunction = () => buildSitemapIndex('GET');
export const onRequestHead: PagesFunction = () => buildSitemapIndex('HEAD');
