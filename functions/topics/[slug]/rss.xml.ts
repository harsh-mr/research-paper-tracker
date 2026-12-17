import { renderTopicRssXml } from '../../../shared/roundup.ts';
import {
  findSeoCollectionPage,
  loadDecksFile,
  loadTechDecksFile,
  renderNotFoundHtml,
} from '../../../shared/seo.ts';

async function handleTopicRss(
  context: Parameters<PagesFunction>[0],
  method: string,
): Promise<Response> {
  const rawParam = context.params?.slug;
  const rawSlug = Array.isArray(rawParam) ? rawParam[0] : rawParam;
  const slug = (rawSlug ?? '').trim().toLowerCase();
  const page = slug ? findSeoCollectionPage(`/topics/${slug}`) : undefined;

  if (!page || page.kind !== 'topic') {
    const requestedPath = slug ? `/topics/${slug}/rss.xml` : '/topics/rss.xml';
    return new Response(method === 'HEAD' ? null : renderNotFoundHtml(requestedPath), {
      status: 404,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=60',
        'x-robots-tag': 'noindex, nofollow',
        'x-content-type-options': 'nosniff',
      },
    });
  }

  const waitUntil =
    typeof context.waitUntil === 'function'
      ? (p: Promise<unknown>) => context.waitUntil(p)
      : undefined;
  const [decks, techDecks] = await Promise.all([
    loadDecksFile(5_000, waitUntil),
    loadTechDecksFile(5_000, waitUntil),
  ]);
  const xml = renderTopicRssXml(page, decks, techDecks, 40);
  return new Response(method === 'HEAD' ? null : xml, {
    status: 200,
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
      'cache-control': decks || techDecks ? 'public, max-age=1800' : 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

export const onRequestGet: PagesFunction = (context) => handleTopicRss(context, 'GET');
export const onRequestHead: PagesFunction = (context) => handleTopicRss(context, 'HEAD');
