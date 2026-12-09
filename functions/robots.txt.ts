function buildRobotsTxt(method: string): Response {
  const lines = [
    '# Quanta Feed — Frontier AI Research Feed, Radar & Library',
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    '',
    'Sitemap: https://quantafeed.com/sitemap.xml',
  ];

  return new Response(method === 'HEAD' ? null : `${lines.join('\n')}\n`, {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
}

export const onRequestGet: PagesFunction = () => buildRobotsTxt('GET');
export const onRequestHead: PagesFunction = () => buildRobotsTxt('HEAD');
