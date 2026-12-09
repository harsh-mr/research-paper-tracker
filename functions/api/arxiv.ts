import {
  convertArxivRssToAtom,
  isValidArxivAtomFeed,
  parseArxivSearchQuery,
} from '../../shared/arxivFallback.ts';

const ARXIV_API_ENDPOINT = 'https://export.arxiv.org/api/query';
const ARXIV_RSS_BASE = 'https://rss.arxiv.org/rss/';
const USER_AGENT = 'QuantaFeed/1.0 (+https://quantafeed.com)';

const ORDERED_ALLOWED_PARAMS = [
  'search_query',
  'id_list',
  'start',
  'max_results',
  'sortBy',
  'sortOrder',
] as const;

const ALLOWED_PARAMS = new Set<string>(ORDERED_ALLOWED_PARAMS);
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildCacheKey(origin: string, path: string, params: URLSearchParams): string {
  const url = new URL(path, origin);
  for (const key of ORDERED_ALLOWED_PARAMS) {
    const val = params.get(key);
    if (val !== null) url.searchParams.set(key, val);
  }
  return url.toString();
}

async function fetchWithTimeout(url: string, accept: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: accept,
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchArxivRssFallback(
  origin: string,
  searchQuery: string,
  start: number,
  maxResults: number,
  cache: Cache | undefined,
  waitUntil: (promise: Promise<unknown>) => void,
): Promise<string | null> {
  const parsed = parseArxivSearchQuery(searchQuery);
  if (parsed.categories.length === 0) return null;

  const uniqueCats = Array.from(new Set(parsed.categories)).slice(0, 8);
  const rssSlug = uniqueCats.join('+');
  const rssUrl = `${ARXIV_RSS_BASE}${encodeURI(rssSlug)}`;
  const rssCacheKey = `${origin}/__cache/arxiv-rss?cats=${encodeURIComponent(rssSlug)}`;

  let rssXml = '';
  if (cache) {
    const cachedRss = await cache.match(rssCacheKey);
    if (cachedRss) {
      rssXml = await cachedRss.text();
    }
  }

  if (!rssXml) {
    try {
      const rssRes = await fetchWithTimeout(
        rssUrl,
        'application/rss+xml, application/xml, text/xml',
        8_000,
      );
      if (!rssRes.ok) return null;
      const text = await rssRes.text();
      if (!/<rss\b/i.test(text) && !/<channel\b/i.test(text)) return null;
      rssXml = text;

      if (cache) {
        waitUntil(
          cache.put(
            rssCacheKey,
            new Response(rssXml, {
              status: 200,
              headers: {
                'content-type': 'application/rss+xml; charset=utf-8',
                'cache-control': 'public, max-age=1800',
              },
            }),
          ),
        );
      }
    } catch {
      return null;
    }
  }

  const atomXml = convertArxivRssToAtom(rssXml, searchQuery, {
    start,
    maxResults,
    fallbackCategories: uniqueCats,
  });
  return isValidArxivAtomFeed(atomXml) ? atomXml : null;
}

export const onRequestGet: PagesFunction = async ({ request, waitUntil }) => {
  const incomingUrl = new URL(request.url);
  const canonicalParams = new URLSearchParams();

  let hasQueryParam = false;
  let maxResults = 20;
  let start = 0;

  for (const [key, value] of incomingUrl.searchParams.entries()) {
    if (!ALLOWED_PARAMS.has(key) || !value.trim()) continue;
    if (key === 'max_results') {
      const parsed = Number.parseInt(value, 10);
      maxResults = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 50) : 20;
      canonicalParams.set(key, String(maxResults));
    } else if (key === 'start') {
      const parsed = Number.parseInt(value, 10);
      start = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      canonicalParams.set(key, String(start));
    } else {
      canonicalParams.set(key, value.trim());
      if (key === 'search_query' || key === 'id_list') {
        hasQueryParam = true;
      }
    }
  }

  if (!hasQueryParam) {
    return new Response(
      JSON.stringify({ error: 'Missing required search_query or id_list parameter.' }),
      {
        status: 400,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      },
    );
  }

  const targetUrl = new URL(ARXIV_API_ENDPOINT);
  for (const key of ORDERED_ALLOWED_PARAMS) {
    const val = canonicalParams.get(key);
    if (val !== null) targetUrl.searchParams.set(key, val);
  }

  const isIdLookup = Boolean(canonicalParams.get('id_list')) && !canonicalParams.get('search_query');
  const freshTtl = isIdLookup ? 3600 : 900;

  const cache =
    typeof caches !== 'undefined'
      ? (caches as unknown as { default?: Cache }).default
      : undefined;
  const freshKey = buildCacheKey(incomingUrl.origin, '/__cache/arxiv', canonicalParams);
  const staleKey = buildCacheKey(incomingUrl.origin, '/__cache/arxiv-stale', canonicalParams);

  if (cache) {
    const cachedFresh = await cache.match(freshKey);
    if (cachedFresh) {
      const hitBody = await cachedFresh.text();
      if (isValidArxivAtomFeed(hitBody)) {
        return new Response(hitBody, {
          status: 200,
          headers: {
            'content-type': 'application/atom+xml; charset=utf-8',
            'cache-control': `public, max-age=${Math.min(freshTtl, 600)}, stale-while-revalidate=3600`,
            'x-cache': 'HIT',
          },
        });
      }
    }
  }

  const returnStaleOrRssFallback = async (): Promise<Response | null> => {
    if (cache) {
      const cachedStale = await cache.match(staleKey);
      if (cachedStale) {
        const staleBody = await cachedStale.text();
        if (isValidArxivAtomFeed(staleBody)) {
          return new Response(staleBody, {
            status: 200,
            headers: {
              'content-type': 'application/atom+xml; charset=utf-8',
              'cache-control': 'public, max-age=120',
              'x-cache': 'STALE',
            },
          });
        }
      }
    }

    const searchQuery = canonicalParams.get('search_query');
    if (searchQuery && !canonicalParams.get('id_list')) {
      const rssAtom = await fetchArxivRssFallback(
        incomingUrl.origin,
        searchQuery,
        start,
        maxResults,
        cache,
        waitUntil,
      );
      if (rssAtom) {
        if (cache) {
          waitUntil(
            cache.put(
              freshKey,
              new Response(rssAtom, {
                status: 200,
                headers: {
                  'content-type': 'application/atom+xml; charset=utf-8',
                  'cache-control': 'public, max-age=300',
                },
              }),
            ),
          );
        }
        return new Response(rssAtom, {
          status: 200,
          headers: {
            'content-type': 'application/atom+xml; charset=utf-8',
            'cache-control': 'public, max-age=300',
            'x-cache': 'RSS-FALLBACK',
          },
        });
      }
    }

    return null;
  };

  let lastStatus = 502;
  let lastError = 'Failed to reach arXiv API';
  let lastDetail = '';

  const MAX_ATTEMPTS = 2;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const upstream = await fetchWithTimeout(
        targetUrl.toString(),
        'application/atom+xml, application/xml, text/xml',
        attempt === 0 ? 11_000 : 9_000,
      );
      const body = await upstream.text();

      if (upstream.ok && isValidArxivAtomFeed(body)) {
        if (cache) {
          waitUntil(
            cache.put(
              freshKey,
              new Response(body, {
                status: 200,
                headers: {
                  'content-type': 'application/atom+xml; charset=utf-8',
                  'cache-control': `public, max-age=${freshTtl}`,
                },
              }),
            ),
          );
          waitUntil(
            cache.put(
              staleKey,
              new Response(body, {
                status: 200,
                headers: {
                  'content-type': 'application/atom+xml; charset=utf-8',
                  'cache-control': 'public, max-age=172800',
                },
              }),
            ),
          );
        }

        return new Response(body, {
          status: 200,
          headers: {
            'content-type': 'application/atom+xml; charset=utf-8',
            'cache-control': `public, max-age=${Math.min(freshTtl, 600)}, stale-while-revalidate=3600`,
            'x-cache': 'MISS',
          },
        });
      }

      if (!upstream.ok) {
        lastStatus = upstream.status >= 500 ? 502 : upstream.status;
        lastError = `arXiv API returned HTTP ${upstream.status}`;
        lastDetail = body.slice(0, 300);

        if (attempt < MAX_ATTEMPTS - 1 && RETRYABLE_STATUSES.has(upstream.status)) {
          const retryAfterRaw = upstream.headers.get('retry-after');
          const retryAfterSec = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : Number.NaN;
          const delayMs =
            Number.isFinite(retryAfterSec) && retryAfterSec > 0
              ? Math.min(retryAfterSec * 1000, 2_500)
              : 1_200;
          await sleep(delayMs);
          continue;
        }
        break;
      }

      // HTTP 200 but malformed/error XML (e.g. arXiv HTML error page or rate-limit <title>Error</title>)
      lastStatus = 502;
      lastError = 'arXiv API returned an invalid or error Atom feed';
      lastDetail = body.slice(0, 300);
      if (attempt < MAX_ATTEMPTS - 1) {
        await sleep(1_200);
        continue;
      }
      break;
    } catch (err) {
      lastStatus = 502;
      lastError = err instanceof Error ? err.message : 'Failed to reach arXiv API';
      if (attempt < MAX_ATTEMPTS - 1) {
        await sleep(1_000);
        continue;
      }
    }
  }

  const fallbackRes = await returnStaleOrRssFallback();
  if (fallbackRes) return fallbackRes;

  return new Response(
    JSON.stringify({
      error: lastError,
      ...(lastDetail ? { detail: lastDetail } : {}),
    }),
    {
      status: lastStatus,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    },
  );
};
