#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const HF_ENDPOINT = 'https://huggingface.co/api/daily_papers?limit=40';
const SUPPORTED_MEDIA_RE = /\.(mp4|webm|png|jpe?g|webp|gif)(\?.*)?$/i;
const VALID_IMAGE_MIME_RE = /^image\/(png|jpe?g|webp|gif|svg\+xml)\b/i;

function parseArgs(argv) {
  const opts = {
    limit: 15,
    out: '/tmp/pending-papers.json',
    refresh: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--limit' && argv[i + 1]) {
      const n = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n > 0) opts.limit = Math.min(n, 40);
    } else if (arg === '--out' && argv[i + 1]) {
      opts.out = argv[++i];
    } else if (arg === '--refresh') {
      opts.refresh = true;
    }
  }
  return opts;
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(Number.parseInt(h, 16)));
}

function cleanHtmlText(html) {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<math[\s\S]*?<\/math>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function stripBasicLatex(raw) {
  if (!raw) return '';
  return raw
    .replace(/\\(?:textbf|textit|emph|texttt|textrm|mathrm|textsf|underline|mbox)\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:cite|citep|citet|ref|eqref|label)\{[^}]*\}/g, '')
    .replace(/\$([^$]{1,40})\$/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\s+([.,;!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractBodyExcerpts(html) {
  const chunks = [];
  const abstractMatch = html.match(/<div[^>]*class="[^"]*ltx_abstract[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  if (abstractMatch) {
    chunks.push('Abstract section: ' + cleanHtmlText(abstractMatch[1]));
  }

  const paraMatches = [...html.matchAll(/<div[^>]*class="[^"]*ltx_para[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)];
  let totalLen = chunks.join(' ').length;
  for (const m of paraMatches) {
    const text = cleanHtmlText(m[1]);
    if (text.length < 60) continue;
    chunks.push(text);
    totalLen += text.length;
    if (totalLen >= 2800) break;
  }

  return chunks.join('\n\n').slice(0, 2800);
}

function resolveCandidateUrl(rawSrc, arxivId, finalUrl) {
  if (!rawSrc) return null;
  const trimmed = rawSrc.trim();
  if (
    !trimmed ||
    trimmed.startsWith('data:') ||
    trimmed.includes('static.arxiv.org') ||
    trimmed.includes('cdn-thumbnails.huggingface.co')
  ) {
    return null;
  }
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('http://')) return `https://${trimmed.slice(7)}`;
  if (trimmed.startsWith(arxivId)) {
    return `https://arxiv.org/html/${trimmed}`;
  }
  try {
    const base = finalUrl.endsWith('/') ? finalUrl : `${finalUrl}/`;
    const resolved = new URL(trimmed, base).toString();
    return resolved.startsWith('https://') ? resolved : null;
  } catch {
    return null;
  }
}

async function verifyImageUrl(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'OffprintPaperTracker/1.0 (+https://papers.quantafeed.com)',
      },
    });
    if (!res.ok) return false;
    const ct = res.headers.get('content-type') || '';
    return VALID_IMAGE_MIME_RE.test(ct);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchArxivHtmlDetails(arxivId) {
  const target = `https://arxiv.org/html/${arxivId}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(target, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'OffprintPaperTracker/1.0 (+https://papers.quantafeed.com)',
        Accept: 'text/html',
      },
    });
    if (!res.ok) {
      return { htmlAvailable: false, excerpt: '', verifiedFigures: [] };
    }

    const html = (await res.text()).slice(0, 650_000);
    const finalUrl = res.url || target;
    const excerpt = extractBodyExcerpts(html);

    const figureMatches = [
      ...html.matchAll(/<figure[^>]*class="[^"]*ltx_figure[^"]*"[^>]*>([\s\S]*?)<\/figure>/gi),
    ];

    const candidates = [];
    const seenUrls = new Set();

    for (const fm of figureMatches) {
      const figHtml = fm[1];
      const imgM = figHtml.match(/<img[^>]+src="([^"]+)"/i);
      const objM = figHtml.match(/<object[^>]+type="image\/svg\+xml"[^>]+data="([^"]+)"/i) ||
        figHtml.match(/<object[^>]+data="([^"]+\.svg(?:\?[^"]*)?)"/i);

      const rawSrc = (imgM && imgM[1]) || (objM && objM[1]) || '';
      const resolvedUrl = resolveCandidateUrl(rawSrc, arxivId, finalUrl);
      if (!resolvedUrl || seenUrls.has(resolvedUrl)) continue;
      seenUrls.add(resolvedUrl);

      const capM = figHtml.match(/<figcaption[\s\S]*?>([\s\S]*?)<\/figcaption>/i);
      const caption = capM ? cleanHtmlText(capM[1]).slice(0, 260) : '';
      candidates.push({ url: resolvedUrl, caption });
      if (candidates.length >= 6) break;
    }

    const verifiedFigures = [];
    const checks = await Promise.all(
      candidates.map(async (c) => ({
        candidate: c,
        ok: await verifyImageUrl(c.url),
      })),
    );
    for (const item of checks) {
      if (item.ok) {
        verifiedFigures.push(item.candidate);
        if (verifiedFigures.length >= 4) break;
      }
    }

    return {
      htmlAvailable: true,
      excerpt,
      verifiedFigures,
    };
  } catch {
    return { htmlAvailable: false, excerpt: '', verifiedFigures: [] };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const decksPath = path.join(repoRoot, 'data', 'daily-decks.json');

  const cachedIds = new Set();
  if (fs.existsSync(decksPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(decksPath, 'utf8'));
      if (existing && typeof existing.decks === 'object' && existing.decks !== null) {
        for (const id of Object.keys(existing.decks)) {
          cachedIds.add(id.trim().toLowerCase());
        }
      }
    } catch (err) {
      console.warn(`Warning: unable to parse ${decksPath}: ${err.message}`);
    }
  }

  const hfRes = await fetch(HF_ENDPOINT, {
    headers: {
      'User-Agent': 'OffprintPaperTracker/1.0 (+https://papers.quantafeed.com)',
      Accept: 'application/json',
    },
  });
  if (!hfRes.ok) {
    throw new Error(`HF Daily Papers API returned HTTP ${hfRes.status}`);
  }
  const rawList = await hfRes.json();
  if (!Array.isArray(rawList)) {
    throw new Error('Unexpected HF Daily Papers payload (expected array)');
  }

  const seen = new Set();
  const normalized = [];
  for (const entry of rawList) {
    const p = entry?.paper;
    const arxivId = p?.id?.trim();
    if (!arxivId || seen.has(arxivId.toLowerCase())) continue;
    seen.add(arxivId.toLowerCase());

    const title = stripBasicLatex(entry.title ?? p?.title ?? '');
    if (!title) continue;

    const mediaUrls = Array.isArray(entry.mediaUrls)
      ? entry.mediaUrls.filter(
          (m) =>
            typeof m === 'string' &&
            m.startsWith('https://') &&
            SUPPORTED_MEDIA_RE.test(m) &&
            !m.includes('cdn-thumbnails.huggingface.co'),
        )
      : [];

    normalized.push({
      arxivId,
      title,
      abstract: stripBasicLatex(p?.summary ?? entry.summary ?? ''),
      aiSummary: typeof p?.ai_summary === 'string' ? stripBasicLatex(p.ai_summary) : '',
      aiKeywords: Array.isArray(p?.ai_keywords)
        ? p.ai_keywords.filter((k) => typeof k === 'string' && k.trim()).slice(0, 8)
        : [],
      authors: Array.isArray(p?.authors)
        ? p.authors.map((a) => (a?.name ?? '').trim()).filter(Boolean).slice(0, 10)
        : [],
      publishedDate: (p?.publishedAt ?? entry.publishedAt ?? '').slice(0, 10),
      upvotes: typeof p?.upvotes === 'number' && Number.isFinite(p.upvotes) ? p.upvotes : 0,
      orgName: entry.organization?.fullname?.trim() || entry.organization?.name?.trim() || '',
      githubRepo: typeof p?.githubRepo === 'string' && p.githubRepo.startsWith('https://') ? p.githubRepo : '',
      githubStars: typeof p?.githubStars === 'number' ? p.githubStars : 0,
      authorMediaUrls: mediaUrls,
    });
  }

  normalized.sort((a, b) => b.upvotes - a.upvotes);

  const pending = (opts.refresh
    ? normalized
    : normalized.filter((item) => !cachedIds.has(item.arxivId.toLowerCase()))
  ).slice(0, opts.limit);

  const enriched = [];
  for (const paper of pending) {
    const details = await fetchArxivHtmlDetails(paper.arxivId);
    enriched.push({
      ...paper,
      htmlAvailable: details.htmlAvailable,
      htmlExcerpt: details.excerpt,
      verifiedFigures: details.verifiedFigures,
    });
  }

  const outPayload = {
    fetchedAt: new Date().toISOString(),
    totalTrending: normalized.length,
    alreadyCached: cachedIds.size,
    pendingCount: enriched.length,
    papers: enriched,
  };

  fs.writeFileSync(opts.out, JSON.stringify(outPayload, null, 2), 'utf8');
  console.log(
    JSON.stringify({
      out: opts.out,
      totalTrending: outPayload.totalTrending,
      alreadyCached: outPayload.alreadyCached,
      pendingCount: outPayload.pendingCount,
    }),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
