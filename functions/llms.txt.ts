import { loadDecksFile, loadTechDecksFile, renderLlmsTxt } from '../shared/seo.ts';

/** llms.txt (https://llmstxt.org/): the site and its current paper & tech briefings, summarized for LLMs. */
export const onRequestGet: PagesFunction = async () => {
  const [decks, techDecks] = await Promise.all([loadDecksFile(), loadTechDecksFile()]);
  return new Response(renderLlmsTxt(decks, techDecks), {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': decks || techDecks ? 'public, max-age=1800' : 'public, max-age=60',
    },
  });
};
