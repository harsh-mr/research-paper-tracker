import { loadDecksFile, renderLlmsTxt } from '../shared/seo.ts';

/** llms.txt (https://llmstxt.org/): the site and its current paper briefings, summarized for LLMs. */
export const onRequestGet: PagesFunction = async () => {
  const decks = await loadDecksFile();
  return new Response(renderLlmsTxt(decks), {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': decks ? 'public, max-age=1800' : 'public, max-age=60',
    },
  });
};
