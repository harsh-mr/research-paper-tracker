import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DailyDecksFile, PaperDeck } from '../../types/paper';
import {
  DEFAULT_OG_IMAGE,
  DEFAULT_OG_IMAGE_ALT,
  FEED_SOURCES,
  SEO_COLLECTION_PAGES,
  SEO_END,
  SEO_START,
  SITE_DESCRIPTION,
  SITE_TITLE,
  findDeck,
  findSeoCollectionPage,
  findTechItem,
  injectSeo,
  isLegacySecurityPath,
  isTechPostId,
  jsonLdScript,
  postUrl,
  renderCollectionMarkdown,
  renderLlmsFullTxt,
  renderLlmsTxt,
  renderNotFoundHtml,
  renderPaperMarkdown,
  renderRssXml,
  renderSeoHtml,
  renderTechMarkdown,
  sortedDecks,
  sortedTechItems,
  truncate,
  type CuratedTechFile,
  type CuratedTechItem,
} from '../../../shared/seo';

const SHELL = `<!doctype html><html><head>
    ${SEO_START}
    <title>Home title</title>
    <link rel="canonical" href="https://quantafeed.com/" />
    ${SEO_END}
    <link rel="icon" href="/favicon.svg" />
  </head><body><div id="root"></div></body></html>`;

const deck: PaperDeck = {
  arxivId: '2612.00001',
  generatedAt: '2026-12-07T18:30:00Z',
  topic: 'Agents',
  paperTitle: 'Agents <b>at</b> Work: A $k$-Step Benchmark',
  kind: 'benchmark',
  gist: 'Open model costs $3.47/day vs $7.40/day for the top model & still scores 48.2%.',
  builder: { code: 'Open on GitHub', catch: 'Single run per environment' },
  slides: [
    {
      type: 'cover',
      tag: 'Agents',
      heading: 'Can an agent finish a workday?',
      metric: { value: '69.6%', label: 'Pass@1', baseline: 'vs 55.4%' },
    },
    {
      type: 'visual',
      tag: 'Figure 2',
      heading: 'Two tracks',
      mediaUrl: 'https://arxiv.org/html/2612.00001v1/fig2.png',
      mediaKind: 'image',
      caption: 'Architecture overview',
    },
    {
      type: 'results',
      tag: 'Results',
      heading: 'Only 5 of 18 clear 20%',
      columns: [{ label: 'Workday %', better: 'higher' }],
      rows: [{ method: 'Model A', values: ['69.6%'], highlight: true, badge: 'Top' }],
      source: 'Table 3',
    },
    {
      type: 'catch',
      tag: 'The Catch',
      heading: 'Limits',
      limitations: [{ lead: 'Scripted', text: 'Coworkers follow scripts.' }],
      bestUsedWhen: 'Best used for long-horizon evals.',
    },
  ],
};

const file: DailyDecksFile = {
  version: 2,
  updatedAt: '2026-12-07T18:36:49.231Z',
  decks: {
    '2612.00001': deck,
    '2611.99999': { ...deck, arxivId: '2611.99999', generatedAt: '2026-11-30T00:00:00Z', paperTitle: 'Older paper' },
  },
};

describe('seo rendering', () => {
  it('renders a paper page with its own title, canonical URL, JSON-LD and static briefing', () => {
    const html = renderSeoHtml(SHELL, '2612.00001', file);

    expect(html).toContain('<title>Agents &lt;b&gt;at&lt;/b&gt; Work: A k-Step Benchmark — explained | Quanta Feed</title>');
    expect(html).toContain('<link rel="canonical" href="https://quantafeed.com/?paper=2612.00001" />');
    expect(html).not.toContain('Home title');
    expect(html).toContain('<meta property="og:image" content="https://arxiv.org/html/2612.00001v1/fig2.png" />');
    expect(html).toContain('"@type":"ScholarlyArticle"');
    expect(html).toContain('"identifier":"arXiv:2612.00001"');
    // Static content lands inside the React root, outside the head block.
    expect(html).toContain('<div id="root"><style>');
    expect(html).toContain('<h2>Only 5 of 18 clear 20%</h2>');
    expect(html).toContain('<th>Workday % ↑</th>');
    expect(html).toContain('<strong>Model A</strong> (Top)');
    expect(html).toContain('Best used for long-horizon evals.');
    // Prices in deck prose survive (no LaTeX stripping outside titles) and are escaped.
    expect(html).toContain('$3.47/day vs $7.40/day for the top model &amp; still scores 48.2%.');
    // Raw title markup never reaches the page unescaped.
    expect(html).not.toContain('<b>at</b>');
    // Non-SEO head tags are kept.
    expect(html).toContain('<link rel="icon" href="/favicon.svg" />');
  });

  it('matches versioned and prefixed arXiv ids', () => {
    const decks = sortedDecks(file);
    expect(findDeck(decks, '2612.00001v3')?.arxivId).toBe('2612.00001');
    expect(findDeck(decks, 'arXiv:2612.00001')?.arxivId).toBe('2612.00001');
    expect(findDeck(decks, '9999.00000')).toBeUndefined();
  });

  it('leaves the shell alone for papers without a briefing or when decks are unavailable', () => {
    expect(renderSeoHtml(SHELL, '9999.00000', file)).toBe(SHELL);
    expect(renderSeoHtml(SHELL, '2612.00001', null)).toBe(SHELL);
    expect(renderSeoHtml(SHELL, null, null)).toBe(SHELL);
  });

  it('lists current briefings newest first on the home page and keeps the home head', () => {
    const html = renderSeoHtml(SHELL, null, file);
    expect(html).toContain('<title>Home title</title>');
    expect(html).toContain('<h1>Quanta Feed: AI research papers &amp; tech news in short</h1>');
    expect(html).toContain('<h2>What the feed covers</h2>');
    expect(html).toContain('href="/papers"');
    expect(html).toContain('href="/tech-news"');
    expect(html).toContain('Frequently asked questions');
    expect(html).toContain('<strong>Hacker News:</strong>');
    const newer = html.indexOf('href="/?paper=2612.00001"');
    const older = html.indexOf('href="/?paper=2611.99999"');
    expect(newer).toBeGreaterThan(-1);
    expect(older).toBeGreaterThan(newer);
  });

  it('does not touch a shell without markers', () => {
    const bare = '<html><head><title>x</title></head><body><main></main></body></html>';
    expect(injectSeo(bare, { head: '<title>y</title>', body: '<p>z</p>' })).toBe(bare);
  });

  it('escapes < in JSON-LD so data cannot close the script tag', () => {
    expect(jsonLdScript({ name: '</script><script>alert(1)</script>' })).not.toContain('</script><script>');
  });

  it('truncates descriptions on a word boundary', () => {
    const out = truncate('word '.repeat(60).trim(), 160);
    expect(out.length).toBeLessThanOrEqual(160);
    expect(out.endsWith('word…')).toBe(true);
  });

  it('renders llms.txt with absolute canonical links and gists', () => {
    const txt = renderLlmsTxt(file);
    expect(txt.startsWith('# Quanta Feed\n\n> ')).toBe(true);
    expect(txt).toContain('Briefings last updated 2026-12-07.');
    expect(txt).toContain('## What the feed covers');
    expect(txt).toContain('- AI lab blogs: official posts from Anthropic, OpenAI, Google DeepMind, Hugging Face and Cloudflare');
    expect(txt).toContain('- [Agents <b>at</b> Work: A k-Step Benchmark](https://quantafeed.com/?paper=2612.00001): Open model costs $3.47/day');
  });

  it('skips SVG figures for preview images and falls back to the site image', () => {
    const svgFirst: PaperDeck = {
      ...deck,
      slides: [
        deck.slides[0],
        { type: 'visual', tag: 'Fig 1', heading: 'Overview', mediaKind: 'image', caption: 'SVG overview', mediaUrl: 'https://arxiv.org/html/x/overview.svg' },
        { type: 'visual', tag: 'Fig 2', heading: 'Compare', mediaKind: 'image', caption: 'PNG compare', mediaUrl: 'https://arxiv.org/html/x/compare.png' },
      ],
    };
    const html = renderSeoHtml(SHELL, '2612.00001', { ...file, decks: { '2612.00001': svgFirst } });
    expect(html).toContain('<meta property="og:image" content="https://arxiv.org/html/x/compare.png" />');
    expect(html).toContain('<meta property="og:image:alt" content="PNG compare" />');
    expect(html).toContain('"image":["https://arxiv.org/html/x/compare.png"]');
    // The SVG still shows in the static briefing itself.
    expect(html).toContain('<img src="https://arxiv.org/html/x/overview.svg"');

    const onlySvg: PaperDeck = { ...svgFirst, slides: [deck.slides[0], svgFirst.slides[1]] };
    const fallback = renderSeoHtml(SHELL, '2612.00001', { ...file, decks: { '2612.00001': onlySvg } });
    expect(fallback).toContain('<meta property="og:image" content="https://quantafeed.com/og-feed-v2.png" />');
    expect(fallback).toContain(`<meta name="twitter:image:alt" content="${DEFAULT_OG_IMAGE_ALT}" />`);
    expect(fallback).not.toMatch(/(og|twitter):image" content="[^"]*\.svg/);
  });

  it('adds an author to the Article JSON-LD and themes the static markup', () => {
    const html = renderSeoHtml(SHELL, '2612.00001', file);
    expect(html).toContain('"author":{"@type":"Organization","name":"Quanta Feed"');
    expect(html).toContain('border-bottom:1px solid var(--border,#ddd9ce)');
    expect(html).toContain('.qf-static ul,.qf-static ol{padding-left:1.4em}');
  });

  it('matches paper ids case-insensitively, like the client', () => {
    expect(findDeck(sortedDecks(file), 'ARXIV:2612.00001V2')?.arxivId).toBe('2612.00001');
  });

  it('escapes brackets in llms.txt link labels', () => {
    const bracketed = { ...file, decks: { x: { ...deck, paperTitle: 'Agents [v2] at Work' } } };
    expect(renderLlmsTxt(bracketed)).toContain('- [Agents \\[v2\\] at Work](https://quantafeed.com/?paper=2612.00001)');
  });

  it('keeps index.html copy in sync with the shared constants', () => {
    const indexHtml = fs.readFileSync(path.resolve(__dirname, '../../../index.html'), 'utf8');
    const decode = (v: string) => v.replaceAll('&amp;', '&');
    expect(decode(indexHtml.match(/<title>([^<]*)<\/title>/)?.[1] ?? '')).toBe(SITE_TITLE);
    expect(indexHtml.match(/name="description"\s+content="([^"]*)"/)?.[1]).toBe(SITE_DESCRIPTION);
    expect(indexHtml.match(/property="og:image" content="([^"]*)"/)?.[1]).toBe(DEFAULT_OG_IMAGE);
    expect(indexHtml.match(/name="twitter:image" content="([^"]*)"/)?.[1]).toBe(DEFAULT_OG_IMAGE);
    expect(indexHtml.match(/property="og:image:alt" content="([^"]*)"/)?.[1]).toBe(DEFAULT_OG_IMAGE_ALT);
    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(160);
  });

  it('names every AI lab blog the tech feed pulls in', () => {
    const techFeed = fs.readFileSync(path.resolve(__dirname, '../../../scripts/fetch-tech-for-decks.mjs'), 'utf8');
    const start = techFeed.indexOf('const LAB_FEEDS');
    const block = techFeed.slice(start, techFeed.indexOf('];', start));
    const labNames = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]);
    expect(labNames.length).toBeGreaterThan(0);
    const labCopy = FEED_SOURCES.find((src) => src.name === 'AI lab blogs')?.detail ?? '';
    for (const name of labNames) expect(labCopy).toContain(name);
  });

  it('keeps the real index.html compatible with the rewrite', () => {
    const indexHtml = fs.readFileSync(path.resolve(__dirname, '../../../index.html'), 'utf8');
    expect(indexHtml).toContain(SEO_START);
    expect(indexHtml).toContain(SEO_END);
    expect(indexHtml).toContain('<div id="root"></div>');
    const real = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../data/daily-decks.json'), 'utf8'),
    ) as DailyDecksFile;
    const [first] = sortedDecks(real);
    const html = renderSeoHtml(indexHtml, first.arxivId, real);
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html).toContain(`href="https://quantafeed.com/?paper=${first.arxivId}"`);
  });

  it('recognizes both colon and hyphen AI lab blog IDs as tech posts', () => {
    expect(isTechPostId('hn:50809071')).toBe(true);
    expect(isTechPostId('blog-deepmind:deepmind-google-blog-nano-banana-3')).toBe(true);
    expect(isTechPostId('blog-anthropic:www-anthropic-com-claude-fable')).toBe(true);
    expect(isTechPostId('blog-openai-legacy-slug')).toBe(true);
    expect(isTechPostId('2612.07385')).toBe(false);
    expect(isTechPostId('not-a-valid-post')).toBe(false);
  });

  it('server-renders curated tech & AI lab blog briefings with canonical URL, JSON-LD and static HTML', () => {
    const techItem: CuratedTechItem = {
      id: 'blog-deepmind:deepmind-google-blog-nano-banana-3',
      sourceKind: 'lab_blog',
      sourceName: 'Google DeepMind',
      title: 'Nano Banana 3 brings precise creative control',
      summary: 'Fallback summary',
      url: 'https://deepmind.google/blog/nano-banana-3/',
      articleDomain: 'deepmind.google',
      authors: ['Google DeepMind'],
      publishedDate: '2026-12-08',
      points: 0,
      numComments: 0,
      tags: ['Google DeepMind', 'Vision'],
      deck: {
        ...deck,
        arxivId: 'blog-deepmind:deepmind-google-blog-nano-banana-3',
        paperTitle: 'Nano Banana 3 brings precise creative control',
        topic: 'Vision',
        gist: 'Nano Banana 3 adds region-level editing with 2x faster latency.',
      },
    };
    const techFile: CuratedTechFile = {
      version: 2,
      updatedAt: '2026-12-08T20:55:00Z',
      items: [techItem],
    };

    const html = renderSeoHtml(SHELL, techItem.id, file, techFile);
    expect(html).toContain('<title>Nano Banana 3 brings precise creative control — explained | Quanta Feed</title>');
    expect(html).toContain(`href="${postUrl(techItem.id)}"`);
    expect(html).toContain('"@type":"Article"');
    expect(html).toContain('"url":"https://deepmind.google/blog/nano-banana-3/"');
    expect(html).toContain('<div id="root"><style>');
    expect(html).toContain('<h1>Nano Banana 3 brings precise creative control</h1>');
    expect(html).toContain('Original article (deepmind.google)');
    expect(html).toContain('Only 5 of 18 clear 20%');

    const home = renderSeoHtml(SHELL, null, file, techFile);
    expect(home).toContain('Latest AI lab blogs &amp; Hacker News briefings');
    expect(home).toContain(`href="/?paper=${techItem.id}"`);

    const llms = renderLlmsTxt(file, techFile);
    expect(llms).toContain('## AI lab blogs & Hacker News briefings');
    expect(llms).toContain(postUrl(techItem.id));
    expect(llms).toContain('https://quantafeed.com/llms-full.txt');

    const llmsFull = renderLlmsFullTxt(file, techFile);
    expect(llmsFull).toContain('# Quanta Feed — Full Briefings');
    expect(llmsFull).toContain('## Research paper briefings');
    expect(llmsFull).toContain('## AI lab blogs & Hacker News briefings');
    expect(llmsFull).toContain('| Method | Workday % |');
    expect(llmsFull).toContain('Best used for long-horizon evals.');
  });

  it('renders standalone noindex 404 HTML without SPA boot or canonical home tag', () => {
    const html = renderNotFoundHtml('/tools/pem-decoder');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(html).toContain('<h1>Page not found</h1>');
    expect(html).toContain('<code>/tools/pem-decoder</code>');
    expect(html).not.toContain('rel="canonical"');
    expect(html).not.toContain('/src/main.tsx');
  });

  it('keeps real data/tech-decks.json items routable and SSR-compatible', () => {
    const indexHtml = fs.readFileSync(path.resolve(__dirname, '../../../index.html'), 'utf8');
    const realTech = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../data/tech-decks.json'), 'utf8'),
    ) as CuratedTechFile;
    const items = sortedTechItems(realTech);
    expect(items.length).toBeGreaterThan(0);

    for (const item of items) {
      expect(isTechPostId(item.id)).toBe(true);
      expect(findTechItem(items, item.id)?.id).toBe(item.id);
    }

    const blogItem = items.find((it) => it.sourceKind === 'lab_blog');
    expect(blogItem).toBeDefined();
    if (blogItem) {
      const html = renderSeoHtml(indexHtml, blogItem.id, null, realTech);
      expect(html.match(/<title>/g)).toHaveLength(1);
      expect(html.match(/rel="canonical"/g)).toHaveLength(1);
      expect(html).toContain(`href="${postUrl(blogItem.id)}"`);
      expect(html).toContain('qf-static');
    }
  });

  it('ships a real favicon.ico and links it in index.html', () => {
    const icoPath = path.resolve(__dirname, '../../../public/favicon.ico');
    expect(fs.existsSync(icoPath)).toBe(true);
    expect(fs.statSync(icoPath).size).toBeGreaterThan(100);
    const indexHtml = fs.readFileSync(path.resolve(__dirname, '../../../index.html'), 'utf8');
    expect(indexHtml).toContain('<link rel="icon" href="/favicon.ico" sizes="any" />');
  });

  it('matches legacy PQC security scanner paths without capturing Quanta Feed routes', () => {
    expect(isLegacySecurityPath('/tools/ssl-tls-checker')).toBe(true);
    expect(isLegacySecurityPath('/tools/')).toBe(true);
    expect(isLegacySecurityPath('/fix/enable-x25519mlkem768-nginx')).toBe(true);
    expect(isLegacySecurityPath('/guides/the-cdn-illusion')).toBe(true);
    expect(isLegacySecurityPath('/reports/state-of-the-cdn-illusion-2026')).toBe(true);
    expect(isLegacySecurityPath('/report/google.com')).toBe(true);
    expect(isLegacySecurityPath('/compare/pqc-scanners-2026')).toBe(true);
    expect(isLegacySecurityPath('/network')).toBe(true);
    expect(isLegacySecurityPath('/verify/')).toBe(true);
    expect(isLegacySecurityPath('/leaderboard')).toBe(true);
    expect(isLegacySecurityPath('/openapi.json')).toBe(true);

    expect(isLegacySecurityPath('/')).toBe(false);
    expect(isLegacySecurityPath('/p/2612.07385')).toBe(false);
    expect(isLegacySecurityPath('/sitemap.xml')).toBe(false);
    expect(isLegacySecurityPath('/robots.txt')).toBe(false);
    expect(isLegacySecurityPath('/llms.txt')).toBe(false);
    expect(isLegacySecurityPath('/llms-full.txt')).toBe(false);
    expect(isLegacySecurityPath('/favicon.ico')).toBe(false);
    expect(isLegacySecurityPath('/toolshed')).toBe(false);
  });

  it('keeps sitemap-index.xml scoped to quantafeed.com and exports HEAD handlers on SEO functions', () => {
    const fnDir = path.resolve(__dirname, '../../../functions');
    const sitemapIndexSrc = fs.readFileSync(path.join(fnDir, 'sitemap-index.xml.ts'), 'utf8');
    expect(sitemapIndexSrc).toContain('https://quantafeed.com/sitemap.xml');
    expect(sitemapIndexSrc).not.toContain('security.quantafeed.com');

    for (const file of [
      'sitemap.xml.ts',
      'sitemap-index.xml.ts',
      'robots.txt.ts',
      'llms.txt.ts',
      'llms-full.txt.ts',
      'rss.xml.ts',
      'feed.xml.ts',
      '.well-known/llms.txt.ts',
    ]) {
      const src = fs.readFileSync(path.join(fnDir, file), 'utf8');
      expect(src, `${file} should export onRequestGet`).toMatch(/export\s+(?:const\s+onRequestGet|\{[^}]*\bonRequestGet\b)/);
      expect(src, `${file} should export onRequestHead`).toMatch(/export\s+(?:const\s+onRequestHead|\{[^}]*\bonRequestHead\b)/);
    }
  });

  it('hides .qf-static pre-hydration only on JS-enabled browsers, never on 404 pages', () => {
    const indexHtml = fs.readFileSync(path.resolve(__dirname, '../../../index.html'), 'utf8');
    expect(indexHtml).toContain('html.qf-js .qf-static{display:none}');
    expect(indexHtml).toContain("document.documentElement.classList.add('qf-js')");
    expect(renderNotFoundHtml('/missing')).not.toContain('qf-js');
  });

  it('renders all 13 SEO pillar and topic pages with canonical URLs, CollectionPage + FAQPage JSON-LD, and filtered links', () => {
    expect(SEO_COLLECTION_PAGES.length).toBeGreaterThanOrEqual(13);
    expect(findSeoCollectionPage('/topics/agents/')?.path).toBe('/topics/agents');
    expect(findSeoCollectionPage('/PAPERS')?.path).toBe('/papers');

    const techItem: CuratedTechItem = {
      id: 'hn:50999999',
      sourceKind: 'hackernews',
      sourceName: 'Hacker News',
      title: 'Fast Local Inference Engine',
      summary: 'Runs 70B models at 40 tok/s.',
      url: 'https://example.com/inference',
      articleDomain: 'example.com',
      githubRepo: 'https://github.com/example/inference',
      authors: ['alice'],
      publishedDate: '2026-12-09',
      points: 450,
      numComments: 120,
      tags: ['Systems'],
      deck: {
        ...deck,
        arxivId: 'hn:50999999',
        paperTitle: 'Fast Local Inference Engine',
        topic: 'Systems',
        gist: 'Runs 70B models at 40 tok/s on consumer hardware.',
      },
    };
    const techFile: CuratedTechFile = {
      version: 2,
      updatedAt: '2026-12-09T10:00:00Z',
      items: [techItem],
    };

    for (const page of SEO_COLLECTION_PAGES) {
      const html = renderSeoHtml(SHELL, null, file, techFile, page.path);
      expect(html).toContain(`<link rel="canonical" href="https://quantafeed.com${page.path}" />`);
      expect(html).toContain('"@type":"CollectionPage"');
      expect(html).toContain('"@type":"ItemList"');
      expect(html).toContain('"@type":"BreadcrumbList"');
      expect(html).toContain('"@type":"FAQPage"');
    }

    const agentsHtml = renderSeoHtml(SHELL, null, file, techFile, '/topics/agents');
    expect(agentsHtml).toContain('href="/?paper=2612.00001"');
    expect(agentsHtml).not.toContain('href="/?paper=hn:50999999"');

    const techNewsHtml = renderSeoHtml(SHELL, null, file, techFile, '/tech-news');
    expect(techNewsHtml).toContain('href="/?paper=hn:50999999"');
    expect(techNewsHtml).not.toContain('href="/?paper=2612.00001"');

    const openCodeHtml = renderSeoHtml(SHELL, null, file, techFile, '/open-code');
    expect(openCodeHtml).toContain('href="/?paper=2612.00001"');
    expect(openCodeHtml).toContain('href="/?paper=hn:50999999"');
  });

  it('emits BreadcrumbList, FAQPage, SpeakableSpecification, and Person paper authors on paper briefings', () => {
    const authoredDeck: PaperDeck = { ...deck, authors: ['Ada Lovelace', 'Alan Turing'] };
    const html = renderSeoHtml(SHELL, '2612.00001', { ...file, decks: { '2612.00001': authoredDeck } });
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain('"@type":"SpeakableSpecification"');
    expect(html).toContain('{"@type":"Person","name":"Ada Lovelace"}');
    expect(html).toContain('Key Questions Answered');
    expect(html).toContain('href="/topics/agents"');
  });

  it('generates valid RSS 2.0 XML and Markdown-for-Agents output for papers, tech items, and collections', () => {
    const rss = renderRssXml(file);
    expect(rss).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(rss).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">');
    expect(rss).toContain('<link>https://quantafeed.com/?paper=2612.00001</link>');
    expect(rss).toContain('<category>Agents</category>');
    expect(rss).toContain('<pubDate>');

    const paperMd = renderPaperMarkdown(deck);
    expect(paperMd).toContain('# Agents <b>at</b> Work: A k-Step Benchmark');
    expect(paperMd).toContain('https://quantafeed.com/?paper=2612.00001');
    expect(paperMd).toContain('| Method | Workday % |');

    const techItem: CuratedTechItem = {
      id: 'hn:50999999',
      sourceKind: 'hackernews',
      sourceName: 'Hacker News',
      title: 'Fast Local Inference Engine',
      summary: 'Runs 70B models at 40 tok/s.',
      url: 'https://example.com/inference',
      articleDomain: 'example.com',
      authors: ['alice'],
      publishedDate: '2026-12-09',
      points: 450,
      numComments: 120,
      tags: ['Systems'],
    };
    const techMd = renderTechMarkdown(techItem);
    expect(techMd).toContain('# Fast Local Inference Engine');
    expect(techMd).toContain('https://quantafeed.com/?paper=hn:50999999');

    const papersPage = findSeoCollectionPage('/papers')!;
    const colMd = renderCollectionMarkdown(papersPage, sortedDecks(file), [techItem]);
    expect(colMd).toContain(`# ${papersPage.h1}`);
    expect(colMd).toContain('https://quantafeed.com/?paper=2612.00001');

    const llms = renderLlmsTxt(file);
    expect(llms).toContain('## Pillar pages & topic hubs');
    expect(llms).toContain('https://quantafeed.com/papers');
    expect(llms).toContain('https://quantafeed.com/rss.xml');
  });

  it('allows render-critical JSON APIs in robots.txt, sets noindex on /api/*, and embeds #__qf-bootstrap on ?paper= pages', () => {
    const fnDir = path.resolve(__dirname, '../../../functions');
    const robotsSrc = fs.readFileSync(path.join(fnDir, 'robots.txt.ts'), 'utf8');
    // Blocking /api/ prevents Googlebot WRS from fetching /api/decks, /api/trending, /api/tech-feed!
    expect(robotsSrc).not.toContain("'Disallow: /api/'");
    expect(robotsSrc).toContain("'Disallow: /api/arxiv'");
    expect(robotsSrc).toContain("'Disallow: /api/fetch-meta'");

    const mwSrc = fs.readFileSync(path.join(fnDir, '_middleware.ts'), 'utf8');
    expect(mwSrc).toContain("apiHeaders.set('x-robots-tag', 'noindex, nofollow')");

    const paperHtml = renderSeoHtml(SHELL, '2612.00001', file);
    expect(paperHtml).toContain('<script id="__qf-bootstrap" type="application/json">');
    expect(paperHtml).toContain('"arxivId":"2612.00001"');
  });
});
