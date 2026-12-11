import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DailyDecksFile, PaperDeck } from '../../types/paper';
import {
  buildWeeklyRoundup,
  isValidWeeklyDate,
  listWeeklyEditionDates,
  renderTopicRssXml,
  renderWeeklyBody,
  renderWeeklyHead,
  renderWeeklyMarkdown,
  renderWeeklyRssXml,
} from '../../../shared/roundup';
import { findSeoCollectionPage, type CuratedTechFile } from '../../../shared/seo';

function makeDeck(overrides: Partial<PaperDeck> & { arxivId: string }): PaperDeck {
  const { arxivId, ...rest } = overrides;
  return {
    arxivId,
    generatedAt: '2026-12-10T12:00:00Z',
    topic: 'Agents',
    paperTitle: `Paper ${arxivId}`,
    kind: 'empirical',
    gist: 'Achieves strong empirical performance across multi-step benchmarks.',
    builder: {
      code: 'Open on GitHub (example/repo)',
      catch: 'Evaluated in English only',
    },
    slides: [
      {
        type: 'cover',
        tag: 'Agents',
        heading: 'Core result',
        metric: { value: '82.4%', label: 'Pass@1', baseline: 'vs 70.1%' },
      },
      {
        type: 'results',
        tag: 'Results',
        heading: 'Benchmarks',
        columns: [{ label: 'Pass@1', better: 'higher' }],
        rows: [
          { method: 'Baseline', values: ['70.1%'] },
          { method: 'Ours', values: ['82.4%'], highlight: true },
        ],
      },
      {
        type: 'catch',
        tag: 'Limits',
        heading: 'Limitations',
        limitations: [{ lead: 'Scope', text: 'Tested only on synthetic tasks.' }],
        bestUsedWhen: 'Best used for structured coding workflows.',
      },
    ],
    ...rest,
  };
}

function assertValidXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const parserError = doc.querySelector('parsererror');
  expect(parserError, `Invalid XML:\n${parserError?.textContent ?? ''}\n${xml}`).toBeNull();
  return doc;
}

describe('weekly roundup', () => {
  it('deduplicates arXiv versions (v1 + v2 -> canonical id) keeping the newest/richest deck', () => {
    const file: DailyDecksFile = {
      version: 2,
      updatedAt: '2026-12-11T18:00:00Z',
      decks: {
        '2612.17181v1': makeDeck({
          arxivId: '2612.17181v1',
          generatedAt: '2026-12-09T10:00:00Z',
          paperTitle: 'Old v1 Title',
          gist: 'Old v1 gist.',
        }),
        '2612.17181v2': makeDeck({
          arxivId: '2612.17181v2',
          generatedAt: '2026-12-11T10:00:00Z',
          paperTitle: 'Updated v2 Title',
          gist: 'Updated v2 gist with stronger reasoning.',
          orgName: 'Halley-Lab',
        }),
      },
    };

    const nowMs = Date.parse('2026-12-11T18:00:00Z');
    const roundup = buildWeeklyRoundup(file, { nowMs });

    expect(roundup.entries).toHaveLength(1);
    expect(roundup.entries[0].arxivId).toBe('2612.17181');
    expect(roundup.entries[0].title).toBe('Updated v2 Title');
    expect(roundup.entries[0].briefingUrl).toBe('https://quantafeed.com/?paper=2612.17181');
    expect(roundup.entries[0].sourceUrl).toBe('https://arxiv.org/abs/2612.17181');
    expect(roundup.entries[0].orgName).toBe('Halley-Lab');

    const rss = renderWeeklyRssXml(file, { nowMs });
    const doc = assertValidXml(rss);
    const items = Array.from(doc.querySelectorAll('channel > item'));
    expect(items).toHaveLength(1);
    expect(items[0].querySelector('guid')?.textContent).toBe(
      'https://quantafeed.com/?paper=2612.17181',
    );
  });

  it('excludes drafts, incomplete decks, and invalid generatedAt timestamps', () => {
    const malformed = {
      version: 2,
      updatedAt: '2026-12-11T18:00:00Z',
      decks: {
        draftDeck: { ...makeDeck({ arxivId: '2612.00010' }), draft: true },
        unpublishedDeck: { ...makeDeck({ arxivId: '2612.00011' }), published: false },
        emptyArxiv: makeDeck({ arxivId: '' }),
        emptyGist: makeDeck({ arxivId: '2612.00012', gist: '   ' }),
        emptySlides: makeDeck({ arxivId: '2612.00013', slides: [] }),
        badDate: makeDeck({ arxivId: '2612.00014', generatedAt: '2026-02-30T12:00:00Z' }),
        notADate: makeDeck({ arxivId: '2612.00015', generatedAt: 'invalid-date' }),
        validDeck: makeDeck({ arxivId: '2612.00016', generatedAt: '2026-12-11T09:00:00Z' }),
      },
    } as unknown as DailyDecksFile;

    const roundup = buildWeeklyRoundup(malformed, { nowMs: Date.parse('2026-12-11T18:00:00Z') });
    expect(roundup.entries.map((e) => e.arxivId)).toEqual(['2612.00016']);
  });

  it('enforces exact 7-day inclusive date boundaries and validates weekly date strings', () => {
    expect(isValidWeeklyDate('2026-12-11')).toBe(true);
    expect(isValidWeeklyDate('2026-02-29')).toBe(false);
    expect(isValidWeeklyDate('2026-02-30')).toBe(false);
    expect(isValidWeeklyDate('foo')).toBe(false);
    expect(isValidWeeklyDate('2026-12-11/extra')).toBe(false);

    const file: DailyDecksFile = {
      version: 2,
      updatedAt: '2026-12-12T00:00:00Z',
      decks: {
        tooOld: makeDeck({ arxivId: '2612.00004', generatedAt: '2026-12-04T23:59:59Z' }),
        startBoundary: makeDeck({ arxivId: '2612.00005', generatedAt: '2026-12-05T00:00:00Z' }),
        midWeek: makeDeck({ arxivId: '2612.00008', generatedAt: '2026-12-08T12:00:00Z' }),
        endBoundary: makeDeck({ arxivId: '2612.00011', generatedAt: '2026-12-11T23:59:59Z' }),
        afterWindow: makeDeck({ arxivId: '2612.00012', generatedAt: '2026-12-12T00:00:00Z' }),
      },
    };

    const roundup = buildWeeklyRoundup(file, {
      weekEnding: '2026-12-11',
      nowMs: Date.parse('2026-12-11T18:00:00Z'),
    });
    expect(roundup.startDate).toBe('2026-12-05');
    expect(roundup.endDate).toBe('2026-12-11');
    expect(roundup.entries.map((e) => e.arxivId)).toEqual([
      '2612.00011',
      '2612.00008',
      '2612.00005',
    ]);

    expect(() => buildWeeklyRoundup(file, { weekEnding: '2026-02-30' })).toThrow();
  });

  it('handles empty weeks cleanly across builder, HTML, Markdown, and RSS', () => {
    const nowMs = Date.parse('2026-12-11T18:00:00Z');
    const emptyRoundup = buildWeeklyRoundup(null, { nowMs });

    expect(emptyRoundup.entries).toEqual([]);
    expect(emptyRoundup.totalInWindow).toBe(0);
    expect(emptyRoundup.startDate).toBe('2026-12-05');
    expect(emptyRoundup.endDate).toBe('2026-12-11');
    expect(emptyRoundup.isStale).toBe(false);
    expect(listWeeklyEditionDates(null)).toEqual([]);

    const head = renderWeeklyHead(emptyRoundup);
    expect(head).toContain('<link rel="canonical" href="https://quantafeed.com/weekly/2026-12-11" />');
    expect(head).toContain(
      '<link rel="alternate" type="application/rss+xml" title="Quanta Feed Weekly Roundup RSS" href="https://quantafeed.com/weekly/rss.xml" />',
    );

    const body = renderWeeklyBody(emptyRoundup);
    expect(body).toContain('No published paper briefings matched');

    const md = renderWeeklyMarkdown(emptyRoundup);
    expect(md).toContain('No published paper briefings matched');

    const rss = renderWeeklyRssXml(null, { nowMs });
    const doc = assertValidXml(rss);
    expect(doc.querySelectorAll('channel > item')).toHaveLength(0);
  });

  it('flags stale decks (>7 days old) without mislabeling them as "this week"', () => {
    const staleFile: DailyDecksFile = {
      version: 2,
      updatedAt: '2026-12-01T12:00:00Z',
      decks: {
        '2612.00001': makeDeck({
          arxivId: '2612.00001',
          generatedAt: '2026-12-01T12:00:00Z',
        }),
      },
    };

    // 7 days exact (2026-12-01 vs 2026-12-08) -> NOT stale
    const exact7d = buildWeeklyRoundup(staleFile, { nowMs: Date.parse('2026-12-08T12:00:00Z') });
    expect(exact7d.isStale).toBe(false);

    // 10 days older (2026-12-01 vs 2026-12-11) -> stale
    const staleRoundup = buildWeeklyRoundup(staleFile, {
      nowMs: Date.parse('2026-12-11T12:00:00Z'),
    });
    expect(staleRoundup.isStale).toBe(true);
    expect(staleRoundup.latestDeckDate).toBe('2026-12-01');

    const head = renderWeeklyHead(staleRoundup);
    const body = renderWeeklyBody(staleRoundup);
    const md = renderWeeklyMarkdown(staleRoundup);
    const rss = renderWeeklyRssXml(staleFile, { nowMs: Date.parse('2026-12-11T12:00:00Z') });

    for (const out of [head, body, md, rss]) {
      expect(out.toLowerCase()).not.toContain('this week');
      expect(out.toLowerCase()).toContain('archive');
    }
  });

  it('balances up to maxItems across topics and classifies codeStatus + limitation cleanly', () => {
    const topics = ['Agents', 'LLMs', 'Robotics', 'Systems', 'Vision', 'Video & 3D', 'AI Research'];
    const decks: Record<string, PaperDeck> = {};
    // Add 3 decks per topic (21 total) with distinct codeStatus categories
    topics.forEach((topic, tIdx) => {
      for (let i = 0; i < 3; i++) {
        const id = `2612.${String(10000 + tIdx * 10 + i)}`;
        decks[id] = makeDeck({
          arxivId: id,
          topic,
          generatedAt: `2026-12-${String(5 + (i % 7)).padStart(2, '0')}T12:00:00Z`,
          builder:
            i === 0
              ? { code: 'Open on GitHub (org/impl)', catch: '' }
              : i === 1
                ? { code: 'Open on GitHub (org/Awesome-List)' }
                : { code: 'Open on Hugging Face (org/weights)' },
          kind: i === 1 ? 'survey' : 'empirical',
        });
      }
    });

    const file: DailyDecksFile = { version: 2, updatedAt: '2026-12-11T18:00:00Z', decks };
    const roundup = buildWeeklyRoundup(file, { nowMs: Date.parse('2026-12-11T18:00:00Z') });
    expect(roundup.entries).toHaveLength(7);
    expect(new Set(roundup.entries.map((e) => e.topic)).size).toBe(7);
    // When builder.catch is empty, falls back to catch slide limitation
    expect(roundup.entries[0].limitation).toBe('Scope: Tested only on synthetic tasks.');

    const surveyFile: DailyDecksFile = {
      version: 2,
      updatedAt: '2026-12-11T18:00:00Z',
      decks: {
        a: makeDeck({
          arxivId: '2612.20001',
          kind: 'survey',
          builder: { code: 'Open on GitHub (Halley-Lab/Awesome-3D-Coding)', catch: 'Purposive survey' },
        }),
        b: makeDeck({
          arxivId: '2612.20002',
          builder: { code: 'Open on Hugging Face (VLM-VLA/VLM-VLA)', catch: 'Weights only' },
        }),
        c: makeDeck({
          arxivId: '2612.20003',
          builder: { code: 'Paper only (no repo linked)', catch: 'Closed model' },
        }),
      },
    };
    const statusRoundup = buildWeeklyRoundup(surveyFile, {
      nowMs: Date.parse('2026-12-11T18:00:00Z'),
    });
    const byId = Object.fromEntries(statusRoundup.entries.map((e) => [e.arxivId, e]));
    expect(byId['2612.20001'].codeStatus).toBe('Resource list');
    expect(byId['2612.20002'].codeStatus).toBe('Weights');
    expect(byId['2612.20003'].codeStatus).toBe('Paper only');
  });

  it('strictly escapes XML special characters (& < > " \'), never leaks private fields, and rebuilds idempotently', () => {
    const specialChars = `AT&T <script> "quoted" 'single' & Co.`;
    const pollutedFile = {
      version: 2,
      updatedAt: '2026-12-11T18:00:00Z',
      watches: [{ name: 'SECRET_USER_WATCH' }],
      readingHistory: ['SECRET_READING_HISTORY'],
      email: 'private-user@example.com',
      decks: {
        '2612.30001': {
          ...makeDeck({
            arxivId: '2612.30001',
            paperTitle: `Title with ${specialChars}`,
            gist: `Finding with ${specialChars}`,
            builder: { code: 'Open on GitHub (org/repo)', catch: `Catch with ${specialChars}` },
            orgName: `Lab & Co <AI> "1" '2'`,
          }),
          notes: 'SECRET_PERSONAL_NOTE',
          userEmail: 'private-user@example.com',
          readingProgress: { postId: '2612.30001', slideIndex: 3 },
        },
      },
    } as unknown as DailyDecksFile;

    const nowMs = Date.parse('2026-12-11T18:00:00Z');
    const roundup = buildWeeklyRoundup(pollutedFile, { nowMs });
    const head = renderWeeklyHead(roundup);
    const body = renderWeeklyBody(roundup);
    const md = renderWeeklyMarkdown(roundup);
    const rss1 = renderWeeklyRssXml(pollutedFile, { nowMs });
    const rss2 = renderWeeklyRssXml(pollutedFile, { nowMs });

    // Rebuild idempotency
    expect(rss1).toBe(rss2);

    // Valid strict XML
    const doc = assertValidXml(rss1);
    expect(doc.querySelectorAll('channel > item')).toHaveLength(1);
    expect(rss1).toContain('&amp;');
    expect(rss1).toContain('&lt;script&gt;');
    expect(rss1).toContain('&quot;quoted&quot;');
    expect(rss1).toContain('&apos;single&apos;');

    // Never leak private fields
    for (const out of [head, body, md, rss1]) {
      expect(out).not.toContain('SECRET_USER_WATCH');
      expect(out).not.toContain('SECRET_READING_HISTORY');
      expect(out).not.toContain('SECRET_PERSONAL_NOTE');
      expect(out).not.toContain('private-user@example.com');
    }
  });

  it('renders valid version-deduplicated topic RSS 2.0 XML including 0-item topics and real datasets', () => {
    const agentsPage = findSeoCollectionPage('/topics/agents')!;
    const roboticsPage = findSeoCollectionPage('/topics/robotics')!;

    const file: DailyDecksFile = {
      version: 2,
      updatedAt: '2026-12-11T18:00:00Z',
      decks: {
        '2612.40001v1': makeDeck({
          arxivId: '2612.40001v1',
          topic: 'Agents',
          generatedAt: '2026-12-09T10:00:00Z',
          paperTitle: 'Agents & Tools <v1> "Test" \'One\'',
        }),
        '2612.40001v2': makeDeck({
          arxivId: '2612.40001v2',
          topic: 'Agents',
          generatedAt: '2026-12-10T10:00:00Z',
          paperTitle: 'Agents & Tools <v2> "Test" \'Two\'',
        }),
      },
    };
    const techFile: CuratedTechFile = {
      version: 2,
      updatedAt: '2026-12-11T10:00:00Z',
      items: [],
    };

    const agentsRss = renderTopicRssXml(agentsPage, file, techFile);
    const agentsDoc = assertValidXml(agentsRss);
    const items = Array.from(agentsDoc.querySelectorAll('channel > item'));
    expect(items).toHaveLength(1);
    expect(items[0].querySelector('guid')?.textContent).toBe(
      'https://quantafeed.com/?paper=2612.40001',
    );
    expect(agentsRss).toContain('&amp;');
    expect(agentsRss).toContain('&lt;v2&gt;');
    expect(agentsRss).toContain('&quot;Test&quot;');
    expect(agentsRss).toContain('&apos;Two&apos;');

    // 0 matching items still returns valid RSS 2.0 XML
    const emptyRoboticsRss = renderTopicRssXml(roboticsPage, file, techFile);
    const emptyDoc = assertValidXml(emptyRoboticsRss);
    expect(emptyDoc.querySelectorAll('channel > item')).toHaveLength(0);

    // Smoke test against real repository datasets
    const realDecks = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../data/daily-decks.json'), 'utf8'),
    ) as DailyDecksFile;
    const realTech = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../data/tech-decks.json'), 'utf8'),
    ) as CuratedTechFile;

    const realWeeklyRss = renderWeeklyRssXml(realDecks, {
      nowMs: Date.parse('2026-12-11T21:00:00Z'),
    });
    const realWeeklyDoc = assertValidXml(realWeeklyRss);
    expect(realWeeklyDoc.querySelectorAll('channel > item').length).toBeGreaterThan(0);
    expect(listWeeklyEditionDates(realDecks).length).toBeGreaterThan(0);

    const realAgentsRss = renderTopicRssXml(agentsPage, realDecks, realTech);
    const realAgentsDoc = assertValidXml(realAgentsRss);
    expect(realAgentsDoc.querySelectorAll('channel > item').length).toBeGreaterThan(0);
  });
});
