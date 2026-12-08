const TECH_DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/tech-decks.json';

const EMPTY_TECH_FEED_PAYLOAD = JSON.stringify({
  version: 1,
  updatedAt: '',
  items: [],
});

/**
 * Serves curated Tech & HN Schema v2 editorial decks directly from GitHub `main`
 * (`data/tech-decks.json`) with a 5-minute Cloudflare edge cache — matching `/api/decks`.
 * Scheduled runs of `update-tech-decks` commit & push `data/tech-decks.json` to `main`
 * so `quantafeed.com` refreshes automatically without needing a Pages rebuild.
 */
export const onRequestGet: PagesFunction = async () => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);

  try {
    const upstream = await fetch(TECH_DECKS_RAW_URL, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': 'QuantaFeed/1.0 (+https://quantafeed.com)',
        Accept: 'application/json',
      },
    });

    if (!upstream.ok) {
      return new Response(EMPTY_TECH_FEED_PAYLOAD, {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=60',
        },
      });
    }

    const body = await upstream.text();
    // Ensure valid JSON before caching at the edge for 5 minutes
    JSON.parse(body);

    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=300',
      },
    });
  } catch {
    return new Response(EMPTY_TECH_FEED_PAYLOAD, {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=60',
      },
    });
  } finally {
    clearTimeout(timeout);
  }
};
