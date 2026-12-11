import { renderWeeklyRssXml } from '../../shared/roundup.ts';
import { loadDecksFile } from '../../shared/seo.ts';

async function handleWeeklyRss(method: string): Promise<Response> {
  const decks = await loadDecksFile(4_000);
  const xml = renderWeeklyRssXml(decks);
  return new Response(method === 'HEAD' ? null : xml, {
    status: 200,
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
      'cache-control': decks ? 'public, max-age=1800' : 'public, max-age=60',
      'x-content-type-options': 'nosniff',
    },
  });
}

export const onRequestGet: PagesFunction = () => handleWeeklyRss('GET');
export const onRequestHead: PagesFunction = () => handleWeeklyRss('HEAD');
