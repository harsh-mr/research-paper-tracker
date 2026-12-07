const HF_DAILY_PAPERS_ENDPOINT = 'https://huggingface.co/api/daily_papers';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const onRequestGet: PagesFunction = async ({ request }) => {
  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(HF_DAILY_PAPERS_ENDPOINT);

  const rawLimit = incomingUrl.searchParams.get('limit');
  const parsedLimit = rawLimit ? Number.parseInt(rawLimit, 10) : 40;
  const clampedLimit = Number.isFinite(parsedLimit)
    ? Math.min(Math.max(parsedLimit, 1), 60)
    : 40;
  targetUrl.searchParams.set('limit', String(clampedLimit));

  const rawDate = incomingUrl.searchParams.get('date')?.trim();
  if (rawDate && DATE_RE.test(rawDate)) {
    targetUrl.searchParams.set('date', rawDate);
  }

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

    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=300',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load trending papers';
    return new Response(JSON.stringify({ error: message }), {
      status: 502,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  } finally {
    clearTimeout(timeout);
  }
};
