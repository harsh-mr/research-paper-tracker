import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DailyDecksFile, PaperDeck } from '../../types/paper';
import {
  DEFAULT_OG_IMAGE,
  DEFAULT_OG_IMAGE_ALT,
  FEED_SOURCES,
  SEO_END,
  SEO_START,
  SITE_DESCRIPTION,
  SITE_TITLE,
  findDeck,
  injectSeo,
  jsonLdScript,
  renderLlmsTxt,
  renderSeoHtml,
  sortedDecks,
  truncate,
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
    expect(html).toContain('<h1>Quanta Feed: AI papers, lab blogs and Hacker News, explained visually</h1>');
    expect(html).toContain('<h2>What the feed covers</h2>');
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
});
