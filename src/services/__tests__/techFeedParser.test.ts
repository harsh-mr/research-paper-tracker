import { describe, expect, it } from 'vitest';
import {
  buildTechSlug,
  extractArticleInsights,
  extractGithubRepo,
  extractHeadPreview,
  extractHnDiscussionHighlights,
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

  it('extracts substantive article body highlights and plain-text advisories while filtering boilerplate', () => {
    const articleHtml = `<html><head>
      <meta property="og:image" content="https://example.com/hero.png" />
    </head><body>
      <nav><p>Sign up for our newsletter and accept all cookies to continue browsing.</p></nav>
      <article>
        <p>We discovered an unpatched heap buffer overflow in the custom H.264 decoder&rsquo;s slice parser that enables remote code execution without user interaction.</p>
        <p>By crafting a 128-byte NAL unit with overlapping reference frames, attackers bypass ASLR and achieve 94% reliable control over the decoder thread.</p>
        <p>Patching the bounds check adds under 0.3 ms latency per frame and closes the entire class of out-of-bounds writes across Linux and macOS clients.</p>
      </article>
    </body></html>`;

    const extracted = extractArticleInsights(articleHtml, 'https://example.com/post', 'H.264 RCE');
    expect(extracted.imageUrl).toBe('https://example.com/hero.png');
    expect(extracted.highlights.length).toBeGreaterThanOrEqual(2);
    expect(extracted.highlights.join(' ')).toContain("decoder's slice parser");
    expect(extracted.highlights.join(' ')).not.toContain('cookies');

    const advisoryHtml = `<html><body><pre>
Date: Mon, 7 Dec 2026 12:00:00 +0000
From: researcher@example.org

Unprivileged local users can hijack ephemeral TCP ports on Linux kernels since 4.11 because SO_REUSEADDR conflict checks skip bound sockets in specific namespace states.

Mitigation requires applying the upstream net/ipv4 inet_csk_bind_conflict patch or restricting unprivileged user namespaces on multi-tenant hosts.
    </pre></body></html>`;
    const adv = extractArticleInsights(advisoryHtml, 'https://openwall.com/advisory', 'Linux TCP');
    expect(adv.highlights.length).toBeGreaterThanOrEqual(2);
    expect(adv.highlights[0]).toContain('SO_REUSEADDR');
  });

  it('extracts technical Hacker News comments and skips snarky or meta comments', () => {
    const comments = extractHnDiscussionHighlights([
      {
        author: 'snark',
        text: "Why do people keep posting this? Honestly I don't even read these anymore and it's behind a paywall.",
      },
      {
        author: 'kernel_dev',
        text: '<p>The root cause is that inet_csk_bind_conflict skips matching sockets when SO_REUSEPORT is toggled after listen, allowing another process to steal incoming TCP handshakes.</p>',
        children: [{ author: 'reply1', text: 'Good catch' }],
      },
      {
        author: 'sec_eng',
        text: '<p>We verified the mitigation on Linux 6.12 production nodes with zero measurable latency overhead on p99 socket bind times.</p>',
      },
    ]);

    expect(comments).toHaveLength(2);
    expect(comments[0].author).toBe('kernel_dev');
    expect(comments[1].author).toBe('sec_eng');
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

  it('normalizes HN and Lab Blog items into insight-rich multi-slide decks with dark outro-v2 points', () => {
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
        highlights: [
          'Stores quantized HNSW graph edges directly inside SQLite virtual table pages with zero deserialization copies.',
          'Runs 10M-vector cosine queries in 8.4 ms p95 on a single NVMe SSD without keeping the index resident in RAM.',
        ],
        discussionHighlights: [
          {
            author: 'db_hacker',
            text: 'Memory-mapping the graph inside SQLite pages solves the biggest operational headache of keeping vector indexes synced with relational transactions.',
          },
          {
            author: 'zig_fan',
            text: 'SIMD dot-product kernels compile cleanly across ARM64 and x86-64 with a 180 KB static shared library.',
          },
        ],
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
    expect(hnBrief.outroPoints && hnBrief.outroPoints.length).toBeGreaterThanOrEqual(2);
    const hnSlides = buildCarouselSlides(hnBrief);
    expect(hnSlides[0].kind).toBe('cover');
    expect(hnSlides.some((s) => s.kind === 'steps' && s.tag === 'HN Discussion')).toBe(true);
    const hnOutro = hnSlides[hnSlides.length - 1];
    expect(hnOutro).toMatchObject({
      kind: 'outro',
      heading: 'Read & discuss',
    });
    expect(hnOutro.kind === 'outro' && (hnOutro.points?.length ?? 0)).toBeGreaterThanOrEqual(2);

    const blogBrief = extractPaperBriefing(normalized[1]);
    expect(blogBrief.sourceTag).toBe('Anthropic');
    expect(blogBrief.visuals).toHaveLength(1);
    expect(blogBrief.visuals[0].tag).toBe('Anthropic Visual');
    expect(blogBrief.visuals[0].mediaUrl).toBe('https://www.anthropic.com/images/multi-agent-hero.png');
    const blogSlides = buildCarouselSlides(blogBrief);
    expect(blogSlides.some((s) => s.kind === 'visual')).toBe(true);
  });

  it('validates all curated v2 editorial decks shipped in data/tech-decks.json', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const raw = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'data/tech-decks.json'), 'utf8'),
    ) as { items: RawTechFeedItem[] };

    expect(raw.items.length).toBeGreaterThanOrEqual(5);
    const normalized = normalizeTechFeedItems(raw.items);
    expect(normalized).toHaveLength(raw.items.length);

    for (const item of normalized) {
      expect(isTechFeedItem(item)).toBe(true);
      expect(item.deck).toBeDefined();
      const brief = extractPaperBriefing(item);
      expect(brief.isCurated).toBe(true);
      expect(brief.isV2).toBe(true);
      const slides = buildCarouselSlides(brief);
      expect(slides.length).toBeGreaterThanOrEqual(5);
      expect(slides[0].kind).toBe('cover');
      const last = slides[slides.length - 1];
      expect(last.kind).toBe('outro');
      expect(last.kind === 'outro' && (last.points?.length ?? 0)).toBeGreaterThanOrEqual(2);
    }
  });
});
