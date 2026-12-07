const HF_DAILY_PAPERS_ENDPOINT = 'https://huggingface.co/api/daily_papers';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function buildCacheUrl(origin: string, kind: 'fresh' | 'stale', limit: number, date?: string): string {
  const path = kind === 'fresh' ? '/__cache/trending' : '/__cache/trending-stale';
  const url = new URL(path, origin);
  url.searchParams.set('limit', String(limit));
  if (date) url.searchParams.set('date', date);
  return url.toString();
}

export const onRequestGet: PagesFunction = async ({ request, waitUntil }) => {
  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(HF_DAILY_PAPERS_ENDPOINT);

  const rawLimit = incomingUrl.searchParams.get('limit');
  const parsedLimit = rawLimit ? Number.parseInt(rawLimit, 10) : 40;
  const clampedLimit = Number.isFinite(parsedLimit)
    ? Math.min(Math.max(parsedLimit, 1), 60)
    : 40;
  targetUrl.searchParams.set('limit', String(clampedLimit));

  const rawDate = incomingUrl.searchParams.get('date')?.trim();
  const validDate = rawDate && DATE_RE.test(rawDate) ? rawDate : undefined;
  if (validDate) {
    targetUrl.searchParams.set('date', validDate);
  }

  const cache =
    typeof caches !== 'undefined'
      ? (caches as unknown as { default?: Cache }).default
      : undefined;
  const freshKey = buildCacheUrl(incomingUrl.origin, 'fresh', clampedLimit, validDate);
  const staleKey = buildCacheUrl(incomingUrl.origin, 'stale', clampedLimit, validDate);

  if (cache) {
    const cachedFresh = await cache.match(freshKey);
    if (cachedFresh) {
      const hitBody = await cachedFresh.text();
      return new Response(hitBody, {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=300, stale-while-revalidate=3600',
          'x-cache': 'HIT',
        },
      });
    }
  }

  const returnStaleIfPresent = async (): Promise<Response | null> => {
    if (!cache) return null;
    const cachedStale = await cache.match(staleKey);
    if (!cachedStale) return null;
    const staleBody = await cachedStale.text();
    return new Response(staleBody, {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=60',
        'x-cache': 'STALE',
      },
    });
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': 'OffprintPaperTracker/1.0 (+https://papers.quantafeed.com)',
        Accept: 'application/json',
      },
    });

    const body = await upstream.text();
    if (!upstream.ok) {
      const staleRes = await returnStaleIfPresent();
      if (staleRes) return staleRes;

      return new Response(
        JSON.stringify({
          error: `Trending feed API returned HTTP ${upstream.status}`,
          detail: body.slice(0, 300),
        }),
        {
          status: upstream.status >= 500 ? 502 : upstream.status,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        },
      );
    }

    try {
      JSON.parse(body);
    } catch {
      const staleRes = await returnStaleIfPresent();
      if (staleRes) return staleRes;
      return new Response(JSON.stringify({ error: 'Upstream returned invalid JSON' }), {
        status: 502,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    if (cache) {
      waitUntil(
        cache.put(
          freshKey,
          new Response(body, {
            status: 200,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'public, max-age=600',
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
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'public, max-age=86400',
            },
          }),
        ),
      );
    }

    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=300, stale-while-revalidate=3600',
        'x-cache': 'MISS',
      },
    });
  } catch (err) {
    const staleRes = await returnStaleIfPresent();
    if (staleRes) return staleRes;

    const message = err instanceof Error ? err.message : 'Failed to load trending papers';
    return new Response(JSON.stringify({ error: message }), {
      status: 502,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  } finally {
    clearTimeout(timeout);
  }
};
