const DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/daily-decks.json';

const EMPTY_DECKS_PAYLOAD = JSON.stringify({
  version: 1,
  updatedAt: '',
  decks: {},
});

export const onRequestGet: PagesFunction = async () => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);

  try {
    const upstream = await fetch(DECKS_RAW_URL, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': 'OffprintPaperTracker/1.0 (+https://papers.quantafeed.com)',
        Accept: 'application/json',
      },
    });

    if (!upstream.ok) {
      return new Response(EMPTY_DECKS_PAYLOAD, {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=60',
        },
      });
    }

    const body = await upstream.text();
    // Ensure valid JSON before caching for 5 minutes
    JSON.parse(body);

    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=300',
      },
    });
  } catch {
    return new Response(EMPTY_DECKS_PAYLOAD, {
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
