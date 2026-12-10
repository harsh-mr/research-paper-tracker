export interface ExtractedArxivFigure {
  url: string;
  caption: string;
}

const VALID_ARXIV_ID_RE = /^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v\d+)?$/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|svg)(\?.*)?$/i;
const NOISE_SRC_RE =
  /(?:static\.arxiv\.org|\/logos?\/|arxiv-logo|orcid|github|huggingface|badge|favicon|avatar|icon|emoji|spinner|pixel|tracker)/i;

export function isValidArxivId(raw: string): boolean {
  const id = raw.trim();
  if (!VALID_ARXIV_ID_RE.test(id)) return false;
  // New-style IDs are YYMM.NNNNN: reject impossible months such as 9999.99999.
  const yymm = id.match(/^(\d{2})(\d{2})\./);
  if (yymm) {
    const month = Number(yymm[2]);
    if (month < 1 || month > 12) return false;
  }
  return true;
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function stripTags(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveCandidateUrl(src: string, baseUrl: string): string | null {
  const cleaned = decodeHtmlEntities(src).trim();
  if (!cleaned || cleaned.startsWith('data:') || NOISE_SRC_RE.test(cleaned)) {
    return null;
  }
  try {
    const resolved = new URL(cleaned, baseUrl);
    if (resolved.protocol !== 'https:') return null;
    if (!IMAGE_EXT_RE.test(resolved.pathname)) return null;
    if (NOISE_SRC_RE.test(resolved.toString())) return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

export function extractArxivFiguresFromHtml(
  html: string,
  baseUrl: string,
  limit = 2,
): ExtractedArxivFigure[] {
  const results: ExtractedArxivFigure[] = [];
  const seen = new Set<string>();

  // Respect explicit <base href="..."> if present; otherwise resolve directly against baseUrl
  // (arXiv HTML pages at /html/<id> use relative paths like "2305.18290v3/figures/teaser.png").
  let normalizedBase = baseUrl;
  const baseMatch = html.match(/<base\b[^>]*\bhref=["']([^"']+)["']/i);
  if (baseMatch?.[1]) {
    try {
      normalizedBase = new URL(decodeHtmlEntities(baseMatch[1]), baseUrl).toString();
    } catch {
      // fall back to baseUrl
    }
  }

  // 1. Prefer real <figure> elements with captions
  const figureRe = /<figure\b[^>]*>([\s\S]*?)<\/figure>/gi;
  let figMatch: RegExpExecArray | null;
  while ((figMatch = figureRe.exec(html)) !== null && results.length < limit) {
    const block = figMatch[1];
    const imgRe = /<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
    let imgMatch: RegExpExecArray | null;
    let pickedUrl: string | null = null;
    while ((imgMatch = imgRe.exec(block)) !== null) {
      const candidate = resolveCandidateUrl(imgMatch[1], normalizedBase);
      if (candidate && !seen.has(candidate)) {
        pickedUrl = candidate;
        break;
      }
    }
    if (!pickedUrl) continue;

    const capMatch = block.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i);
    const rawCaption = capMatch ? stripTags(capMatch[1]) : '';
    const caption = rawCaption.length > 180 ? `${rawCaption.slice(0, 177).trim()}…` : rawCaption;

    seen.add(pickedUrl);
    results.push({ url: pickedUrl, caption });
  }

  return results;
}
