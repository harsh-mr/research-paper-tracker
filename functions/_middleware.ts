import {
  buildWeeklyRoundup,
  isValidWeeklyDate,
  listWeeklyEditionDates,
  renderWeeklyDocument,
  renderWeeklyMarkdown,
} from '../shared/roundup.ts';
import {
  findDeck,
  findSeoCollectionPage,
  findTechItem,
  injectSeo,
  isLegacySecurityPath,
  isTechPostId,
  loadDecksFile,
  loadTechDecksFile,
  postPath,
  renderCollectionBody,
  renderCollectionHead,
  renderCollectionMarkdown,
  renderHomeBody,
  renderLlmsTxt,
  renderNotFoundHtml,
  renderPaperBody,
  renderPaperHead,
  renderPaperMarkdown,
  renderTechBody,
  renderTechHead,
  renderTechMarkdown,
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

const DISCOVERY_LINK_HEADER =
  '</llms.txt>; rel="alternate"; type="text/plain", </llms-full.txt>; rel="alternate"; type="text/plain", </rss.xml>; rel="alternate"; type="application/rss+xml"';

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

function isPreviewHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'pages.dev' || lower.endsWith('.pages.dev');
}

function buildCanonicalShareUrl(origin: string, postId: string): string {
  return `${origin}${postPath(postId)}`;
}

/** True when an AI agent explicitly prefers `text/markdown` over `text/html`. */
function prefersMarkdown(request: Request): boolean {
  const accept = (request.headers.get('accept') ?? '').toLowerCase();
  return accept.includes('text/markdown') && !accept.includes('text/html');
}

function cloneResponseWithHeaders(response: Response, headers: Headers): Response {
  const body = NULL_BODY_STATUSES.has(response.status) ? null : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function markdownResponse(
  markdown: string,
  method: string,
  hostname: string,
  noIndexFollow = false,
): Response {
  const headers = new Headers({
    'content-type': 'text/markdown; charset=utf-8',
    'cache-control': 'public, max-age=300',
    vary: 'Accept',
    link: DISCOVERY_LINK_HEADER,
    'x-content-type-options': 'nosniff',
  });
  if (isPreviewHost(hostname)) {
    headers.set('x-robots-tag', 'noindex, nofollow');
  } else if (noIndexFollow) {
    headers.set('x-robots-tag', 'noindex, follow');
  }
  return new Response(method === 'HEAD' ? null : markdown, { status: 200, headers });
}

function withNoIndexIfPreview(response: Response, hostname: string): Response {
  if (!isPreviewHost(hostname)) return response;
  const headers = new Headers(response.headers);
  headers.set('x-robots-tag', 'noindex, nofollow');
  return cloneResponseWithHeaders(response, headers);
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

function serviceUnavailableResponse(method: string): Response {
  const headers = new Headers({
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'retry-after': '60',
    'x-content-type-options': 'nosniff',
  });
  return new Response(
    method === 'HEAD' ? null : 'Temporarily unavailable. Please retry shortly.',
    { status: 503, headers },
  );
}

async function fetchSpaShell(context: Parameters<PagesFunction>[0], url: URL): Promise<Response> {
  const shellUrl = new URL('/', url.origin);
  const headers = new Headers(context.request.headers);
  headers.delete('if-none-match');
  headers.delete('if-modified-since');
  return context.env.ASSETS
    ? (context.env.ASSETS as Fetcher).fetch(new Request(shellUrl.toString(), { headers }))
    : context.next(new Request(shellUrl.toString(), { headers }));
}

async function handleRequest(context: Parameters<PagesFunction>[0]): Promise<Response> {
  const url = new URL(context.request.url);
  const waitUntil =
    typeof context.waitUntil === 'function'
      ? (p: Promise<unknown>) => context.waitUntil(p)
      : undefined;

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
      return notFoundResponse(url.pathname, context.request.method);
    }
    if (rawId) {
      const target = new URL(buildCanonicalShareUrl(url.origin, rawId));
      const slide = url.searchParams.get('slide');
      if (slide) target.searchParams.set('slide', slide);
      return Response.redirect(target.toString(), 301);
    }
  }

  // Weekly AI Research Roundup (`/weekly` and `/weekly/<YYYY-MM-DD>`; `/weekly/rss.xml` passes through to its Function)
  const lowerPathname = url.pathname.toLowerCase();
  if (
    (lowerPathname === '/weekly' || lowerPathname.startsWith('/weekly/')) &&
    lowerPathname !== '/weekly/rss.xml'
  ) {
    let weekEnding: string | undefined;
    if (lowerPathname === '/weekly/') {
      url.pathname = '/weekly';
      return Response.redirect(url.toString(), 301);
    }
    if (lowerPathname === '/weekly' && url.pathname !== '/weekly') {
      url.pathname = '/weekly';
      return Response.redirect(url.toString(), 301);
    }
    if (lowerPathname.startsWith('/weekly/')) {
      const rawSegment = url.pathname.slice('/weekly/'.length);
      if (rawSegment.endsWith('/')) {
        const trimmed = rawSegment.replace(/\/+$/, '');
        if (!trimmed || !isValidWeeklyDate(trimmed)) {
          return notFoundResponse(url.pathname, context.request.method);
        }
        url.pathname = `/weekly/${trimmed}`;
        return Response.redirect(url.toString(), 301);
      }
      if (!isValidWeeklyDate(rawSegment)) {
        return notFoundResponse(url.pathname, context.request.method);
      }
      weekEnding = rawSegment;
    }

    if (context.request.method !== 'GET' && context.request.method !== 'HEAD') {
      return withNoIndexIfPreview(await context.next(), url.hostname);
    }

    const decksFile = await loadDecksFile(5_000, waitUntil);
    if (!decksFile) {
      return serviceUnavailableResponse(context.request.method);
    }

    const roundup = buildWeeklyRoundup(decksFile, weekEnding ? { weekEnding } : undefined);
    // Avoid Soft 404s on arbitrary calendar dates with no published briefings.
    if (weekEnding && roundup.entries.length === 0) {
      return notFoundResponse(url.pathname, context.request.method);
    }

    const editionDates = listWeeklyEditionDates(decksFile);
    const hasQueryParams = url.searchParams.size > 0;

    if (prefersMarkdown(context.request)) {
      return markdownResponse(
        renderWeeklyMarkdown(roundup),
        context.request.method,
        url.hostname,
        hasQueryParams,
      );
    }

    // Standalone HTML document (does not boot the SPA bundle) so Googlebot WRS and human
    // readers see the full weekly roundup instead of getting replaced/redirected to `/`.
    const body =
      context.request.method === 'HEAD' ? null : renderWeeklyDocument(roundup, editionDates);

    const outHeaders = new Headers({
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, must-revalidate',
      vary: 'Accept',
      link: DISCOVERY_LINK_HEADER,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'x-frame-options': 'DENY',
    });
    if (isPreviewHost(url.hostname)) {
      outHeaders.set('x-robots-tag', 'noindex, nofollow');
    } else if (hasQueryParams) {
      outHeaders.set('x-robots-tag', 'noindex, follow');
    }
    return new Response(body, { status: 200, headers: outHeaders });
  }

  // Programmatic SEO Pillar & Topic Pages (`/papers`, `/tech-news`, `/topics`, `/open-code`, `/benchmarks`, `/topics/<slug>`)
  const collectionPage = url.pathname !== '/' ? findSeoCollectionPage(url.pathname) : undefined;
  if (collectionPage) {
    // Strip trailing slash or uppercase variants with a single 301 to the exact canonical path
    if (url.pathname !== collectionPage.path) {
      url.pathname = collectionPage.path;
      return Response.redirect(url.toString(), 301);
    }

    if (context.request.method !== 'GET' && context.request.method !== 'HEAD') {
      return withNoIndexIfPreview(await context.next(), url.hostname);
    }

    const [decksFile, techFile] = await Promise.all([
      loadDecksFile(5_000, waitUntil),
      loadTechDecksFile(5_000, waitUntil),
    ]);
    const decks = sortedDecks(decksFile);
    const techItems = sortedTechItems(techFile);
    const hasQueryParams = url.searchParams.size > 0;

    if (prefersMarkdown(context.request)) {
      return markdownResponse(
        renderCollectionMarkdown(collectionPage, decks, techItems),
        context.request.method,
        url.hostname,
        hasQueryParams,
      );
    }

    const shellRes = await fetchSpaShell(context, url);
    if (!shellRes.ok || !(shellRes.headers.get('content-type') ?? '').includes('text/html')) {
      return withNoIndexIfPreview(shellRes, url.hostname);
    }

    const body =
      context.request.method === 'HEAD'
        ? null
        : injectSeo(await shellRes.text(), {
            head: renderCollectionHead(collectionPage, decks, techItems),
            body: renderCollectionBody(collectionPage, decks, techItems),
          });

    const outHeaders = new Headers(shellRes.headers);
    outHeaders.delete('content-length');
    outHeaders.delete('etag');
    outHeaders.delete('last-modified');
    outHeaders.set('content-type', 'text/html; charset=utf-8');
    outHeaders.set(
      'cache-control',
      decksFile || techFile ? 'public, max-age=0, must-revalidate' : 'no-store',
    );
    outHeaders.set('vary', 'Accept');
    outHeaders.set('link', DISCOVERY_LINK_HEADER);
    if (isPreviewHost(url.hostname)) {
      outHeaders.set('x-robots-tag', 'noindex, nofollow');
    } else if (hasQueryParams) {
      outHeaders.set('x-robots-tag', 'noindex, follow');
    }
    return new Response(body, { status: 200, headers: outHeaders });
  }

  // Non-root routes: pass through API, well-known, and static assets,
  // but convert Cloudflare Pages SPA HTML fallbacks on unknown paths into real HTTP 404s.
  if (url.pathname !== '/') {
    const response = await context.next();
    const isSpaFallback =
      response.status === 200 && (response.headers.get('content-type') ?? '').includes('text/html');
    if (url.pathname.startsWith('/api/')) {
      if (isSpaFallback) {
        return new Response(
          context.request.method === 'HEAD' ? null : JSON.stringify({ error: 'Not found' }),
          {
            status: 404,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'public, max-age=60',
              'x-robots-tag': 'noindex, nofollow',
              'x-content-type-options': 'nosniff',
            },
          },
        );
      }
      const apiHeaders = new Headers(response.headers);
      apiHeaders.set('x-robots-tag', 'noindex, nofollow');
      return cloneResponseWithHeaders(response, apiHeaders);
    }
    if (
      (context.request.method === 'GET' || context.request.method === 'HEAD') &&
      !url.pathname.startsWith('/.well-known/') &&
      response.status === 200 &&
      (response.headers.get('content-type') ?? '').includes('text/html')
    ) {
      return notFoundResponse(url.pathname, context.request.method);
    }
    return withNoIndexIfPreview(response, url.hostname);
  }

  // Only GET/HEAD `/` is rewritten with SSR / Markdown content
  if (context.request.method !== 'GET' && context.request.method !== 'HEAD') {
    return withNoIndexIfPreview(await context.next(), url.hostname);
  }

  const isHead = context.request.method === 'HEAD';
  const paperId = url.searchParams.get('paper')?.trim() ?? null;

  // Markdown for Agents (`Accept: text/markdown`) on `/` and `/?paper=<id>`
  if (prefersMarkdown(context.request)) {
    if (paperId) {
      if (isTechPostId(paperId)) {
        const techFile = await loadTechDecksFile(5_000, waitUntil);
        const curated = findTechItem(sortedTechItems(techFile), paperId);
        const resolved: CuratedTechItem | null =
          curated ??
          ((await resolveTechPostById(paperId, { enrich: false, waitUntil }).catch(
            () => null,
          )) as CuratedTechItem | null);
        if (!resolved) {
          if (!techFile) return serviceUnavailableResponse(context.request.method);
          return notFoundResponse(`${url.pathname}${url.search}`, context.request.method);
        }
        return markdownResponse(renderTechMarkdown(resolved), context.request.method, url.hostname);
      }
      const decksFile = await loadDecksFile(5_000, waitUntil);
      const deck = findDeck(sortedDecks(decksFile), paperId);
      if (deck) {
        return markdownResponse(renderPaperMarkdown(deck), context.request.method, url.hostname);
      }
      const cleanedArxiv = paperId.replace(/^arxiv:/i, '');
      if (!isValidArxivId(cleanedArxiv)) {
        return notFoundResponse(`${url.pathname}${url.search}`, context.request.method);
      }
      if (!decksFile) {
        return serviceUnavailableResponse(context.request.method);
      }
    }
    const [decksFile, techFile] = await Promise.all([
      loadDecksFile(5_000, waitUntil),
      loadTechDecksFile(5_000, waitUntil),
    ]);
    return markdownResponse(renderLlmsTxt(decksFile, techFile), context.request.method, url.hostname);
  }

  // The rewrite differs per query string, so never let a 304 skip it.
  const headers = new Headers(context.request.headers);
  headers.delete('if-none-match');
  headers.delete('if-modified-since');
  const response = await context.next(new Request(context.request, { headers }));
  if (!response.ok || !(response.headers.get('content-type') ?? '').includes('text/html')) {
    return withNoIndexIfPreview(response, url.hostname);
  }

  let body: string | null = null;
  let extraRobotsHeader: string | null = null;
  let upstreamUnavailable = false;

  if (paperId) {
    if (isTechPostId(paperId)) {
      const [html, techFile] = await Promise.all([
        isHead ? Promise.resolve('') : response.text(),
        loadTechDecksFile(5_000, waitUntil),
      ]);
      const curated = findTechItem(sortedTechItems(techFile), paperId);
      const resolved: CuratedTechItem | null =
        curated ??
        ((await resolveTechPostById(paperId, { enrich: false, waitUntil }).catch(
          () => null,
        )) as CuratedTechItem | null);
      if (!resolved) {
        if (!techFile) {
          return serviceUnavailableResponse(context.request.method);
        }
        return notFoundResponse(`${url.pathname}${url.search}`, context.request.method);
      }
      if (!isHead) {
        body = injectSeo(html, {
          head: renderTechHead(resolved),
          body: renderTechBody(resolved),
        });
      }
    } else {
      const [html, decksFile] = await Promise.all([
        isHead ? Promise.resolve('') : response.text(),
        loadDecksFile(5_000, waitUntil),
      ]);
      const deck = findDeck(sortedDecks(decksFile), paperId);
      if (deck) {
        if (!isHead) {
          body = injectSeo(html, {
            head: renderPaperHead(deck),
            body: renderPaperBody(deck),
          });
        }
      } else {
        const cleanedArxiv = paperId.replace(/^arxiv:/i, '');
        if (!isValidArxivId(cleanedArxiv)) {
          return notFoundResponse(`${url.pathname}${url.search}`, context.request.method);
        }
        if (!decksFile) {
          // Upstream dataset temporarily unavailable: keep SPA shell without falsely setting noindex.
          upstreamUnavailable = true;
          if (!isHead) body = html;
        } else {
          // Valid uncurated arXiv paper ID: keep the SPA shell so live arXiv fetch works,
          // but mark noindex so search engines don't index thin query variants as duplicate homepages.
          if (!isHead) body = html;
          extraRobotsHeader = 'noindex, follow';
        }
      }
    }
  } else if (!isHead) {
    const [html, decksFile, techFile] = await Promise.all([
      response.text(),
      loadDecksFile(5_000, waitUntil),
      loadTechDecksFile(5_000, waitUntil),
    ]);
    const decks = sortedDecks(decksFile);
    const techItems = sortedTechItems(techFile);
    if (!decksFile && !techFile) upstreamUnavailable = true;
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
  outHeaders.set(
    'cache-control',
    upstreamUnavailable ? 'no-store' : 'public, max-age=0, must-revalidate',
  );
  outHeaders.set('vary', 'Accept');
  outHeaders.set('link', DISCOVERY_LINK_HEADER);
  if (isPreviewHost(url.hostname)) {
    outHeaders.set('x-robots-tag', 'noindex, nofollow');
  } else if (extraRobotsHeader) {
    outHeaders.set('x-robots-tag', extraRobotsHeader);
  }
  return new Response(isHead ? null : body, { status: response.status, headers: outHeaders });
}

export const onRequest: PagesFunction = async (context) => {
  try {
    return await handleRequest(context);
  } catch {
    try {
      return await context.next();
    } catch {
      return serviceUnavailableResponse(context.request.method);
    }
  }
};
