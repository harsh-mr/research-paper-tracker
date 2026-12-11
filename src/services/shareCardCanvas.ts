import { getDeckPalette } from './deckBuilder';
import { stripLatex } from './paperSummary';
import { pickCompleteSentence, type ShareablePost } from './sharePost';

const CJK_OR_FULLWIDTH_RE = /[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef]/;
const COMBINING_MARK_RE = /\p{M}/u;

function splitClusters(str: string): string[] {
  const chars = Array.from(str);
  const clusters: string[] = [];
  for (const ch of chars) {
    if (clusters.length > 0 && COMBINING_MARK_RE.test(ch)) {
      clusters[clusters.length - 1] += ch;
    } else {
      clusters.push(ch);
    }
  }
  return clusters;
}

function clusterLength(str: string): number {
  return splitClusters(str).length;
}

function sliceClusters(str: string, maxCount: number): string {
  if (maxCount <= 0) return '';
  const clusters = splitClusters(str);
  if (clusters.length <= maxCount) return str;
  return clusters.slice(0, maxCount).join('');
}

function hasCjk(text: string): boolean {
  return CJK_OR_FULLWIDTH_RE.test(text);
}

function effectiveMaxChars(text: string, latinMax: number): number {
  return hasCjk(text) ? Math.max(10, Math.floor(latinMax * 0.56)) : latinMax;
}

function sanitizeXmlText(raw: string): string {
  // Strip XML 1.0 forbidden control chars while keeping tabs/newlines normalized
  return raw.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

function escapeXml(raw: string): string {
  return sanitizeXmlText(raw)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function breakOversizedToken(token: string, maxChars: number): string[] {
  const clusters = splitClusters(token);
  if (clusters.length <= maxChars) return [token];

  const pieces: string[] = [];
  let start = 0;

  while (start < clusters.length) {
    if (clusters.length - start <= maxChars) {
      pieces.push(clusters.slice(start).join(''));
      break;
    }

    const windowEnd = start + maxChars;
    let breakAt = -1;

    // Prefer breaking cleanly at CJK boundaries or URL/compound separators
    for (let idx = windowEnd - 1; idx > start; idx--) {
      const curr = clusters[idx];
      const prev = clusters[idx - 1];
      if (CJK_OR_FULLWIDTH_RE.test(prev) || CJK_OR_FULLWIDTH_RE.test(curr)) {
        // Avoid splitting right in the middle of an ASCII run inside mixed CJK text
        if (CJK_OR_FULLWIDTH_RE.test(prev) || !/[a-zA-Z0-9]/.test(curr)) {
          breakAt = idx;
          break;
        }
      }
      if ('/?&=-_.:,'.includes(prev) && idx - start >= Math.max(1, Math.floor(maxChars * 0.3))) {
        breakAt = idx;
        break;
      }
    }

    if (breakAt <= start) {
      breakAt = windowEnd;
    }

    pieces.push(clusters.slice(start, breakAt).join(''));
    start = breakAt;
  }

  return pieces;
}

function finalizeTruncatedLine(line: string, maxChars: number): string {
  if (maxChars <= 0) return '';
  if (maxChars === 1) return '…';

  const trimmed = line.replace(/[,:;.\s-]+$/, '').trim();
  const base = trimmed || line.trim();
  if (clusterLength(base) + 1 <= maxChars) {
    return `${base}…`;
  }

  // Drop the last word if there is a space so we never cut mid-word
  const lastSpace = base.lastIndexOf(' ');
  if (lastSpace > 0) {
    const withoutLast = base.slice(0, lastSpace).replace(/[,:;.\s-]+$/, '').trim();
    if (withoutLast && clusterLength(withoutLast) + 1 <= maxChars) {
      return `${withoutLast}…`;
    }
  }

  const sliced = sliceClusters(base, maxChars - 1).replace(/[,:;.\s-]+$/, '').trimEnd();
  return sliced ? `${sliced}…` : '…';
}

export function wrapCardLines(
  text: string,
  maxCharsPerLine: number,
  maxLines: number,
): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || maxCharsPerLine <= 0 || maxLines <= 0) return [];

  const words = clean.split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';

  const flushCurrent = (): boolean => {
    if (!current) return true;
    lines.push(current);
    current = '';
    return lines.length < maxLines;
  };

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const wordLen = clusterLength(word);

    if (wordLen <= maxCharsPerLine) {
      const candidate = current ? `${current} ${word}` : word;
      if (clusterLength(candidate) <= maxCharsPerLine) {
        current = candidate;
        continue;
      }

      if (lines.length === maxLines - 1) {
        // Current line is the final line and next word does not fit
        lines.push(finalizeTruncatedLine(current, maxCharsPerLine));
        current = '';
        return lines;
      }

      if (!flushCurrent()) {
        return lines;
      }
      current = word;
      continue;
    }

    // Token exceeds maxCharsPerLine (e.g. URL, CJK string without spaces, long compound)
    if (current) {
      if (lines.length === maxLines - 1) {
        lines.push(finalizeTruncatedLine(current, maxCharsPerLine));
        current = '';
        return lines;
      }
      if (!flushCurrent()) {
        return lines;
      }
    }

    const pieces = breakOversizedToken(word, maxCharsPerLine);
    for (let p = 0; p < pieces.length; p++) {
      const piece = pieces[p];
      const hasMoreAfterPiece = p < pieces.length - 1 || i < words.length - 1;

      if (lines.length === maxLines - 1) {
        if (hasMoreAfterPiece) {
          lines.push(finalizeTruncatedLine(piece, maxCharsPerLine));
          return lines;
        }
        current = piece;
        break;
      }

      if (p < pieces.length - 1) {
        lines.push(piece);
      } else {
        current = piece;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  return lines.slice(0, maxLines);
}

function estimateBadgeWidth(label: string): number {
  const clusters = splitClusters(label);
  const weighted = clusters.reduce(
    (sum, ch) => sum + (CJK_OR_FULLWIDTH_RE.test(ch) ? 1.8 : 1),
    0,
  );
  return Math.min(540, Math.max(124, Math.round(weighted * 11.5 + 44)));
}

export function renderResultCardSvg(post: ShareablePost, canonicalUrl: string): string {
  const topicText = sanitizeXmlText((post.topic || 'AI Research').trim()) || 'AI Research';
  const palette = getDeckPalette(topicText, post.postId || post.title || 'quanta');

  const rawTitle = stripLatex(post.title || 'Quanta Feed Briefing').replace(/\s+/g, ' ').trim();
  const titleLines = wrapCardLines(
    rawTitle || 'Quanta Feed Briefing',
    effectiveMaxChars(rawTitle, 34),
    4,
  );
  const titleFontSize = titleLines.length >= 3 ? 44 : 50;
  const titleLineHeight = titleLines.length >= 3 ? 56 : 62;

  const authorsText = post.authorsLine
    ? stripLatex(post.authorsLine).replace(/\s+/g, ' ').trim()
    : '';
  const authorLines = authorsText
    ? wrapCardLines(authorsText, effectiveMaxChars(authorsText, 56), 2)
    : [];

  const metricValue = post.metricValue
    ? stripLatex(post.metricValue).replace(/\s+/g, ' ').trim()
    : '';
  const metricLabel =
    metricValue && post.metricLabel
      ? pickCompleteSentence(post.metricLabel, 110)
      : '';
  const metricBaseline =
    metricValue && post.metricBaseline
      ? pickCompleteSentence(post.metricBaseline, 100)
      : '';
  const metricLabelLines = metricLabel
    ? wrapCardLines(metricLabel, effectiveMaxChars(metricLabel, 50), 2)
    : [];
  const metricBaselineLines = metricBaseline
    ? wrapCardLines(metricBaseline, effectiveMaxChars(metricBaseline, 56), 2)
    : [];

  const rawFinding = post.finding || post.summary || '';
  const findingText = pickCompleteSentence(rawFinding, 320);
  const maxFindingLines =
    titleLines.length >= 3 && metricValue && post.caveat?.trim() ? 4 : 5;
  const findingLines =
    findingText && findingText.toLowerCase() !== rawTitle.toLowerCase()
      ? wrapCardLines(findingText, effectiveMaxChars(findingText, 48), maxFindingLines)
      : [];

  const caveatText = post.caveat?.trim() ? pickCompleteSentence(post.caveat, 160) : '';
  const caveatLines = caveatText
    ? wrapCardLines(caveatText, effectiveMaxChars(caveatText, 54), 2)
    : [];

  const rawSource = stripLatex(post.sourceLabel || 'Quanta Feed').replace(/\s+/g, ' ').trim();
  const cleanSource = rawSource ? pickCompleteSentence(rawSource, 32) : 'Quanta Feed';
  const sourceHeader = [cleanSource, post.publishedDate?.trim()].filter(Boolean).join(' · ');
  const safeUrl = sanitizeXmlText((canonicalUrl || 'https://quantafeed.com').trim());
  const urlLines = wrapCardLines(safeUrl, 66, 2);

  // Dynamic vertical layout so elements never overlap or clip above footer (y=1208)
  let cursorY = 252;
  const titleSvg = titleLines
    .map((line, idx) => {
      const y = cursorY + idx * titleLineHeight;
      return `<text x="64" y="${y}" font-family="'Georgia', 'Times New Roman', serif" font-size="${titleFontSize}" font-weight="700" fill="${palette.ink}">${escapeXml(line)}</text>`;
    })
    .join('\n  ');
  cursorY += titleLines.length * titleLineHeight;

  let authorsSvg = '';
  if (authorLines.length > 0) {
    cursorY += 10;
    authorsSvg = authorLines
      .map((line, idx) => {
        const y = cursorY + idx * 30;
        return `<text x="64" y="${y}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="22" font-weight="500" fill="${palette.inkSoft}">${escapeXml(line)}</text>`;
      })
      .join('\n  ');
    cursorY += authorLines.length * 30;
  }

  let metricSvg = '';
  if (metricValue) {
    cursorY += 26;
    const boxY = cursorY;
    const innerTop = 30;
    const valLineHeight = 52;
    const labelBlockHeight = metricLabelLines.length * 32;
    const baselineBlockHeight =
      metricBaselineLines.length > 0 ? 10 + metricBaselineLines.length * 26 : 0;
    const boxHeight =
      innerTop + valLineHeight + (labelBlockHeight ? 10 + labelBlockHeight : 0) + baselineBlockHeight + 24;

    const valueY = boxY + innerTop + 38;
    const labelStartY = valueY + 34;
    const baselineStartY = labelStartY + labelBlockHeight + 8;

    const labelNodes = metricLabelLines
      .map(
        (line, idx) =>
          `<text x="92" y="${labelStartY + idx * 32}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="24" font-weight="600" fill="#F6F5F0">${escapeXml(line)}</text>`,
      )
      .join('\n  ');

    const baselineNodes = metricBaselineLines
      .map(
        (line, idx) =>
          `<text x="92" y="${baselineStartY + idx * 26}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="20" font-weight="400" fill="#D4D8E0">${escapeXml(line)}</text>`,
      )
      .join('\n  ');

    metricSvg = `
  <rect x="64" y="${boxY}" width="952" height="${boxHeight}" rx="16" fill="${palette.deep}" />
  <text x="92" y="${valueY}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="46" font-weight="800" fill="${palette.glow}">${escapeXml(metricValue)}</text>
  ${labelNodes}
  ${baselineNodes}`.trim();
    cursorY = boxY + boxHeight;
  }

  let findingSvg = '';
  if (findingLines.length > 0) {
    cursorY += 34;
    const kickerY = cursorY;
    const linesStartY = kickerY + 36;
    const findingNodes = findingLines
      .map(
        (line, idx) =>
          `<text x="64" y="${linesStartY + idx * 41}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="29" font-weight="400" fill="${palette.ink}">${escapeXml(line)}</text>`,
      )
      .join('\n  ');

    findingSvg = `
  <text x="64" y="${kickerY}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="16" font-weight="700" letter-spacing="2" fill="${palette.mark}">KEY FINDING</text>
  ${findingNodes}`.trim();
    cursorY = linesStartY + (findingLines.length - 1) * 41 + 16;
  }

  let caveatSvg = '';
  if (caveatLines.length > 0) {
    cursorY += 24;
    const maxCaveatBoxTop = 1070;
    const boxY = Math.min(cursorY, maxCaveatBoxTop);
    const boxHeight = 46 + caveatLines.length * 32 + 18;
    const kickerY = boxY + 32;
    const textStartY = kickerY + 30;
    const caveatNodes = caveatLines
      .map(
        (line, idx) =>
          `<text x="94" y="${textStartY + idx * 32}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="22" font-weight="400" fill="${palette.inkSoft}">${escapeXml(line)}</text>`,
      )
      .join('\n  ');

    caveatSvg = `
  <rect x="64" y="${boxY}" width="952" height="${boxHeight}" rx="12" fill="${palette.paperAlt}" stroke="${palette.hairline}" stroke-width="1.5" />
  <rect x="64" y="${boxY}" width="6" height="${boxHeight}" rx="3" fill="${palette.mark}" />
  <text x="94" y="${kickerY}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="15" font-weight="700" letter-spacing="1.8" fill="${palette.mark}">CAVEAT</text>
  ${caveatNodes}`.trim();
  }

  const badgeWidth = estimateBadgeWidth(topicText);
  const urlNodes = urlLines
    .map(
      (line, idx) =>
        `<text x="64" y="${1276 + idx * 28}" font-family="ui-monospace, 'SFMono-Regular', 'Menlo', monospace" font-size="20" font-weight="500" fill="${palette.ink}">${escapeXml(line)}</text>`,
    )
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350" role="img" aria-label="${escapeXml(rawTitle)}">
  <rect width="1080" height="1350" fill="${palette.paper}" />
  <rect width="1080" height="10" fill="${palette.deep}" />

  <g transform="translate(64, 52) scale(0.875)">
    <rect width="64" height="64" rx="14" fill="#16171A" />
    <path d="M35.53 13.36 Q35.53 11.69 37.01 12.49 L46.78 17.78 Q48.25 18.58 48.25 20.25 L48.25 50.64 Q48.25 52.31 46.78 51.51 L37.01 46.22 Q35.53 45.42 35.53 43.75 Z" fill="#F6F5F0" />
    <path d="M35.53 17.87 Q35.53 17.16 36.15 17.50 L42.51 20.94 Q43.13 21.28 43.13 21.98 L43.13 48.83 Q43.13 49.54 42.51 49.20 L36.15 45.76 Q35.53 45.42 35.53 44.72 Z" fill="#8D8A82" />
    <path d="M25.64 13.36 Q25.64 11.69 27.12 12.49 L36.88 17.78 Q38.36 18.58 38.36 20.25 L38.36 50.64 Q38.36 52.31 36.88 51.51 L27.12 46.22 Q25.64 45.42 25.64 43.75 Z" fill="#F6F5F0" />
    <path d="M25.64 17.87 Q25.64 17.16 26.26 17.50 L32.62 20.94 Q33.24 21.28 33.24 21.98 L33.24 48.83 Q33.24 49.54 32.62 49.20 L26.26 45.76 Q25.64 45.42 25.64 44.72 Z" fill="#8D8A82" />
    <path d="M15.75 13.36 Q15.75 11.69 17.22 12.49 L26.99 17.78 Q28.47 18.58 28.47 20.25 L28.47 50.64 Q28.47 52.31 26.99 51.51 L17.22 46.22 Q15.75 45.42 15.75 43.75 Z" fill="#F6F5F0" />
    <rect x="36.50" y="9.39" width="2.21" height="45.22" rx="0.4" fill="#D64218" />
    <circle cx="37.61" cy="32.00" r="2.78" fill="#D64218" />
  </g>

  <text x="136" y="79" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="25" font-weight="700" fill="${palette.ink}">Quanta Feed</text>
  <text x="136" y="102" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="13" font-weight="600" letter-spacing="1.6" fill="${palette.inkSoft}">VISUAL RESEARCH BRIEFING</text>
  <text x="1016" y="88" text-anchor="end" font-family="ui-monospace, 'SFMono-Regular', 'Menlo', monospace" font-size="20" font-weight="600" fill="${palette.inkSoft}">${escapeXml(sourceHeader)}</text>

  <line x1="64" y1="128" x2="1016" y2="128" stroke="${palette.hairline}" stroke-width="1.5" />

  <rect x="64" y="150" width="${badgeWidth}" height="40" rx="20" fill="${palette.deep}" />
  <text x="${64 + badgeWidth / 2}" y="176" text-anchor="middle" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="18" font-weight="700" fill="#FFFFFF">${escapeXml(topicText)}</text>

  ${titleSvg}
  ${authorsSvg}
  ${metricSvg}
  ${findingSvg}
  ${caveatSvg}

  <line x1="64" y1="1210" x2="1016" y2="1210" stroke="${palette.hairline}" stroke-width="1.5" />
  <text x="64" y="1244" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="15" font-weight="700" letter-spacing="1.8" fill="${palette.inkSoft}">READ THE FULL VISUAL BRIEFING</text>
  ${urlNodes}
</svg>`;
}

function buildCardFileSlug(post: ShareablePost): string {
  const raw = (post.postId || post.title || 'briefing').trim().toLowerCase();
  const clean = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || 'briefing';
}

function triggerBlobDownload(blob: Blob, filename: string): boolean {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return false;
  }

  let objectUrl: string | undefined;
  try {
    objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body?.appendChild(link);
    link.click();
    link.remove();
    return true;
  } catch {
    return false;
  } finally {
    if (objectUrl && typeof URL.revokeObjectURL === 'function') {
      const urlToRevoke = objectUrl;
      setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1000);
    }
  }
}

async function rasterizeSvgToPngBlob(svg: string): Promise<Blob | null> {
  if (
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    typeof document.createElement !== 'function'
  ) {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!ctx || typeof canvas.toBlob !== 'function') {
    return null;
  }

  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  return await new Promise<Blob | null>((resolve) => {
    let settled = false;
    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(blob);
    };

    const timer = setTimeout(() => finish(null), 3000);
    const img = new Image();
    img.onload = () => {
      try {
        ctx.drawImage(img, 0, 0, 1080, 1350);
        canvas.toBlob((blob) => finish(blob), 'image/png');
      } catch {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = svgDataUrl;
  });
}

export async function downloadResultCard(
  post: ShareablePost,
  canonicalUrl: string,
): Promise<{ ok: boolean; format: 'png' | 'svg' | 'none' }> {
  const svg = renderResultCardSvg(post, canonicalUrl);
  if (typeof document === 'undefined' || typeof Blob === 'undefined') {
    return { ok: false, format: 'none' };
  }

  const slug = buildCardFileSlug(post);
  const pngBlob = await rasterizeSvgToPngBlob(svg);
  if (pngBlob && triggerBlobDownload(pngBlob, `${slug}-quanta.png`)) {
    return { ok: true, format: 'png' };
  }

  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  if (triggerBlobDownload(svgBlob, `${slug}-quanta.svg`)) {
    return { ok: true, format: 'svg' };
  }

  return { ok: false, format: 'none' };
}
