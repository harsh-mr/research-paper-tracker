import { loadDecksFile, loadTechDecksFile, renderLlmsTxt } from '../shared/seo.ts';

/** llms.txt (https://llmstxt.org/): the site and its current paper & tech briefings, summarized for LLMs. */
async function handleLlmsTxt(
  method: string,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  const [decks, techDecks] = await Promise.all([
    loadDecksFile(5_000, waitUntil),
    loadTechDecksFile(5_000, waitUntil),
  ]);
  return new Response(method === 'HEAD' ? null : renderLlmsTxt(decks, techDecks), {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': decks || techDecks ? 'public, max-age=1800' : 'no-store',
    },
  });
}

export const onRequestGet: PagesFunction = (context) =>
  handleLlmsTxt(
    'GET',
    typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined,
  );
export const onRequestHead: PagesFunction = (context) =>
  handleLlmsTxt(
    'HEAD',
    typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined,
  );
