import { loadDecksFile, loadTechDecksFile, renderRssXml } from '../shared/seo.ts';

async function handleRss(method: string): Promise<Response> {
  const [decks, techDecks] = await Promise.all([loadDecksFile(4_000), loadTechDecksFile(4_000)]);
  const xml = renderRssXml(decks, techDecks, 60);
  return new Response(method === 'HEAD' ? null : xml, {
    status: 200,
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
      'cache-control': decks || techDecks ? 'public, max-age=1800' : 'public, max-age=60',
    },
  });
}

export const onRequestGet: PagesFunction = () => handleRss('GET');
export const onRequestHead: PagesFunction = () => handleRss('HEAD');
