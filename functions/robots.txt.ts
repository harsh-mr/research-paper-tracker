export const onRequestGet: PagesFunction = async () => {
  const lines = [
    '# Quanta Feed — Frontier AI Research Feed, Radar & Library',
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    '',
    'Sitemap: https://quantafeed.com/sitemap.xml',
    'Sitemap: https://quantafeed.com/sitemap-index.xml',
  ];

  return new Response(`${lines.join('\n')}\n`, {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
};
