import { extractArxivFiguresFromHtml, isValidArxivId } from '../../shared/arxivFigures.ts';

const MAX_HTML_BYTES = 384 * 1024;

export const onRequestGet: PagesFunction = async ({ request }) => {
  const incomingUrl = new URL(request.url);
  const rawId = (incomingUrl.searchParams.get('id') ?? '').trim();

  if (!rawId || !isValidArxivId(rawId)) {
    return new Response(JSON.stringify({ visuals: [] }), {
      status: 400,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3_500);

  try {
    const targetUrl = `https://arxiv.org/html/${encodeURIComponent(rawId)}`;
    const upstream = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'QuantaFeed/1.0 (+https://quantafeed.com)',
        Accept: 'text/html, application/xhtml+xml',
      },
    });

    if (!upstream.ok) {
      return new Response(JSON.stringify({ visuals: [] }), {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=1800',
        },
      });
    }

    const reader = upstream.body?.getReader();
    let html = '';
    if (reader) {
      const decoder = new TextDecoder();
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        html += decoder.decode(value, { stream: true });
        if (received >= MAX_HTML_BYTES) {
          await reader.cancel();
          break;
        }
      }
      html += decoder.decode();
    } else {
      html = (await upstream.text()).slice(0, MAX_HTML_BYTES);
    }

    const finalUrl = upstream.url || targetUrl;
    const visuals = extractArxivFiguresFromHtml(html, finalUrl, 2);

    return new Response(JSON.stringify({ visuals }), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=3600',
      },
    });
  } catch {
    return new Response(JSON.stringify({ visuals: [] }), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=300',
      },
    });
  } finally {
    clearTimeout(timeout);
  }
};
