import { renderWeeklyRssXml } from '../../shared/roundup.ts';
import { loadDecksFile } from '../../shared/seo.ts';

async function handleWeeklyRss(
  method: string,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  const decks = await loadDecksFile(5_000, waitUntil);
  const xml = renderWeeklyRssXml(decks);
  return new Response(method === 'HEAD' ? null : xml, {
    status: 200,
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
      'cache-control': decks ? 'public, max-age=1800' : 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

export const onRequestGet: PagesFunction = (context) =>
  handleWeeklyRss(
    'GET',
    typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined,
  );
export const onRequestHead: PagesFunction = (context) =>
  handleWeeklyRss(
    'HEAD',
    typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined,
  );
