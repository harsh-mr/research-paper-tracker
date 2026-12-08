import { loadDecksFile, renderSeoHtml } from '../shared/seo.ts';

const REDIRECT_HOSTS = new Set([
  'www.quantafeed.com',
  'papers.quantafeed.com',
  'paper.quantafeed.com',
]);

export const onRequest: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  if (REDIRECT_HOSTS.has(url.hostname)) {
    url.protocol = 'https:';
    url.hostname = 'quantafeed.com';
    return Response.redirect(url.toString(), 301);
  }

  // Only the app shell is rewritten: `/` and `/?paper=<arxivId>`.
  if (context.request.method !== 'GET' || url.pathname !== '/') {
    return context.next();
  }

  // The rewrite differs per query string, so never let a 304 skip it.
  const headers = new Headers(context.request.headers);
  headers.delete('if-none-match');
  headers.delete('if-modified-since');
  const response = await context.next(new Request(context.request, { headers }));
  if (!response.ok || !(response.headers.get('content-type') ?? '').includes('text/html')) {
    return response;
  }

  const [html, decks] = await Promise.all([response.text(), loadDecksFile()]);
  const body = renderSeoHtml(html, url.searchParams.get('paper'), decks);

  // The body now depends on the query string and the current decks: no validators, always revalidate.
  const outHeaders = new Headers(response.headers);
  outHeaders.delete('content-length');
  outHeaders.delete('etag');
  outHeaders.delete('last-modified');
  outHeaders.set('cache-control', 'public, max-age=0, must-revalidate');
  return new Response(body, { status: response.status, headers: outHeaders });
};
