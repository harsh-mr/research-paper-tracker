import {
  findDeck,
  findTechItem,
  injectSeo,
  isLegacySecurityPath,
  isTechPostId,
  loadDecksFile,
  loadTechDecksFile,
  postPath,
  renderHomeBody,
  renderNotFoundHtml,
  renderPaperBody,
  renderPaperHead,
  renderTechBody,
  renderTechHead,
  sortedDecks,
  sortedTechItems,
  type CuratedTechItem,
} from '../shared/seo.ts';
import { isValidArxivId } from '../shared/arxivFigures.ts';
import { resolveTechPostById } from './api/post.ts';

const REDIRECT_HOSTS = new Set([
  'www.quantafeed.com',
  'papers.quantafeed.com',
  'paper.quantafeed.com',
]);

const LEGACY_SECURITY_HOSTS = new Set(['quantafeed.com', 'www.quantafeed.com']);

function isPreviewHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'pages.dev' || lower.endsWith('.pages.dev');
}

function buildCanonicalShareUrl(origin: string, postId: string): string {
  return `${origin}${postPath(postId)}`;
}

function withNoIndexIfPreview(response: Response, hostname: string): Response {
  if (!isPreviewHost(hostname)) return response;
  const headers = new Headers(response.headers);
  headers.set('x-robots-tag', 'noindex, nofollow');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function notFoundResponse(pathname: string, method: string): Response {
  const headers = new Headers({
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'public, max-age=60',
    'x-robots-tag': 'noindex, nofollow',
    'x-content-type-options': 'nosniff',
  });
  return new Response(method === 'HEAD' ? null : renderNotFoundHtml(pathname), {
    status: 404,
    headers,
  });
}

export const onRequest: PagesFunction = async (context) => {
  const url = new URL(context.request.url);

  // Single-hop 301 for legacy PQC security scanner URLs moved from (www.)quantafeed.com -> security.quantafeed.com.
  if (LEGACY_SECURITY_HOSTS.has(url.hostname) && isLegacySecurityPath(url.pathname)) {
    url.protocol = 'https:';
    url.hostname = 'security.quantafeed.com';
    return Response.redirect(url.toString(), 301);
  }

  if (REDIRECT_HOSTS.has(url.hostname)) {
    url.protocol = 'https:';
    url.hostname = 'quantafeed.com';
    return Response.redirect(url.toString(), 301);
  }

  // Canonicalize /index.html -> /
  if (url.pathname === '/index.html') {
    url.pathname = '/';
    return Response.redirect(url.toString(), 301);
  }

  // Clean alias /p/<id> -> /?paper=<id> (preserving optional slide param)
  if (url.pathname.startsWith('/p/') && url.pathname.length > 3) {
    let rawId: string;
    try {
      rawId = decodeURIComponent(url.pathname.slice(3)).replace(/\/+$/, '').trim();
    } catch {
      // Malformed percent-encoding (e.g. /p/%): a bad link, not a server error.
      return notFoundResponse(url.pathname, context.request.method);
    }
    if (rawId) {
      const target = new URL(buildCanonicalShareUrl(url.origin, rawId));
      const slide = url.searchParams.get('slide');
      if (slide) target.searchParams.set('slide', slide);
      return Response.redirect(target.toString(), 301);
    }
  }

  // Non-root routes: pass through API, well-known, and static assets,
  // but convert Cloudflare Pages SPA HTML fallbacks on unknown paths into real HTTP 404s.
  if (url.pathname !== '/') {
    const response = await context.next();
    const isSpaFallback =
      response.status === 200 && (response.headers.get('content-type') ?? '').includes('text/html');
    // Unknown /api/* routes fall through to the SPA shell: answer with a JSON 404 instead.
    if (url.pathname.startsWith('/api/') && isSpaFallback) {
      return new Response(
        context.request.method === 'HEAD' ? null : JSON.stringify({ error: 'Not found' }),
        {
          status: 404,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'public, max-age=60',
            'x-content-type-options': 'nosniff',
          },
        },
      );
    }
    if (
      (context.request.method === 'GET' || context.request.method === 'HEAD') &&
      !url.pathname.startsWith('/api/') &&
      !url.pathname.startsWith('/.well-known/') &&
      response.status === 200 &&
      (response.headers.get('content-type') ?? '').includes('text/html')
    ) {
      return notFoundResponse(url.pathname, context.request.method);
    }
    return withNoIndexIfPreview(response, url.hostname);
  }

  // Only GET `/` is rewritten with SSR content; pass through HEAD/other methods with preview noindex if needed.
  if (context.request.method !== 'GET') {
    return withNoIndexIfPreview(await context.next(), url.hostname);
  }

  // The rewrite differs per query string, so never let a 304 skip it.
  const headers = new Headers(context.request.headers);
  headers.delete('if-none-match');
  headers.delete('if-modified-since');
  const response = await context.next(new Request(context.request, { headers }));
  if (!response.ok || !(response.headers.get('content-type') ?? '').includes('text/html')) {
    return withNoIndexIfPreview(response, url.hostname);
  }

  const paperId = url.searchParams.get('paper')?.trim() ?? null;
  let body: string;
  let extraRobotsHeader: string | null = null;

  if (paperId) {
    if (isTechPostId(paperId)) {
      const [html, techFile] = await Promise.all([response.text(), loadTechDecksFile()]);
      const curated = findTechItem(sortedTechItems(techFile), paperId);
      const resolved: CuratedTechItem | null =
        curated ??
        ((await resolveTechPostById(paperId, { enrich: false }).catch(() => null)) as CuratedTechItem | null);
      if (!resolved) {
        return notFoundResponse(`${url.pathname}${url.search}`, context.request.method);
      }
      body = injectSeo(html, {
        head: renderTechHead(resolved),
        body: renderTechBody(resolved),
      });
    } else {
      const [html, decksFile] = await Promise.all([response.text(), loadDecksFile()]);
      const deck = findDeck(sortedDecks(decksFile), paperId);
      if (deck) {
        body = injectSeo(html, {
          head: renderPaperHead(deck),
          body: renderPaperBody(deck),
        });
      } else {
        const cleanedArxiv = paperId.replace(/^arxiv:/i, '');
        if (!isValidArxivId(cleanedArxiv)) {
          return notFoundResponse(`${url.pathname}${url.search}`, context.request.method);
        }
        // Valid uncurated arXiv paper ID: keep the SPA shell so live arXiv fetch works,
        // but mark noindex so search engines don't index thin query variants as duplicate homepages.
        body = html;
        extraRobotsHeader = 'noindex, follow';
      }
    }
  } else {
    const [html, decksFile, techFile] = await Promise.all([
      response.text(),
      loadDecksFile(),
      loadTechDecksFile(),
    ]);
    const decks = sortedDecks(decksFile);
    const techItems = sortedTechItems(techFile);
    body =
      decks.length || techItems.length
        ? injectSeo(html, { body: renderHomeBody(decks, techItems) })
        : html;
  }

  // The body now depends on the query string and the current decks: no validators, always revalidate.
  const outHeaders = new Headers(response.headers);
  outHeaders.delete('content-length');
  outHeaders.delete('etag');
  outHeaders.delete('last-modified');
  outHeaders.set('cache-control', 'public, max-age=0, must-revalidate');
  if (isPreviewHost(url.hostname)) {
    outHeaders.set('x-robots-tag', 'noindex, nofollow');
  } else if (extraRobotsHeader) {
    outHeaders.set('x-robots-tag', extraRobotsHeader);
  }
  return new Response(body, { status: response.status, headers: outHeaders });
};
