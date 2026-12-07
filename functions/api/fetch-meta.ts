import { extractMetadataFromHtml, validateExternalHttpsUrl } from '../../shared/metaParser.ts';

const MAX_HTML_BYTES = 512 * 1024;

export const onRequestGet: PagesFunction = async ({ request }) => {
  const incomingUrl = new URL(request.url);
  const rawTarget = incomingUrl.searchParams.get('url');

  if (!rawTarget) {
    return new Response(JSON.stringify({ error: 'Missing required url query parameter.' }), {
      status: 400,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  let validatedUrl: URL;
  try {
    validatedUrl = validateExternalHttpsUrl(rawTarget);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid URL';
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);

  try {
    const upstream = await fetch(validatedUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'OffprintPaperTracker/1.0 (+https://github.com/harsh-mr/research-paper-tracker)',
        Accept: 'text/html, application/xhtml+xml',
      },
    });

    if (!upstream.ok) {
      return new Response(
        JSON.stringify({ error: `Target URL returned HTTP ${upstream.status}` }),
        {
          status: 502,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        },
      );
    }

    const finalUrl = upstream.url || validatedUrl.toString();
    validateExternalHttpsUrl(finalUrl);

    const contentType = upstream.headers.get('content-type') ?? '';
    if (contentType && !/text\/html|application\/xhtml/i.test(contentType)) {
      return new Response(
        JSON.stringify({
          error: `Expected an HTML page but received ${contentType.split(';')[0]}. Try importing the DOI or arXiv ID instead.`,
        }),
        {
          status: 422,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        },
      );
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

    const metadata = extractMetadataFromHtml(html, finalUrl);
    return new Response(JSON.stringify(metadata), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=300',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to fetch target metadata';
    return new Response(JSON.stringify({ error: message }), {
      status: 502,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  } finally {
    clearTimeout(timeout);
  }
};
