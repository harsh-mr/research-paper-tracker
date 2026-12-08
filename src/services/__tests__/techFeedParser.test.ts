import { describe, expect, it } from 'vitest';
import {
  buildTechSlug,
  extractGithubRepo,
  extractHeadPreview,
  isHighSignalTechStory,
  parseRssItems,
  type RawTechFeedItem,
} from '../../../shared/techFeedParser';
import { isTechFeedItem, normalizeTechFeedItems } from '../techFeedApi';
import { buildCarouselSlides, extractPaperBriefing } from '../deckBuilder';

describe('techFeedParser', () => {
  it('filters Hacker News stories to high-signal AI, systems, security, and Show HN items', () => {
    expect(
      isHighSignalTechStory(
        'Show HN: Open-source local MCP runtime in Rust',
        'https://github.com/example/mcp-rust',
        ['show_hn'],
      ),
    ).toBe(true);
    expect(
      isHighSignalTechStory(
        'Linux kernel zero-day eBPF privilege escalation CVE-2026-1234',
        'https://openwall.com/lists/oss-security/2026/12/08/1',
      ),
    ).toBe(true);
    expect(
      isHighSignalTechStory(
        'Introducing post-quantum ML-KEM hybrid key exchange across Cloudflare edge',
        'https://blog.cloudflare.com/pqc-ml-kem/',
      ),
    ).toBe(true);

    // Reject hiring, thank-you posts, politics, and executive drama
    expect(
      isHighSignalTechStory(
        'Ask HN: Who is hiring? (December 2026)',
        'https://news.ycombinator.com/item?id=123',
      ),
    ).toBe(false);
    expect(
      isHighSignalTechStory(
        'Thank You HN: after 12 years I am stepping back',
        'https://example.com/goodbye',
      ),
    ).toBe(false);
    expect(
      isHighSignalTechStory(
        'Allstate CEO warns about rising housing and insurance costs',
        'https://example.com/news/allstate',
      ),
    ).toBe(false);
  });

  it('parses RSS 2.0 CDATA items and Atom entries cleanly', () => {
    const rss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">
        <channel>
          <item>
            <title><![CDATA[Claude 4.5 &amp; Tool-Use Benchmarks]]></title>
            <link>https://www.anthropic.com/news/claude-4-5</link>
            <description><![CDATA[<p>Faster reasoning with <strong>42% lower latency</strong> on agentic benchmarks.</p>]]></description>
            <pubDate>Mon, 07 Dec 2026 16:00:00 GMT</pubDate>
            <dc:creator><![CDATA[Anthropic Research]]></dc:creator>
            <category>Agents</category>
            <media:content url="https://www.anthropic.com/images/claude-hero.png" medium="image" />
          </item>
        </channel>
      </rss>`;

    const items = parseRssItems(rss, 5);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'Claude 4.5 & Tool-Use Benchmarks',
      link: 'https://www.anthropic.com/news/claude-4-5',
      description: 'Faster reasoning with 42% lower latency on agentic benchmarks.',
      publishedDate: '2026-12-07',
      authors: ['Anthropic Research'],
      categories: ['Agents'],
      imageUrl: 'https://www.anthropic.com/images/claude-hero.png',
    });

    const atom = `<feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <title>Diffusers v0.35 Release</title>
        <link href="https://huggingface.co/blog/diffusers-035" rel="alternate" />
        <summary>New quantized video diffusion pipelines.</summary>
        <updated>2026-12-08T10:00:00Z</updated>
      </entry>
    </feed>`;

    const atomItems = parseRssItems(atom, 5);
    expect(atomItems).toHaveLength(1);
    expect(atomItems[0].link).toBe('https://huggingface.co/blog/diffusers-035');
    expect(atomItems[0].publishedDate).toBe('2026-12-08');
  });

  it('extracts OpenGraph preview descriptions and absolute hero images while skipping icons', () => {
    const html = `<!doctype html><html><head>
      <meta property="og:description" content="Deep dive into distributed KV cache routing at scale." />
      <meta property="og:image" content="/assets/kv-routing-card.png" />
    </head><body></body></html>`;

    expect(extractHeadPreview(html, 'https://blog.cloudflare.com/kv-routing')).toEqual({
      description: 'Deep dive into distributed KV cache routing at scale.',
      imageUrl: 'https://blog.cloudflare.com/assets/kv-routing-card.png',
    });

    const iconHtml = `<html><head>
      <meta property="og:image" content="https://example.com/favicon-32x32.png" />
      <meta name="description" content="Fallback standard description." />
    </head></html>`;

    expect(extractHeadPreview(iconHtml, 'https://example.com/post')).toEqual({
      description: 'Fallback standard description.',
      imageUrl: undefined,
    });
  });

  it('extracts valid GitHub repos and builds clean synthetic slugs', () => {
    expect(extractGithubRepo('https://github.com/vllm-project/vllm/releases/tag/v1.0')).toBe(
      'https://github.com/vllm-project/vllm',
    );
    expect(extractGithubRepo('https://github.com/topics/rust')).toBeUndefined();
    expect(buildTechSlug('blog-anthropic', 'https://www.anthropic.com/news/claude-4-5')).toBe(
      'blog-anthropic:www-anthropic-com-news-claude-4-5',
    );
  });

  it('normalizes HN and Lab Blog items into source-aware carousel decks without arXiv artifacts', () => {
    const rawItems: RawTechFeedItem[] = [
      {
        id: 'hn:43210987',
        sourceKind: 'hackernews',
        sourceName: 'Hacker News',
        title: 'Show HN: Zero-copy SQLite vector index written in Zig',
        summary: 'Achieves 3.4x faster ANN queries with 60% smaller memory footprint on 10M vectors.',
        url: 'https://github.com/example/zig-vec',
        discussionUrl: 'https://news.ycombinator.com/item?id=43210987',
        articleDomain: 'github.com',
        authors: ['alice'],
        publishedDate: '2026-12-08',
        points: 412,
        numComments: 128,
        tags: ['show_hn', 'systems'],
        githubRepo: 'https://github.com/example/zig-vec',
      },
      {
        id: 'blog-anthropic:claude-code-2',
        sourceKind: 'lab_blog',
        sourceName: 'Anthropic',
        title: 'Building Reliable Multi-Agent Coding Workflows',
        summary: 'Architectural lessons from running long-horizon coding agents with strict sandboxes.',
        url: 'https://www.anthropic.com/engineering/multi-agent-coding',
        articleDomain: 'anthropic.com',
        authors: ['Anthropic Engineering'],
        publishedDate: '2026-12-07',
        points: 0,
        numComments: 0,
        tags: ['Agents', 'Engineering'],
        imageUrl: 'https://www.anthropic.com/images/multi-agent-hero.png',
      },
    ];

    const normalized = normalizeTechFeedItems(rawItems);
    expect(normalized).toHaveLength(2);
    expect(isTechFeedItem(normalized[0])).toBe(true);
    expect(isTechFeedItem(normalized[1])).toBe(true);

    const hnBrief = extractPaperBriefing(normalized[0]);
    expect(hnBrief.sourceTag).toBe('Hacker News');
    expect(hnBrief.metric?.value).toBe('412 pts');
    expect(hnBrief.builder.scope).not.toContain('arXiv');
    const hnSlides = buildCarouselSlides(hnBrief);
    expect(hnSlides[0].kind).toBe('cover');
    expect(hnSlides[hnSlides.length - 1]).toMatchObject({
      kind: 'outro',
      heading: 'Read & discuss',
    });

    const blogBrief = extractPaperBriefing(normalized[1]);
    expect(blogBrief.sourceTag).toBe('Anthropic');
    expect(blogBrief.visuals).toHaveLength(1);
    expect(blogBrief.visuals[0].tag).toBe('Anthropic Visual');
    expect(blogBrief.visuals[0].mediaUrl).toBe('https://www.anthropic.com/images/multi-agent-hero.png');
    const blogSlides = buildCarouselSlides(blogBrief);
    expect(blogSlides.some((s) => s.kind === 'visual')).toBe(true);
  });
});
