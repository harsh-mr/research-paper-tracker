import { loadDecksFile, loadTechDecksFile, renderLlmsFullTxt } from '../shared/seo.ts';

/** llms-full.txt (https://llmstxt.org/): expanded Markdown briefings for AI answer engines and crawlers. */
export const onRequestGet: PagesFunction = async () => {
  const [decks, techDecks] = await Promise.all([loadDecksFile(4_000), loadTechDecksFile(4_000)]);
  return new Response(renderLlmsFullTxt(decks, techDecks), {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': decks || techDecks ? 'public, max-age=1800' : 'public, max-age=60',
    },
  });
};
