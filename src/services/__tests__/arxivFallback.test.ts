import { describe, expect, it } from 'vitest';
import {
  convertArxivRssToAtom,
  isValidArxivAtomFeed,
  parseArxivSearchQuery,
} from '../../../shared/arxivFallback';
import { parseArxivAtom } from '../arxivParser';

const SAMPLE_RSS = `<?xml version='1.0' encoding='UTF-8'?>
<rss xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns:dc="http://purl.org/dc/elements/1.1/" version="2.0">
  <channel>
    <title>cs.AI, cs.CL updates on arXiv.org</title>
    <item>
      <title>Agentic Reasoning at Scale</title>
      <link>https://arxiv.org/abs/2612.11759</link>
      <description>arXiv:2612.11759v1 Announce Type: new
Abstract: We study multi-step reasoning agents with tool verification.</description>
      <guid isPermaLink="false">oai:arXiv.org:2612.11759v1</guid>
      <category>cs.AI</category>
      <category>cs.CL</category>
      <pubDate>Wed, 09 Dec 2026 00:00:00 -0500</pubDate>
      <dc:creator>Alice Chen, Bob Kumar</dc:creator>
    </item>
    <item>
      <title>Fast Kernel Allocator</title>
      <link>https://arxiv.org/abs/2612.11760</link>
      <description>arXiv:2612.11760v1 Announce Type: new
Abstract: A lock-free memory allocator for Linux kernels.</description>
      <guid isPermaLink="false">oai:arXiv.org:2612.11760v1</guid>
      <category>cs.OS</category>
      <pubDate>Wed, 09 Dec 2026 00:00:00 -0500</pubDate>
      <dc:creator>Carol Park</dc:creator>
    </item>
  </channel>
</rss>`;

describe('arxivFallback', () => {
  it('parses categories, keywords, and authors from an arXiv search_query', () => {
    const parsed = parseArxivSearchQuery(
      '(cat:cs.AI OR cat:cs.CL OR cat:cs.LG) AND ((ti:agent OR abs:agent) OR (ti:"speculative decoding" OR abs:"speculative decoding")) AND au:"Ion Stoica"',
    );
    expect(parsed.categories).toEqual(['cs.AI', 'cs.CL', 'cs.LG']);
    expect(parsed.keywords).toEqual(['agent', 'speculative decoding']);
    expect(parsed.authors).toEqual(['ion stoica']);
  });

  it('rejects error feeds and HTML pages in isValidArxivAtomFeed', () => {
    expect(isValidArxivAtomFeed('<html><body>503 Service Unavailable</body></html>')).toBe(false);
    expect(
      isValidArxivAtomFeed(
        '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Error</title></entry></feed>',
      ),
    ).toBe(false);
    expect(
      isValidArxivAtomFeed(
        '<feed xmlns="http://www.w3.org/2005/Atom"><title>arXiv Query</title></feed>',
      ),
    ).toBe(true);
  });

  it('converts arXiv RSS into valid Atom XML filtered by keywords and parseable by parseArxivAtom', () => {
    const atomXml = convertArxivRssToAtom(
      SAMPLE_RSS,
      '(cat:cs.AI OR cat:cs.CL) AND ((ti:agent OR abs:agent) OR (ti:reasoning OR abs:reasoning))',
      { maxResults: 10 },
    );
    expect(isValidArxivAtomFeed(atomXml)).toBe(true);

    const entries = parseArxivAtom(atomXml, 'watch-agentic-reasoning');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      arxivId: '2612.11759',
      title: 'Agentic Reasoning at Scale',
      abstract: 'We study multi-step reasoning agents with tool verification.',
      authors: ['Alice Chen', 'Bob Kumar'],
      primaryCategory: 'cs.AI',
      categories: ['cs.AI', 'cs.CL'],
      matchedWatchIds: ['watch-agentic-reasoning'],
    });
  });
});
