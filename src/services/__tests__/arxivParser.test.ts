import { describe, expect, it } from 'vitest';
import { buildArxivQuery, parseArxivAtom } from '../arxivParser';

const SAMPLE_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2612.07530v1</id>
    <updated>2026-12-04T14:13:15Z</updated>
    <published>2026-12-04T14:13:15Z</published>
    <title>UrbanAtlas: An Agentic Vision-Language
      Model</title>
    <summary>We introduce UrbanAtlas for dynamic sensing.
      Results are strong.</summary>
    <author><name>Tianhui Liu</name></author>
    <author><name>Pan Hui</name></author>
    <arxiv:primary_category term="cs.AI" />
    <category term="cs.AI" />
    <category term="cs.CL" />
    <link href="http://arxiv.org/abs/2612.07530v1" rel="alternate" type="text/html" />
    <link title="pdf" href="http://arxiv.org/pdf/2612.07530v1" rel="related" type="application/pdf" />
  </entry>
</feed>`;

describe('arxivParser', () => {
  it('builds valid combined category, keyword, and author queries', () => {
    const query = buildArxivQuery({
      categories: ['cs.AI', 'cs.CL'],
      keywords: 'agent, speculative decoding',
      authors: ['Ion Stoica'],
    });
    expect(query).toBe(
      '(cat:cs.AI OR cat:cs.CL) AND ((ti:agent OR abs:agent) OR (ti:"speculative decoding" OR abs:"speculative decoding")) AND au:"Ion Stoica"',
    );
  });

  it('parses Atom XML entries with canonical IDs, normalized text, categories, and HTTPS URLs', () => {
    const entries = parseArxivAtom(SAMPLE_FEED, 'watch-ai');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      arxivId: '2612.07530',
      title: 'UrbanAtlas: An Agentic Vision-Language Model',
      abstract: 'We introduce UrbanAtlas for dynamic sensing. Results are strong.',
      authors: ['Tianhui Liu', 'Pan Hui'],
      primaryCategory: 'cs.AI',
      categories: ['cs.AI', 'cs.CL'],
      publishedDate: '2026-12-04',
      url: 'https://arxiv.org/abs/2612.07530v1',
      pdfUrl: 'https://arxiv.org/pdf/2612.07530v1',
      matchedWatchIds: ['watch-ai'],
    });
  });

  it('throws on malformed XML', () => {
    expect(() => parseArxivAtom('<feed><unclosed></feed>')).toThrow();
  });
});
