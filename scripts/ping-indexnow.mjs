#!/usr/bin/env node
/**
 * Submit canonical Quanta Feed URLs (home, paper briefings, tech/HN briefings)
 * to IndexNow (Bing, DuckDuckGo, Yandex, Naver, Seznam, ChatGPT Search).
 *
 * Usage:
 *   node scripts/ping-indexnow.mjs
 *   node scripts/ping-indexnow.mjs --dry-run
 */
import fs from 'node:fs';
import path from 'node:path';

const HOST = 'quantafeed.com';
const ORIGIN = `https://${HOST}`;
const INDEXNOW_KEY = '4f8a2c91e6d04b7391a5e2f8c4d70b63';
const KEY_LOCATION = `${ORIGIN}/${INDEXNOW_KEY}.txt`;
const ENDPOINT = 'https://api.indexnow.org/indexnow';

function postUrl(id) {
  const encodedId = encodeURIComponent(id).replace(/%3A/gi, ':');
  return `${ORIGIN}/?paper=${encodedId}`;
}

const PILLAR_PATHS = [
  '/',
  '/papers',
  '/tech-news',
  '/topics',
  '/open-code',
  '/benchmarks',
  '/topics/llms',
  '/topics/agents',
  '/topics/systems',
  '/topics/robotics',
  '/topics/vision',
  '/topics/video-3d',
  '/topics/ai-research',
  '/topics/tech-labs',
];

function collectUrls(rootDir) {
  const urls = new Set(PILLAR_PATHS.map((p) => `${ORIGIN}${p}`));

  const dailyPath = path.join(rootDir, 'data', 'daily-decks.json');
  if (fs.existsSync(dailyPath)) {
    const daily = JSON.parse(fs.readFileSync(dailyPath, 'utf8'));
    for (const [key, deck] of Object.entries(daily?.decks ?? {})) {
      const id = String(deck?.arxivId || key || '').trim();
      if (id) urls.add(`${ORIGIN}/?paper=${encodeURIComponent(id)}`);
    }
  }

  const techPath = path.join(rootDir, 'data', 'tech-decks.json');
  if (fs.existsSync(techPath)) {
    const tech = JSON.parse(fs.readFileSync(techPath, 'utf8'));
    for (const item of Array.isArray(tech?.items) ? tech.items : []) {
      const id = String(item?.id || '').trim();
      if (id) urls.add(postUrl(id));
    }
  }

  return Array.from(urls);
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const rootDir = process.cwd();
  const urlList = collectUrls(rootDir);

  if (urlList.length === 0) {
    console.log('No URLs to submit.');
    return;
  }

  const payload = {
    host: HOST,
    key: INDEXNOW_KEY,
    keyLocation: KEY_LOCATION,
    urlList,
  };

  if (dryRun) {
    console.log(`[dry-run] Would submit ${urlList.length} URLs to ${ENDPOINT}`);
    console.log('Key location:', KEY_LOCATION);
    console.log('Sample URLs:', urlList.slice(0, 5));
    return;
  }

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': `QuantaFeed-IndexNow/1.0 (+${ORIGIN})`,
    },
    body: JSON.stringify(payload),
  });

  const text = await res.text().catch(() => '');
  console.log(`IndexNow response: HTTP ${res.status} (${urlList.length} URLs submitted)${text ? ` — ${text.slice(0, 200)}` : ''}`);

  if (res.status !== 200 && res.status !== 202) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('IndexNow ping failed:', err);
  process.exitCode = 1;
});
