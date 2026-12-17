import { loadDecksFile, loadTechDecksFile, renderLlmsFullTxt } from '../shared/seo.ts';

/** llms-full.txt (https://llmstxt.org/): expanded Markdown briefings for AI answer engines and crawlers. */
async function handleLlmsFullTxt(
  method: string,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  const [decks, techDecks] = await Promise.all([
    loadDecksFile(5_000, waitUntil),
    loadTechDecksFile(5_000, waitUntil),
  ]);
  return new Response(method === 'HEAD' ? null : renderLlmsFullTxt(decks, techDecks), {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': decks || techDecks ? 'public, max-age=1800' : 'no-store',
    },
  });
}

export const onRequestGet: PagesFunction = (context) =>
  handleLlmsFullTxt(
    'GET',
    typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined,
  );
export const onRequestHead: PagesFunction = (context) =>
  handleLlmsFullTxt(
    'HEAD',
    typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined,
  );
