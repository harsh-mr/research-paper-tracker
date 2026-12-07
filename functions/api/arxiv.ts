const ARXIV_API_ENDPOINT = 'https://export.arxiv.org/api/query';
const ALLOWED_PARAMS = new Set([
  'search_query',
  'id_list',
  'start',
  'max_results',
  'sortBy',
  'sortOrder',
]);

export const onRequestGet: PagesFunction = async ({ request }) => {
  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(ARXIV_API_ENDPOINT);

  let hasQueryParam = false;
  for (const [key, value] of incomingUrl.searchParams.entries()) {
    if (!ALLOWED_PARAMS.has(key) || !value.trim()) continue;
    if (key === 'max_results') {
      const parsed = Number.parseInt(value, 10);
      const clamped = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 50) : 20;
      targetUrl.searchParams.set(key, String(clamped));
    } else if (key === 'start') {
      const parsed = Number.parseInt(value, 10);
      const clamped = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      targetUrl.searchParams.set(key, String(clamped));
    } else {
      targetUrl.searchParams.set(key, value.trim());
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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': 'OffprintPaperTracker/1.0 (https://github.com/harsh-mr/research-paper-tracker)',
        Accept: 'application/atom+xml, application/xml, text/xml',
      },
    });

    const body = await upstream.text();
    if (!upstream.ok) {
      return new Response(
        JSON.stringify({
          error: `arXiv API returned HTTP ${upstream.status}`,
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
        'content-type': 'application/atom+xml; charset=utf-8',
        'cache-control': 'public, max-age=300',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to reach arXiv API';
    return new Response(JSON.stringify({ error: message }), {
      status: 502,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  } finally {
    clearTimeout(timeout);
  }
};
