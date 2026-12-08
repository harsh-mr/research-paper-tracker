import {
  DEFAULT_OG_IMAGE,
  escapeHtml,
  loadDecksFile,
  renderSeoHtml,
  SEO_END,
  SEO_START,
  SITE_NAME,
  SITE_ORIGIN,
  truncate,
} from '../shared/seo.ts';
import { resolveTechPostById } from './api/post.ts';

const REDIRECT_HOSTS = new Set([
  'www.quantafeed.com',
  'papers.quantafeed.com',
  'paper.quantafeed.com',
]);

function buildCanonicalShareUrl(origin: string, postId: string): string {
  const encodedId = encodeURIComponent(postId).replace(/%3A/gi, ':');
  return `${origin}/?paper=${encodedId}`;
}

function renderTechPostSeoHead(
  html: string,
  meta: {
    id: string;
    title: string;
    description: string;
    imageUrl?: string;
  },
): string {
  const startIdx = html.indexOf(SEO_START);
  const endIdx = html.indexOf(SEO_END);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return html;

  const url = buildCanonicalShareUrl(SITE_ORIGIN, meta.id);
  const fullTitle = `${meta.title} — ${SITE_NAME}`;
  const desc = truncate(meta.description, 180);
  const image = meta.imageUrl && meta.imageUrl.startsWith('https://') ? meta.imageUrl : DEFAULT_OG_IMAGE;

  const headBlock = [
    SEO_START,
    `    <title>${escapeHtml(fullTitle)}</title>`,
    `    <meta name="description" content="${escapeHtml(desc)}" />`,
    `    <link rel="canonical" href="${escapeHtml(url)}" />`,
    `    <meta property="og:site_name" content="${escapeHtml(SITE_NAME)}" />`,
    `    <meta property="og:type" content="article" />`,
    `    <meta property="og:url" content="${escapeHtml(url)}" />`,
    `    <meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `    <meta property="og:description" content="${escapeHtml(desc)}" />`,
    `    <meta property="og:image" content="${escapeHtml(image)}" />`,
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${escapeHtml(meta.title)}" />`,
    `    <meta name="twitter:description" content="${escapeHtml(desc)}" />`,
    `    <meta name="twitter:image" content="${escapeHtml(image)}" />`,
    `    ${SEO_END}`,
  ].join('\n');

  return html.slice(0, startIdx) + headBlock + html.slice(endIdx + SEO_END.length);
}

export const onRequest: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  if (REDIRECT_HOSTS.has(url.hostname)) {
    url.protocol = 'https:';
    url.hostname = 'quantafeed.com';
    return Response.redirect(url.toString(), 301);
  }

  // Clean alias /p/<id> -> /?paper=<id> (preserving optional slide param)
  if (url.pathname.startsWith('/p/') && url.pathname.length > 3) {
    const rawId = decodeURIComponent(url.pathname.slice(3)).replace(/\/+$/, '').trim();
    if (rawId) {
      const target = new URL(buildCanonicalShareUrl(url.origin, rawId));
      const slide = url.searchParams.get('slide');
      if (slide) target.searchParams.set('slide', slide);
      return Response.redirect(target.toString(), 301);
    }
  }

  // Only the app shell is rewritten: `/` and `/?paper=<id>`.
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

  const paperId = url.searchParams.get('paper')?.trim() ?? null;
  let body: string;

  if (paperId && /^(?:hn:\d+|blog-[a-z0-9-]+-)/i.test(paperId)) {
    const [html, techItem] = await Promise.all([
      response.text(),
      resolveTechPostById(paperId, { enrich: false }).catch(() => null),
    ]);
    if (techItem) {
      const deckGist =
        techItem.deck &&
        typeof techItem.deck === 'object' &&
        'gist' in techItem.deck &&
        typeof (techItem.deck as { gist?: unknown }).gist === 'string'
          ? (techItem.deck as { gist: string }).gist
          : '';
      const description =
        deckGist ||
        techItem.summary ||
        (techItem.sourceKind === 'hackernews'
          ? `${techItem.sourceName} discussion (${techItem.points} pts · ${techItem.numComments} comments) from ${techItem.articleDomain}.`
          : `Visual technical briefing from ${techItem.sourceName} on ${SITE_NAME}.`);
      body = renderTechPostSeoHead(html, {
        id: techItem.id,
        title: techItem.title,
        description,
        imageUrl: techItem.imageUrl,
      });
    } else {
      const decks = await loadDecksFile();
      body = renderSeoHtml(html, paperId, decks);
    }
  } else {
    const [html, decks] = await Promise.all([response.text(), loadDecksFile()]);
    body = renderSeoHtml(html, paperId, decks);
  }

  // The body now depends on the query string and the current decks: no validators, always revalidate.
  const outHeaders = new Headers(response.headers);
  outHeaders.delete('content-length');
  outHeaders.delete('etag');
  outHeaders.delete('last-modified');
  outHeaders.set('cache-control', 'public, max-age=0, must-revalidate');
  return new Response(body, { status: response.status, headers: outHeaders });
};
