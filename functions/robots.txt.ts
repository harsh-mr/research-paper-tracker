const AI_AND_SEARCH_BOTS = [
  'Googlebot',
  'Google-Extended',
  'Bingbot',
  'DuckDuckBot',
  'OAI-SearchBot',
  'GPTBot',
  'ChatGPT-User',
  'PerplexityBot',
  'Perplexity-User',
  'ClaudeBot',
  'Claude-Web',
  'Claude-SearchBot',
  'anthropic-ai',
  'Applebot',
  'Applebot-Extended',
  'meta-externalagent',
];

function buildRobotsTxt(method: string): Response {
  const lines = [
    '# Quanta Feed — AI Research Papers & Tech News in Short',
    '# LLM index: https://quantafeed.com/llms.txt',
    '# Full LLM corpus: https://quantafeed.com/llms-full.txt',
    '# RSS feed: https://quantafeed.com/rss.xml',
    '',
    ...AI_AND_SEARCH_BOTS.flatMap((bot) => [
      `User-agent: ${bot}`,
      'Allow: /',
      'Disallow: /api/arxiv',
      'Disallow: /api/fetch-meta',
      '',
    ]),
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/arxiv',
    'Disallow: /api/fetch-meta',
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
