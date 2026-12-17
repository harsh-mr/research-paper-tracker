import { loadDecksFile, loadTechDecksFile, renderRssXml } from '../shared/seo.ts';

async function handleRss(
  method: string,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  const [decks, techDecks] = await Promise.all([
    loadDecksFile(5_000, waitUntil),
    loadTechDecksFile(5_000, waitUntil),
  ]);
  const xml = renderRssXml(decks, techDecks, 60);
  return new Response(method === 'HEAD' ? null : xml, {
    status: 200,
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
      'cache-control': decks || techDecks ? 'public, max-age=1800' : 'no-store',
    },
  });
}

export const onRequestGet: PagesFunction = (context) =>
  handleRss('GET', typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined);
export const onRequestHead: PagesFunction = (context) =>
  handleRss('HEAD', typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined);
